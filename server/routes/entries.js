import express from 'express';
import { requireAuth } from '../auth.js';
import { withTransaction } from '../db.js';
import { PAYMENT_METHODS } from '../extract.js';
import {
  confirmManualMatch,
  getMissed,
  ignoreTransaction,
  linkEntryToTransaction,
  merchantScore,
  recomputeMatches,
  rejectCandidates,
} from '../matching.js';
import {
  dayDiff,
  entryToApi,
  escapeLike,
  httpError,
  isValidISODate,
  monthKey,
  normalizeWhitespace,
  nowISO,
  parseAmountToPaise,
  shiftMonth,
  todayIST,
} from '../util.js';

const SOURCES = new Set(['voice', 'typed', 'manual', 'missed']);

function optionalId(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function categoryName(db, userId, rawCategory) {
  const wanted = normalizeWhitespace(rawCategory);
  if (!wanted) return null;
  const row = db
    .prepare('SELECT name FROM categories WHERE user_id = ? AND name = ? COLLATE NOCASE')
    .get(userId, wanted);
  return row ? row.name : null;
}

function validateNewEntry(db, userId, raw, index, defaultSource) {
  const prefix = `Entry ${index + 1}: `;
  if (!raw || typeof raw !== 'object') throw httpError(400, 'INVALID_ENTRY', `${prefix}the entry is missing.`);

  const amountPaise = parseAmountToPaise(raw.amount);
  if (amountPaise === null || amountPaise <= 0) {
    throw httpError(400, 'INVALID_ENTRY', `${prefix}enter an amount greater than zero.`);
  }
  const category = categoryName(db, userId, raw.category);
  if (!category) throw httpError(400, 'INVALID_ENTRY', `${prefix}choose a category from your list.`);
  const merchant = normalizeWhitespace(raw.merchant).slice(0, 80);
  if (!merchant) throw httpError(400, 'INVALID_ENTRY', `${prefix}enter a merchant or item name.`);
  if (!isValidISODate(raw.date)) throw httpError(400, 'INVALID_ENTRY', `${prefix}choose a valid date.`);
  if (!PAYMENT_METHODS.includes(raw.payment_method)) {
    throw httpError(400, 'INVALID_ENTRY', `${prefix}choose cash, UPI or card.`);
  }
  const source = SOURCES.has(raw.source) ? raw.source : defaultSource;
  return {
    amountPaise,
    category,
    merchant,
    date: raw.date,
    payment_method: raw.payment_method,
    source,
  };
}

export function entriesRouter(db) {
  const router = express.Router();

  // ---------- Home summary ----------
  router.get('/summary', requireAuth, (req, res) => {
    const userId = req.user.id;
    const today = todayIST();
    const month = monthKey(today);

    const todayRow = db
      .prepare('SELECT COUNT(*) AS count, COALESCE(SUM(amount_paise), 0) AS total FROM entries WHERE user_id = ? AND spent_on = ?')
      .get(userId, today);
    const monthRow = db
      .prepare('SELECT COUNT(*) AS count, COALESCE(SUM(amount_paise), 0) AS total FROM entries WHERE user_id = ? AND substr(spent_on, 1, 7) = ?')
      .get(userId, month);
    const recent = db
      .prepare('SELECT * FROM entries WHERE user_id = ? ORDER BY spent_on DESC, created_at DESC, id DESC LIMIT 5')
      .all(userId);
    const totalEntries = db.prepare('SELECT COUNT(*) AS c FROM entries WHERE user_id = ?').get(userId).c;
    const budget = db.prepare('SELECT monthly_budget_paise FROM users WHERE id = ?').get(userId)?.monthly_budget_paise || 0;
    const missed = getMissed(db, userId);

    res.json({
      today,
      month,
      todayTotal: todayRow.total / 100,
      todayCount: todayRow.count,
      monthTotal: monthRow.total / 100,
      monthCount: monthRow.count,
      budget: {
        monthly: budget / 100,
        spent: monthRow.total / 100,
        month,
      },
      recentEntries: recent.map(entryToApi),
      missedCounts: missed.counts,
      totalEntries,
    });
  });

  // ---------- Diary entries ----------
  router.get('/entries', requireAuth, (req, res) => {
    const userId = req.user.id;
    const where = ['user_id = ?'];
    const params = [userId];

    const { from, to, category, search } = req.query;
    if (from) {
      if (!isValidISODate(String(from))) throw httpError(400, 'INVALID_FILTER', 'The start date is not valid.');
      where.push('spent_on >= ?');
      params.push(String(from));
    }
    if (to) {
      if (!isValidISODate(String(to))) throw httpError(400, 'INVALID_FILTER', 'The end date is not valid.');
      where.push('spent_on <= ?');
      params.push(String(to));
    }
    if (category && category !== 'All') {
      where.push('category = ?');
      params.push(String(category));
    }
    if (search) {
      const q = String(search).trim().slice(0, 80);
      if (q) {
        const like = `%${escapeLike(q)}%`;
        where.push("(merchant LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\')");
        params.push(like, like);
      }
    }
    const limitRaw = Number(req.query.limit);
    const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 1000) : 500;

    const rows = db
      .prepare(`SELECT * FROM entries WHERE ${where.join(' AND ')} ORDER BY spent_on DESC, created_at DESC, id DESC LIMIT ?`)
      .all(...params, limit);
    res.json({ entries: rows.map(entryToApi), count: rows.length });
  });

  router.post('/entries', requireAuth, (req, res) => {
    const userId = req.user.id;
    const body = req.body || {};
    const rawList = body.entries;
    if (!Array.isArray(rawList) || rawList.length === 0) {
      throw httpError(400, 'INVALID_ENTRY', 'There are no entries to save.');
    }
    if (rawList.length > 30) throw httpError(400, 'INVALID_ENTRY', 'Save up to 30 entries at a time.');

    const defaultSource = body.source === 'missed' ? 'missed' : 'voice';
    const matchTxnId = optionalId(body.matchTransactionId);
    let matchTxn = null;
    if (matchTxnId) {
      matchTxn = db.prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?').get(matchTxnId, userId);
      if (!matchTxn) throw httpError(404, 'TXN_NOT_FOUND', 'That bank debit was not found.');
      if (matchTxn.status !== 'unmatched') {
        throw httpError(409, 'TXN_ALREADY_HANDLED', 'That bank debit is already matched or ignored.');
      }
    }

    const inputs = rawList.map((raw, i) => validateNewEntry(db, userId, raw, i, defaultSource));

    let linked = false;
    const ids = [];
    withTransaction(db, () => {
      const now = nowISO();
      const insert = db.prepare(
        `INSERT INTO entries (user_id, amount_paise, category, merchant, spent_on, payment_method, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const entry of inputs) {
        const info = insert.run(
          userId,
          entry.amountPaise,
          entry.category,
          entry.merchant,
          entry.date,
          entry.payment_method,
          entry.source,
          now,
          now
        );
        ids.push(Number(info.lastInsertRowid));
      }

      if (matchTxn) {
        const rows = ids.map((id) => db.prepare('SELECT * FROM entries WHERE id = ?').get(id));
        const eligible = rows
          .filter((r) => r.amount_paise === matchTxn.amount_paise && Math.abs(dayDiff(r.spent_on, matchTxn.txn_date)) <= 1)
          .sort(
            (a, b) =>
              Math.abs(dayDiff(a.spent_on, matchTxn.txn_date)) - Math.abs(dayDiff(b.spent_on, matchTxn.txn_date)) ||
              merchantScore(b, matchTxn) - merchantScore(a, matchTxn) ||
              a.id - b.id
          );
        if (eligible[0]) linked = linkEntryToTransaction(db, userId, matchTxn.id, eligible[0]);
      }
      recomputeMatches(db, userId);
    });

    const created = ids.map((id) => entryToApi(db.prepare('SELECT * FROM entries WHERE id = ?').get(id)));
    let matchWarning = null;
    if (matchTxnId && !linked) {
      matchWarning = 'Saved, but this entry did not match the bank debit. The amount must be equal and the dates can differ by at most one day.';
    }
    res.status(201).json({
      entries: created,
      matched: matchTxnId ? linked : null,
      matchWarning,
    });
  });

  router.patch('/entries/:id', requireAuth, (req, res) => {
    const userId = req.user.id;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM entries WHERE id = ? AND user_id = ?').get(id, userId);
    if (!existing) throw httpError(404, 'ENTRY_NOT_FOUND', 'That diary entry was not found.');
    const body = req.body || {};

    let amountPaise = existing.amount_paise;
    let category = existing.category;
    let merchant = existing.merchant;
    let date = existing.spent_on;
    let paymentMethod = existing.payment_method;

    if (body.amount !== undefined) {
      const parsed = parseAmountToPaise(body.amount);
      if (parsed === null || parsed <= 0) throw httpError(400, 'INVALID_ENTRY', 'Enter an amount greater than zero.');
      amountPaise = parsed;
    }
    if (body.category !== undefined) {
      const resolved = categoryName(db, userId, body.category);
      if (!resolved) throw httpError(400, 'INVALID_ENTRY', 'Choose a category from your list.');
      category = resolved;
    }
    if (body.merchant !== undefined) {
      const m = normalizeWhitespace(body.merchant).slice(0, 80);
      if (!m) throw httpError(400, 'INVALID_ENTRY', 'Enter a merchant or item name.');
      merchant = m;
    }
    if (body.date !== undefined) {
      if (!isValidISODate(body.date)) throw httpError(400, 'INVALID_ENTRY', 'Choose a valid date.');
      date = body.date;
    }
    if (body.payment_method !== undefined) {
      if (!PAYMENT_METHODS.includes(body.payment_method)) {
        throw httpError(400, 'INVALID_ENTRY', 'Choose cash, UPI or card.');
      }
      paymentMethod = body.payment_method;
    }

    withTransaction(db, () => {
      const linkedTxns = db
        .prepare("SELECT * FROM transactions WHERE user_id = ? AND matched_entry_id = ? AND status = 'matched'")
        .all(userId, id);
      for (const txn of linkedTxns) {
        const stillValid = txn.amount_paise === amountPaise && Math.abs(dayDiff(date, txn.txn_date)) <= 1;
        if (!stillValid) {
          db.prepare(
            "UPDATE transactions SET matched_entry_id = NULL, status = 'unmatched', match_type = NULL WHERE id = ? AND user_id = ?"
          ).run(txn.id, userId);
        }
      }
      db.prepare(
        `UPDATE entries SET amount_paise = ?, category = ?, merchant = ?, spent_on = ?, payment_method = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      ).run(amountPaise, category, merchant, date, paymentMethod, nowISO(), id, userId);
      recomputeMatches(db, userId);
    });

    const updated = db.prepare('SELECT * FROM entries WHERE id = ? AND user_id = ?').get(id, userId);
    res.json({ entry: entryToApi(updated) });
  });

  router.delete('/entries/:id', requireAuth, (req, res) => {
    const userId = req.user.id;
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM entries WHERE id = ? AND user_id = ?').get(id, userId);
    if (!existing) throw httpError(404, 'ENTRY_NOT_FOUND', 'That diary entry was not found.');

    withTransaction(db, () => {
      db.prepare(
        "UPDATE transactions SET matched_entry_id = NULL, status = 'unmatched', match_type = NULL WHERE user_id = ? AND matched_entry_id = ?"
      ).run(userId, id);
      db.prepare('DELETE FROM entries WHERE id = ? AND user_id = ?').run(id, userId);
      recomputeMatches(db, userId);
    });
    res.json({ ok: true });
  });

  // ---------- Missed expenses ----------
  router.get('/transactions/missed', requireAuth, (req, res) => {
    res.json(getMissed(db, req.user.id));
  });

  router.post('/transactions/:id/ignore', requireAuth, (req, res) => {
    const txn = ignoreTransaction(db, req.user.id, Number(req.params.id));
    if (!txn) throw httpError(404, 'TXN_NOT_FOUND', 'That bank debit was not found.');
    res.json({ ok: true, missed: getMissed(db, req.user.id) });
  });

  router.post('/transactions/:id/match', requireAuth, (req, res) => {
    const entryId = optionalId(req.body?.entryId);
    if (!entryId) throw httpError(400, 'ENTRY_REQUIRED', 'Choose the diary entry to match.');
    const result = confirmManualMatch(db, req.user.id, Number(req.params.id), entryId);
    if (result.error) {
      const status = result.error === 'not_found' || result.error === 'entry_not_found' ? 404 : 409;
      throw httpError(status, result.error.toUpperCase(), result.message);
    }
    res.json({ ok: true, missed: getMissed(db, req.user.id) });
  });

  router.post('/transactions/:id/reject', requireAuth, (req, res) => {
    const result = rejectCandidates(db, req.user.id, Number(req.params.id));
    if (result.error) throw httpError(404, 'TXN_NOT_FOUND', 'That bank debit was not found.');
    res.json({ ok: true, missed: getMissed(db, req.user.id) });
  });

  // ---------- Insights ----------
  router.get('/insights', requireAuth, (req, res) => {
    const userId = req.user.id;
    const today = todayIST();
    let month = String(req.query.month || monthKey(today));
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw httpError(400, 'INVALID_MONTH', 'Use a month like 2026-12.');
    }

    const rows = db
      .prepare('SELECT * FROM entries WHERE user_id = ? AND substr(spent_on, 1, 7) = ? ORDER BY spent_on DESC, id DESC')
      .all(userId, month);
    const categories = db.prepare('SELECT name, icon, color FROM categories WHERE user_id = ?').all(userId);
    const catMap = new Map(categories.map((c) => [c.name.toLowerCase(), c]));

    let totalPaise = 0;
    const grouped = new Map();
    for (const row of rows) {
      totalPaise += row.amount_paise;
      const key = row.category;
      const item = grouped.get(key) || { category: key, totalPaise: 0, count: 0 };
      item.totalPaise += row.amount_paise;
      item.count += 1;
      grouped.set(key, item);
    }

    const byCategory = [...grouped.values()]
      .map((g) => {
        const meta = catMap.get(g.category.toLowerCase());
        return {
          category: g.category,
          total: g.totalPaise / 100,
          count: g.count,
          percent: totalPaise > 0 ? Math.round((g.totalPaise / totalPaise) * 1000) / 10 : 0,
          color: meta?.color || '#D9C7A6',
          icon: meta?.icon || 'shapes',
        };
      })
      .sort((a, b) => b.total - a.total);

    const topSpends = [...rows]
      .sort((a, b) => b.amount_paise - a.amount_paise || (a.spent_on < b.spent_on ? 1 : -1) || a.id - b.id)
      .slice(0, 5)
      .map(entryToApi);

    const budgetPaise = db.prepare('SELECT monthly_budget_paise FROM users WHERE id = ?').get(userId)?.monthly_budget_paise || 0;

    const previousMonth = shiftMonth(month, -1);
    const prevRow = db
      .prepare(
        'SELECT COUNT(*) AS count, COALESCE(SUM(amount_paise), 0) AS total FROM entries WHERE user_id = ? AND substr(spent_on, 1, 7) = ?'
      )
      .get(userId, previousMonth);

    res.json({
      month,
      previousMonth,
      previousMonthTotal: prevRow.total / 100,
      previousMonthCount: prevRow.count,
      nextMonth: shiftMonth(month, 1),
      currentMonth: monthKey(today),
      total: totalPaise / 100,
      count: rows.length,
      byCategory,
      topSpends,
      budget: {
        isSet: budgetPaise > 0,
        monthly: budgetPaise / 100,
        spent: totalPaise / 100,
        remaining: (budgetPaise - totalPaise) / 100,
        over: budgetPaise > 0 && totalPaise > budgetPaise,
        progressPercent: budgetPaise > 0 ? Math.round((totalPaise / budgetPaise) * 1000) / 10 : 0,
      },
    });
  });

  return router;
}
