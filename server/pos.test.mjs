import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDb = path.join(os.tmpdir(), `fow-pos-test-${Date.now()}.db`);
process.env.DB_PATH = tmpDb;

const { db, initSchema } = await import('./db.mjs');

test.after(() => {
  try {
    db.close();
  } catch {
    // ignore
  }
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(`${tmpDb}${suffix}`);
    } catch {
      // ignore
    }
  }
});

test('SQLite schema supports NCV bills with staff names and KOT token numbers', () => {
  initSchema();

  db.prepare(
    `INSERT INTO bills (
      id, bill_no, counter_id, created_at, cashier_role, items_json,
      subtotal, discount_pct, discount_amount, cgst_amount, sgst_amount,
      grand_total, payments_json, status, token_no, is_ncv, ncv_reason,
      ncv_staff_json, ncv_original_total, synced
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'bill-ncv-test',
    'INV-5001',
    'counter-a',
    '2026-12-25T15:30:00.000Z',
    'Counter',
    JSON.stringify([{ menuItemId: 'm1', name: 'Burger', qty: 2, unitPrice: 75, lineTotal: 150 }]),
    150,
    0,
    0,
    0,
    0,
    0,
    JSON.stringify([{ mode: 'NCV', amount: 0, reference: 'Staff Meal' }]),
    'Paid',
    12,
    1,
    'Staff Meal',
    JSON.stringify(['Piyush', 'Rahul']),
    150,
    1
  );

  const row = db
    .prepare(
      'SELECT id, bill_no, grand_total, token_no, is_ncv, ncv_reason, ncv_staff_json, ncv_original_total FROM bills WHERE id = ?'
    )
    .get('bill-ncv-test');

  assert.equal(row.bill_no, 'INV-5001');
  assert.equal(row.grand_total, 0);
  assert.equal(row.token_no, 12);
  assert.equal(row.is_ncv, 1);
  assert.equal(row.ncv_reason, 'Staff Meal');
  assert.deepEqual(JSON.parse(row.ncv_staff_json), ['Piyush', 'Rahul']);
  assert.equal(row.ncv_original_total, 150);

  const del = db.prepare('DELETE FROM bills WHERE id = ?').run('bill-ncv-test');
  assert.equal(del.changes, 1);
  const missing = db.prepare('SELECT id FROM bills WHERE id = ?').get('bill-ncv-test');
  assert.equal(missing, undefined);
});
