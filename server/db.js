import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { nowISO } from './util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DB_PATH = path.join(__dirname, '..', 'data', 'spendsay.db');

export const DEFAULT_CATEGORIES = [
  { name: 'Food', icon: 'utensils', color: '#F7B267' },
  { name: 'Transport', icon: 'bus', color: '#79C2C0' },
  { name: 'Shopping', icon: 'shopping-bag', color: '#E7A6D9' },
  { name: 'Bills', icon: 'receipt', color: '#B8A1E3' },
  { name: 'Health', icon: 'heart-pulse', color: '#C5DD8B' },
  { name: 'Fun', icon: 'clapperboard', color: '#FF9F8A' },
  { name: 'Education', icon: 'book-open', color: '#8FB8E8' },
  { name: 'Other', icon: 'shapes', color: '#D9C7A6' },
];

export const CATEGORY_PALETTE = [
  '#F7B267', '#79C2C0', '#E7A6D9', '#B8A1E3', '#C5DD8B',
  '#FF9F8A', '#8FB8E8', '#D9C7A6', '#F4C95D', '#A8D5BA',
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'te', 'hi')),
  monthly_budget_paise INTEGER NOT NULL DEFAULT 0 CHECK (monthly_budget_paise >= 0),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL COLLATE NOCASE,
  icon TEXT NOT NULL DEFAULT 'shapes',
  color TEXT NOT NULL DEFAULT '#D9C7A6',
  created_at TEXT NOT NULL,
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  category TEXT NOT NULL,
  merchant TEXT NOT NULL,
  spent_on TEXT NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi', 'card')),
  source TEXT NOT NULL DEFAULT 'voice',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_entries_user_date ON entries(user_id, spent_on);
CREATE INDEX IF NOT EXISTS idx_entries_user_amount ON entries(user_id, amount_paise);

CREATE TABLE IF NOT EXISTS statements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  file_hash TEXT NOT NULL,
  account_masked TEXT NOT NULL DEFAULT '••••',
  imported_at TEXT NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0,
  debit_rows INTEGER NOT NULL DEFAULT 0,
  credit_rows INTEGER NOT NULL DEFAULT 0,
  duplicate_rows INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, file_hash)
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  statement_id INTEGER NOT NULL REFERENCES statements(id) ON DELETE CASCADE,
  txn_date TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  description TEXT NOT NULL,
  reference TEXT,
  account_masked TEXT NOT NULL DEFAULT '••••',
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unmatched' CHECK (status IN ('unmatched', 'matched', 'ignored')),
  matched_entry_id INTEGER REFERENCES entries(id) ON DELETE SET NULL,
  match_type TEXT CHECK (match_type IN ('auto', 'manual')),
  created_at TEXT NOT NULL,
  UNIQUE (user_id, fingerprint)
);
CREATE INDEX IF NOT EXISTS idx_txn_user_status ON transactions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_txn_user_amount ON transactions(user_id, amount_paise);
CREATE INDEX IF NOT EXISTS idx_txn_entry ON transactions(matched_entry_id);

CREATE TABLE IF NOT EXISTS match_rejections (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  txn_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (txn_id, entry_id)
);
`;

export function createDb(dbPath = DEFAULT_DB_PATH) {
  const resolved = dbPath === ':memory:' ? dbPath : path.resolve(dbPath);
  if (resolved !== ':memory:') {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }
  const db = new DatabaseSync(resolved);
  db.exec('PRAGMA foreign_keys = ON;');
  if (resolved !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

export function seedCategories(db, userId) {
  const insert = db.prepare(
    'INSERT INTO categories (user_id, name, icon, color, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  const createdAt = nowISO();
  for (const c of DEFAULT_CATEGORIES) {
    insert.run(userId, c.name, c.icon, c.color, createdAt);
  }
}

export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors so the original error is reported.
    }
    throw err;
  }
}
