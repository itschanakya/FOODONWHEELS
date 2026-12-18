import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { db, DB_PATH, initSchema, seedIfEmpty } from './db.mjs';
import { isCloudConfigured, pullCloudState, pushCloudState } from './cloudSync.mjs';

initSchema();
seedIfEmpty(false);

const app = express();
app.set('trust proxy', true);
app.use(cors());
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
    supplySourceId: d.supply_source_id || 'warehouse',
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
    shift: kv.shift || { isOpen: true, openedAt: new Date().toISOString(), openingCash: 2000 },
    appSettings: kv.appSettings || null,
    locations: kv.locations || null,
    vendors: kv.vendors || null,
    expenses: kv.expenses || null,
    staffUsers: kv.staffUsers || null,
    interTransfers: kv.interTransfers || [],
    counterProperties: kv.counterProperties || [],
  };
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    db: isCloudConfigured() ? 'sqlite+cloud' : 'sqlite',
    cloudSync: isCloudConfigured(),
    lastCloudSyncAt,
    path: DB_PATH,
  });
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

app.get('/api/state', (_req, res) => {
  res.json(readFullState());
});

app.post('/api/login', (req, res) => {
  const { userId, password } = req.body || {};
  const row = db
    .prepare('SELECT user_id, password, role, display_name FROM staff_users WHERE LOWER(user_id) = LOWER(?)')
    .get(String(userId || '').trim());
  if (!row || row.password !== password) {
    return res.status(401).json({ ok: false, error: 'Invalid User ID or Password.' });
  }
  res.json({ ok: true, userId: row.user_id, role: row.role, displayName: row.display_name });
});

// Direct endpoint for Customer Mobile Portal orders (so customer orders don't overwrite POS state)
app.post('/api/online-orders', (req, res) => {
  const o = req.body;
  if (!o || !o.id) return res.status(400).json({ error: 'Invalid order payload' });
  db.prepare(
    'INSERT OR REPLACE INTO online_orders (id, order_no, source, counter_id, created_at, customer_name, customer_phone, customer_email, delivery_address, geotag_url, items_json, total_amount, paid_signal, status, bill_no) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    o.id, o.orderNo, o.source, o.counterId || 'counter-a', o.createdAt, o.customerName, o.customerPhone,
    o.customerEmail || null, o.deliveryAddress, o.geotagUrl || null,
    JSON.stringify(o.items), o.totalAmount, o.paidSignal, o.status, o.billNo || null
  );
  scheduleCloudPush();
  res.json({ ok: true });
});

// Direct endpoint to update online order status / billNo / paidSignal immediately
app.patch('/api/online-orders/:id', (req, res) => {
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
  }
  if (paidSignal !== undefined) {
    db.prepare('UPDATE online_orders SET paid_signal = ? WHERE id = ?').run(paidSignal, id);
  }
  scheduleCloudPush();
  res.json({ ok: true });
});

// Direct endpoint for Customer Registration
app.post('/api/customers', (req, res) => {
  const c = req.body;
  if (!c || !c.phone) return res.status(400).json({ error: 'Invalid customer payload' });
  db.prepare(
    'INSERT OR REPLACE INTO customers (phone, name, email, address, points, visit_count, total_spent, last_visit_at, in_broadcast_group) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    c.phone, c.name, c.email || null, c.address || null,
    c.points ?? 0, c.visitCount ?? 0, c.totalSpent ?? 0,
    c.lastVisitAt || new Date().toISOString(), c.inBroadcastGroup ? 1 : 0
  );
  scheduleCloudPush();
  res.json({ ok: true });
});

function writeStateToSqlite(s) {
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM ingredients; DELETE FROM stock_batches; DELETE FROM inventory_ledger; DELETE FROM menu_items; DELETE FROM bills; DELETE FROM demands; DELETE FROM online_orders; DELETE FROM customers; DELETE FROM wastage_logs; DELETE FROM audit_logs;');

    const insIng = db.prepare('INSERT INTO ingredients (id, name, unit, reorder_level, cost_per_unit, category) VALUES (?, ?, ?, ?, ?, ?)');
    for (const i of s.ingredients) insIng.run(i.id, i.name, i.unit, i.reorderLevel, i.costPerUnit, i.category);

    const insBatch = db.prepare('INSERT INTO stock_batches (id, ingredient_id, location_id, batch_no, expiry_date, qty_initial, qty_remaining, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const b of s.batches || []) insBatch.run(b.id, b.ingredientId, b.locationId || 'counter-a', b.batchNo, b.expiryDate, b.qtyInitial, b.qtyRemaining, b.receivedAt);

    const insLed = db.prepare('INSERT INTO inventory_ledger (id, timestamp, type, ingredient_id, batch_id, batch_no, qty_delta, reference, note, actor_role) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const l of s.ledger || []) insLed.run(l.id, l.timestamp, l.type, l.ingredientId, l.batchId || null, l.batchNo || null, l.qtyDelta, l.reference, l.note || null, l.actorRole);

    const insMenu = db.prepare('INSERT INTO menu_items (id, name, category, price, gst_rate, hsn_code, status, proposed_by, is_veg, image, tag, offer_text, recipe_json, modifiers_json, is_active, last_active_by, last_active_at, last_inactive_by, last_inactive_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const m of s.menuItems || []) insMenu.run(m.id, m.name, m.category, m.price, m.gstRate, m.hsnCode, m.status, m.proposedBy || null, m.isVeg ? 1 : 0, m.image || null, m.tag || null, m.offerText || null, JSON.stringify(m.recipe || []), JSON.stringify(m.availableModifiers || []), m.isActive === false ? 0 : 1, m.lastActiveBy || null, m.lastActiveAt || null, m.lastInactiveBy || null, m.lastInactiveAt || null);

    const insBill = db.prepare('INSERT INTO bills (id, bill_no, counter_id, created_at, cashier_role, items_json, subtotal, discount_pct, discount_amount, cgst_amount, sgst_amount, grand_total, payments_json, customer_name, customer_phone, points_earned, points_redeemed, status, fulfillment_status, served_at, void_reason, synced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const b of s.bills || []) insBill.run(b.id, b.billNo, b.counterId || 'counter-a', b.createdAt, b.cashierRole, JSON.stringify(b.items), b.subtotal, b.discountPct, b.discountAmount, b.cgstAmount, b.sgstAmount, b.grandTotal, JSON.stringify(b.payments), b.customerName || null, b.customerPhone || null, b.pointsEarned ?? 0, b.pointsRedeemed ?? 0, b.status, b.fulfillmentStatus || null, b.servedAt || null, b.voidReason || null, b.synced ? 1 : 0);

    const insDem = db.prepare('INSERT INTO demands (id, demand_no, from_location_id, supply_source_id, created_at, created_by, status, lines_json, manager_note, reject_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const d of s.demands || []) insDem.run(d.id, d.demandNo, d.fromLocationId || 'counter-a', d.supplySourceId || 'warehouse', d.createdAt, d.createdBy, d.status, JSON.stringify(d.lines), d.managerNote || null, d.rejectReason || null);

    const insOnl = db.prepare('INSERT INTO online_orders (id, order_no, source, counter_id, created_at, customer_name, customer_phone, customer_email, delivery_address, geotag_url, items_json, total_amount, paid_signal, status, bill_no, served_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const o of s.onlineOrders || []) insOnl.run(o.id, o.orderNo, o.source, o.counterId || 'counter-a', o.createdAt, o.customerName, o.customerPhone, o.customerEmail || null, o.deliveryAddress, o.geotagUrl || null, JSON.stringify(o.items), o.totalAmount, o.paidSignal, o.status, o.billNo || null, o.servedAt || null);

    const insCust = db.prepare('INSERT INTO customers (phone, name, email, address, points, visit_count, total_spent, last_visit_at, in_broadcast_group) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const c of s.customers || []) insCust.run(c.phone, c.name, c.email || null, c.address || null, c.points ?? 0, c.visitCount ?? 0, c.totalSpent ?? 0, c.lastVisitAt, c.inBroadcastGroup ? 1 : 0);

    const insWst = db.prepare('INSERT INTO wastage_logs (id, timestamp, ingredient_id, batch_id, batch_no, qty, reason, note, actor_role) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const w of s.wastageLogs || []) insWst.run(w.id, w.timestamp, w.ingredientId, w.batchId || null, w.batchNo || null, w.qty, w.reason, w.note || null, w.actorRole);

    const insAud = db.prepare('INSERT INTO audit_logs (id, timestamp, actor_role, action, details) VALUES (?, ?, ?, ?, ?)');
    for (const a of s.auditLogs || []) insAud.run(a.id, a.timestamp, a.actorRole, a.action, a.details);

    const insKv = db.prepare('INSERT OR REPLACE INTO app_kv (key, value_json) VALUES (?, ?)');
    insKv.run('heldBills', JSON.stringify(s.heldBills || []));
    insKv.run('physicalCounts', JSON.stringify(s.physicalCounts || {}));
    insKv.run('shift', JSON.stringify(s.shift || {}));
    if (s.appSettings) insKv.run('appSettings', JSON.stringify(s.appSettings));
    if (s.locations) insKv.run('locations', JSON.stringify(s.locations));
    if (s.vendors) insKv.run('vendors', JSON.stringify(s.vendors));
    if (s.expenses) insKv.run('expenses', JSON.stringify(s.expenses));
    if (s.staffUsers) insKv.run('staffUsers', JSON.stringify(s.staffUsers));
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

function scheduleCloudPush() {
  if (!isCloudConfigured()) return;
  const ts = new Date().toISOString();
  lastCloudSyncAt = ts;
  pushCloudState(readFullState(), ts).catch((err) => {
    console.error('[CloudSync] push failed:', err?.message || err);
  });
}

async function pullFromCloudOnce() {
  if (!isCloudConfigured() || cloudSyncInFlight) return;
  cloudSyncInFlight = true;
  try {
    const remote = await pullCloudState();
    if (!remote) {
      await pushCloudState(readFullState(), new Date().toISOString());
      return;
    }
    if (remote.updatedAt && remote.updatedAt > lastCloudSyncAt && remote.state?.ingredients) {
      writeStateToSqlite(remote.state);
      lastCloudSyncAt = remote.updatedAt;
    }
  } catch (err) {
    console.error('[CloudSync] pull failed:', err?.message || err);
  } finally {
    cloudSyncInFlight = false;
  }
}

// Full transactional state sync from POS
app.post('/api/sync-state', (req, res) => {
  const s = req.body;
  if (!s || !Array.isArray(s.ingredients)) {
    return res.status(400).json({ error: 'Invalid state payload' });
  }

  try {
    writeStateToSqlite(s);
    scheduleCloudPush();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.post('/api/reset', (_req, res) => {
  seedIfEmpty(true);
  scheduleCloudPush();
  res.json({ ok: true, state: readFullState() });
});

// Admin-only: Clear all past trial billing/orders while preserving stock, recipes, menu & settings
app.post('/api/clear-past-billing', (_req, res) => {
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
    scheduleCloudPush();
    res.json({ ok: true, backup });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

// 08:00 AM Owner Daily Summary Dispatch Endpoint
app.post('/api/send-owner-report', (req, res) => {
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
app.get('/api/login-logs', (_req, res) => {
  const rows = db
    .prepare(
      'SELECT id, user_id AS userId, display_name AS displayName, role, counter_id AS counterId, ip_address AS ipAddress, user_agent AS userAgent, login_at AS loginAt, logout_at AS logoutAt, switched_from AS switchedFrom, status FROM user_login_logs ORDER BY login_at DESC LIMIT 500'
    )
    .all();
  res.json({ logs: rows });
});

app.post('/api/login-logs/login', (req, res) => {
  const { id, userId, displayName, role, counterId, switchedFrom } = req.body || {};
  if (!userId || !role) return res.status(400).json({ error: 'Missing userId or role' });
  const now = new Date().toISOString();
  const logId = id || `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const ip = getClientIp(req);
  const ua = String(req.headers['user-agent'] || '').slice(0, 220);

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

app.post('/api/login-logs/logout', (req, res) => {
  const { id } = req.body || {};
  const now = new Date().toISOString();
  if (id) {
    db.prepare(
      "UPDATE user_login_logs SET logout_at = ?, status = 'Signed Out' WHERE id = ?"
    ).run(now, String(id));
  }
  res.json({ ok: true, logoutAt: now });
});

// Data Backup Export / Import & Hourly Auto-Backups
app.get('/api/backups', (_req, res) => {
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

app.post('/api/backups/now', (_req, res) => {
  try {
    const info = writeBackupFile('manual-server');
    res.json({ ok: true, backup: info });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.get('/api/backups/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename || '');
  const fullPath = path.join(BACKUP_DIR, safeName);
  if (!safeName.endsWith('.json') || !fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Backup not found' });
  }
  res.download(fullPath, safeName);
});

app.post('/api/backups/restore', (req, res) => {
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
    scheduleCloudPush();
    res.json({ ok: true, state: readFullState() });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

// Ensure warehouse user exists and migrate legacy non-numeric default passwords to numeric PINs
try {
  db.prepare(
    'INSERT OR IGNORE INTO staff_users (user_id, password, role, display_name) VALUES (?, ?, ?, ?)'
  ).run('warehouse', '456', 'Warehouse', 'Frozen Warehouse');
  db.prepare("UPDATE staff_users SET password = '456' WHERE LOWER(user_id) = 'warehouse' AND password = 'wh123'").run();
  db.prepare("UPDATE staff_users SET password = '9999' WHERE LOWER(user_id) = 'admin' AND password = 'admin123'").run();
} catch {
  // ignore
}

// Serve built Vite frontend in production (Render / single-server mode)
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 4000;
const HOST = process.env.PORT ? '0.0.0.0' : '127.0.0.1';
app.listen(PORT, HOST, () => {
  console.log(`FrostByte POS SQLite API running on http://${HOST}:${PORT} (DB: ${DB_PATH})`);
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
