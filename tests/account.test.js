import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, createClient, todayIST, csvForm, SAMPLE_MAPPING } from './helpers.js';

let ctx;

before(async () => {
  ctx = await startTestServer();
});

after(async () => {
  await ctx.close();
});

test('profile, categories, insights, summary and CSV export work together', async () => {
  const c = createClient(ctx.base);
  await c.signup({ name: 'Profile User', email: 'profile@example.com' });
  const today = todayIST();

  const patched = await c.request('/api/profile', { method: 'PATCH', json: { language: 'hi', monthly_budget: 5000 } });
  assert.equal(patched.status, 200);
  assert.equal(patched.data.user.language, 'hi');
  assert.equal(patched.data.user.monthly_budget, 5000);

  const badLang = await c.request('/api/profile', { method: 'PATCH', json: { language: 'fr' } });
  assert.equal(badLang.status, 400);
  assert.equal(badLang.data.error.code, 'INVALID_LANGUAGE');

  const badBudget = await c.request('/api/profile', { method: 'PATCH', json: { monthly_budget: -50 } });
  assert.equal(badBudget.status, 400);
  assert.equal(badBudget.data.error.code, 'INVALID_BUDGET');

  const cats = (await c.request('/api/categories')).data.categories;
  assert.equal(cats.length, 8);
  const food = cats.find((x) => x.name === 'Food');
  const transport = cats.find((x) => x.name === 'Transport');

  const saved = await c.request('/api/entries', {
    method: 'POST',
    json: {
      entries: [
        { amount: 200, category: 'Food', merchant: 'Chai', date: today, payment_method: 'cash' },
        { amount: 100, category: 'Transport', merchant: 'Auto', date: today, payment_method: 'upi' },
      ],
    },
  });
  assert.equal(saved.status, 201);

  // Rename Food → Eating Out moves its entries with it.
  const renamed = await c.request(`/api/categories/${food.id}`, { method: 'PATCH', json: { name: 'Eating Out' } });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.category.name, 'Eating Out');
  assert.equal(renamed.data.movedEntries, 1);

  // Deleting Transport moves its entries to Other.
  const removed = await c.request(`/api/categories/${transport.id}`, { method: 'DELETE' });
  assert.equal(removed.status, 200);
  assert.equal(removed.data.ok, true);
  assert.equal(removed.data.movedTo, 'Other');
  assert.equal(removed.data.movedEntries, 1);

  const added = await c.request('/api/categories', { method: 'POST', json: { name: 'Snacks' } });
  assert.equal(added.status, 201);
  assert.equal(added.data.category.name, 'Snacks');
  const dup = await c.request('/api/categories', { method: 'POST', json: { name: 'snacks' } });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.error.code, 'CATEGORY_EXISTS');

  const entries = (await c.request('/api/entries')).data.entries;
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map((e) => e.category).sort(), ['Eating Out', 'Other']);

  const summary = (await c.request('/api/summary')).data;
  assert.equal(summary.todayTotal, 300);
  assert.equal(summary.todayCount, 2);
  assert.equal(summary.monthTotal, 300);
  assert.equal(summary.totalEntries, 2);
  assert.equal(summary.budget.monthly, 5000);
  assert.equal(summary.missedCounts.total, 0);

  const insights = (await c.request(`/api/insights?month=${today.slice(0, 7)}`)).data;
  assert.equal(insights.total, 300);
  assert.equal(insights.count, 2);
  assert.equal(insights.byCategory.length, 2);
  assert.equal(insights.byCategory.find((x) => x.category === 'Eating Out').total, 200);
  assert.equal(insights.byCategory.find((x) => x.category === 'Other').total, 100);
  assert.equal(insights.topSpends.length, 2);
  assert.deepEqual(insights.budget, {
    isSet: true,
    monthly: 5000,
    spent: 300,
    remaining: 4700,
    over: false,
    progressPercent: 6,
  });

  const badMonth = await c.request('/api/insights?month=2026-13');
  assert.equal(badMonth.status, 400);

  const exp = await c.request('/api/export.csv');
  assert.equal(exp.status, 200);
  assert.match(exp.headers.get('content-type'), /text\/csv/);
  assert.match(exp.headers.get('content-disposition'), /attachment; filename="spendsay-diary-/);
  // Fetch strips the BOM from text, so check the raw bytes (Excel needs EF BB BF).
  const rawRes = await fetch(`${ctx.base}/api/export.csv`, { headers: { cookie: c.getCookie() } });
  const rawBytes = new Uint8Array(await rawRes.arrayBuffer());
  assert.deepEqual([...rawBytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  const lines = exp.text.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  assert.equal(lines.length, 3);
  assert.equal(lines[0], 'Date,Merchant,Category,Amount (INR),Payment method,Created at');
  assert.ok(lines.some((l) => l.startsWith(`${today},Chai,Eating Out,200.00,cash,`)));
  assert.ok(lines.some((l) => l.startsWith(`${today},Auto,Other,100.00,upi,`)));

  // Clearing the budget turns it off in insights.
  const cleared = await c.request('/api/profile', { method: 'PATCH', json: { monthly_budget: 0 } });
  assert.equal(cleared.data.user.monthly_budget, 0);
  const insights2 = (await c.request(`/api/insights?month=${today.slice(0, 7)}`)).data;
  assert.equal(insights2.budget.isSet, false);
});

test('each user sees and changes only their own data', async () => {
  const a = createClient(ctx.base);
  const b = createClient(ctx.base);
  const userA = await a.signup({ name: 'Alice', email: 'alice@example.com' });
  const userB = await b.signup({ name: 'Bob', email: 'bob@example.com' });
  const today = todayIST();

  const entryA = (
    await a.request('/api/entries', {
      method: 'POST',
      json: { entries: [{ amount: 120, category: 'Transport', merchant: 'Auto', date: today, payment_method: 'cash' }] },
    })
  ).data.entries[0];
  await b.request('/api/entries', {
    method: 'POST',
    json: { entries: [{ amount: 80, category: 'Food', merchant: 'Chai', date: today, payment_method: 'cash' }] },
  });

  // Lists are isolated.
  const bEntries = (await b.request('/api/entries')).data.entries;
  assert.deepEqual(bEntries.map((e) => e.merchant), ['Chai']);
  const bCats = (await b.request('/api/categories')).data.categories;
  const aCats = (await a.request('/api/categories')).data.categories;
  assert.notEqual(bCats[0].id, aCats[0].id);

  // Bob cannot touch Alice's entry, category or bank debits.
  assert.equal((await b.request(`/api/entries/${entryA.id}`, { method: 'PATCH', json: { amount: 999 } })).status, 404);
  assert.equal((await b.request(`/api/entries/${entryA.id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await b.request(`/api/categories/${aCats[0].id}`, { method: 'PATCH', json: { name: 'Hacked' } })).status, 404);
  assert.equal((await b.request(`/api/categories/${aCats[0].id}`, { method: 'DELETE' })).status, 404);

  // Alice imports a statement; Bob cannot see or act on her debits.
  const imp = await a.request('/api/statements/import', {
    method: 'POST',
    form: csvForm(
      'Date,Description,Debit,Credit,Reference,Account Number\n' +
        `${today},UPI/ALICE SECRET SHOP,999.00,,UPI-AS-1,123456789012\n`,
      'alice.csv',
      SAMPLE_MAPPING
    ),
  });
  assert.equal(imp.status, 200);
  const aTxn = (await a.request('/api/transactions/missed')).data.unmatched[0];
  assert.ok(aTxn);

  assert.equal((await b.request('/api/transactions/missed')).data.counts.total, 0);
  assert.equal((await b.request('/api/statements')).data.statements.length, 0);
  assert.equal((await b.request(`/api/transactions/${aTxn.id}/ignore`, { method: 'POST', json: {} })).status, 404);
  assert.equal((await b.request(`/api/transactions/${aTxn.id}/reject`, { method: 'POST', json: {} })).status, 404);
  assert.equal(
    (await b.request(`/api/transactions/${aTxn.id}/match`, { method: 'POST', json: { entryId: entryA.id } })).status,
    404
  );

  // Exports contain only the owner's entries.
  const bExport = (await b.request('/api/export.csv')).text;
  const aExport = (await a.request('/api/export.csv')).text;
  assert.ok(bExport.includes('Chai') && !bExport.includes('Auto'));
  assert.ok(aExport.includes('Auto') && !aExport.includes('Chai'));

  // Alice's data is untouched by Bob's attempts.
  assert.equal((await a.request('/api/entries')).data.entries[0].amount, 120);
  assert.equal((await a.request('/api/transactions/missed')).data.counts.total, 1);
  assert.ok(userA.id && userB.id && userA.id !== userB.id);
});

test('full data deletion requires the right password and removes everything for that user', async () => {
  const a = createClient(ctx.base);
  const b = createClient(ctx.base);
  const userA = await a.signup({ name: 'Stay User', email: 'stay@example.com' });
  const userB = await b.signup({ name: 'Delete User', email: 'delete@example.com', password: 'deleteme123' });
  const today = todayIST();

  await a.request('/api/entries', {
    method: 'POST',
    json: { entries: [{ amount: 50, category: 'Food', merchant: 'Tea', date: today, payment_method: 'cash' }] },
  });
  await b.request('/api/entries', {
    method: 'POST',
    json: { entries: [{ amount: 75, category: 'Food', merchant: 'Coffee', date: today, payment_method: 'upi' }] },
  });
  await b.request('/api/statements/import', {
    method: 'POST',
    form: csvForm(
      'Date,Description,Debit,Credit,Reference,Account Number\n' +
        `${today},UPI/BOB SHOP,75.00,,UPI-BOB-1,123456789012\n`,
      'bob.csv',
      SAMPLE_MAPPING
    ),
  });

  // Wrong password: refused, and the session stays alive (403, not 401).
  const wrong = await b.request('/api/profile', { method: 'DELETE', json: { password: 'nope-nope' } });
  assert.equal(wrong.status, 403);
  assert.equal(wrong.data.error.code, 'INVALID_PASSWORD');
  assert.ok((await b.request('/api/auth/me')).data.user, 'a wrong password must not log the user out');

  const deleted = await b.request('/api/profile', { method: 'DELETE', json: { password: 'deleteme123' } });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.data.ok, true);
  assert.equal((await b.request('/api/auth/me')).data.user, null);

  const relogin = await b.request('/api/auth/login', {
    method: 'POST',
    json: { email: 'delete@example.com', password: 'deleteme123' },
  });
  assert.equal(relogin.status, 401);

  for (const table of ['entries', 'categories', 'statements', 'transactions', 'match_rejections', 'sessions']) {
    const row = ctx.db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE user_id = ?`).get(userB.id);
    assert.equal(row.c, 0, `${table} should have no rows for the deleted user`);
  }
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS c FROM users WHERE id = ?').get(userB.id).c, 0);

  // The other user is untouched.
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS c FROM entries WHERE user_id = ?').get(userA.id).c, 1);
  assert.equal((await a.request('/api/entries')).data.entries[0].merchant, 'Tea');
});
