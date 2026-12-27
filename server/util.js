import crypto from 'node:crypto';

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function httpError(status, code, message, extra = {}) {
  return new HttpError(status, code, message, extra);
}

const IST_OFFSET_MS = 330 * 60 * 1000;

/** Current calendar date in Asia/Kolkata (India has no daylight saving). */
export function todayIST() {
  return new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function nowISO() {
  return new Date().toISOString();
}

export function isValidISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function addDaysISO(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Whole days between two ISO dates: b - a. */
export function dayDiff(a, b) {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

export function monthKey(iso = todayIST()) {
  return iso.slice(0, 7);
}

export function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return dt.toISOString().slice(0, 7);
}

/** Parse a rupee value into integer paise. Keeps a leading minus sign. */
export function parseAmountToPaise(input) {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 100);
  }
  let s = String(input).trim();
  if (!s || s === '-' || s === '—') return null;
  let sign = 1;
  if (/^\(.*\)$/.test(s)) {
    sign = -1;
    s = s.slice(1, -1);
  }
  s = s.replace(/(?:₹|rs\.?|inr|rupees?|రూ\.?|रुपये?|रु\.?)/gi, '').replace(/[,\s]/g, '');
  if (s.endsWith('-')) {
    sign = -1;
    s = s.slice(0, -1);
  }
  if (s.startsWith('-')) {
    sign *= -1;
    s = s.slice(1);
  }
  if (s.startsWith('+')) s = s.slice(1);
  if (!/^\d+(?:\.\d{1,2})?$/.test(s)) return null;
  const paise = Math.round(Number(s) * 100);
  if (!Number.isSafeInteger(paise) || paise === 0) return null;
  return sign * paise;
}

export function maskAccount(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return `•••• ${digits.slice(-4)}`;
}

export function hashHex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function normalizeWhitespace(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (m) => `\\${m}`);
}

export function csvEscape(value) {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function entryToApi(row) {
  return {
    id: row.id,
    amount: row.amount_paise / 100,
    category: row.category,
    merchant: row.merchant,
    date: row.spent_on,
    payment_method: row.payment_method,
    source: row.source,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function txnToApi(row) {
  return {
    id: row.id,
    date: row.txn_date,
    amount: row.amount_paise / 100,
    description: row.description,
    reference: row.reference || null,
    account_masked: row.account_masked || '••••',
    status: row.status,
    matched_entry_id: row.matched_entry_id ?? null,
    statement_id: row.statement_id,
  };
}
