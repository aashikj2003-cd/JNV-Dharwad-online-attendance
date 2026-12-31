// Cloud storage: a Postgres database (Neon). A local file is used only for testing on your PC.
const fs = require('fs');
const cache = new Map();           // reading from memory keeps the free database mostly asleep
let pool = null, local = {};
const FILE = process.env.DATA_FILE || 'data.json';

async function init() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    const url = new URL(process.env.DATABASE_URL);
    url.searchParams.delete('sslmode');
    pool = new Pool({ connectionString: url.toString(), ssl: { rejectUnauthorized: true },
      max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 15000 });
    pool.on('error', e => console.error('database connection closed:', e.message));
    await pool.query('CREATE TABLE IF NOT EXISTS kv (k text PRIMARY KEY, v jsonb NOT NULL)');
  } else {
    if (process.env.RENDER) throw new Error('DATABASE_URL is missing: data would be lost on Render');
    if (fs.existsSync(FILE)) local = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  }
}
async function get(k) {
  if (!cache.has(k)) {
    const v = pool ? (await pool.query('SELECT v FROM kv WHERE k=$1', [k])).rows[0]?.v : local[k];
    cache.set(k, v === undefined ? null : v);
  }
  return structuredClone(cache.get(k));
}
async function set(k, v) {
  if (pool) await pool.query('INSERT INTO kv (k,v) VALUES ($1,$2) ON CONFLICT (k) DO UPDATE SET v=$2', [k, JSON.stringify(v)]);
  else { local[k] = v; fs.writeFileSync(FILE, JSON.stringify(local)); }
  cache.set(k, structuredClone(v));      // only after the save worked
}
async function del(k) {
  if (pool) await pool.query('DELETE FROM kv WHERE k=$1', [k]);
  else { delete local[k]; fs.writeFileSync(FILE, JSON.stringify(local)); }
  cache.delete(k);
}
async function keys(prefix) {
  if (pool) return (await pool.query('SELECT k FROM kv WHERE k LIKE $1', [prefix + '%'])).rows.map(r => r.k);
  return Object.keys(local).filter(k => k.startsWith(prefix));
}
module.exports = { init, get, set, del, keys };
