import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.DATABASE_URL;
const DATA_DIR = process.env.PHOENIX_DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const TABLES = ['users', 'checkins', 'journal'];

export function todayKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function uid() {
  return crypto.randomUUID();
}

// ---------- Postgres backend (DATABASE_URL set) -------------------------------

let poolPromise = null;
async function pg() {
  if (!poolPromise) {
    poolPromise = import('pg').then(({ Pool }) => new Pool({ connectionString: DATABASE_URL }));
  }
  return poolPromise;
}

async function ensureSchema() {
  const p = await pg();
  await p.query(`
    CREATE TABLE IF NOT EXISTS users    (id TEXT PRIMARY KEY, data JSONB NOT NULL);
    CREATE TABLE IF NOT EXISTS checkins (id TEXT PRIMARY KEY, data JSONB NOT NULL);
    CREATE TABLE IF NOT EXISTS journal  (id TEXT PRIMARY KEY, data JSONB NOT NULL);
  `);
}

let schemaReady = false;

export async function initDb() {
  if (!DATABASE_URL) return;
  await ensureSchema();
  schemaReady = true;
}

async function pgLoad() {
  const p = await pg();
  if (!schemaReady) {
    await ensureSchema();
    schemaReady = true;
  }
  const db = { users: {}, checkins: {}, journal: {} };
  for (const t of TABLES) {
    const { rows } = await p.query(`SELECT id, data FROM ${t}`);
    for (const r of rows) db[t][r.id] = r.data;
  }
  return db;
}

async function pgSave(db) {
  const p = await pg();
  for (const t of TABLES) {
    for (const [id, data] of Object.entries(db[t])) {
      await p.query(
        `INSERT INTO ${t} (id, data) VALUES ($1, $2)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
        [id, JSON.stringify(data)]
      );
    }
  }
}

// ---------- JSON file backend (local dev fallback) ----------------------------

function emptyDb() {
  return { users: {}, checkins: {}, journal: {} };
}

function jsonLoad() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return emptyDb();
  }
}

function jsonSave(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

// ---------- public API ---------------------------------------------------------

export async function getDb() {
  return DATABASE_URL ? pgLoad() : jsonLoad();
}

// serialize mutations to prevent lost-update races under concurrent writes
let writeQueue = Promise.resolve();

export function mutate(fn) {
  const run = writeQueue.then(async () => {
    const db = await getDb();
    const result = fn(db);
    if (DATABASE_URL) await pgSave(db);
    else jsonSave(db);
    return result;
  });
  writeQueue = run.catch(() => {});
  return run;
}
