import crypto from 'node:crypto';

// ---------- PIN hashing (scrypt) ----------
export const MIN_PIN_LENGTH = 6;
const SCRYPT_PREFIX = 'scrypt$';

export function isHashed(value) {
  return typeof value === 'string' && value.startsWith(SCRYPT_PREFIX);
}

export function hashPin(pin) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pin), salt, 32);
  return `${SCRYPT_PREFIX}${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPin(pin, stored) {
  if (!isHashed(stored)) return false;
  const [, saltHex, hashHex] = stored.split('$');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(String(pin ?? ''), Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

/** A PIN is "weak" when it is shorter than the new-PIN minimum. Existing weak PINs still work. */
export function isWeakPin(pin) {
  return String(pin ?? '').length < MIN_PIN_LENGTH;
}

export function validateNewPin(pin) {
  const s = String(pin ?? '');
  if (!/^\d+$/.test(s)) return 'PIN must contain digits only.';
  if (s.length < MIN_PIN_LENGTH) return `PIN must be at least ${MIN_PIN_LENGTH} digits.`;
  if (s.length > 12) return 'PIN must be at most 12 digits.';
  return null;
}

// ---------- Session tokens (HMAC signed) ----------
export const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
export const SESSION_TTL_SEC = Math.floor(TOKEN_TTL_MS / 1000);
let secret = null;

export function initAuthSecret(getStored, setStored) {
  secret = process.env.SESSION_SECRET || null;
  if (!secret) {
    secret = getStored();
    if (!secret) {
      secret = crypto.randomBytes(32).toString('hex');
      setStored(secret);
    }
  }
}

export function setRuntimeAuthSecret(nextSecret) {
  if (!process.env.SESSION_SECRET && nextSecret) {
    secret = nextSecret;
  }
}

const b64 = (buf) => Buffer.from(buf).toString('base64url');

export function signToken(payload, ttlMs = TOKEN_TTL_MS) {
  if (!secret) throw new Error('Auth secret not initialised');
  const body = b64(JSON.stringify({ ...payload, exp: Date.now() + ttlMs }));
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token) {
  if (!secret || typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(body).digest();
  let given;
  try {
    given = Buffer.from(sig, 'base64url');
  } catch {
    return null;
  }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function tokenFromRequest(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : '';
}

/** Express middleware. roles = optional allow-list, e.g. ['Admin']. */
export function requireAuth(roles) {
  return (req, res, next) => {
    const payload = verifyToken(tokenFromRequest(req));
    if (!payload) return res.status(401).json({ error: 'Authentication required.' });
    if (roles && !roles.includes(payload.role)) {
      return res.status(403).json({ error: 'You do not have permission for this action.' });
    }
    req.auth = payload;
    next();
  };
}

// ---------- Login rate limiting / lockout ----------
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const attempts = new Map(); // key -> { fails, lockedUntil, firstAt }

export function checkLock(key, now = Date.now()) {
  const a = attempts.get(key);
  if (a && a.lockedUntil > now) return Math.ceil((a.lockedUntil - now) / 1000);
  return 0;
}

export function recordFailure(key, now = Date.now()) {
  let a = attempts.get(key);
  if (!a || now - a.firstAt > LOCK_MS) a = { fails: 0, lockedUntil: 0, firstAt: now };
  a.fails += 1;
  if (a.fails >= MAX_FAILS) a.lockedUntil = now + LOCK_MS;
  attempts.set(key, a);
  return a.fails;
}

export function recordSuccess(key) {
  attempts.delete(key);
}

export function _resetAttemptsForTests() {
  attempts.clear();
  rateBuckets.clear();
}

// ---------- Generic sliding-window rate limiter ----------
const rateBuckets = new Map(); // key -> { count, resetAt }

export function hitRateLimit(bucket, ip, max, windowMs, now = Date.now()) {
  const key = `${bucket}|${ip}`;
  let b = rateBuckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
  }
  b.count += 1;
  rateBuckets.set(key, b);
  return b.count > max;
}
