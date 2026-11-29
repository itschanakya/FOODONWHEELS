import 'dotenv/config';
import mysql from 'mysql2/promise';

const DATABASE_URL = process.env.DATABASE_URL?.trim() || '';

let pool = null;
let initialized = false;

export function isCloudConfigured() {
  return Boolean(DATABASE_URL);
}

async function getPool() {
  if (!DATABASE_URL) return null;
  if (!pool) {
    pool = mysql.createPool({
      uri: DATABASE_URL,
      waitForConnections: true,
      connectionLimit: 4,
      ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    });
  }
  if (!initialized) {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS pos_cloud_state (
        id VARCHAR(64) PRIMARY KEY,
        state_json LONGTEXT NOT NULL,
        updated_at VARCHAR(64) NOT NULL
      )
    `);
    initialized = true;
  }
  return pool;
}

export async function pullCloudState() {
  const p = await getPool();
  if (!p) return null;
  const [rows] = await p.execute(
    'SELECT state_json, updated_at FROM pos_cloud_state WHERE id = ?',
    ['main']
  );
  if (!rows || rows.length === 0) return null;
  return {
    state: JSON.parse(rows[0].state_json),
    updatedAt: String(rows[0].updated_at || ''),
  };
}

export async function pushCloudState(state, updatedAt = new Date().toISOString()) {
  const p = await getPool();
  if (!p) return false;
  const json = JSON.stringify(state);
  await p.execute(
    `INSERT INTO pos_cloud_state (id, state_json, updated_at)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE state_json = VALUES(state_json), updated_at = VALUES(updated_at)`,
    ['main', json, updatedAt]
  );
  return true;
}
