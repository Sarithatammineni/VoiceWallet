import express from 'express';
import {
  SESSION_COOKIE,
  cookieOptions,
  createSession,
  destroySession,
  hashPassword,
  publicUser,
  requireAuth,
  verifyPassword,
} from '../auth.js';
import { CATEGORY_PALETTE, seedCategories, withTransaction } from '../db.js';
import { LANGUAGES } from '../extract.js';
import {
  csvEscape,
  httpError,
  normalizeWhitespace,
  nowISO,
  parseAmountToPaise,
  todayIST,
} from '../util.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateName(value) {
  const name = normalizeWhitespace(value);
  if (name.length < 2) throw httpError(400, 'INVALID_NAME', 'Please enter your name (at least 2 letters).');
  if (name.length > 60) throw httpError(400, 'INVALID_NAME', 'Keep your name under 60 characters.');
  return name;
}

function validateEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    throw httpError(400, 'INVALID_EMAIL', 'Please enter a valid email address.');
  }
  return email;
}

function validatePassword(value) {
  const password = String(value ?? '');
  if (password.length < 8) throw httpError(400, 'WEAK_PASSWORD', 'Use at least 8 characters for your password.');
  if (password.length > 128) throw httpError(400, 'WEAK_PASSWORD', 'Keep your password under 128 characters.');
  return password;
}

function validateCategoryName(value) {
  const name = normalizeWhitespace(value);
  if (!name) throw httpError(400, 'INVALID_CATEGORY', 'Enter a category name.');
  if (name.length > 24) throw httpError(400, 'INVALID_CATEGORY', 'Keep category names under 24 characters.');
  return name;
}

function isUniqueError(err) {
  return /UNIQUE constraint failed/i.test(String(err?.message || ''));
}

function budgetToPaise(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) throw httpError(400, 'INVALID_BUDGET', 'Enter a valid monthly budget.');
    const paise = Math.round(value * 100);
    if (paise > 100000000000) throw httpError(400, 'INVALID_BUDGET', 'That budget is too large.');
    return paise;
  }
  const raw = String(value).trim().replace(/,/g, '');
  if (raw === '' || raw === '0' || raw === '0.0' || raw === '0.00') return 0;
  const paise = parseAmountToPaise(raw);
  if (paise === null || paise < 0) throw httpError(400, 'INVALID_BUDGET', 'Enter a valid monthly budget.');
  if (paise > 100000000000) throw httpError(400, 'INVALID_BUDGET', 'That budget is too large.');
  return paise;
}

export function accountRouter(db) {
  const router = express.Router();

  router.post('/auth/signup', async (req, res) => {
    const body = req.body || {};
    const name = validateName(body.name);
    const email = validateEmail(body.email);
    const password = validatePassword(body.password);
    const language = LANGUAGES.includes(body.language) ? body.language : 'en';

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) throw httpError(409, 'EMAIL_TAKEN', 'An account with this email already exists. Try logging in.');

    const passwordHash = await hashPassword(password);
    let userId;
    try {
      userId = withTransaction(db, () => {
        const info = db
          .prepare('INSERT INTO users (name, email, password_hash, language, monthly_budget_paise, created_at) VALUES (?, ?, ?, ?, 0, ?)')
          .run(name, email, passwordHash, language, nowISO());
        const id = Number(info.lastInsertRowid);
        seedCategories(db, id);
        return id;
      });
    } catch (err) {
      if (isUniqueError(err)) throw httpError(409, 'EMAIL_TAKEN', 'An account with this email already exists. Try logging in.');
      throw err;
    }

    const token = createSession(db, userId);
    res.cookie(SESSION_COOKIE, token, cookieOptions());
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    res.status(201).json({ user: publicUser(row) });
  });

  router.post('/auth/login', async (req, res) => {
    const body = req.body || {};
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    if (!email || !password) throw httpError(400, 'MISSING_FIELDS', 'Enter your email and password.');

    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    const valid = row ? await verifyPassword(password, row.password_hash) : false;
    if (!row || !valid) throw httpError(401, 'INVALID_CREDENTIALS', 'Email or password is not correct.');

    const token = createSession(db, row.id);
    res.cookie(SESSION_COOKIE, token, cookieOptions());
    res.json({ user: publicUser(row) });
  });

  router.post('/auth/logout', (req, res) => {
    destroySession(db, req.sessionToken);
    const options = cookieOptions();
    delete options.maxAge;
    res.clearCookie(SESSION_COOKIE, options);
    res.json({ ok: true });
  });

  router.get('/auth/me', (req, res) => {
    res.json({ user: req.user || null });
  });

  router.patch('/profile', requireAuth, (req, res) => {
    const body = req.body || {};
    const userId = req.user.id;
    const current = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!current) throw httpError(401, 'AUTH_REQUIRED', 'Please log in to continue.');

    let name = current.name;
    let language = current.language;
    let budgetPaise = current.monthly_budget_paise;

    if (body.name !== undefined) name = validateName(body.name);
    if (body.language !== undefined) {
      if (!LANGUAGES.includes(body.language)) throw httpError(400, 'INVALID_LANGUAGE', 'Choose English, Telugu or Hindi.');
      language = body.language;
    }
    if (body.monthly_budget !== undefined) budgetPaise = budgetToPaise(body.monthly_budget);

    db.prepare('UPDATE users SET name = ?, language = ?, monthly_budget_paise = ? WHERE id = ?').run(
      name,
      language,
      budgetPaise,
      userId
    );
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    res.json({ user: publicUser(row) });
  });

  router.delete('/profile', requireAuth, async (req, res) => {
    const password = String(req.body?.password ?? '');
    if (!password) throw httpError(400, 'PASSWORD_REQUIRED', 'Enter your password to delete your account.');
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const valid = row ? await verifyPassword(password, row.password_hash) : false;
    if (!valid) throw httpError(403, 'INVALID_PASSWORD', 'That password is not correct.');

    withTransaction(db, () => {
      db.prepare('DELETE FROM users WHERE id = ?').run(req.user.id);
    });
    const options = cookieOptions();
    delete options.maxAge;
    res.clearCookie(SESSION_COOKIE, options);
    res.json({ ok: true });
  });

  router.get('/categories', requireAuth, (req, res) => {
    const rows = db
      .prepare(
        `SELECT c.id, c.name, c.icon, c.color,
           (SELECT COUNT(*) FROM entries e WHERE e.user_id = c.user_id AND e.category = c.name) AS usage_count
         FROM categories c WHERE c.user_id = ? ORDER BY c.id ASC`
      )
      .all(req.user.id);
    res.json({ categories: rows });
  });

  router.post('/categories', requireAuth, (req, res) => {
    const name = validateCategoryName(req.body?.name);
    const userId = req.user.id;
    const count = db.prepare('SELECT COUNT(*) AS c FROM categories WHERE user_id = ?').get(userId).c;
    if (count >= 24) throw httpError(400, 'TOO_MANY_CATEGORIES', 'You can have up to 24 categories.');
    const color = CATEGORY_PALETTE[count % CATEGORY_PALETTE.length];
    try {
      const info = db
        .prepare("INSERT INTO categories (user_id, name, icon, color, created_at) VALUES (?, ?, 'tag', ?, ?)")
        .run(userId, name, color, nowISO());
      const row = db.prepare('SELECT id, name, icon, color FROM categories WHERE id = ?').get(Number(info.lastInsertRowid));
      res.status(201).json({ category: { ...row, usage_count: 0 } });
    } catch (err) {
      if (isUniqueError(err)) throw httpError(409, 'CATEGORY_EXISTS', 'You already have a category with that name.');
      throw err;
    }
  });

  router.patch('/categories/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const name = validateCategoryName(req.body?.name);
    const userId = req.user.id;
    const old = db.prepare('SELECT * FROM categories WHERE id = ? AND user_id = ?').get(id, userId);
    if (!old) throw httpError(404, 'CATEGORY_NOT_FOUND', 'That category was not found.');
    if (old.name === name) {
      return res.json({ category: { ...old, usage_count: countUsage(db, userId, name) }, movedEntries: 0 });
    }
    try {
      let moved = 0;
      withTransaction(db, () => {
        db.prepare('UPDATE categories SET name = ? WHERE id = ? AND user_id = ?').run(name, id, userId);
        const result = db
          .prepare('UPDATE entries SET category = ?, updated_at = ? WHERE user_id = ? AND category = ?')
          .run(name, nowISO(), userId, old.name);
        moved = Number(result.changes);
      });
      const row = db.prepare('SELECT id, name, icon, color FROM categories WHERE id = ?').get(id);
      res.json({ category: { ...row, usage_count: countUsage(db, userId, name) }, movedEntries: moved });
    } catch (err) {
      if (isUniqueError(err)) throw httpError(409, 'CATEGORY_EXISTS', 'You already have a category with that name.');
      throw err;
    }
  });

  router.delete('/categories/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const userId = req.user.id;
    const old = db.prepare('SELECT * FROM categories WHERE id = ? AND user_id = ?').get(id, userId);
    if (!old) throw httpError(404, 'CATEGORY_NOT_FOUND', 'That category was not found.');
    const all = db.prepare('SELECT id, name FROM categories WHERE user_id = ? ORDER BY id ASC').all(userId);
    if (all.length <= 1) throw httpError(400, 'LAST_CATEGORY', 'Keep at least one category in your diary.');
    const remaining = all.filter((c) => c.id !== id);
    const fallback = remaining.find((c) => c.name.toLowerCase() === 'other') || remaining[0];

    let moved = 0;
    withTransaction(db, () => {
      const result = db
        .prepare('UPDATE entries SET category = ?, updated_at = ? WHERE user_id = ? AND category = ?')
        .run(fallback.name, nowISO(), userId, old.name);
      moved = Number(result.changes);
      db.prepare('DELETE FROM categories WHERE id = ? AND user_id = ?').run(id, userId);
    });
    res.json({ ok: true, movedTo: fallback.name, movedEntries: moved });
  });

  router.get('/export.csv', requireAuth, (req, res) => {
    const rows = db
      .prepare('SELECT * FROM entries WHERE user_id = ? ORDER BY spent_on ASC, id ASC')
      .all(req.user.id);
    const safeCell = (value) => {
      const s = String(value ?? '');
      return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    };
    const lines = ['Date,Merchant,Category,Amount (INR),Payment method,Created at'];
    for (const row of rows) {
      lines.push(
        [
          row.spent_on,
          safeCell(row.merchant),
          safeCell(row.category),
          (row.amount_paise / 100).toFixed(2),
          row.payment_method,
          row.created_at,
        ]
          .map(csvEscape)
          .join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="spendsay-diary-${todayIST()}.csv"`);
    res.send(`\uFEFF${lines.join('\r\n')}\r\n`);
  });

  return router;
}

function countUsage(db, userId, categoryName) {
  return db
    .prepare('SELECT COUNT(*) AS c FROM entries WHERE user_id = ? AND category = ?')
    .get(userId, categoryName).c;
}
