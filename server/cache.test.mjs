import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cacheGet,
  cacheSet,
  cacheDel,
  cacheDelPrefix,
  getCacheStats,
  closeCache,
} from './cache.mjs';

test.after(async () => {
  await closeCache();
});

test('cacheSet / cacheGet / cacheDel / cacheDelPrefix work with in-memory fallback', async () => {
  await cacheSet('fow:session:abc', { userId: 'admin', role: 'Admin' }, 60);
  const hit = await cacheGet('fow:session:abc');
  assert.deepEqual(hit, { userId: 'admin', role: 'Admin' });

  await cacheSet('fow:state:full:1', { ok: true }, 60);
  await cacheSet('fow:state:public:1', { public: true }, 60);
  await cacheDelPrefix('fow:state:');

  assert.equal(await cacheGet('fow:state:full:1'), null);
  assert.equal(await cacheGet('fow:state:public:1'), null);
  assert.deepEqual(await cacheGet('fow:session:abc'), { userId: 'admin', role: 'Admin' });

  await cacheDel('fow:session:abc');
  assert.equal(await cacheGet('fow:session:abc'), null);

  const stats = getCacheStats();
  assert.equal(stats.backend, 'memory');
});
