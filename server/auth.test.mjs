import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPin, verifyPin, isHashed, validateNewPin, initAuthSecret, signToken, verifyToken,
  checkLock, recordFailure, recordSuccess, _resetAttemptsForTests,
} from './auth.mjs';

initAuthSecret(() => 'test-secret', () => {});

test('hash/verify PIN', () => {
  const h = hashPin('123456');
  assert.ok(isHashed(h));
  assert.notEqual(h, '123456');
  assert.equal(verifyPin('123456', h), true);
  assert.equal(verifyPin('654321', h), false);
  assert.equal(verifyPin('123456', '123456'), false); // plaintext never accepted
  assert.notEqual(hashPin('123456'), h); // random salt
});

test('new PIN policy', () => {
  assert.ok(validateNewPin('123'));
  assert.ok(validateNewPin('12ab56'));
  assert.equal(validateNewPin('123456'), null);
});

test('token sign/verify, tamper and expiry', () => {
  const tok = signToken({ userId: 'admin', role: 'Admin' });
  assert.equal(verifyToken(tok).role, 'Admin');
  const [body, sig] = tok.split('.');
  const forged = Buffer.from(JSON.stringify({ userId: 'admin', role: 'Admin', exp: Date.now() + 1e9 })).toString('base64url');
  assert.equal(verifyToken(`${forged}.${sig}`), null);
  assert.equal(verifyToken(`${body}.AAAA`), null);
  assert.equal(verifyToken('garbage'), null);
  assert.equal(verifyToken(signToken({ role: 'Admin' }, -1000)), null);
});

test('lockout after 5 failures, cleared on success', () => {
  _resetAttemptsForTests();
  const now = Date.now();
  for (let i = 0; i < 4; i++) recordFailure('k', now);
  assert.equal(checkLock('k', now), 0);
  recordFailure('k', now);
  assert.ok(checkLock('k', now) > 0);
  assert.equal(checkLock('k', now + 16 * 60 * 1000), 0);
  recordSuccess('k');
  assert.equal(checkLock('k', now), 0);
});
