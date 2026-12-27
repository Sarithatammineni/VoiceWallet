import { dayDiff, entryToApi, nowISO, txnToApi } from './util.js';

const STOP_WORDS = new Set([
  'upi', 'pos', 'p2m', 'p2a', 'payment', 'payments', 'txn', 'transaction', 'ref', 'neft', 'imps',
  'rtgs', 'card', 'debit', 'credit', 'bank', 'ltd', 'pvt', 'limited', 'private', 'india', 'online',
  'transfer', 'sent', 'received', 'from', 'for', 'the', 'and', 'via', 'dr', 'cr', 'atm', 'inb',
  'ach', 'nach', 'ecs', 'bill', 'pay', 'paid', 'to', 'of', 'at', 'in', 'on', 'by', 'with', 'txnref',
]);

function tokenize(text) {
  const tokens = String(text ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  return [...new Set(tokens)];
}

export function merchantScore(entry, txn) {
  const a = tokenize(`${entry.merchant} ${entry.category}`);
  const b = tokenize(txn.description);
  if (!a.length || !b.length) return 0;
  let shared = 0;
  for (const token of a) {
    if (b.some((t) => t === token || (token.length >= 4 && (t.includes(token) || token.includes(t))))) {
      shared += 1;
    }
  }
  let score = shared / Math.max(a.length, b.length);
  const merchant = String(entry.merchant ?? '').trim().toLowerCase();
  const desc = String(txn.description ?? '').toLowerCase();
  if (merchant.length >= 3 && desc.includes(merchant)) score += 0.75;
  return score;
}

function eligible(entryRow, txn, rejections) {
  return (
    entryRow.amount_paise === txn.amount_paise &&
    Math.abs(dayDiff(entryRow.spent_on, txn.txn_date)) <= 1 &&
    !rejections.has(`${txn.id}:${entryRow.id}`)
  );
}

/**
 * Link exact same-day, same-amount debits to entries (one-to-one).
 * Ignored and manually matched transactions are preserved. Pairs with a
 * one-day gap are left unlinked so the user can decide on them.
 */
export function recomputeMatches(db, userId) {
  db.prepare(
    "UPDATE transactions SET matched_entry_id = NULL, status = 'unmatched', match_type = NULL WHERE user_id = ? AND status = 'matched' AND match_type = 'auto'"
  ).run(userId);

  db.prepare(
    `UPDATE transactions SET matched_entry_id = NULL, status = 'unmatched', match_type = NULL
     WHERE user_id = ? AND status = 'matched'
       AND (matched_entry_id IS NULL OR NOT EXISTS (
         SELECT 1 FROM entries e WHERE e.id = transactions.matched_entry_id AND e.user_id = transactions.user_id
       ))`
  ).run(userId);

  const txns = db
    .prepare("SELECT * FROM transactions WHERE user_id = ? AND status = 'unmatched' ORDER BY txn_date ASC, id ASC")
    .all(userId);
  if (!txns.length) return;

  const entries = db
    .prepare('SELECT id, amount_paise, merchant, category, spent_on, created_at FROM entries WHERE user_id = ? ORDER BY id ASC')
    .all(userId);
  if (!entries.length) return;

  const used = new Set(
    db
      .prepare("SELECT matched_entry_id FROM transactions WHERE user_id = ? AND status = 'matched' AND matched_entry_id IS NOT NULL")
      .all(userId)
      .map((r) => r.matched_entry_id)
  );

  const link = db.prepare(
    "UPDATE transactions SET matched_entry_id = ?, status = 'matched', match_type = 'auto' WHERE id = ? AND user_id = ?"
  );

  for (const txn of txns) {
    const candidates = entries
      .filter((e) => !used.has(e.id) && e.amount_paise === txn.amount_paise && dayDiff(e.spent_on, txn.txn_date) === 0)
      .map((e) => ({ entry: e, score: merchantScore(e, txn) }))
      .sort((a, b) => b.score - a.score || a.entry.id - b.entry.id);
    if (!candidates.length) continue;
    const chosen = candidates[0].entry;
    link.run(chosen.id, txn.id, userId);
    used.add(chosen.id);
  }
}

/**
 * Returns unmatched debits and uncertain pairs for the Missed screen.
 * Each entry and each transaction appears at most once as a candidate.
 */
export function getMissed(db, userId) {
  recomputeMatches(db, userId);

  const txns = db
    .prepare("SELECT * FROM transactions WHERE user_id = ? AND status = 'unmatched' ORDER BY txn_date DESC, id DESC")
    .all(userId);
  const entries = db
    .prepare('SELECT * FROM entries WHERE user_id = ? ORDER BY spent_on DESC, id DESC')
    .all(userId);

  const used = new Set(
    db
      .prepare("SELECT matched_entry_id FROM transactions WHERE user_id = ? AND status = 'matched' AND matched_entry_id IS NOT NULL")
      .all(userId)
      .map((r) => r.matched_entry_id)
  );
  const freeEntries = entries.filter((e) => !used.has(e.id));

  const rejections = new Set(
    db
      .prepare('SELECT txn_id, entry_id FROM match_rejections WHERE user_id = ?')
      .all(userId)
      .map((r) => `${r.txn_id}:${r.entry_id}`)
  );

  const uncertain = [];
  const unmatched = [];

  for (const txn of txns) {
    const candidates = freeEntries
      .filter((e) => eligible(e, txn, rejections))
      .map((e) => ({ entry: e, gap: Math.abs(dayDiff(e.spent_on, txn.txn_date)), score: merchantScore(e, txn) }))
      .sort((a, b) => a.gap - b.gap || b.score - a.score || a.entry.id - b.entry.id);

    if (candidates.length) {
      uncertain.push({
        transaction: txnToApi(txn),
        candidates: candidates.slice(0, 3).map((c) => ({
          entry: entryToApi(c.entry),
          date_gap_days: c.gap,
          score: Number(c.score.toFixed(2)),
        })),
        extra_candidates: Math.max(0, candidates.length - 3),
      });
    } else {
      unmatched.push(txnToApi(txn));
    }
  }

  return {
    uncertain,
    unmatched,
    counts: {
      uncertain: uncertain.length,
      unmatched: unmatched.length,
      total: uncertain.length + unmatched.length,
    },
  };
}

export function ignoreTransaction(db, userId, txnId) {
  const txn = db.prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?').get(txnId, userId);
  if (!txn) return null;
  if (txn.status === 'ignored') return txn;
  db.prepare(
    "UPDATE transactions SET status = 'ignored', matched_entry_id = NULL, match_type = NULL WHERE id = ? AND user_id = ?"
  ).run(txnId, userId);
  recomputeMatches(db, userId);
  return db.prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?').get(txnId, userId);
}

/** Confirm that an uncertain bank debit is the same as one diary entry. */
export function confirmManualMatch(db, userId, txnId, entryId) {
  const txn = db.prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?').get(txnId, userId);
  if (!txn) return { error: 'not_found', message: 'That bank debit was not found.' };
  if (txn.status !== 'unmatched') return { error: 'not_available', message: 'That bank debit is already handled.' };

  const entry = db.prepare('SELECT * FROM entries WHERE id = ? AND user_id = ?').get(entryId, userId);
  if (!entry) return { error: 'entry_not_found', message: 'That diary entry was not found.' };
  if (entry.amount_paise !== txn.amount_paise) {
    return { error: 'amount_mismatch', message: 'The amounts do not match.' };
  }
  if (Math.abs(dayDiff(entry.spent_on, txn.txn_date)) > 1) {
    return { error: 'date_mismatch', message: 'The dates are more than one day apart.' };
  }
  const taken = db
    .prepare("SELECT id FROM transactions WHERE user_id = ? AND status = 'matched' AND matched_entry_id = ?")
    .get(userId, entryId);
  if (taken) return { error: 'entry_taken', message: 'That diary entry is already matched to another debit.' };

  db.prepare(
    "UPDATE transactions SET matched_entry_id = ?, status = 'matched', match_type = 'manual' WHERE id = ? AND user_id = ?"
  ).run(entryId, txnId, userId);
  recomputeMatches(db, userId);
  return { ok: true };
}

/** Reject every current candidate for this debit, so it becomes a plain missed debit. */
export function rejectCandidates(db, userId, txnId) {
  const txn = db.prepare("SELECT * FROM transactions WHERE id = ? AND user_id = ? AND status = 'unmatched'").get(txnId, userId);
  if (!txn) return { error: 'not_found' };
  const before = getMissed(db, userId);
  const uncertain = before.uncertain.find((u) => u.transaction.id === txn.id);
  if (!uncertain) return { ok: true };
  const insert = db.prepare(
    'INSERT OR IGNORE INTO match_rejections (user_id, txn_id, entry_id, created_at) VALUES (?, ?, ?, ?)'
  );
  const createdAt = nowISO();
  for (const c of uncertain.candidates) insert.run(userId, txnId, c.entry.id, createdAt);
  return { ok: true };
}

/** Try to link one freshly created entry to a bank debit the user started from. */
export function linkEntryToTransaction(db, userId, txnId, entryRow) {
  const txn = db.prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?').get(txnId, userId);
  if (!txn || txn.status === 'ignored' || txn.status === 'matched') return false;
  if (txn.amount_paise !== entryRow.amount_paise) return false;
  if (Math.abs(dayDiff(entryRow.spent_on, txn.txn_date)) > 1) return false;
  db.prepare(
    "UPDATE transactions SET matched_entry_id = ?, status = 'matched', match_type = 'manual' WHERE id = ? AND user_id = ?"
  ).run(entryRow.id, txnId, userId);
  return true;
}
