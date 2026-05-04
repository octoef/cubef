import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = resolve(__dirname, 'schema.sql');

let db = null;

export function getDb() {
  if (db) return db;
  const path = process.env.CUBEF_DB ?? resolve(__dirname, '..', 'cube.db');
  db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(readFileSync(SCHEMA_PATH, 'utf-8'));
  migrate(db);
  return db;
}

function migrate(db) {
  const cols = db.prepare("PRAGMA table_info(solves)").all().map((r) => r.name);
  for (const col of ['cross_ms', 'f2l_ms', 'oll_ms']) {
    if (!cols.includes(col)) db.exec(`ALTER TABLE solves ADD COLUMN ${col} INTEGER`);
  }
}
