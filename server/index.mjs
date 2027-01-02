import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { db, DB_PATH, initSchema, seedIfEmpty, migrateStaffUsers, purgeWarehouseData, sanitizeIncomingState, getAuthMeta, setAuthMeta } from './db.mjs';
import { isCloudConfigured, pullCloudState, pushCloudState } from './cloudSync.mjs';
import {
  initAuthSecret, setRuntimeAuthSecret, requireAuth, signToken, verifyToken, tokenFromRequest,
  hashPin, verifyPin, validateNewPin, checkLock, recordFailure, recordSuccess, hitRateLimit,
  SESSION_TTL_SEC,
} from './auth.mjs';
import {
  initCache, getCacheStats, cacheGet, cacheSet, cacheDel, cacheDelPrefix,
} from './cache.mjs';

initSchema();
seedIfEmpty(false);
migrateStaffUsers();
purgeWarehouseData();
initAuthSecret(() => getAuthMeta('session_secret'), (v) => setAuthMeta('session_secret', v));
initCache().catch(() => {});

const app = express();
// Trust 1 reverse-proxy hop (e.g. Render) so X-Forwarded-For cannot be arbitrarily spoofed.
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  next();
});
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
app.use(
  cors({
    origin(origin, cb) {
      // same-origin / non-browser requests carry no Origin header
      if (!origin || ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
      if (ALLOWED_ORIGINS.length === 0 && process.env.NODE_ENV !== 'production') return cb(null, true);
      return cb(null, false);
    },
  })
);
app.use(express.json({ limit: '10mb' }));

const __serverDir = path.dirname(fileURLToPath(import.meta.url));
const BACKUP_DIR = path.join(__serverDir, 'backups');
fs.mkdirSync(BACKUP_DIR, { recursive: true });

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  const raw = Array.isArray(xff)
    ? xff[0]
    : typeof xff === 'string' && xff.length > 0
      ? xff.split(',')[0].trim()
      : req.ip || req.socket?.remoteAddress || 'unknown';
  return String(raw).replace(/^::ffff:/, '');
}

function writeBackupFile(reason = 'auto-hourly') {
  const state = readFullState();
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `fow-backup-${stamp}.json`;
  const filePath = path.join(BACKUP_DIR, filename);
  const payload = {
    app: 'Food on Wheels POS',
    version: 1,
    reason,
    exportedAt: now.toISOString(),
    state,
  };
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');

  // Keep latest 48 backups
  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith('fow-backup-') && f.endsWith('.json'))
    .sort()
    .reverse();
  for (const old of files.slice(48)) {
    try {
      fs.unlinkSync(path.join(BACKUP_DIR, old));
    } catch {
      // ignore
    }
  }
  return { filename, exportedAt: now.toISOString(), sizeBytes: fs.statSync(filePath).size };
}

function readFullState() {
  const ingredients = db.prepare('SELECT id, name, unit, reorder_level AS reorderLevel, cost_per_unit AS costPerUnit, category FROM ingredients').all();
  const batches = db.prepare("SELECT id, ingredient_id AS ingredientId, COALESCE(location_id, 'counter-a') AS locationId, batch_no AS batchNo, expiry_date AS expiryDate, qty_initial AS qtyInitial, qty_remaining AS qtyRemaining, received_at AS receivedAt FROM stock_batches").all();
  const ledger = db.prepare('SELECT id, timestamp, type, ingredient_id AS ingredientId, batch_id AS batchId, batch_no AS batchNo, qty_delta AS qtyDelta, reference, note, actor_role AS actorRole FROM inventory_ledger ORDER BY timestamp DESC').all();
  const menuRows = db.prepare('SELECT * FROM menu_items').all();
  const menuItems = menuRows.map((m) => ({
    id: m.id,
    name: m.name,
    category: m.category,
    price: m.price,
    gstRate: m.gst_rate,
    hsnCode: m.hsn_code,
    status: m.status,
    proposedBy: m.proposed_by || undefined,
    isVeg: Boolean(m.is_veg),
    image: m.image || undefined,
    tag: m.tag || undefined,
    offerText: m.offer_text || undefined,
    discountValue: m.discount_value ? Number(m.discount_value) : undefined,
    discountPrefix: m.discount_prefix === '₹' ? '₹' : m.discount_value ? '%' : undefined,
    recipe: JSON.parse(m.recipe_json),
    availableModifiers: JSON.parse(m.modifiers_json),
    isActive: m.is_active === undefined || m.is_active === null ? true : Boolean(m.is_active),
    lastActiveBy: m.last_active_by || undefined,
    lastActiveAt: m.last_active_at || undefined,
    lastInactiveBy: m.last_inactive_by || undefined,
    lastInactiveAt: m.last_inactive_at || undefined,
  }));

  const billRows = db.prepare('SELECT * FROM bills ORDER BY created_at DESC').all();
  const bills = billRows.map((b) => ({
    id: b.id,
    billNo: b.bill_no,
    counterId: b.counter_id || 'counter-a',
    createdAt: b.created_at,
    cashierRole: b.cashier_role,
    items: JSON.parse(b.items_json),
    subtotal: b.subtotal,
    discountPct: b.discount_pct,
    discountAmount: b.discount_amount,
    cgstAmount: b.cgst_amount,
    sgstAmount: b.sgst_amount,
    grandTotal: b.grand_total,
    payments: JSON.parse(b.payments_json),
    customerName: b.customer_name || undefined,
    customerPhone: b.customer_phone || undefined,
    pointsEarned: b.points_earned ?? 0,
    pointsRedeemed: b.points_redeemed ?? 0,
    status: b.status,
    tokenNo: b.token_no != null ? Number(b.token_no) : undefined,
    isNcv: Boolean(b.is_ncv) || undefined,
    ncvReason: b.ncv_reason || undefined,
    ncvStaffNames: b.ncv_staff_json ? JSON.parse(b.ncv_staff_json) : undefined,
    ncvOriginalTotal: b.ncv_original_total != null ? Number(b.ncv_original_total) : undefined,
    fulfillmentStatus: b.fulfillment_status || undefined,
    servedAt: b.served_at || undefined,
    voidReason: b.void_reason || undefined,
    synced: Boolean(b.synced),
  }));

  const demandRows = db.prepare('SELECT * FROM demands ORDER BY created_at DESC').all();
  const demands = demandRows.map((d) => ({
    id: d.id,
    demandNo: d.demand_no,
    fromLocationId: d.from_location_id || 'counter-a',
    supplySourceId: d.supply_source_id || 'main-store',
    createdAt: d.created_at,
    createdBy: d.created_by,
    status: d.status,
    lines: JSON.parse(d.lines_json),
    managerNote: d.manager_note || undefined,
    rejectReason: d.reject_reason || undefined,
  }));

  const onlineRows = db.prepare('SELECT * FROM online_orders ORDER BY created_at DESC').all();
  const onlineOrders = onlineRows.map((o) => ({
    id: o.id,
    orderNo: o.order_no,
    source: o.source,
    counterId: o.counter_id || 'counter-a',
    createdAt: o.created_at,
    customerName: o.customer_name,
    customerPhone: o.customer_phone,
    customerEmail: o.customer_email || undefined,
    deliveryAddress: o.delivery_address,
    geotagUrl: o.geotag_url || undefined,
    items: JSON.parse(o.items_json),
    totalAmount: o.total_amount,
    paidSignal: o.paid_signal,
    status: o.status,
    billNo: o.bill_no || undefined,
    servedAt: o.served_at || undefined,
    rating: o.rating ?? undefined,
    ratingNote: o.rating_note || undefined,
  }));

  const custRows = db.prepare('SELECT * FROM customers ORDER BY last_visit_at DESC').all();
  const customers = custRows.map((c) => ({
    phone: c.phone,
    name: c.name,
    email: c.email || undefined,
    address: c.address || undefined,
    points: c.points,
    visitCount: c.visit_count,
    totalSpent: c.total_spent,
    lastVisitAt: c.last_visit_at,
    inBroadcastGroup: Boolean(c.in_broadcast_group),
    lastRating: c.last_rating ?? undefined,
    lastRatingNote: c.last_rating_note || undefined,
    lastRatingOrderNo: c.last_rating_order_no || undefined,
    lastRatedAt: c.last_rated_at || undefined,
  }));

  const wastageLogs = db.prepare('SELECT id, timestamp, ingredient_id AS ingredientId, batch_id AS batchId, batch_no AS batchNo, qty, reason, note, actor_role AS actorRole FROM wastage_logs ORDER BY timestamp DESC').all();
  const auditLogs = db.prepare('SELECT id, timestamp, actor_role AS actorRole, action, details FROM audit_logs ORDER BY timestamp DESC').all();

  const kvRows = db.prepare('SELECT key, value_json FROM app_kv').all();
  const kv = {};
  for (const r of kvRows) kv[r.key] = JSON.parse(r.value_json);

  return {
    ingredients,
    batches,
    ledger,
    menuItems,
    bills,
    demands,
    onlineOrders,
    customers,
    wastageLogs,
    auditLogs,
    heldBills: kv.heldBills || [],
    physicalCounts: kv.physicalCounts || {},
    physicalCountChecks: kv.physicalCountChecks || {},
    shift: kv.shift || { isOpen: true, openedAt: new Date().toISOString(), openingCash: 2000 },
    appSettings: kv.appSettings || null,
    locations: kv.locations || null,
    vendors: kv.vendors || null,
    expenses: kv.expenses || null,
    staffUsers: readStaffPublic(),
    interTransfers: kv.interTransfers || [],
    counterProperties: kv.counterProperties || [],
  };
}

function readStaffPublic() {
  return db
    .prepare('SELECT user_id, role, display_name, counter_id, weak_pin, profile_json FROM staff_users ORDER BY user_id')
    .all()
    .map((u) => {
      let profile = {};
      try {
        profile = u.profile_json ? JSON.parse(u.profile_json) : {};
      } catch {
        profile = {};
      }
      return {
        userId: u.user_id,
        role: u.role,
        displayName: u.display_name,
        counterId: u.counter_id || undefined,
        weakPin: Boolean(u.weak_pin),
        phone: profile.phone,
        assignedCounterIds: profile.assignedCounterIds,
        shiftName: profile.shiftName,
        managerId: profile.managerId,
      };
    });
}

/** What an unauthenticated visitor (customer QR portal / login page) may see. */
function readPublicState() {
  const full = readFullState();
  const s = full.appSettings || {};
  return {
    public: true,
    menuItems: full.menuItems,
    locations: full.locations,
    counterProperties: full.counterProperties,
    staffUsers: readStaffPublic().map(({ userId, displayName, role }) => ({
      userId,
      displayName,
      role,
    })),
    appSettings: {
      cartName: s.cartName,
      address: s.address,
      gstin: s.gstin,
      upiId: s.upiId,
      payeeName: s.payeeName,
      fssai: s.fssai,
      customerDisplayBanner: s.customerDisplayBanner || undefined,
      enablePortalOnlineUpi: Boolean(s.enablePortalOnlineUpi),
    },
  };
}

app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    app: 'food-on-wheels',
    db: isCloudConfigured() ? 'sqlite+cloud' : 'sqlite',
    cloudSync: isCloudConfigured(),
    lastCloudSyncAt,
    cache: getCacheStats(),
    path: DB_PATH,
  });
});

const distIndexFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'index.html');
app.get('/api/build-version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const stat = fs.statSync(distIndexFile);
    res.json({ version: String(Math.round(stat.mtimeMs)) });
  } catch {
    res.json({ version: 'dev' });
  }
});

app.get('/api/network-info', (_req, res) => {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push({ name, address: net.address });
      }
    }
  }
  const preferred =
    ips.find((i) => /wi-?fi|wlan|ethernet/i.test(i.name))?.address ||
    ips[0]?.address ||
    '127.0.0.1';
  res.json({ ip: preferred, all: ips });
});

// Full state for signed-in staff; public subset (menu, locations, basic settings) for everyone else.
let stateVersion = Date.now();
const sseClients = new Set();
function bumpStateVersion() {
  stateVersion += 1;
  void cacheDelPrefix('fow:state:');
  void cacheDelPrefix('fow:portal:');
  const payload = `data: ${stateVersion}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`data: ${stateVersion}\n\n`);
  sseClients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 25000);
  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

function sendJsonCompressed(req, res, data) {
  const json = JSON.stringify(data);
  const ae = String(req.headers['accept-encoding'] || '');
  if (json.length > 1024 && /\bgzip\b/i.test(ae)) {
    const gz = zlib.gzipSync(json);
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.send(gz);
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.send(json);
}

app.get('/api/state', async (req, res) => {
  const payload = verifyToken(tokenFromRequest(req));
  const isStaff = Boolean(payload);
  const etag = `"${isStaff ? 's' : 'p'}-${stateVersion}"`;
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', isStaff ? 'private, no-cache' : 'public, no-cache');
  res.setHeader('Vary', 'Authorization, Accept-Encoding');
  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }
  const cacheKey = isStaff ? `fow:state:full:${stateVersion}` : `fow:state:public:${stateVersion}`;
  const cached = await cacheGet(cacheKey);
  if (cached) {
    res.setHeader('X-Cache', 'HIT');
    return sendJsonCompressed(req, res, cached);
  }
  const data = isStaff ? readFullState() : readPublicState();
  await cacheSet(cacheKey, data, 60);
  res.setHeader('X-Cache', 'MISS');
  return sendJsonCompressed(req, res, data);
});

function staffRowToSession(row) {
  const profile = row.profile_json ? JSON.parse(row.profile_json) : {};
  return {
    userId: row.user_id,
    role: row.role,
    displayName: row.display_name,
    counterId: row.counter_id || profile.counterId || undefined,
    weakPin: Boolean(row.weak_pin),
    mustChangePin: Boolean(row.must_change),
  };
}

function audit(action, details, role = 'System') {
  try {
    db.prepare(
      'INSERT INTO audit_logs (id, timestamp, actor_role, action, details) VALUES (?, ?, ?, ?, ?)'
    ).run(`aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, new Date().toISOString(), role, action, details);
  } catch {
    // ignore
  }
}

app.post('/api/login', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const userId = String(req.body?.userId || '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!userId || !password) {
    return res.status(400).json({ ok: false, error: 'User ID and PIN are required.' });
  }
  const lockKey = `${userId}|${getClientIp(req)}`;
  const userLockKey = `user:${userId}`;
  const wait = Math.max(checkLock(lockKey), checkLock(userLockKey));
  if (wait > 0) {
    return res
      .status(429)
      .json({ ok: false, error: `Too many failed attempts. Try again in ${Math.ceil(wait / 60)} minute(s).` });
  }
  const row = db
    .prepare('SELECT * FROM staff_users WHERE LOWER(user_id) = ?')
    .get(userId);
  const ok = row ? verifyPin(password, row.password) : (verifyPin(password, 'scrypt$00$00'), false);
  if (!ok) {
    const fails = recordFailure(lockKey);
    recordFailure(userLockKey);
    if (fails >= 5) audit('Login Locked', `Account "${userId}" locked after repeated failed sign-ins from ${getClientIp(req)}`);
    return res.status(401).json({ ok: false, error: 'Invalid User ID or Password.' });
  }
  recordSuccess(lockKey);
  recordSuccess(userLockKey);
  const session = staffRowToSession(row);
  const jti = crypto.randomBytes(12).toString('hex');
  const token = signToken({ userId: row.user_id, role: row.role, jti });
  await cacheSet(`fow:session:${jti}`, session, SESSION_TTL_SEC);
  res.json({ ok: true, token, ...session });
});

// Validate a stored token (page reload) using Redis session cache first, falling back to SQLite.
app.get('/api/session', requireAuth(), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const jti = req.auth?.jti;
  if (jti) {
    const cachedSession = await cacheGet(`fow:session:${jti}`);
    if (cachedSession) {
      res.setHeader('X-Cache', 'HIT');
      return res.json({ ok: true, ...cachedSession });
    }
  }
  const row = db.prepare('SELECT * FROM staff_users WHERE LOWER(user_id) = LOWER(?)').get(req.auth.userId);
  if (!row) return res.status(401).json({ error: 'Account no longer exists.' });
  const session = staffRowToSession(row);
  if (jti) {
    await cacheSet(`fow:session:${jti}`, session, SESSION_TTL_SEC);
  }
  res.setHeader('X-Cache', 'MISS');
  res.json({ ok: true, ...session });
});

app.post('/api/logout', requireAuth(), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.auth?.jti) {
    await cacheDel(`fow:session:${req.auth.jti}`);
  }
  res.json({ ok: true });
});

// Manager-PIN override check (discounts, voids). Verified against Manager/Admin PIN hashes.
app.post('/api/verify-manager-pin', requireAuth(), (req, res) => {
  const pin = String(req.body?.pin ?? '');
  const lockKey = `mgrpin|${req.auth.userId}`;
  if (checkLock(lockKey) > 0) return res.status(429).json({ ok: false, error: 'Too many attempts. Try later.' });
  const rows = db.prepare("SELECT password FROM staff_users WHERE role IN ('Manager','Admin')").all();
  const ok = pin.length > 0 && rows.some((r) => verifyPin(pin, r.password));
  if (!ok) {
    recordFailure(lockKey);
    return res.json({ ok: false });
  }
  recordSuccess(lockKey);
  res.json({ ok: true });
});

// Change own PIN
app.post('/api/change-pin', requireAuth(), (req, res) => {
  const { currentPin, newPin } = req.body || {};
  const row = db.prepare('SELECT * FROM staff_users WHERE LOWER(user_id) = LOWER(?)').get(req.auth.userId);
  if (!row || !verifyPin(String(currentPin ?? ''), row.password)) {
    return res.status(401).json({ ok: false, error: 'Current PIN is incorrect.' });
  }
  const err = validateNewPin(newPin);
  if (err) return res.status(400).json({ ok: false, error: err });
  if (String(newPin) === String(currentPin)) {
    return res.status(400).json({ ok: false, error: 'New PIN must be different.' });
  }
  db.prepare('UPDATE staff_users SET password = ?, weak_pin = 0, must_change = 0 WHERE user_id = ?').run(
    hashPin(String(newPin)),
    row.user_id
  );
  audit('PIN Changed', `${row.user_id} changed their PIN`, row.role);
  bumpStateVersion();
  scheduleCloudPush();
  res.json({ ok: true });
});

// Staff account management (Admin: everything; Manager: Counter accounts only)
app.put('/api/staff', requireAuth(['Admin', 'Manager']), (req, res) => {
  const incoming = req.body?.users;
  if (!Array.isArray(incoming) || incoming.length === 0) {
    return res.status(400).json({ error: 'At least one user is required.' });
  }
  const isAdmin = req.auth.role === 'Admin';
  const existing = db.prepare('SELECT * FROM staff_users').all();
  const byId = new Map(existing.map((r) => [r.user_id.toLowerCase(), r]));
  const seen = new Set();
  const planned = [];
  for (const u of incoming) {
    const id = String(u?.userId || '').trim().toLowerCase();
    if (!id || !/^[a-z0-9_.-]{2,32}$/.test(id)) return res.status(400).json({ error: `Invalid user ID: "${u?.userId}"` });
    if (seen.has(id)) return res.status(400).json({ error: `Duplicate user ID: ${id}` });
    seen.add(id);
    const role = u.role;
    if (!['Counter', 'Manager', 'Admin'].includes(role)) return res.status(400).json({ error: `Invalid role for ${id}` });
    const prev = byId.get(id);
    if (!isAdmin && (role !== 'Counter' || (prev && prev.role !== 'Counter'))) {
      return res.status(403).json({ error: 'Managers can only manage Counter accounts.' });
    }
    const newPin = u.password ? String(u.password) : '';
    if (newPin) {
      const err = validateNewPin(newPin);
      if (err) return res.status(400).json({ error: `${id}: ${err}` });
    } else if (!prev) {
      return res.status(400).json({ error: `${id}: a PIN is required for new accounts.` });
    }
    planned.push({ id, prev, role, newPin, u });
  }
  // Protected accounts cannot be removed by a Manager, and one Admin must always remain.
  for (const r of existing) {
    if (!seen.has(r.user_id.toLowerCase()) && !isAdmin && r.role !== 'Counter') {
      return res.status(403).json({ error: 'Managers cannot remove Manager/Admin accounts.' });
    }
  }
  if (!planned.some((p) => p.role === 'Admin')) {
    return res.status(400).json({ error: 'At least one Admin account must remain.' });
  }
  db.exec('BEGIN');
  try {
    for (const r of existing) {
      if (!seen.has(r.user_id.toLowerCase())) db.prepare('DELETE FROM staff_users WHERE user_id = ?').run(r.user_id);
    }
    for (const p of planned) {
      const profile = JSON.stringify({
        phone: p.u.phone || undefined,
        assignedCounterIds: Array.isArray(p.u.assignedCounterIds) ? p.u.assignedCounterIds : undefined,
        shiftName: p.u.shiftName || undefined,
        managerId: p.u.managerId || undefined,
      });
      const displayName = String(p.u.displayName || p.id).trim().slice(0, 60);
      const counterId = p.role === 'Counter' ? p.u.counterId || 'counter-a' : null;
      if (p.prev) {
        db.prepare(
          'UPDATE staff_users SET role = ?, display_name = ?, counter_id = ?, profile_json = ? WHERE user_id = ?'
        ).run(p.role, displayName, counterId, profile, p.prev.user_id);
        if (p.newPin) {
          db.prepare('UPDATE staff_users SET password = ?, weak_pin = 0, must_change = 0 WHERE user_id = ?').run(
            hashPin(p.newPin),
            p.prev.user_id
          );
        }
      } else {
        db.prepare(
          'INSERT INTO staff_users (user_id, password, role, display_name, counter_id, profile_json, weak_pin) VALUES (?, ?, ?, ?, ?, ?, 0)'
        ).run(p.id, hashPin(p.newPin), p.role, displayName, counterId, profile);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: String(err) });
  }
  audit('Staff Users Updated', `${req.auth.userId} updated ${planned.length} staff account(s)`, req.auth.role);
  bumpStateVersion();
  scheduleCloudPush();
  res.json({ ok: true, users: readStaffPublic() });
});

// Public, minimal data for the customer QR portal (order tracking + loyalty lookup).
app.get('/api/public/portal', async (req, res) => {
  const orderId = String(req.query.orderId || '').slice(0, 80);
  const phone = String(req.query.phone || '').replace(/\D/g, '').slice(0, 12);
  res.setHeader('Cache-Control', 'public, max-age=5, stale-while-revalidate=15');
  const cacheKey = `fow:portal:${orderId}:${phone}`;
  const cached = await cacheGet(cacheKey);
  if (cached) {
    res.setHeader('X-Cache', 'HIT');
    return res.json(cached);
  }
  const toPublic = (o) => ({
    id: o.id,
    orderNo: o.order_no,
    source: o.source,
    counterId: o.counter_id,
    createdAt: o.created_at,
    customerName: o.customer_name,
    customerPhone: o.customer_phone,
    items: JSON.parse(o.items_json),
    totalAmount: o.total_amount,
    paidSignal: o.paid_signal,
    status: o.status,
    billNo: o.bill_no || undefined,
    servedAt: o.served_at || undefined,
    deliveryAddress: o.delivery_address || '',
  });
  const orders = [];
  if (orderId) {
    const o = db.prepare('SELECT * FROM online_orders WHERE id = ?').get(orderId);
    if (o) orders.push(toPublic(o));
  }
  let customer = null;
  if (phone.length >= 10) {
    const active = db
      .prepare("SELECT * FROM online_orders WHERE customer_phone = ? AND status NOT IN ('Delivered','Rejected') ORDER BY created_at DESC LIMIT 1")
      .get(phone);
    if (active && !orders.some((x) => x.id === active.id)) orders.push(toPublic(active));
    const c = db.prepare('SELECT phone, name, points, visit_count FROM customers WHERE phone = ?').get(phone);
    if (c) customer = { phone: c.phone, name: c.name, points: c.points, visitCount: c.visit_count, totalSpent: 0, lastVisitAt: '', inBroadcastGroup: false };
  }
  const result = { orders, customer };
  await cacheSet(cacheKey, result, 10);
  res.setHeader('X-Cache', 'MISS');
  res.json(result);
});

// Public endpoint to record a customer's 1..5 star order rating
app.post('/api/public/rate', (req, res) => {
  if (hitRateLimit('rate', getClientIp(req), 20, 15 * 60 * 1000)) {
    return res.status(429).json({ error: 'Too many requests.' });
  }
  const { orderId, phone, name, rating, note } = req.body || {};
  const stars = Math.round(Number(rating));
  if (!orderId || !Number.isFinite(stars) || stars < 1 || stars > 5) {
    return res.status(400).json({ error: 'Invalid rating payload' });
  }
  const ord = db.prepare('SELECT order_no, customer_phone, customer_name FROM online_orders WHERE id = ?').get(String(orderId));
  if (!ord) return res.status(404).json({ error: 'Order not found' });
  const givenPhone = String(phone || '').replace(/\D/g, '').slice(0, 12);
  const ordPhone = String(ord.customer_phone || '').replace(/\D/g, '').slice(0, 12);
  const rawPhone =
    givenPhone.length >= 10 && givenPhone !== '9800000000'
      ? givenPhone
      : ordPhone.length >= 10 && ordPhone !== '9800000000'
        ? ordPhone
        : '';
  const guestKey = `guest-${String(ord.order_no || orderId).slice(0, 30)}`;
  const customerKey = rawPhone.length >= 10 ? rawPhone : guestKey;
  const cleanName = String(name || ord.customer_name || 'Guest').slice(0, 80);
  const displayName =
    rawPhone.length >= 10
      ? cleanName
      : `${cleanName.slice(0, 50)} (${ord.order_no || 'Guest'})`;
  const now = new Date().toISOString();
  const cleanNote = note ? String(note).slice(0, 200) : null;
  if (rawPhone.length >= 10) {
    // If customer previously rated as Guest and now added their mobile, merge the guest row
    db.prepare('DELETE FROM customers WHERE phone = ?').run(guestKey);
    if (ordPhone !== rawPhone) {
      db.prepare('UPDATE online_orders SET customer_phone = ?, customer_name = ? WHERE id = ?').run(
        rawPhone,
        cleanName,
        String(orderId)
      );
    }
  }
  const orderNo = String(ord.order_no || '').slice(0, 40) || null;
  db.prepare('UPDATE online_orders SET rating = ?, rating_note = ? WHERE id = ?').run(
    stars,
    cleanNote,
    String(orderId)
  );
  const existing = db.prepare('SELECT phone FROM customers WHERE phone = ?').get(customerKey);
  if (existing) {
    db.prepare('UPDATE customers SET name = COALESCE(NULLIF(?, \'\'), name), last_rating = ?, last_rating_note = ?, last_rating_order_no = ?, last_rated_at = ? WHERE phone = ?').run(
      rawPhone.length >= 10 ? cleanName : '',
      stars,
      cleanNote,
      orderNo,
      now,
      customerKey
    );
  } else {
    db.prepare(
      'INSERT INTO customers (phone, name, points, visit_count, total_spent, last_visit_at, in_broadcast_group, last_rating, last_rating_note, last_rating_order_no, last_rated_at) VALUES (?, ?, 0, 1, 0, ?, 0, ?, ?, ?, ?)'
    ).run(customerKey, displayName, now, stars, cleanNote, orderNo, now);
  }
  bumpStateVersion();
  scheduleCloudPush();
  res.json({ ok: true });
});

// Direct endpoint for Customer Mobile Portal orders (so customer orders don't overwrite POS state)
app.post('/api/online-orders', (req, res) => {
  const isStaff = Boolean(verifyToken(tokenFromRequest(req)));
  if (!isStaff && hitRateLimit('online-orders', getClientIp(req), 25, 15 * 60 * 1000)) {
    return res.status(429).json({ error: 'Too many orders from this connection. Please wait a few minutes.' });
  }
  const o = req.body;
  if (!o || !o.id || !Array.isArray(o.items) || o.items.length === 0) {
    return res.status(400).json({ error: 'Invalid order payload' });
  }
  if (!isStaff) {
    const exists = db.prepare('SELECT 1 FROM online_orders WHERE id = ?').get(String(o.id));
    if (exists) return res.status(409).json({ error: 'Order already exists' });

    // Recompute totalAmount from authoritative menu_items prices + GST so prices cannot be tampered with.
    const menuRows = db.prepare('SELECT id, name, price, gst_rate FROM menu_items').all();
    const menuById = new Map(menuRows.map((m) => [m.id, m]));
    let subtotal = 0;
    let gstTotal = 0;
    const verifiedItems = [];
    for (const line of o.items) {
      const m = menuById.get(line?.menuItemId);
      const qty = Math.max(1, Math.min(50, Math.floor(Number(line?.qty) || 0)));
      if (!m || qty <= 0) return res.status(400).json({ error: 'Invalid menu item in order' });
      const lineTotal = m.price * qty;
      subtotal += lineTotal;
      gstTotal += (lineTotal * m.gst_rate) / 100;
      verifiedItems.push({ menuItemId: m.id, name: m.name, qty, price: m.price });
    }
    const serverTotal = Number((subtotal + gstTotal).toFixed(2));
    const safePaidSignal = String(o.paidSignal || '').startsWith('Online UPI Paid')
      ? String(o.paidSignal).slice(0, 60)
      : 'Pay at Counter (Pending)';

    db.prepare(
      'INSERT INTO online_orders (id, order_no, source, counter_id, created_at, customer_name, customer_phone, customer_email, delivery_address, geotag_url, items_json, total_amount, paid_signal, status, bill_no) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      String(o.id).slice(0, 80),
      String(o.orderNo || '').slice(0, 40),
      'Website',
      String(o.counterId || 'counter-a').slice(0, 40),
      o.createdAt || new Date().toISOString(),
      String(o.customerName || 'Guest').slice(0, 80),
      String(o.customerPhone || '').replace(/\D/g, '').slice(0, 12),
      o.customerEmail ? String(o.customerEmail).slice(0, 120) : null,
      String(o.deliveryAddress || 'Counter Pickup').slice(0, 240),
      o.geotagUrl ? String(o.geotagUrl).slice(0, 300) : null,
      JSON.stringify(verifiedItems),
      serverTotal,
      safePaidSignal,
      'New',
      null
    );
    bumpStateVersion();
  scheduleCloudPush();
    return res.json({ ok: true, totalAmount: serverTotal });
  }

  db.prepare(
    'INSERT OR REPLACE INTO online_orders (id, order_no, source, counter_id, created_at, customer_name, customer_phone, customer_email, delivery_address, geotag_url, items_json, total_amount, paid_signal, status, bill_no) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    o.id, o.orderNo, o.source, o.counterId || 'counter-a', o.createdAt, o.customerName, o.customerPhone,
    o.customerEmail || null, o.deliveryAddress, o.geotagUrl || null,
    JSON.stringify(o.items), o.totalAmount, o.paidSignal, o.status, o.billNo || null
  );
  bumpStateVersion();
  scheduleCloudPush();
  res.json({ ok: true });
});

// Direct endpoint to update online order status / billNo / paidSignal immediately
app.patch('/api/online-orders/:id', requireAuth(), (req, res) => {
  const { id } = req.params;
  const { status, billNo, paidSignal, servedAt } = req.body || {};
  if (!id) return res.status(400).json({ error: 'Missing id' });
  if (status) {
    if (billNo !== undefined) {
      db.prepare('UPDATE online_orders SET status = ?, bill_no = ? WHERE id = ?').run(status, billNo, id);
    } else if (servedAt !== undefined) {
      db.prepare('UPDATE online_orders SET status = ?, served_at = ? WHERE id = ?').run(status, servedAt, id);
    } else {
      db.prepare('UPDATE online_orders SET status = ? WHERE id = ?').run(status, id);
    }
  } else if (billNo !== undefined) {
    db.prepare('UPDATE online_orders SET bill_no = ? WHERE id = ?').run(billNo, id);
  }
  if (paidSignal !== undefined) {
    db.prepare('UPDATE online_orders SET paid_signal = ? WHERE id = ?').run(paidSignal, id);
  }
  if (status === 'Delivered') {
    const ordRow = db.prepare('SELECT bill_no FROM online_orders WHERE id = ?').get(id);
    if (ordRow?.bill_no) {
      db.prepare("UPDATE bills SET fulfillment_status = 'Served', served_at = COALESCE(?, served_at) WHERE bill_no = ?").run(
        servedAt || new Date().toISOString(),
        ordRow.bill_no
      );
    }
  }
  bumpStateVersion();
  scheduleCloudPush();
  res.json({ ok: true });
});

// Direct endpoint for Customer Registration
app.post('/api/customers', (req, res) => {
  const isStaff = Boolean(verifyToken(tokenFromRequest(req)));
  if (!isStaff && hitRateLimit('customers', getClientIp(req), 30, 15 * 60 * 1000)) {
    return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  }
  const c = req.body;
  const phone = String(c?.phone || '').replace(/\D/g, '').slice(0, 12);
  if (!c || phone.length < 10) return res.status(400).json({ error: 'Invalid customer payload' });
  if (!isStaff) {
    const existing = db
      .prepare('SELECT points, visit_count, total_spent, in_broadcast_group FROM customers WHERE phone = ?')
      .get(phone);
    db.prepare(
      'INSERT OR REPLACE INTO customers (phone, name, email, address, points, visit_count, total_spent, last_visit_at, in_broadcast_group) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      phone,
      String(c.name || 'Customer').slice(0, 80),
      c.email ? String(c.email).slice(0, 120) : null,
      c.address ? String(c.address).slice(0, 240) : null,
      existing ? existing.points : 0,
      existing ? existing.visit_count : 0,
      existing ? existing.total_spent : 0,
      new Date().toISOString(),
      existing ? existing.in_broadcast_group : 0
    );
    bumpStateVersion();
  scheduleCloudPush();
    return res.json({ ok: true });
  }
  db.prepare(
    'INSERT OR REPLACE INTO customers (phone, name, email, address, points, visit_count, total_spent, last_visit_at, in_broadcast_group) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    phone, c.name, c.email || null, c.address || null,
    c.points ?? 0, c.visitCount ?? 0, c.totalSpent ?? 0,
    c.lastVisitAt || new Date().toISOString(), c.inBroadcastGroup ? 1 : 0
  );
  bumpStateVersion();
  scheduleCloudPush();
  res.json({ ok: true });
});

// Direct atomic bill upsert so a newly confirmed bill is immediately persisted without waiting for full-state sync
app.post('/api/bills', requireAuth(), (req, res) => {
  const b = req.body;
  if (!b || !b.id || !b.billNo) {
    return res.status(400).json({ error: 'Invalid bill payload' });
  }
  try {
    db.prepare(
      'INSERT OR REPLACE INTO bills (id, bill_no, counter_id, created_at, cashier_role, items_json, subtotal, discount_pct, discount_amount, cgst_amount, sgst_amount, grand_total, payments_json, customer_name, customer_phone, points_earned, points_redeemed, status, token_no, is_ncv, ncv_reason, ncv_staff_json, ncv_original_total, fulfillment_status, served_at, void_reason, synced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      b.id,
      b.billNo,
      b.counterId || 'counter-a',
      b.createdAt || new Date().toISOString(),
      b.cashierRole || req.auth.role || 'Counter',
      JSON.stringify(b.items || []),
      b.subtotal ?? 0,
      b.discountPct ?? 0,
      b.discountAmount ?? 0,
      b.cgstAmount ?? 0,
      b.sgstAmount ?? 0,
      b.grandTotal ?? 0,
      JSON.stringify(b.payments || []),
      b.customerName || null,
      b.customerPhone || null,
      b.pointsEarned ?? 0,
      b.pointsRedeemed ?? 0,
      b.status || 'Paid',
      b.tokenNo ?? null,
      b.isNcv ? 1 : 0,
      b.ncvReason || null,
      Array.isArray(b.ncvStaffNames) && b.ncvStaffNames.length > 0 ? JSON.stringify(b.ncvStaffNames) : null,
      b.ncvOriginalTotal ?? null,
      b.fulfillmentStatus || null,
      b.servedAt || null,
      b.voidReason || null,
      1
    );
    bumpStateVersion();
    scheduleCloudPush();
    res.json({ ok: true, id: b.id });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.delete('/api/bills/:id', requireAuth(['Admin']), (req, res) => {
  const id = String(req.params.id || '').trim();
  if (!id) return res.status(400).json({ error: 'Missing bill id' });
  try {
    const info = db.prepare('DELETE FROM bills WHERE id = ?').run(id);
    bumpStateVersion();
    scheduleCloudPush();
    res.json({ ok: true, id, deleted: info.changes > 0 });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

function writeStateToSqlite(s, { replaceBills = true } = {}) {
  s = sanitizeIncomingState(s);
  db.exec('BEGIN');
  try {
    const delTables = replaceBills
      ? 'DELETE FROM ingredients; DELETE FROM stock_batches; DELETE FROM inventory_ledger; DELETE FROM menu_items; DELETE FROM bills; DELETE FROM demands; DELETE FROM online_orders; DELETE FROM customers; DELETE FROM wastage_logs; DELETE FROM audit_logs;'
      : 'DELETE FROM ingredients; DELETE FROM stock_batches; DELETE FROM inventory_ledger; DELETE FROM menu_items; DELETE FROM demands; DELETE FROM online_orders; DELETE FROM customers; DELETE FROM wastage_logs; DELETE FROM audit_logs;';
    db.exec(delTables);

    const insIng = db.prepare('INSERT INTO ingredients (id, name, unit, reorder_level, cost_per_unit, category) VALUES (?, ?, ?, ?, ?, ?)');
    for (const i of s.ingredients) insIng.run(i.id, i.name, i.unit, i.reorderLevel, i.costPerUnit, i.category);

    const insBatch = db.prepare('INSERT INTO stock_batches (id, ingredient_id, location_id, batch_no, expiry_date, qty_initial, qty_remaining, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const b of s.batches || []) insBatch.run(b.id, b.ingredientId, b.locationId || 'counter-a', b.batchNo, b.expiryDate, b.qtyInitial, b.qtyRemaining, b.receivedAt);

    const insLed = db.prepare('INSERT INTO inventory_ledger (id, timestamp, type, ingredient_id, batch_id, batch_no, qty_delta, reference, note, actor_role) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const l of s.ledger || []) insLed.run(l.id, l.timestamp, l.type, l.ingredientId, l.batchId || null, l.batchNo || null, l.qtyDelta, l.reference, l.note || null, l.actorRole);

    const insMenu = db.prepare('INSERT INTO menu_items (id, name, category, price, gst_rate, hsn_code, status, proposed_by, is_veg, image, tag, offer_text, discount_value, discount_prefix, recipe_json, modifiers_json, is_active, last_active_by, last_active_at, last_inactive_by, last_inactive_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const m of s.menuItems || []) insMenu.run(m.id, m.name, m.category, m.price, m.gstRate, m.hsnCode, m.status, m.proposedBy || null, m.isVeg ? 1 : 0, m.image || null, m.tag || null, m.offerText || null, m.discountValue || 0, m.discountPrefix || '%', JSON.stringify(m.recipe || []), JSON.stringify(m.availableModifiers || []), m.isActive === false ? 0 : 1, m.lastActiveBy || null, m.lastActiveAt || null, m.lastInactiveBy || null, m.lastInactiveAt || null);

    const insBill = db.prepare('INSERT OR REPLACE INTO bills (id, bill_no, counter_id, created_at, cashier_role, items_json, subtotal, discount_pct, discount_amount, cgst_amount, sgst_amount, grand_total, payments_json, customer_name, customer_phone, points_earned, points_redeemed, status, token_no, is_ncv, ncv_reason, ncv_staff_json, ncv_original_total, fulfillment_status, served_at, void_reason, synced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const b of s.bills || []) insBill.run(b.id, b.billNo, b.counterId || 'counter-a', b.createdAt, b.cashierRole, JSON.stringify(b.items), b.subtotal, b.discountPct, b.discountAmount, b.cgstAmount, b.sgstAmount, b.grandTotal, JSON.stringify(b.payments), b.customerName || null, b.customerPhone || null, b.pointsEarned ?? 0, b.pointsRedeemed ?? 0, b.status, b.tokenNo ?? null, b.isNcv ? 1 : 0, b.ncvReason || null, Array.isArray(b.ncvStaffNames) && b.ncvStaffNames.length > 0 ? JSON.stringify(b.ncvStaffNames) : null, b.ncvOriginalTotal ?? null, b.fulfillmentStatus || null, b.servedAt || null, b.voidReason || null, b.synced ? 1 : 0);

    const insDem = db.prepare('INSERT INTO demands (id, demand_no, from_location_id, supply_source_id, created_at, created_by, status, lines_json, manager_note, reject_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const d of s.demands || []) insDem.run(d.id, d.demandNo, d.fromLocationId || 'counter-a', d.supplySourceId || 'main-store', d.createdAt, d.createdBy, d.status, JSON.stringify(d.lines), d.managerNote || null, d.rejectReason || null);

    const insOnl = db.prepare('INSERT INTO online_orders (id, order_no, source, counter_id, created_at, customer_name, customer_phone, customer_email, delivery_address, geotag_url, items_json, total_amount, paid_signal, status, bill_no, served_at, rating, rating_note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const o of s.onlineOrders || []) insOnl.run(o.id, o.orderNo, o.source, o.counterId || 'counter-a', o.createdAt, o.customerName, o.customerPhone, o.customerEmail || null, o.deliveryAddress, o.geotagUrl || null, JSON.stringify(o.items), o.totalAmount, o.paidSignal, o.status, o.billNo || null, o.servedAt || null, o.rating ?? null, o.ratingNote || null);

    const insCust = db.prepare('INSERT INTO customers (phone, name, email, address, points, visit_count, total_spent, last_visit_at, in_broadcast_group, last_rating, last_rating_note, last_rating_order_no, last_rated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const c of s.customers || []) insCust.run(c.phone, c.name, c.email || null, c.address || null, c.points ?? 0, c.visitCount ?? 0, c.totalSpent ?? 0, c.lastVisitAt, c.inBroadcastGroup ? 1 : 0, c.lastRating ?? null, c.lastRatingNote || null, c.lastRatingOrderNo || null, c.lastRatedAt || null);

    const insWst = db.prepare('INSERT INTO wastage_logs (id, timestamp, ingredient_id, batch_id, batch_no, qty, reason, note, actor_role) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const w of s.wastageLogs || []) insWst.run(w.id, w.timestamp, w.ingredientId, w.batchId || null, w.batchNo || null, w.qty, w.reason, w.note || null, w.actorRole);

    const insAud = db.prepare('INSERT INTO audit_logs (id, timestamp, actor_role, action, details) VALUES (?, ?, ?, ?, ?)');
    for (const a of s.auditLogs || []) insAud.run(a.id, a.timestamp, a.actorRole, a.action, a.details);

    const insKv = db.prepare('INSERT OR REPLACE INTO app_kv (key, value_json) VALUES (?, ?)');
    insKv.run('heldBills', JSON.stringify(s.heldBills || []));
    insKv.run('physicalCounts', JSON.stringify(s.physicalCounts || {}));
    if (s.physicalCountChecks) insKv.run('physicalCountChecks', JSON.stringify(s.physicalCountChecks));
    insKv.run('shift', JSON.stringify(s.shift || {}));
    if (s.appSettings) insKv.run('appSettings', JSON.stringify(s.appSettings));
    if (s.locations) insKv.run('locations', JSON.stringify(s.locations));
    if (s.vendors) insKv.run('vendors', JSON.stringify(s.vendors));
    if (s.expenses) insKv.run('expenses', JSON.stringify(s.expenses));
    if (s.interTransfers) insKv.run('interTransfers', JSON.stringify(s.interTransfers));
    if (s.counterProperties) insKv.run('counterProperties', JSON.stringify(s.counterProperties));

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

let lastCloudSyncAt = '';
let cloudSyncInFlight = false;
let cloudPushTimer = null;
let cloudLocalDirty = false;

/** Full payload for server-to-server TiDB sync (includes hashed staff_users & session_secret, never exposed to /api/state). */
function readCloudPayload() {
  return {
    ...readFullState(),
    _staffAuth: db.prepare('SELECT user_id, password, role, display_name, counter_id, weak_pin, must_change, profile_json FROM staff_users').all(),
    _sessionSecret: getAuthMeta('session_secret') || undefined,
  };
}

function applyCloudAuth(remoteState) {
  if (Array.isArray(remoteState?._staffAuth) && remoteState._staffAuth.length > 0) {
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM staff_users').run();
      const ins = db.prepare(
        'INSERT INTO staff_users (user_id, password, role, display_name, counter_id, weak_pin, must_change, profile_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      );
      for (const u of remoteState._staffAuth) {
        if (!u?.user_id || !u?.password || !u?.role) continue;
        ins.run(
          u.user_id,
          u.password,
          u.role,
          u.display_name || u.user_id,
          u.counter_id || null,
          u.weak_pin ? 1 : 0,
          u.must_change ? 1 : 0,
          u.profile_json || null
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  if (remoteState?._sessionSecret && !process.env.SESSION_SECRET) {
    setAuthMeta('session_secret', remoteState._sessionSecret);
    setRuntimeAuthSecret(remoteState._sessionSecret);
  }
}

let cloudSyncLastErrMsg = '';
let cloudSyncLastErrAt = 0;
let cloudSyncBackoffUntil = 0;

function logCloudSyncError(kind, err) {
  const msg = String(err?.message || err || 'unknown error');
  const now = Date.now();
  // Suppress repeated identical errors for 5 minutes so offline terminals stay clean
  if (msg !== cloudSyncLastErrMsg || now - cloudSyncLastErrAt > 5 * 60 * 1000) {
    console.error(`[CloudSync] ${kind} failed (offline/retrying quietly): ${msg}`);
    cloudSyncLastErrMsg = msg;
    cloudSyncLastErrAt = now;
  }
  cloudSyncBackoffUntil = now + 30_000;
}

function clearCloudSyncError() {
  if (cloudSyncLastErrMsg) {
    console.log('[CloudSync] reconnected to TiDB Cloud');
    cloudSyncLastErrMsg = '';
    cloudSyncLastErrAt = 0;
    cloudSyncBackoffUntil = 0;
  }
}

function scheduleCloudPush() {
  if (!isCloudConfigured()) return;
  cloudLocalDirty = true;
  if (cloudPushTimer) clearTimeout(cloudPushTimer);
  cloudPushTimer = setTimeout(async () => {
    cloudPushTimer = null;
    if (cloudSyncInFlight) {
      scheduleCloudPush();
      return;
    }
    cloudSyncInFlight = true;
    try {
      const ts = new Date().toISOString();
      await pushCloudState(readCloudPayload(), ts);
      lastCloudSyncAt = ts;
      cloudLocalDirty = false;
      clearCloudSyncError();
    } catch (err) {
      logCloudSyncError('push', err);
    } finally {
      cloudSyncInFlight = false;
    }
  }, 250);
}

async function pullFromCloudOnce() {
  if (!isCloudConfigured() || cloudSyncInFlight) return;
  if (Date.now() < cloudSyncBackoffUntil) return;
  cloudSyncInFlight = true;
  try {
    if (cloudLocalDirty) {
      const ts = new Date().toISOString();
      await pushCloudState(readCloudPayload(), ts);
      lastCloudSyncAt = ts;
      cloudLocalDirty = false;
      clearCloudSyncError();
      return;
    }
    const remote = await pullCloudState();
    clearCloudSyncError();
    // Re-check dirty flag after network await so a bill saved mid-pull is never overwritten by stale cloud state
    if (cloudLocalDirty) {
      return;
    }
    if (!remote) {
      const ts = new Date().toISOString();
      await pushCloudState(readCloudPayload(), ts);
      lastCloudSyncAt = ts;
      return;
    }
    if (remote.updatedAt && remote.updatedAt > lastCloudSyncAt && remote.state?.ingredients) {
      writeStateToSqlite(remote.state);
      applyCloudAuth(remote.state);
      bumpStateVersion();
      lastCloudSyncAt = remote.updatedAt;
    }
  } catch (err) {
    logCloudSyncError('pull', err);
  } finally {
    cloudSyncInFlight = false;
  }
}

/** Non-privileged staff profile fields from client sync (never role / PIN / account creation). */
function mergeStaffProfiles(users, byRole) {
  const rows = db.prepare('SELECT user_id, role, counter_id, profile_json FROM staff_users').all();
  const byId = new Map(rows.map((r) => [r.user_id.toLowerCase(), r]));
  for (const u of users) {
    const row = byId.get(String(u?.userId || '').trim().toLowerCase());
    if (!row) continue;
    if (byRole === 'Manager' && row.role === 'Admin') continue;
    const profile = JSON.stringify({
      phone: u.phone || undefined,
      assignedCounterIds: Array.isArray(u.assignedCounterIds) ? u.assignedCounterIds : undefined,
      shiftName: u.shiftName || undefined,
      managerId: u.managerId || undefined,
    });
    const counterId = row.role === 'Counter' ? u.counterId || row.counter_id || 'counter-a' : null;
    db.prepare('UPDATE staff_users SET counter_id = ?, profile_json = ? WHERE user_id = ?').run(counterId, profile, row.user_id);
  }
}

// Full transactional state sync from POS
app.post('/api/sync-state', requireAuth(), (req, res) => {
  const s = req.body;
  if (!s || !Array.isArray(s.ingredients)) {
    return res.status(400).json({ error: 'Invalid state payload' });
  }

  try {
    const profileUsers = Array.isArray(s.staffUsers) ? s.staffUsers : null;
    if (req.auth.role !== 'Admin' && s.appSettings && typeof s.appSettings === 'object') {
      const curRow = db.prepare("SELECT value_json FROM app_kv WHERE key = 'appSettings'").get();
      if (curRow) {
        try {
          const cur = JSON.parse(curRow.value_json);
          const locked = ['upiId', 'payeeName', 'cartName', 'address', 'gstin', 'fssai'];
          const changed = locked.filter(
            (k) => String(s.appSettings[k] ?? '').trim() !== String(cur[k] ?? '').trim()
          );
          if (changed.length > 0) {
            for (const k of locked) s.appSettings[k] = cur[k];
            audit(
              'Unauthorised Settings Attempt',
              `${req.auth.userId} (${req.auth.role}) attempted to modify protected ${changed.join(', ')} — blocked`,
              req.auth.role
            );
          }
        } catch {
          // ignore
        }
      }
    }
    writeStateToSqlite(s, { replaceBills: false });
    if (profileUsers && (req.auth.role === 'Admin' || req.auth.role === 'Manager')) mergeStaffProfiles(profileUsers, req.auth.role);
    bumpStateVersion();
  scheduleCloudPush();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.post('/api/reset', requireAuth(['Admin']), (_req, res) => {
  seedIfEmpty(true);
  bumpStateVersion();
  scheduleCloudPush();
  res.json({ ok: true, state: readFullState() });
});

// Admin-only: Clear all past trial billing/orders while preserving stock, recipes, menu & settings
app.post('/api/clear-past-billing', requireAuth(['Admin']), (_req, res) => {
  try {
    const backup = writeBackupFile('pre-clear-billing');
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM bills').run();
      db.prepare('DELETE FROM online_orders').run();
      db.prepare(
        "INSERT OR REPLACE INTO app_kv (key, value_json) VALUES ('heldBills', '[]')"
      ).run();
      db.prepare(
        "INSERT OR REPLACE INTO app_kv (key, value_json) VALUES ('expenses', '[]')"
      ).run();
      const shiftRow = db.prepare("SELECT value_json FROM app_kv WHERE key = 'shift'").get();
      if (shiftRow) {
        try {
          const shiftObj = JSON.parse(shiftRow.value_json);
          shiftObj.deposits = [];
          db.prepare("INSERT OR REPLACE INTO app_kv (key, value_json) VALUES ('shift', ?)").run(
            JSON.stringify(shiftObj)
          );
        } catch {
          // ignore
        }
      }
      db.prepare(
        'INSERT INTO audit_logs (id, timestamp, actor_role, action, details) VALUES (?, ?, ?, ?, ?)'
      ).run(
        `aud-clr-${Date.now()}`,
        new Date().toISOString(),
        'Admin',
        'Past Billing Cleared',
        'Cleared all past bills, online orders, and held bills to start fresh billing (stock, recipes & menu preserved).'
      );
      db.exec('COMMIT');
    } catch (txErr) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw txErr;
    }
    bumpStateVersion();
  scheduleCloudPush();
    res.json({ ok: true, backup });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

// 08:00 AM Owner Daily Summary Dispatch Endpoint
app.post('/api/send-owner-report', requireAuth(), (req, res) => {
  const { ownerEmail, summaryText } = req.body || {};
  const ts = new Date().toISOString();
  db.prepare(
    'INSERT INTO audit_logs (id, timestamp, actor_role, action, details) VALUES (?, ?, ?, ?, ?)'
  ).run(
    `aud-rep-${Date.now()}`,
    ts,
    'Admin',
    'Daily Summary Sent',
    `08:00 AM Summary queued for ${ownerEmail || 'owner@foodonwheels.in'}: ${String(summaryText || '').slice(0, 120)}`
  );
  res.json({ ok: true, sentAt: ts, recipient: ownerEmail });
});

// User Login & IP Activity Logs
app.get('/api/login-logs', requireAuth(['Admin']), (_req, res) => {
  const rows = db
    .prepare(
      'SELECT id, user_id AS userId, display_name AS displayName, role, counter_id AS counterId, ip_address AS ipAddress, user_agent AS userAgent, login_at AS loginAt, logout_at AS logoutAt, switched_from AS switchedFrom, status FROM user_login_logs ORDER BY login_at DESC LIMIT 500'
    )
    .all();
  res.json({ logs: rows });
});

app.post('/api/login-logs/login', requireAuth(), (req, res) => {
  const { id, userId, displayName, role, counterId, switchedFrom, deviceId } = req.body || {};
  if (!userId || !role) return res.status(400).json({ error: 'Missing userId or role' });
  const now = new Date().toISOString();
  const logId = id || `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const ip = getClientIp(req);
  const rawUa = String(req.headers['user-agent'] || '').slice(0, 200);
  const ua = deviceId ? `[${String(deviceId).slice(0, 16)}] ${rawUa}` : rawUa;

  // Close any stale active sessions for this exact userId+ip if not logged out cleanly
  db.prepare(
    "UPDATE user_login_logs SET logout_at = ?, status = 'Signed Out' WHERE status = 'Active' AND user_id = ? AND ip_address = ?"
  ).run(now, String(userId), ip);

  db.prepare(
    'INSERT INTO user_login_logs (id, user_id, display_name, role, counter_id, ip_address, user_agent, login_at, logout_at, switched_from, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)'
  ).run(
    logId,
    String(userId),
    String(displayName || userId),
    String(role),
    counterId ? String(counterId) : null,
    ip,
    ua,
    now,
    switchedFrom ? String(switchedFrom) : null,
    'Active'
  );

  res.json({ ok: true, id: logId, ipAddress: ip, loginAt: now });
});

app.post('/api/login-logs/logout', requireAuth(), (req, res) => {
  const { id } = req.body || {};
  const now = new Date().toISOString();
  if (id) {
    db.prepare(
      "UPDATE user_login_logs SET logout_at = ?, status = 'Signed Out' WHERE id = ?"
    ).run(now, String(id));
  }
  res.json({ ok: true, logoutAt: now });
});

// Client & Runtime Error Logs (stored next to pos.db)
const ERROR_LOG_PATH = path.join(path.dirname(DB_PATH), 'error.log');

app.post('/api/client-errors', (req, res) => {
  try {
    const body = req.body || {};
    const entry = {
      id: String(body.id || `err-${Date.now()}`).slice(0, 64),
      timestamp: String(body.timestamp || new Date().toISOString()).slice(0, 40),
      source: String(body.source || 'window').slice(0, 20),
      message: String(body.message || 'Unknown error').slice(0, 500),
      stack: body.stack ? String(body.stack).slice(0, 2000) : undefined,
      componentStack: body.componentStack ? String(body.componentStack).slice(0, 1500) : undefined,
      url: body.url ? String(body.url).slice(0, 300) : undefined,
      userAgent: body.userAgent ? String(body.userAgent).slice(0, 200) : undefined,
      ipAddress: getClientIp(req),
    };
    fs.appendFileSync(ERROR_LOG_PATH, `${JSON.stringify(entry)}\n`, 'utf8');
    console.error('[CLIENT ERROR]', entry.source, entry.message);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to record error log' });
  }
});

app.get('/api/client-errors', requireAuth(['Admin']), (_req, res) => {
  try {
    if (!fs.existsSync(ERROR_LOG_PATH)) {
      return res.json({ logs: [] });
    }
    const lines = fs
      .readFileSync(ERROR_LOG_PATH, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const logs = [];
    for (let i = lines.length - 1; i >= 0 && logs.length < 200; i--) {
      try {
        logs.push(JSON.parse(lines[i]));
      } catch {
        // skip malformed line
      }
    }
    res.json({ logs });
  } catch {
    res.json({ logs: [] });
  }
});

app.delete('/api/client-errors', requireAuth(['Admin']), (_req, res) => {
  try {
    if (fs.existsSync(ERROR_LOG_PATH)) {
      fs.writeFileSync(ERROR_LOG_PATH, '', 'utf8');
    }
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to clear error logs' });
  }
});

// Data Backup Export / Import & Hourly Auto-Backups
app.get('/api/backups', requireAuth(['Admin']), (_req, res) => {
  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith('fow-backup-') && f.endsWith('.json'))
    .sort()
    .reverse()
    .map((f) => {
      const stat = fs.statSync(path.join(BACKUP_DIR, f));
      return {
        filename: f,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    });
  res.json({ backups: files, intervalMinutes: 60 });
});

app.post('/api/backups/now', requireAuth(['Admin']), (_req, res) => {
  try {
    const info = writeBackupFile('manual-server');
    res.json({ ok: true, backup: info });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.get('/api/backups/:filename', requireAuth(['Admin']), (req, res) => {
  const safeName = path.basename(req.params.filename || '');
  const fullPath = path.join(BACKUP_DIR, safeName);
  if (!safeName.endsWith('.json') || !fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Backup not found' });
  }
  res.download(fullPath, safeName);
});

app.post('/api/backups/restore', requireAuth(['Admin']), (req, res) => {
  try {
    let incomingState = req.body?.state;
    if (!incomingState && req.body?.filename) {
      const safeName = path.basename(String(req.body.filename));
      const fullPath = path.join(BACKUP_DIR, safeName);
      if (!fs.existsSync(fullPath)) {
        return res.status(404).json({ error: 'Backup file not found' });
      }
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      incomingState = parsed?.state || parsed;
    }
    if (!incomingState || !Array.isArray(incomingState.ingredients) || !Array.isArray(incomingState.menuItems)) {
      return res.status(400).json({ error: 'Invalid backup state format' });
    }
    writeStateToSqlite(incomingState);
    bumpStateVersion();
  scheduleCloudPush();
    res.json({ ok: true, state: readFullState() });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

// Serve built Vite frontend in production (Render / single-server mode)
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(
    express.static(distDir, {
      etag: true,
      lastModified: true,
      setHeaders: (res, filePath) => {
        const normalized = filePath.replace(/\\/g, '/');
        if (normalized.endsWith('/index.html')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        } else if (normalized.includes('/assets/')) {
          // Vite content-hashed JS/CSS bundles are safe for long-term immutable browser caching
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (/\.(png|jpe?g|webp|gif|svg|ico|woff2?)$/i.test(normalized)) {
          res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      },
    })
  );
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 4177;
const HOST = '0.0.0.0';
app.listen(PORT, HOST, () => {
  console.log('');
  console.log(`  Food on Wheels POS running (DB: ${DB_PATH})`);
  console.log(`  -> Local:   http://localhost:${PORT}/`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`  -> Network: http://${net.address}:${PORT}/`);
      }
    }
  }
  console.log('');
  // Take an initial backup if none exists in the last hour, then auto-backup every 1 hour
  try {
    const existing = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.startsWith('fow-backup-') && f.endsWith('.json'))
      .sort()
      .reverse();
    const latestAgeMs = existing[0]
      ? Date.now() - fs.statSync(path.join(BACKUP_DIR, existing[0])).mtimeMs
      : Infinity;
    if (latestAgeMs >= 60 * 60 * 1000) {
      writeBackupFile('auto-hourly');
    }
  } catch {
    // ignore
  }
  setInterval(() => {
    try {
      writeBackupFile('auto-hourly');
    } catch (err) {
      console.error('[AutoBackup] failed:', err?.message || err);
    }
  }, 60 * 60 * 1000);
  if (isCloudConfigured()) {
    console.log('[CloudSync] TiDB Cloud / MySQL DATABASE_URL detected — 24x7 sync active');
    pullFromCloudOnce();
    setInterval(pullFromCloudOnce, 10000);
  }
});
