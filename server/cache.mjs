import { createClient } from 'redis';

const memoryStore = new Map(); // key -> { value: string, expiresAt: number }

let redisClient = null;
let redisConnected = false;
let initPromise = null;

function pruneMemoryKey(key) {
  const entry = memoryStore.get(key);
  if (!entry) return null;
  if (entry.expiresAt > 0 && entry.expiresAt <= Date.now()) {
    memoryStore.delete(key);
    return null;
  }
  return entry.value;
}

function normalizeRedisUrl(rawUrl) {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/^redis-cli\s+(?:-u\s+)?/i, '').trim();
}

/**
 * Initializes Redis client when REDIS_URL is configured.
 * Falls back cleanly to an in-memory TTL store if Redis is not configured or unreachable.
 */
export async function initCache() {
  if (initPromise) return initPromise;
  const url = normalizeRedisUrl(process.env.REDIS_URL);
  if (!url) {
    console.log('[Cache] REDIS_URL not set — using in-memory TTL cache fallback');
    return false;
  }

  initPromise = (async () => {
    try {
      const client = createClient({
        url,
        socket: {
          connectTimeout: 4000,
          reconnectStrategy: (retries) => {
            if (retries > 5) return new Error('Redis reconnect limit reached');
            return Math.min(retries * 250, 2000);
          },
        },
      });
      client.on('error', (err) => {
        if (redisConnected) {
          console.warn('[Cache] Redis connection error, falling back to memory:', err?.message || err);
        }
        redisConnected = false;
      });
      client.on('ready', () => {
        redisConnected = true;
      });
      client.on('end', () => {
        redisConnected = false;
      });

      await client.connect();
      redisClient = client;
      redisConnected = true;
      console.log('[Cache] Redis connected for session & data caching');
      return true;
    } catch (err) {
      console.warn('[Cache] Redis unavailable, using in-memory fallback:', err?.message || err);
      redisClient = null;
      redisConnected = false;
      return false;
    }
  })();

  return initPromise;
}

export function getCacheStats() {
  return {
    backend: redisConnected && redisClient ? 'redis' : 'memory',
    redisConfigured: Boolean(process.env.REDIS_URL?.trim()),
    connected: redisConnected,
    memoryKeys: memoryStore.size,
  };
}

export async function cacheGet(key) {
  if (redisConnected && redisClient) {
    try {
      const raw = await redisClient.get(key);
      if (raw !== null) return JSON.parse(raw);
    } catch {
      // fall through to memory
    }
  }
  const memRaw = pruneMemoryKey(key);
  if (memRaw === null) return null;
  try {
    return JSON.parse(memRaw);
  } catch {
    return null;
  }
}

export async function cacheSet(key, value, ttlSeconds = 60) {
  const serialized = JSON.stringify(value);
  const expiresAt = ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : 0;
  memoryStore.set(key, { value: serialized, expiresAt });

  if (redisConnected && redisClient) {
    try {
      if (ttlSeconds > 0) {
        await redisClient.set(key, serialized, { EX: Math.max(1, Math.round(ttlSeconds)) });
      } else {
        await redisClient.set(key, serialized);
      }
    } catch {
      // memory fallback already updated
    }
  }
}

export async function cacheDel(key) {
  memoryStore.delete(key);
  if (redisConnected && redisClient) {
    try {
      await redisClient.del(key);
    } catch {
      // ignore
    }
  }
}

export async function cacheDelPrefix(prefix) {
  for (const k of memoryStore.keys()) {
    if (k.startsWith(prefix)) memoryStore.delete(k);
  }
  if (redisConnected && redisClient) {
    try {
      const keys = [];
      for await (const k of redisClient.scanIterator({ MATCH: `${prefix}*`, COUNT: 100 })) {
        keys.push(k);
      }
      if (keys.length > 0) {
        await redisClient.del(keys);
      }
    } catch {
      // ignore
    }
  }
}

export async function closeCache() {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      // ignore
    }
    redisClient = null;
    redisConnected = false;
  }
  initPromise = null;
  memoryStore.clear();
}
