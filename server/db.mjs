import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { hashPin, isHashed } from './auth.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'pos.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS staff_users (
      user_id TEXT PRIMARY KEY,
      password TEXT NOT NULL,
      role TEXT NOT NULL,
      display_name TEXT NOT NULL,
      counter_id TEXT
    );

    CREATE TABLE IF NOT EXISTS auth_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ingredients (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      unit TEXT NOT NULL,
      reorder_level REAL NOT NULL,
      cost_per_unit REAL NOT NULL,
      category TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_batches (
      id TEXT PRIMARY KEY,
      ingredient_id TEXT NOT NULL,
      location_id TEXT NOT NULL DEFAULT 'counter-a',
      batch_no TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      qty_initial REAL NOT NULL,
      qty_remaining REAL NOT NULL,
      received_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inventory_ledger (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      type TEXT NOT NULL,
      ingredient_id TEXT NOT NULL,
      batch_id TEXT,
      batch_no TEXT,
      qty_delta REAL NOT NULL,
      reference TEXT NOT NULL,
      note TEXT,
      actor_role TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price REAL NOT NULL,
      gst_rate REAL NOT NULL,
      hsn_code TEXT NOT NULL,
      status TEXT NOT NULL,
      proposed_by TEXT,
      is_veg INTEGER NOT NULL DEFAULT 1,
      image TEXT,
      tag TEXT,
      offer_text TEXT,
      recipe_json TEXT NOT NULL,
      modifiers_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_active_by TEXT,
      last_active_at TEXT,
      last_inactive_by TEXT,
      last_inactive_at TEXT
    );

    CREATE TABLE IF NOT EXISTS bills (
      id TEXT PRIMARY KEY,
      bill_no TEXT NOT NULL,
      created_at TEXT NOT NULL,
      cashier_role TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal REAL NOT NULL,
      discount_pct REAL NOT NULL,
      discount_amount REAL NOT NULL,
      cgst_amount REAL NOT NULL,
      sgst_amount REAL NOT NULL,
      grand_total REAL NOT NULL,
      payments_json TEXT NOT NULL,
      customer_name TEXT,
      customer_phone TEXT,
      points_earned INTEGER DEFAULT 0,
      points_redeemed INTEGER DEFAULT 0,
      status TEXT NOT NULL,
      token_no INTEGER,
      is_ncv INTEGER NOT NULL DEFAULT 0,
      ncv_reason TEXT,
      ncv_staff_json TEXT,
      ncv_original_total REAL,
      fulfillment_status TEXT,
      served_at TEXT,
      void_reason TEXT,
      synced INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS demands (
      id TEXT PRIMARY KEY,
      demand_no TEXT NOT NULL,
      created_at TEXT NOT NULL,
      created_by TEXT NOT NULL,
      status TEXT NOT NULL,
      lines_json TEXT NOT NULL,
      manager_note TEXT,
      reject_reason TEXT
    );

    CREATE TABLE IF NOT EXISTS online_orders (
      id TEXT PRIMARY KEY,
      order_no TEXT NOT NULL,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      customer_email TEXT,
      delivery_address TEXT NOT NULL,
      geotag_url TEXT,
      items_json TEXT NOT NULL,
      total_amount REAL NOT NULL,
      paid_signal TEXT NOT NULL,
      status TEXT NOT NULL,
      bill_no TEXT
    );

    CREATE TABLE IF NOT EXISTS customers (
      phone TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT,
      address TEXT,
      points INTEGER NOT NULL DEFAULT 0,
      visit_count INTEGER NOT NULL DEFAULT 0,
      total_spent REAL NOT NULL DEFAULT 0,
      last_visit_at TEXT NOT NULL,
      in_broadcast_group INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS wastage_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      ingredient_id TEXT NOT NULL,
      batch_id TEXT,
      batch_no TEXT,
      qty REAL NOT NULL,
      reason TEXT NOT NULL,
      note TEXT,
      actor_role TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_kv (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_login_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL,
      counter_id TEXT,
      ip_address TEXT NOT NULL,
      user_agent TEXT,
      login_at TEXT NOT NULL,
      logout_at TEXT,
      switched_from TEXT,
      status TEXT NOT NULL DEFAULT 'Active'
    );
  `);

  // Ensure location/counter columns exist on older pos.db
  const migrations = [
    "ALTER TABLE stock_batches ADD COLUMN location_id TEXT NOT NULL DEFAULT 'counter-a';",
    "ALTER TABLE bills ADD COLUMN counter_id TEXT NOT NULL DEFAULT 'counter-a';",
    "ALTER TABLE bills ADD COLUMN token_no INTEGER;",
    "ALTER TABLE bills ADD COLUMN is_ncv INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE bills ADD COLUMN ncv_reason TEXT;",
    "ALTER TABLE bills ADD COLUMN ncv_staff_json TEXT;",
    "ALTER TABLE bills ADD COLUMN ncv_original_total REAL;",
    "ALTER TABLE bills ADD COLUMN fulfillment_status TEXT;",
    "ALTER TABLE bills ADD COLUMN served_at TEXT;",
    "ALTER TABLE online_orders ADD COLUMN counter_id TEXT NOT NULL DEFAULT 'counter-a';",
    "ALTER TABLE online_orders ADD COLUMN served_at TEXT;",
    "ALTER TABLE demands ADD COLUMN from_location_id TEXT NOT NULL DEFAULT 'counter-a';",
    "ALTER TABLE demands ADD COLUMN supply_source_id TEXT NOT NULL DEFAULT 'main-store';",
    "ALTER TABLE menu_items ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;",
    "ALTER TABLE menu_items ADD COLUMN last_active_by TEXT;",
    "ALTER TABLE menu_items ADD COLUMN last_active_at TEXT;",
    "ALTER TABLE menu_items ADD COLUMN last_inactive_by TEXT;",
    "ALTER TABLE menu_items ADD COLUMN last_inactive_at TEXT;",
    "ALTER TABLE menu_items ADD COLUMN discount_value REAL DEFAULT 0;",
    "ALTER TABLE menu_items ADD COLUMN discount_prefix TEXT DEFAULT '%';",
    "ALTER TABLE customers ADD COLUMN last_rating INTEGER;",
    "ALTER TABLE customers ADD COLUMN last_rating_note TEXT;",
    "ALTER TABLE customers ADD COLUMN last_rating_order_no TEXT;",
    "ALTER TABLE customers ADD COLUMN last_rated_at TEXT;",
    "ALTER TABLE online_orders ADD COLUMN rating INTEGER;",
    "ALTER TABLE online_orders ADD COLUMN rating_note TEXT;",
  ];
  for (const sql of migrations) {
    try {
      db.exec(sql);
    } catch {
      // already exists
    }
  }

  // One-time inaugural launch setup: keep only the 6 Wrap & Biryani items active at ₹150 flat
  const inauguralDone = db
    .prepare("SELECT value_json FROM app_kv WHERE key = 'inaugural_offer_v1'")
    .get();
  if (!inauguralDone) {
    const activeIds = [
      'menu-hara-bhara-roll',
      'menu-paneer-tikka-roll',
      'menu-chicken-shawarma-wrap',
      'menu-veg-biryani',
      'menu-paneer-biryani',
      'menu-chicken-biryani',
    ];
    const placeholders = activeIds.map(() => '?').join(',');
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE menu_items SET is_active = 1, price = 150, tag = 'Offer', offer_text = 'Offer ₹150', last_active_by = 'Inaugural Launch Setup', last_active_at = ? WHERE id IN (${placeholders})`
    ).run(now, ...activeIds);
    db.prepare(
      `UPDATE menu_items SET is_active = 0, last_inactive_by = 'Inaugural Launch Setup', last_inactive_at = ? WHERE id NOT IN (${placeholders})`
    ).run(now, ...activeIds);
    db.prepare(
      "INSERT OR REPLACE INTO app_kv (key, value_json) VALUES ('inaugural_offer_v1', ?)"
    ).run(JSON.stringify({ appliedAt: now, activeIds }));
  }

  // Update the 6 inaugural items with distinct food photos
  const inauguralPhotosDone = db
    .prepare("SELECT value_json FROM app_kv WHERE key = 'inaugural_photos_v1'")
    .get();
  if (!inauguralPhotosDone) {
    const imageMap = {
      'menu-hara-bhara-roll': '/menu/veg-wrap.jpg',
      'menu-paneer-tikka-roll': '/menu/paneer-wrap.jpg',
      'menu-chicken-shawarma-wrap': '/menu/chicken-wrap.jpg',
      'menu-veg-biryani': '/menu/veg-biryani.jpg',
      'menu-paneer-biryani': '/menu/paneer-biryani.jpg',
      'menu-chicken-biryani': '/menu/chicken-biryani.jpg',
    };
    const updImg = db.prepare('UPDATE menu_items SET image = ? WHERE id = ?');
    for (const [id, img] of Object.entries(imageMap)) {
      updImg.run(img, id);
    }
    db.prepare(
      "INSERT OR REPLACE INTO app_kv (key, value_json) VALUES ('inaugural_photos_v1', ?)"
    ).run(JSON.stringify({ appliedAt: new Date().toISOString() }));
  }
}

function offsetDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function todayIso(hoursAgo = 0) {
  const d = new Date();
  d.setHours(d.getHours() - hoursAgo);
  return d.toISOString();
}

export function seedIfEmpty(force = false) {
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM ingredients').get();
  if (!force && countRow.cnt > 0) return;

  if (force) {
    const tables = [
      'ingredients',
      'stock_batches',
      'inventory_ledger',
      'menu_items',
      'bills',
      'demands',
      'online_orders',
      'customers',
      'wastage_logs',
      'audit_logs',
      'app_kv',
    ];
    for (const t of tables) db.exec(`DELETE FROM ${t};`);
  }

  // Ensure location/counter columns exist on older pos.db
  const migrations = [
    "ALTER TABLE stock_batches ADD COLUMN location_id TEXT NOT NULL DEFAULT 'counter-a';",
    "ALTER TABLE bills ADD COLUMN counter_id TEXT NOT NULL DEFAULT 'counter-a';",
    "ALTER TABLE bills ADD COLUMN token_no INTEGER;",
    "ALTER TABLE bills ADD COLUMN is_ncv INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE bills ADD COLUMN ncv_reason TEXT;",
    "ALTER TABLE bills ADD COLUMN ncv_staff_json TEXT;",
    "ALTER TABLE bills ADD COLUMN ncv_original_total REAL;",
    "ALTER TABLE bills ADD COLUMN fulfillment_status TEXT;",
    "ALTER TABLE bills ADD COLUMN served_at TEXT;",
    "ALTER TABLE online_orders ADD COLUMN counter_id TEXT NOT NULL DEFAULT 'counter-a';",
    "ALTER TABLE online_orders ADD COLUMN served_at TEXT;",
    "ALTER TABLE demands ADD COLUMN from_location_id TEXT NOT NULL DEFAULT 'counter-a';",
    "ALTER TABLE demands ADD COLUMN supply_source_id TEXT NOT NULL DEFAULT 'main-store';",
    "ALTER TABLE menu_items ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;",
    "ALTER TABLE menu_items ADD COLUMN last_active_by TEXT;",
    "ALTER TABLE menu_items ADD COLUMN last_active_at TEXT;",
    "ALTER TABLE menu_items ADD COLUMN last_inactive_by TEXT;",
    "ALTER TABLE menu_items ADD COLUMN last_inactive_at TEXT;",
    "ALTER TABLE menu_items ADD COLUMN discount_value REAL DEFAULT 0;",
    "ALTER TABLE menu_items ADD COLUMN discount_prefix TEXT DEFAULT '%';",
    "ALTER TABLE customers ADD COLUMN last_rating INTEGER;",
    "ALTER TABLE customers ADD COLUMN last_rating_note TEXT;",
    "ALTER TABLE customers ADD COLUMN last_rating_order_no TEXT;",
    "ALTER TABLE customers ADD COLUMN last_rated_at TEXT;",
    "ALTER TABLE online_orders ADD COLUMN rating INTEGER;",
    "ALTER TABLE online_orders ADD COLUMN rating_note TEXT;",
  ];
  for (const sql of migrations) {
    try {
      db.exec(sql);
    } catch {
      // already exists
    }
  }

  // Ingredients
  const ingredients = [
    ['ing-fries-9mm', 'French Fries 9mm', 'g', 1500, 0.3, 'Frozen'],
    ['ing-hara-bhara', 'Hara Bhara Kebab', 'pcs', 24, 10.5, 'Frozen'],
    ['ing-chk-strips', 'Chicken Strips', 'pcs', 30, 11.67, 'Frozen'],
    ['ing-chk-popcorn', 'Chicken Popcorn', 'pcs', 60, 3.89, 'Frozen'],
    ['ing-aloo-tikki', 'Aloo Tikki / Veg Masala Patty', 'pcs', 20, 10, 'Frozen'],
    ['ing-paneer-patty', 'Paneer Square Patty', 'g', 500, 0.45, 'Frozen'],
    ['ing-chk-fillet', 'Chicken Fillet Patty (80g)', 'g', 800, 0.5, 'Frozen'],
    ['ing-spicy-chk-fillet', 'Spicy Chicken Breast Fillet (80g)', 'g', 800, 0.5125, 'Frozen'],
    ['ing-paneer-tikka', 'Paneer Tikka Filling', 'g', 500, 0.306, 'Frozen'],
    ['ing-angara-chk', 'Angara Chicken Filling', 'g', 500, 0.509, 'Frozen'],
    ['ing-chk-shawarma', 'Chicken Shawarma Filling', 'g', 500, 0.315, 'Frozen'],
    ['ing-mutton-filling', 'Mutton Filling', 'g', 500, 0.57, 'Frozen'],
    ['ing-mush-spinach', 'Mushroom & Spinach Filling', 'g', 450, 0.371, 'Frozen'],
    ['ing-smoked-chk', 'Smoked Chicken Breast', 'g', 500, 0.34, 'Frozen'],
    ['ing-chk-tikka', 'Chicken Tikka', 'g', 500, 0.34, 'Frozen'],
    ['ing-veg-momo', 'Veg Momo', 'pcs', 30, 4.95, 'Frozen'],
    ['ing-paneer-momo', 'Paneer Momo', 'pcs', 30, 7.125, 'Frozen'],
    ['ing-chk-momo', 'Chicken Momo', 'pcs', 30, 6.125, 'Frozen'],
    ['ing-mutton-momo', 'Mutton Momo', 'pcs', 30, 8.925, 'Frozen'],
    ['ing-momo-chutney', 'Momo Chutney', 'g', 300, 0.18, 'Sauces'],
    ['ing-veg-biryani', 'Veg Biryani Pack', 'g', 1000, 0.3, 'Frozen'],
    ['ing-paneer-biryani', 'Paneer Biryani Pack', 'g', 1000, 0.456, 'Frozen'],
    ['ing-chk-biryani', 'Chicken Biryani Pack', 'g', 1000, 0.386, 'Frozen'],
    ['ing-mutton-biryani', 'Mutton Biryani Pack', 'g', 1000, 0.716, 'Frozen'],
    ['ing-salt', 'Salt', 'g', 500, 0.03, 'Groceries'],
    ['ing-oil', 'Cooking Oil', 'ml', 2000, 0.145, 'Groceries'],
    ['ing-peri-peri', 'Peri Peri Seasoning', 'g', 200, 0.5, 'Groceries'],
    ['ing-ketchup', 'Ketchup Sachet', 'pcs', 100, 0.8, 'Groceries'],
    ['ing-garlic-mayo', 'Garlic Mayonnaise', 'g', 500, 0.18, 'Sauces'],
    ['ing-garlic-dip', 'Garlic Mayonnaise Dip', 'pcs', 30, 5, 'Sauces'],
    ['ing-tandoori-spread', 'Tandoori Spread', 'g', 500, 0.18, 'Sauces'],
    ['ing-chipotle', 'Chipotle Sauce', 'g', 500, 0.18, 'Sauces'],
    ['ing-mayo', 'Mayonnaise', 'g', 500, 0.18, 'Sauces'],
    ['ing-onion', 'Onion', 'g', 500, 0.055, 'Veggies'],
    ['ing-lettuce', 'Iceberg Lettuce', 'g', 400, 0.14, 'Veggies'],
    ['ing-olives', 'Black Olives (Canned)', 'g', 200, 0.24, 'Veggies'],
    ['ing-coleslaw', 'Purple Cabbage Coleslaw', 'g', 400, 0.13, 'Veggies'],
    ['ing-paprika', 'Red Paprika (Canned)', 'g', 200, 0.11, 'Veggies'],
    ['ing-jalapeno', 'Jalapeno (Can)', 'g', 200, 0.084, 'Veggies'],
    ['ing-tomato', 'Tomatoes', 'g', 500, 0.03, 'Veggies'],
    ['ing-coriander', 'Coriander', 'g', 200, 0.08, 'Veggies'],
    ['ing-green-chilli', 'Green Chilli', 'g', 200, 0.08, 'Veggies'],
    ['ing-gherkin', 'Gherkin', 'g', 200, 0.076, 'Veggies'],
    ['ing-tortilla', 'Tortilla Sheet 10 inch', 'pcs', 25, 9, 'Bakery'],
    ['ing-sub-bread', 'Sub Bread', 'pcs', 15, 27, 'Bakery'],
    ['ing-burger-bun', 'Burger Bun (50g)', 'pcs', 30, 9, 'Bakery'],
    ['ing-jumbo-bread', 'Jumbo Bread Slice', 'pcs', 30, 4, 'Bakery'],
    ['ing-cheese-slice', 'Cheese Slice', 'pcs', 30, 8, 'Dairy'],
    ['ing-mozzarella', 'Mozzarella', 'g', 400, 0.51, 'Dairy'],
    ['ing-butter', 'Butter', 'g', 300, 0.17, 'Dairy'],
    ['ing-fries-pouch', 'Fries Pouch SBS', 'pcs', 50, 2.5, 'Packaging'],
    ['ing-doggy-bag', 'Doggy Bag', 'pcs', 50, 3.25, 'Packaging'],
    ['ing-butter-green', 'Butter Paper Green', 'pcs', 50, 1, 'Packaging'],
    ['ing-butter-red', 'Butter Paper Red', 'pcs', 50, 1, 'Packaging'],
    ['ing-carry-bag', 'Carry Bag', 'pcs', 40, 6.5, 'Packaging'],
    ['ing-panini-box', 'Panini Box', 'pcs', 30, 4.8, 'Packaging'],
    ['ing-burger-box', 'Burger Box', 'pcs', 30, 4.8, 'Packaging'],
    ['ing-sandwich-box', 'Sandwich Box 7 inch', 'pcs', 30, 4.8, 'Packaging'],
    ['ing-momo-box', 'Momo Box', 'pcs', 30, 4, 'Packaging'],
    ['ing-biryani-box', 'Biryani Box', 'pcs', 30, 6, 'Packaging'],
    ['ing-spoon', 'Spoon', 'pcs', 50, 1, 'Packaging'],
  ];
  const insIng = db.prepare(
    'INSERT INTO ingredients (id, name, unit, reorder_level, cost_per_unit, category) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (const row of ingredients) insIng.run(...row);

  // Stock Batches (Counter A, Counter B, Main Store)
  const batches = [];
  ingredients.forEach(([id, , unit, reorderLevel, , category], idx) => {
    const code = id.replace('ing-', '').toUpperCase().slice(0, 6);
    const counterQty = unit === 'g' || unit === 'ml' ? Math.max(reorderLevel * 3, 1500) : Math.max(reorderLevel * 2, 40);
    const bulkQty = unit === 'g' || unit === 'ml' ? counterQty * 4 : counterQty * 5;
    const expiryDays = category === 'Veggies' || category === 'Bakery' ? 5 + (idx % 4) : category === 'Packaging' ? 365 : 30 + (idx % 30);
    batches.push([`b-ca-${id}`, id, 'counter-a', `${code}-CA1`, offsetDate(expiryDays), counterQty, counterQty, todayIso(24)]);
    batches.push([`b-cb-${id}`, id, 'counter-b', `${code}-CB1`, offsetDate(expiryDays), Math.round(counterQty * 0.75), Math.round(counterQty * 0.75), todayIso(24)]);
    const mainStoreExpiry = category === 'Frozen' ? 60 : expiryDays + 15;
    batches.push([`b-ms-${id}`, id, 'main-store', `${code}-MS1`, offsetDate(mainStoreExpiry), bulkQty, bulkQty, todayIso(48)]);
  });
  const insBatch = db.prepare(
    'INSERT INTO stock_batches (id, ingredient_id, location_id, batch_no, expiry_date, qty_initial, qty_remaining, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  for (const b of batches) insBatch.run(...b);

  // Opening Ledger
  const insLed = db.prepare(
    'INSERT INTO inventory_ledger (id, timestamp, type, ingredient_id, batch_id, batch_no, qty_delta, reference, note, actor_role) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  batches.forEach((b, idx) => {
    insLed.run(`led-open-${idx}`, b[7], 'opening', b[1], b[0], b[3], b[5], 'Opening Stock', null, 'Admin');
  });

  // Menu Items
  const menu = [
    { id: 'menu-french-fries', name: 'French Fries', category: 'Fries & Sides', price: 139, gstRate: 5, hsnCode: '20041000', status: 'Live', isVeg: 1, image: 'https://images.unsplash.com/photo-1630384060421-cb20d0e0649d?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-fries-9mm', qty: 150 }, { ingredientId: 'ing-salt', qty: 5 }, { ingredientId: 'ing-fries-pouch', qty: 1 }, { ingredientId: 'ing-ketchup', qty: 2 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 20 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-peri-peri-fries', name: 'Peri Peri Fries', category: 'Fries & Sides', price: 164, gstRate: 5, hsnCode: '20041000', status: 'Live', isVeg: 1, tag: 'Offer', offerText: 'Bestseller', image: 'https://images.unsplash.com/photo-1576107232684-1279f390859f?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-fries-9mm', qty: 150 }, { ingredientId: 'ing-peri-peri', qty: 20 }, { ingredientId: 'ing-fries-pouch', qty: 1 }, { ingredientId: 'ing-ketchup', qty: 2 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 20 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-hara-bhara-kebab', name: 'Hara Bhara Kebab (4 pcs)', category: 'Fries & Sides', price: 131, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, image: 'https://images.unsplash.com/photo-1773620494884-940e0db95e46?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-hara-bhara', qty: 4 }, { ingredientId: 'ing-salt', qty: 5 }, { ingredientId: 'ing-fries-pouch', qty: 1 }, { ingredientId: 'ing-ketchup', qty: 2 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 20 }], mods: ['mod-dip'] },
    { id: 'menu-chicken-strips', name: 'Chicken Strips (5 pcs)', category: 'Fries & Sides', price: 172, gstRate: 5, hsnCode: '16023200', status: 'Live', isVeg: 0, image: 'https://images.unsplash.com/photo-1562967914-608f82629710?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-chk-strips', qty: 5 }, { ingredientId: 'ing-salt', qty: 5 }, { ingredientId: 'ing-fries-pouch', qty: 1 }, { ingredientId: 'ing-ketchup', qty: 2 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 20 }], mods: ['mod-dip'] },
    { id: 'menu-chicken-popcorn', name: 'Chicken Popcorn (15 pcs)', category: 'Fries & Sides', price: 172, gstRate: 5, hsnCode: '16023200', status: 'Live', isVeg: 0, image: 'https://images.unsplash.com/photo-1562967914-608f82629710?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-chk-popcorn', qty: 15 }, { ingredientId: 'ing-salt', qty: 5 }, { ingredientId: 'ing-fries-pouch', qty: 1 }, { ingredientId: 'ing-ketchup', qty: 2 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 20 }], mods: ['mod-dip'] },
    { id: 'menu-hara-bhara-roll', name: 'Hara Bhara Kebab Roll', category: 'Wraps', price: 149, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, image: 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 15 }, { ingredientId: 'ing-lettuce', qty: 20 }, { ingredientId: 'ing-hara-bhara', qty: 3 }, { ingredientId: 'ing-garlic-mayo', qty: 30 }, { ingredientId: 'ing-tortilla', qty: 1 }, { ingredientId: 'ing-butter-green', qty: 1 }, { ingredientId: 'ing-garlic-dip', qty: 1 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 20 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-paneer-tikka-roll', name: 'Paneer Tikka Roll', category: 'Wraps', price: 109, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, tag: "Today's Special", image: 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 15 }, { ingredientId: 'ing-lettuce', qty: 20 }, { ingredientId: 'ing-paneer-tikka', qty: 50 }, { ingredientId: 'ing-tandoori-spread', qty: 30 }, { ingredientId: 'ing-tortilla', qty: 1 }, { ingredientId: 'ing-butter-green', qty: 1 }, { ingredientId: 'ing-garlic-dip', qty: 1 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 20 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-angara-chicken-roll', name: 'Angara Chicken Roll', category: 'Wraps', price: 135, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, image: 'https://images.unsplash.com/photo-1773620494884-940e0db95e46?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 15 }, { ingredientId: 'ing-lettuce', qty: 20 }, { ingredientId: 'ing-angara-chk', qty: 50 }, { ingredientId: 'ing-chipotle', qty: 30 }, { ingredientId: 'ing-tortilla', qty: 1 }, { ingredientId: 'ing-butter-red', qty: 1 }, { ingredientId: 'ing-garlic-dip', qty: 1 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 20 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-chicken-shawarma-wrap', name: 'Chicken Shawarma Wrap', category: 'Wraps', price: 110, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, tag: "Today's Special", image: 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 15 }, { ingredientId: 'ing-lettuce', qty: 20 }, { ingredientId: 'ing-chk-shawarma', qty: 50 }, { ingredientId: 'ing-chipotle', qty: 30 }, { ingredientId: 'ing-tortilla', qty: 1 }, { ingredientId: 'ing-butter-red', qty: 1 }, { ingredientId: 'ing-garlic-dip', qty: 1 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 20 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-mutton-wrap', name: 'Mutton Wrap', category: 'Wraps', price: 141, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, image: 'https://images.unsplash.com/photo-1773620494884-940e0db95e46?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 15 }, { ingredientId: 'ing-lettuce', qty: 20 }, { ingredientId: 'ing-mutton-filling', qty: 50 }, { ingredientId: 'ing-chipotle', qty: 30 }, { ingredientId: 'ing-tortilla', qty: 1 }, { ingredientId: 'ing-butter-red', qty: 1 }, { ingredientId: 'ing-garlic-dip', qty: 1 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 20 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-mushroom-spinach-panini', name: 'Mushroom & Spinach Panini', category: 'Paninis', price: 269, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, image: 'https://images.unsplash.com/photo-1737513916865-63c7fd3b67a7?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 10 }, { ingredientId: 'ing-olives', qty: 10 }, { ingredientId: 'ing-mush-spinach', qty: 45 }, { ingredientId: 'ing-cheese-slice', qty: 1 }, { ingredientId: 'ing-garlic-mayo', qty: 20 }, { ingredientId: 'ing-lettuce', qty: 20 }, { ingredientId: 'ing-sub-bread', qty: 1 }, { ingredientId: 'ing-coleslaw', qty: 20 }, { ingredientId: 'ing-butter-green', qty: 1 }, { ingredientId: 'ing-fries-9mm', qty: 80 }, { ingredientId: 'ing-carry-bag', qty: 1 }, { ingredientId: 'ing-panini-box', qty: 1 }, { ingredientId: 'ing-oil', qty: 10 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-paneer-tikka-panini', name: 'Paneer Tikka Panini', category: 'Paninis', price: 263, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, image: 'https://images.unsplash.com/photo-1627309302198-09a50ae1b209?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 10 }, { ingredientId: 'ing-paprika', qty: 10 }, { ingredientId: 'ing-paneer-tikka', qty: 50 }, { ingredientId: 'ing-cheese-slice', qty: 1 }, { ingredientId: 'ing-tandoori-spread', qty: 20 }, { ingredientId: 'ing-lettuce', qty: 20 }, { ingredientId: 'ing-sub-bread', qty: 1 }, { ingredientId: 'ing-coleslaw', qty: 20 }, { ingredientId: 'ing-butter-green', qty: 1 }, { ingredientId: 'ing-fries-9mm', qty: 80 }, { ingredientId: 'ing-carry-bag', qty: 1 }, { ingredientId: 'ing-panini-box', qty: 1 }, { ingredientId: 'ing-oil', qty: 10 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-smoked-chicken-panini', name: 'Smoked Chicken Panini', category: 'Paninis', price: 265, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, image: 'https://images.unsplash.com/photo-1737513916865-63c7fd3b67a7?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-jalapeno', qty: 20 }, { ingredientId: 'ing-smoked-chk', qty: 50 }, { ingredientId: 'ing-cheese-slice', qty: 1 }, { ingredientId: 'ing-chipotle', qty: 20 }, { ingredientId: 'ing-lettuce', qty: 20 }, { ingredientId: 'ing-sub-bread', qty: 1 }, { ingredientId: 'ing-coleslaw', qty: 20 }, { ingredientId: 'ing-butter-red', qty: 1 }, { ingredientId: 'ing-fries-9mm', qty: 80 }, { ingredientId: 'ing-carry-bag', qty: 1 }, { ingredientId: 'ing-panini-box', qty: 1 }, { ingredientId: 'ing-oil', qty: 10 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-chicken-tikka-panini', name: 'Chicken Tikka Panini', category: 'Paninis', price: 267, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, image: 'https://images.unsplash.com/photo-1627309302198-09a50ae1b209?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-paprika', qty: 20 }, { ingredientId: 'ing-chk-tikka', qty: 50 }, { ingredientId: 'ing-onion', qty: 20 }, { ingredientId: 'ing-cheese-slice', qty: 1 }, { ingredientId: 'ing-chipotle', qty: 20 }, { ingredientId: 'ing-lettuce', qty: 20 }, { ingredientId: 'ing-sub-bread', qty: 1 }, { ingredientId: 'ing-coleslaw', qty: 20 }, { ingredientId: 'ing-butter-red', qty: 1 }, { ingredientId: 'ing-fries-9mm', qty: 80 }, { ingredientId: 'ing-carry-bag', qty: 1 }, { ingredientId: 'ing-panini-box', qty: 1 }, { ingredientId: 'ing-oil', qty: 10 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-indie-masala-burger', name: 'Indie Masala Burger', category: 'Burgers', price: 73, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, image: 'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 5 }, { ingredientId: 'ing-tomato', qty: 15 }, { ingredientId: 'ing-aloo-tikki', qty: 1 }, { ingredientId: 'ing-mayo', qty: 20 }, { ingredientId: 'ing-burger-bun', qty: 1 }, { ingredientId: 'ing-butter-green', qty: 1 }, { ingredientId: 'ing-ketchup', qty: 1 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 20 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-hara-bhara-burger', name: 'Hara Bhara Burger', category: 'Burgers', price: 131, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, image: 'https://images.unsplash.com/photo-1551782450-a2132b4ba21d?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 5 }, { ingredientId: 'ing-tomato', qty: 15 }, { ingredientId: 'ing-hara-bhara', qty: 2 }, { ingredientId: 'ing-cheese-slice', qty: 1 }, { ingredientId: 'ing-garlic-mayo', qty: 20 }, { ingredientId: 'ing-lettuce', qty: 20 }, { ingredientId: 'ing-burger-bun', qty: 1 }, { ingredientId: 'ing-butter-green', qty: 1 }, { ingredientId: 'ing-ketchup', qty: 1 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 20 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-paneer-burger', name: 'Paneer Burger', category: 'Burgers', price: 149, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, image: 'https://images.unsplash.com/photo-1586190848861-99aa4a171e90?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 5 }, { ingredientId: 'ing-tomato', qty: 15 }, { ingredientId: 'ing-paneer-patty', qty: 50 }, { ingredientId: 'ing-cheese-slice', qty: 1 }, { ingredientId: 'ing-tandoori-spread', qty: 20 }, { ingredientId: 'ing-lettuce', qty: 20 }, { ingredientId: 'ing-burger-bun', qty: 1 }, { ingredientId: 'ing-gherkin', qty: 10 }, { ingredientId: 'ing-coleslaw', qty: 20 }, { ingredientId: 'ing-butter-green', qty: 1 }, { ingredientId: 'ing-ketchup', qty: 2 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-burger-box', qty: 1 }, { ingredientId: 'ing-oil', qty: 20 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-chicken-burger', name: 'Chicken Burger', category: 'Burgers', price: 145, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, image: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 5 }, { ingredientId: 'ing-tomato', qty: 15 }, { ingredientId: 'ing-chk-strips', qty: 3 }, { ingredientId: 'ing-mayo', qty: 20 }, { ingredientId: 'ing-burger-bun', qty: 1 }, { ingredientId: 'ing-butter-red', qty: 1 }, { ingredientId: 'ing-ketchup', qty: 1 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 30 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-chicken-cheese-delight-burger', name: 'Chicken Cheese Delight Burger', category: 'Burgers', price: 183, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, tag: "Today's Special", image: 'https://images.unsplash.com/photo-1561758033-d89a9ad46330?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 5 }, { ingredientId: 'ing-tomato', qty: 15 }, { ingredientId: 'ing-chk-fillet', qty: 80 }, { ingredientId: 'ing-cheese-slice', qty: 1 }, { ingredientId: 'ing-garlic-mayo', qty: 20 }, { ingredientId: 'ing-lettuce', qty: 20 }, { ingredientId: 'ing-burger-bun', qty: 1 }, { ingredientId: 'ing-butter-red', qty: 1 }, { ingredientId: 'ing-ketchup', qty: 1 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-oil', qty: 30 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-spicy-crispy-chicken-burger', name: 'Spicy Crispy Chicken Burger', category: 'Burgers', price: 195, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, image: 'https://images.unsplash.com/photo-1594212699903-ec8a3eca50f5?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 5 }, { ingredientId: 'ing-tomato', qty: 15 }, { ingredientId: 'ing-spicy-chk-fillet', qty: 80 }, { ingredientId: 'ing-cheese-slice', qty: 1 }, { ingredientId: 'ing-chipotle', qty: 20 }, { ingredientId: 'ing-lettuce', qty: 20 }, { ingredientId: 'ing-burger-bun', qty: 1 }, { ingredientId: 'ing-gherkin', qty: 10 }, { ingredientId: 'ing-coleslaw', qty: 20 }, { ingredientId: 'ing-butter-red', qty: 1 }, { ingredientId: 'ing-ketchup', qty: 2 }, { ingredientId: 'ing-doggy-bag', qty: 1 }, { ingredientId: 'ing-burger-box', qty: 1 }, { ingredientId: 'ing-oil', qty: 30 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-paneer-tikka-sandwich', name: 'Paneer Tikka Sandwich', category: 'Sandwiches', price: 152, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, image: 'https://images.unsplash.com/photo-1627309302198-09a50ae1b209?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 10 }, { ingredientId: 'ing-coriander', qty: 10 }, { ingredientId: 'ing-paneer-tikka', qty: 80 }, { ingredientId: 'ing-mozzarella', qty: 20 }, { ingredientId: 'ing-tandoori-spread', qty: 10 }, { ingredientId: 'ing-green-chilli', qty: 10 }, { ingredientId: 'ing-jumbo-bread', qty: 2 }, { ingredientId: 'ing-ketchup', qty: 2 }, { ingredientId: 'ing-butter-green', qty: 1 }, { ingredientId: 'ing-butter', qty: 10 }, { ingredientId: 'ing-carry-bag', qty: 1 }, { ingredientId: 'ing-sandwich-box', qty: 1 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-chicken-tikka-sandwich', name: 'Chicken Tikka Sandwich', category: 'Sandwiches', price: 193, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, image: 'https://images.unsplash.com/photo-1737513916865-63c7fd3b67a7?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 10 }, { ingredientId: 'ing-coriander', qty: 10 }, { ingredientId: 'ing-chk-tikka', qty: 80 }, { ingredientId: 'ing-mozzarella', qty: 20 }, { ingredientId: 'ing-tandoori-spread', qty: 10 }, { ingredientId: 'ing-green-chilli', qty: 10 }, { ingredientId: 'ing-jumbo-bread', qty: 2 }, { ingredientId: 'ing-ketchup', qty: 2 }, { ingredientId: 'ing-butter-red', qty: 1 }, { ingredientId: 'ing-butter', qty: 10 }, { ingredientId: 'ing-carry-bag', qty: 1 }, { ingredientId: 'ing-sandwich-box', qty: 1 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-mutton-sandwich', name: 'Mutton Sandwich', category: 'Sandwiches', price: 205, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, image: 'https://images.unsplash.com/photo-1627309302198-09a50ae1b209?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-onion', qty: 10 }, { ingredientId: 'ing-coriander', qty: 10 }, { ingredientId: 'ing-mutton-filling', qty: 80 }, { ingredientId: 'ing-mozzarella', qty: 20 }, { ingredientId: 'ing-tandoori-spread', qty: 10 }, { ingredientId: 'ing-green-chilli', qty: 10 }, { ingredientId: 'ing-jumbo-bread', qty: 2 }, { ingredientId: 'ing-ketchup', qty: 2 }, { ingredientId: 'ing-butter-red', qty: 1 }, { ingredientId: 'ing-butter', qty: 10 }, { ingredientId: 'ing-carry-bag', qty: 1 }, { ingredientId: 'ing-sandwich-box', qty: 1 }], mods: ['mod-cheese', 'mod-dip'] },
    { id: 'menu-veg-momo', name: 'Veg Momos (6 pcs)', category: 'Momos', price: 75, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, image: 'https://images.unsplash.com/photo-1523905330026-b8bd1f5f320e?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-veg-momo', qty: 6 }, { ingredientId: 'ing-mayo', qty: 20 }, { ingredientId: 'ing-momo-chutney', qty: 25 }, { ingredientId: 'ing-momo-box', qty: 1 }], mods: ['mod-dip'] },
    { id: 'menu-paneer-momo', name: 'Paneer Momos (6 pcs)', category: 'Momos', price: 107, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, image: 'https://images.unsplash.com/photo-1518983546435-91f8b87fe561?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-paneer-momo', qty: 6 }, { ingredientId: 'ing-mayo', qty: 20 }, { ingredientId: 'ing-momo-chutney', qty: 25 }, { ingredientId: 'ing-momo-box', qty: 1 }], mods: ['mod-dip'] },
    { id: 'menu-chicken-momo', name: 'Chicken Momos (6 pcs)', category: 'Momos', price: 92, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, image: 'https://images.unsplash.com/photo-1523905330026-b8bd1f5f320e?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-chk-momo', qty: 6 }, { ingredientId: 'ing-mayo', qty: 20 }, { ingredientId: 'ing-momo-chutney', qty: 25 }, { ingredientId: 'ing-momo-box', qty: 1 }], mods: ['mod-dip'] },
    { id: 'menu-mutton-momo', name: 'Mutton Momos (6 pcs)', category: 'Momos', price: 134, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, image: 'https://images.unsplash.com/photo-1518983546435-91f8b87fe561?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-mutton-momo', qty: 6 }, { ingredientId: 'ing-mayo', qty: 20 }, { ingredientId: 'ing-momo-chutney', qty: 25 }, { ingredientId: 'ing-momo-box', qty: 1 }], mods: ['mod-dip'] },
    { id: 'menu-veg-biryani', name: 'Classic Veg Biryani (200g)', category: 'Biryani', price: 150, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, image: 'https://images.unsplash.com/photo-1630409346824-4f0e7b080087?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-veg-biryani', qty: 200 }, { ingredientId: 'ing-onion', qty: 20 }, { ingredientId: 'ing-momo-chutney', qty: 20 }, { ingredientId: 'ing-spoon', qty: 1 }, { ingredientId: 'ing-biryani-box', qty: 1 }], mods: ['mod-carry-bag'] },
    { id: 'menu-paneer-biryani', name: 'Pepper Paneer Biryani (200g)', category: 'Biryani', price: 228, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, image: 'https://images.unsplash.com/photo-1559528896-c5310744cce8?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-paneer-biryani', qty: 200 }, { ingredientId: 'ing-onion', qty: 20 }, { ingredientId: 'ing-momo-chutney', qty: 20 }, { ingredientId: 'ing-spoon', qty: 1 }, { ingredientId: 'ing-biryani-box', qty: 1 }], mods: ['mod-carry-bag'] },
    { id: 'menu-chicken-biryani', name: 'Chicken Biryani (200g)', category: 'Biryani', price: 193, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, tag: "Today's Special", image: 'https://images.unsplash.com/photo-1630409346824-4f0e7b080087?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-chk-biryani', qty: 200 }, { ingredientId: 'ing-onion', qty: 20 }, { ingredientId: 'ing-momo-chutney', qty: 20 }, { ingredientId: 'ing-spoon', qty: 1 }, { ingredientId: 'ing-biryani-box', qty: 1 }], mods: ['mod-carry-bag'] },
    { id: 'menu-mutton-biryani', name: 'Mutton Biryani (200g)', category: 'Biryani', price: 358, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, image: 'https://images.unsplash.com/photo-1559528896-c5310744cce8?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-mutton-biryani', qty: 200 }, { ingredientId: 'ing-onion', qty: 20 }, { ingredientId: 'ing-momo-chutney', qty: 20 }, { ingredientId: 'ing-spoon', qty: 1 }, { ingredientId: 'ing-biryani-box', qty: 1 }], mods: ['mod-carry-bag'] },
    { id: 'menu-veg-momo-platter', name: 'Veg Momo Platter (3 Veg + 3 Paneer)', category: 'Combos', price: 91, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 1, tag: 'Offer', offerText: 'Platter', image: 'https://images.unsplash.com/photo-1523905330026-b8bd1f5f320e?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-veg-momo', qty: 3 }, { ingredientId: 'ing-paneer-momo', qty: 3 }, { ingredientId: 'ing-mayo', qty: 20 }, { ingredientId: 'ing-momo-chutney', qty: 25 }, { ingredientId: 'ing-momo-box', qty: 1 }], mods: ['mod-dip'] },
    { id: 'menu-nonveg-momo-platter', name: 'Non-Veg Momo Platter (3 Chicken + 3 Mutton)', category: 'Combos', price: 113, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, tag: 'Offer', offerText: 'Platter', image: 'https://images.unsplash.com/photo-1518983546435-91f8b87fe561?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-chk-momo', qty: 3 }, { ingredientId: 'ing-mutton-momo', qty: 3 }, { ingredientId: 'ing-mayo', qty: 20 }, { ingredientId: 'ing-momo-chutney', qty: 25 }, { ingredientId: 'ing-momo-box', qty: 1 }], mods: ['mod-dip'] },
    { id: 'menu-full-momo-platter', name: 'Full Momo Platter (2 Veg + 2 Paneer + 2 Chkn)', category: 'Combos', price: 92, gstRate: 5, hsnCode: '21069099', status: 'Live', isVeg: 0, tag: 'Offer', offerText: 'Platter', image: 'https://images.unsplash.com/photo-1523905330026-b8bd1f5f320e?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-veg-momo', qty: 2 }, { ingredientId: 'ing-paneer-momo', qty: 2 }, { ingredientId: 'ing-chk-momo', qty: 2 }, { ingredientId: 'ing-mayo', qty: 20 }, { ingredientId: 'ing-momo-chutney', qty: 25 }, { ingredientId: 'ing-momo-box', qty: 1 }], mods: ['mod-dip'] },
    { id: 'menu-friendship-combo', name: 'Friendship Combo (Wrap + Sandwich + Fries)', category: 'Combos', price: 380, gstRate: 5, hsnCode: '21069099', status: 'Pending approval', proposedBy: 'Counter', isVeg: 1, tag: 'Offer', offerText: 'Combo', image: 'https://images.unsplash.com/photo-1594212699903-ec8a3eca50f5?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-tortilla', qty: 1 }, { ingredientId: 'ing-paneer-tikka', qty: 50 }, { ingredientId: 'ing-jumbo-bread', qty: 2 }, { ingredientId: 'ing-fries-9mm', qty: 150 }], mods: ['mod-dip', 'mod-carry-bag'] },
    { id: 'menu-4-ka-gang-combo', name: '4 Ka Gang Combo (Wrap + S/W + 6 Momo + 2 Fries)', category: 'Combos', price: 599, gstRate: 5, hsnCode: '21069099', status: 'Pending approval', proposedBy: 'Counter', isVeg: 0, tag: 'Offer', offerText: 'Group Pack', image: 'https://images.unsplash.com/photo-1594212699903-ec8a3eca50f5?auto=format&fit=crop&w=400&q=80', recipe: [{ ingredientId: 'ing-tortilla', qty: 1 }, { ingredientId: 'ing-chk-shawarma', qty: 50 }, { ingredientId: 'ing-jumbo-bread', qty: 2 }, { ingredientId: 'ing-chk-momo', qty: 6 }, { ingredientId: 'ing-fries-9mm', qty: 300 }], mods: ['mod-dip', 'mod-carry-bag'] },
  ];
  const insMenu = db.prepare(
    'INSERT INTO menu_items (id, name, category, price, gst_rate, hsn_code, status, proposed_by, is_veg, image, tag, offer_text, recipe_json, modifiers_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  for (const m of menu) {
    insMenu.run(m.id, m.name, m.category, m.price, m.gstRate, m.hsnCode, m.status, m.proposedBy || null, m.isVeg, m.image || null, m.tag || null, m.offerText || null, JSON.stringify(m.recipe), JSON.stringify(m.mods));
  }

  // Customers
  const insCust = db.prepare(
    'INSERT INTO customers (phone, name, email, address, points, visit_count, total_spent, last_visit_at, in_broadcast_group) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insCust.run('9876543210', 'Rahul Sharma', 'rahul@example.com', 'Indiranagar', 42, 4, 840, todayIso(3), 1);
  insCust.run('9845012345', 'Priya Nair', 'priya@example.com', 'Koramangala', 25, 2, 510, todayIso(5), 1);
  insCust.run('9900112233', 'Arjun Patel', null, null, 12, 1, 245, todayIso(1), 0);

  // Demands
  const insDem = db.prepare(
    'INSERT INTO demands (id, demand_no, from_location_id, supply_source_id, created_at, created_by, status, lines_json, manager_note, reject_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insDem.run('dem-101', 'DEM-101', 'counter-a', 'main-store', todayIso(2), 'Counter', 'Requested', JSON.stringify([
    { ingredientId: 'ing-fries-9mm', ingredientName: 'French Fries 9mm', unit: 'g', demandedQty: 2000 },
    { ingredientId: 'ing-chk-momo', ingredientName: 'Chicken Momo', unit: 'pcs', demandedQty: 30 },
  ]), null, null);
  insDem.run('dem-102', 'DEM-102', 'counter-a', 'main-store', todayIso(4), 'Counter', 'Dispatched', JSON.stringify([
    { ingredientId: 'ing-burger-bun', ingredientName: 'Burger Bun (50g)', unit: 'pcs', demandedQty: 30, approvedQty: 30, dispatchedQty: 30, batchNo: 'BURGER-MS2', expiryDate: offsetDate(5) },
  ]), 'Dispatched with morning van', null);

  // Online Orders
  const insOnl = db.prepare(
    'INSERT INTO online_orders (id, order_no, source, counter_id, created_at, customer_name, customer_phone, customer_email, delivery_address, geotag_url, items_json, total_amount, paid_signal, status, bill_no) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insOnl.run('onl-201', 'WEB-401', 'Website', 'counter-a', todayIso(0), 'Sneha Verma', '9886011223', 'sneha@example.com', '100ft Rd, Indiranagar', 'https://maps.google.com/?q=12.9716,77.6412', JSON.stringify([
    { menuItemId: 'menu-chicken-shawarma-wrap', name: 'Chicken Shawarma Wrap', qty: 1, price: 110 },
    { menuItemId: 'menu-peri-peri-fries', name: 'Peri Peri Fries', qty: 1, price: 164 },
  ]), 287.7, 'Razorpay Webhook Paid', 'New', null);

  // Shift & KV defaults
  const insKv = db.prepare('INSERT INTO app_kv (key, value_json) VALUES (?, ?)');
  insKv.run('shift', JSON.stringify({ isOpen: true, openedAt: todayIso(6), openingCash: 2000 }));
  insKv.run('heldBills', JSON.stringify([]));
  insKv.run('physicalCounts', JSON.stringify({}));

  // Audit
  const insAud = db.prepare(
    'INSERT INTO audit_logs (id, timestamp, actor_role, action, details) VALUES (?, ?, ?, ?, ?)'
  );
  insAud.run('aud-1', todayIso(6), 'Admin', 'Database Initialized', 'SQLite pos.db seeded with Food on Wheels Excel menu & ingredients');
}

// ---------------------------------------------------------------------------
// Auth / staff + Warehouse removal migrations (idempotent, run at every startup)
// ---------------------------------------------------------------------------
const DEFAULT_STAFF = [
  ['counter', '123', 'Counter', 'Counter A', 'counter-a'],
  ['manager', '1234', 'Manager', 'Cart Manager', null],
  ['admin', '9999', 'Admin', 'Owner / Admin', null],
];

export function getAuthMeta(key) {
  const row = db.prepare('SELECT value FROM auth_meta WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function setAuthMeta(key, value) {
  db.prepare('INSERT OR REPLACE INTO auth_meta (key, value) VALUES (?, ?)').run(key, String(value));
}

/** Staff: ensure counter_id column, import legacy kv staff, hash plaintext PINs, drop Warehouse user. */
export function migrateStaffUsers() {
  for (const col of [
    'counter_id TEXT',
    'weak_pin INTEGER NOT NULL DEFAULT 0',
    'must_change INTEGER',
    'profile_json TEXT',
  ]) {
    try {
      db.exec(`ALTER TABLE staff_users ADD COLUMN ${col};`);
    } catch {
      // already exists
    }
  }

  // Import legacy staffUsers blob from app_kv (client-managed) then remove it.
  const kvRow = db.prepare("SELECT value_json FROM app_kv WHERE key = 'staffUsers'").get();
  if (kvRow) {
    try {
      const legacy = JSON.parse(kvRow.value_json);
      if (Array.isArray(legacy)) {
        const upsert = db.prepare(
          'INSERT OR REPLACE INTO staff_users (user_id, password, role, display_name, counter_id, profile_json) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for (const u of legacy) {
          if (!u?.userId || !u?.role) continue;
          const pin = String(u.password ?? '').replace(/\D/g, '') || '123456';
          upsert.run(String(u.userId).trim().toLowerCase(), pin, u.role, u.displayName || u.userId, u.counterId || null, JSON.stringify({ phone: u.phone, assignedCounterIds: u.assignedCounterIds, shiftName: u.shiftName, managerId: u.managerId }));
        }
      }
    } catch {
      // ignore malformed legacy data
    }
    db.prepare("DELETE FROM app_kv WHERE key = 'staffUsers'").run();
  }

  // Remove Warehouse login
  db.prepare("DELETE FROM staff_users WHERE LOWER(user_id) = 'warehouse' OR role = 'Warehouse'").run();

  // Seed defaults only when there is no account for that role
  const hasRole = db.prepare('SELECT 1 FROM staff_users WHERE role = ? LIMIT 1');
  const ins = db.prepare(
    'INSERT OR IGNORE INTO staff_users (user_id, password, role, display_name, counter_id) VALUES (?, ?, ?, ?, ?)'
  );
  for (const [uid, pin, role, name, counterId] of DEFAULT_STAFF) {
    if (!hasRole.get(role)) ins.run(uid, pin, role, name, counterId);
  }

  // Legacy default migration
  db.prepare("UPDATE staff_users SET password = '9999' WHERE LOWER(user_id) = 'admin' AND password = 'admin123'").run();

  // Hash every remaining plaintext PIN
  const rows = db.prepare('SELECT user_id, password FROM staff_users').all();
  const upd = db.prepare('UPDATE staff_users SET password = ?, weak_pin = ? WHERE user_id = ?');
  for (const r of rows) {
    if (!isHashed(r.password)) {
      upd.run(hashPin(r.password), String(r.password).length < 6 ? 1 : 0, r.user_id);
    }
  }
  // Owner must replace the shipped default Admin PIN on first login
  db.prepare("UPDATE staff_users SET must_change = 1 WHERE LOWER(user_id) = 'admin' AND weak_pin = 1 AND must_change IS NULL").run();
}

/** Warehouse stock location -> Main Store. Safe to run repeatedly. */
export function purgeWarehouseData() {
  db.prepare("UPDATE stock_batches SET location_id = 'main-store' WHERE location_id = 'warehouse'").run();
  db.prepare("UPDATE demands SET supply_source_id = 'main-store' WHERE supply_source_id = 'warehouse'").run();
  db.prepare("UPDATE demands SET from_location_id = 'main-store' WHERE from_location_id = 'warehouse'").run();
  const locRow = db.prepare("SELECT value_json FROM app_kv WHERE key = 'locations'").get();
  if (locRow) {
    try {
      const locs = JSON.parse(locRow.value_json);
      if (Array.isArray(locs)) {
        const cleaned = locs.filter((l) => l?.id !== 'warehouse' && l?.type !== 'Warehouse');
        if (cleaned.length !== locs.length) {
          db.prepare("UPDATE app_kv SET value_json = ? WHERE key = 'locations'").run(JSON.stringify(cleaned));
        }
      }
    } catch {
      // ignore
    }
  }
}

/** Same cleanup for an in-memory state payload (backup restore / cloud pull / client sync). */
export function sanitizeIncomingState(s) {
  if (!s || typeof s !== 'object') return s;
  const fix = (id) => (id === 'warehouse' ? 'main-store' : id);
  if (Array.isArray(s.batches)) s.batches = s.batches.map((b) => ({ ...b, locationId: fix(b.locationId) }));
  if (Array.isArray(s.demands)) {
    s.demands = s.demands.map((d) => ({
      ...d,
      supplySourceId: fix(d.supplySourceId),
      fromLocationId: fix(d.fromLocationId),
    }));
  }
  if (Array.isArray(s.locations)) {
    s.locations = s.locations.filter((l) => l?.id !== 'warehouse' && l?.type !== 'Warehouse');
  }
  // Staff accounts are server-owned; never accept them from client payloads.
  delete s.staffUsers;
  return s;
}
