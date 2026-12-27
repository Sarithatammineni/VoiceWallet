import fs from 'node:fs';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, createClient, csvForm, SAMPLE_MAPPING, todayIST, addDaysISO } from './helpers.js';

const SAMPLE = fs.readFileSync(new URL('../sample-statement.csv', import.meta.url));
const RAW_ACCOUNT = '5010023456784321';

let ctx;

before(async () => {
  ctx = await startTestServer();
});

after(async () => {
  await ctx.close();
});

async function saveEntries(client, entries, extra = {}) {
  const res = await client.request('/api/entries', { method: 'POST', json: { entries, ...extra } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return res.data;
}

test('done-when: sample CSV flags only unrecorded debits, masks accounts and does not duplicate', async () => {
  const c = createClient(ctx.base);
  const user = await c.signup({ name: 'Done When', email: 'done@example.com' });

  const ex = await c.request('/api/voice/extract', {
    method: 'POST',
    json: { text: 'I spent 120 on auto and 80 on chai' },
  });
  assert.equal(ex.status, 200);
  const saved = await saveEntries(
    c,
    ex.data.entries.map(({ amount, category, merchant, date, payment_method }) => ({
      amount,
      category,
      merchant,
      date,
      payment_method,
    }))
  );
  assert.equal(saved.entries.length, 2);

  // Preview masks the account number and suggests the right mapping.
  const preview = await c.request('/api/statements/preview', {
    method: 'POST',
    form: csvForm(SAMPLE, 'sample-statement.csv'),
  });
  assert.equal(preview.status, 200);
  assert.equal(preview.data.totalRows, 7);
  assert.equal(preview.data.rows.length, 6);
  assert.equal(preview.data.rows[0]['Account Number'], '•••• 4321');
  assert.equal(preview.data.mapping.date, 'Date');
  assert.equal(preview.data.mapping.description, 'Description');
  assert.equal(preview.data.mapping.debit, 'Debit');
  assert.equal(preview.data.mapping.credit, 'Credit');
  assert.equal(preview.data.mapping.reference, 'Reference');
  assert.equal(preview.data.mapping.account, 'Account Number');
  assert.ok(!preview.data.mapping.amount);
  assert.ok(!JSON.stringify(preview.data).includes(RAW_ACCOUNT), 'raw account number must never be returned');

  // Import the sample.
  const importForm = () => csvForm(SAMPLE, 'sample-statement.csv', SAMPLE_MAPPING);
  const imp = await c.request('/api/statements/import', { method: 'POST', form: importForm() });
  assert.equal(imp.status, 200);
  let summary = imp.data.summary;
  assert.equal(summary.alreadyImported, false);
  assert.equal(summary.debits, 5);
  assert.equal(summary.added, 5);
  assert.equal(summary.matched, 2);
  assert.equal(summary.skippedCredits, 2);
  assert.equal(summary.duplicates, 0);
  assert.equal(summary.errorCount, 0);
  assert.equal(summary.accountMasked, '•••• 4321');

  // Only the three unrecorded debits are flagged.
  let missed = await c.request('/api/transactions/missed');
  assert.equal(missed.status, 200);
  assert.equal(missed.data.uncertain.length, 0);
  assert.equal(missed.data.unmatched.length, 3);
  assert.equal(missed.data.counts.total, 3);
  const flagged = Object.fromEntries(missed.data.unmatched.map((t) => [t.description, t.amount]));
  assert.deepEqual(flagged, {
    'UPI/JIO RECHARGE': 239,
    'CARD/CAFE COFFEE DAY': 150,
    'UPI/BIG BAZAAR': 640,
  });
  for (const txn of missed.data.unmatched) assert.equal(txn.account_masked, '•••• 4321');

  // Re-uploading the same statement creates no duplicates.
  const again = await c.request('/api/statements/import', { method: 'POST', form: importForm() });
  assert.equal(again.status, 200);
  summary = again.data.summary;
  assert.equal(summary.alreadyImported, true);
  assert.equal(summary.added, 0);
  assert.equal(summary.duplicates, 5);
  assert.equal(summary.matched, 2);
  assert.equal(summary.errorCount, 0);
  assert.equal(summary.accountMasked, '•••• 4321');
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS c FROM transactions WHERE user_id = ?').get(user.id).c, 5);
  assert.equal((await c.request('/api/transactions/missed')).data.counts.total, 3);

  // Statement history is now served at /api/statements.
  const history = await c.request('/api/statements');
  assert.equal(history.status, 200);
  assert.equal(history.data.statements.length, 1);
  assert.equal(history.data.statements[0].filename, 'sample-statement.csv');
  assert.equal(history.data.statements[0].account_masked, '•••• 4321');
  assert.equal(history.data.statements[0].matched_count, 2);
  assert.equal(history.data.statements[0].unmatched_count, 3);

  // The full account number is nowhere in the database.
  const stored = JSON.stringify([
    ...ctx.db.prepare('SELECT * FROM statements WHERE user_id = ?').all(user.id),
    ...ctx.db.prepare('SELECT * FROM transactions WHERE user_id = ?').all(user.id),
  ]);
  assert.ok(!stored.includes(RAW_ACCOUNT), 'raw account number must never be stored');

  // Ignore removes a debit from Missed for good.
  const jio = missed.data.unmatched.find((t) => t.description.includes('JIO'));
  const ignored = await c.request(`/api/transactions/${jio.id}/ignore`, { method: 'POST', json: {} });
  assert.equal(ignored.status, 200);
  assert.equal(ignored.data.missed.counts.total, 2);
  assert.ok(!ignored.data.missed.unmatched.some((t) => t.id === jio.id));
  assert.equal(ctx.db.prepare('SELECT status FROM transactions WHERE id = ?').get(jio.id).status, 'ignored');

  // Adding an entry from a bank debit links it (manual match) and clears it from Missed.
  const bb = ignored.data.missed.unmatched.find((t) => t.description.includes('BIG BAZAAR'));
  const linked = await saveEntries(
    c,
    [{ amount: 640, category: 'Food', merchant: 'Big Bazaar', date: bb.date, payment_method: 'card' }],
    { matchTransactionId: bb.id }
  );
  assert.equal(linked.matched, true);
  assert.equal(linked.matchWarning, null);

  missed = await c.request('/api/transactions/missed');
  assert.equal(missed.data.counts.total, 1);
  assert.equal(missed.data.unmatched[0].description, 'CARD/CAFE COFFEE DAY');
});

test('one-day-apart equal amounts are uncertain; rejecting makes the debit plainly missed', async () => {
  const c = createClient(ctx.base);
  await c.signup({ name: 'Uncertain User', email: 'uncertain@example.com' });
  const today = todayIST();
  const yesterday = addDaysISO(today, -1);

  await saveEntries(c, [
    { amount: 700, category: 'Food', merchant: 'Cafe Coffee Day', date: today, payment_method: 'card' },
    { amount: 300, category: 'Transport', merchant: 'Auto', date: today, payment_method: 'cash' },
    { amount: 300, category: 'Transport', merchant: 'Auto', date: today, payment_method: 'cash' },
  ]);

  // Three equal 300 debits but only two 300 entries: each entry links at most once.
  const csv = [
    'Date,Description,Debit,Credit,Reference,Account Number',
    `${yesterday},UPI/CAFE COFFEE DAY,700.00,,UPI-CAFE-1,123456789012`,
    `${today},UPI/AUTO DRIVER,300.00,,UPI-A1,123456789012`,
    `${today},UPI/AUTO DRIVER,300.00,,UPI-A2,123456789012`,
    `${today},UPI/AUTO DRIVER,300.00,,UPI-A3,123456789012`,
  ].join('\n');

  const imp = await c.request('/api/statements/import', { method: 'POST', form: csvForm(csv, 'bank.csv', SAMPLE_MAPPING) });
  assert.equal(imp.status, 200);
  assert.equal(imp.data.summary.added, 4);
  assert.equal(imp.data.summary.matched, 2, 'only two same-day 300 debits can auto-link');
  assert.equal(imp.data.summary.skippedCredits, 0);

  let missed = (await c.request('/api/transactions/missed')).data;
  assert.equal(missed.uncertain.length, 1);
  assert.equal(missed.unmatched.length, 1, 'the third 300 debit has no free entry left');
  assert.equal(missed.counts.total, 2);

  const uncertain = missed.uncertain[0];
  assert.match(uncertain.transaction.description, /CAFE COFFEE DAY/);
  assert.equal(uncertain.candidates.length, 1);
  assert.equal(uncertain.candidates[0].date_gap_days, 1);
  assert.equal(uncertain.candidates[0].entry.amount, 700);
  assert.match(missed.unmatched[0].description, /AUTO DRIVER/);

  // Reject: the pair is no longer suggested, but the debit still needs attention.
  const rejected = await c.request(`/api/transactions/${uncertain.transaction.id}/reject`, { method: 'POST', json: {} });
  assert.equal(rejected.status, 200);
  missed = rejected.data.missed;
  assert.equal(missed.uncertain.length, 0);
  assert.equal(missed.unmatched.length, 2);
  assert.ok(missed.unmatched.some((t) => /CAFE COFFEE DAY/.test(t.description)));

  // Still unmatched after another look.
  missed = (await c.request('/api/transactions/missed')).data;
  assert.equal(missed.uncertain.length, 0);
  assert.equal(missed.unmatched.length, 2);
});

test('uncertain matches can be confirmed by the user, and re-import does not duplicate', async () => {
  const c = createClient(ctx.base);
  const user = await c.signup({ name: 'Manual Match', email: 'manual@example.com' });
  const today = todayIST();
  const yesterday = addDaysISO(today, -1);

  await saveEntries(c, [{ amount: 500, category: 'Food', merchant: 'Big Bazaar', date: today, payment_method: 'cash' }]);
  const csv = [
    'Date,Description,Debit,Credit,Reference,Account Number',
    `${yesterday},UPI/BIG BAZAAR,500.00,,UPI-BB-1,123456789012`,
  ].join('\n');
  const form = () => csvForm(csv, 'one-row.csv', SAMPLE_MAPPING);
  const imp = await c.request('/api/statements/import', { method: 'POST', form: form() });
  assert.equal(imp.status, 200);
  assert.equal(imp.data.summary.matched, 0, 'a one-day gap must wait for the user');

  let missed = (await c.request('/api/transactions/missed')).data;
  assert.equal(missed.uncertain.length, 1);
  const { transaction, candidates } = missed.uncertain[0];
  const entryId = candidates[0].entry.id;

  const confirmed = await c.request(`/api/transactions/${transaction.id}/match`, {
    method: 'POST',
    json: { entryId },
  });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.data.missed.counts.total, 0);

  const row = ctx.db.prepare('SELECT * FROM transactions WHERE id = ?').get(transaction.id);
  assert.equal(row.status, 'matched');
  assert.equal(row.match_type, 'manual');
  assert.equal(row.matched_entry_id, entryId);
  assert.equal(row.user_id, user.id);

  // A second decision on the same debit is refused.
  const second = await c.request(`/api/transactions/${transaction.id}/match`, { method: 'POST', json: { entryId } });
  assert.equal(second.status, 409);

  // Re-import reports it as already imported and keeps it matched.
  const again = await c.request('/api/statements/import', { method: 'POST', form: form() });
  assert.equal(again.status, 200);
  assert.equal(again.data.summary.alreadyImported, true);
  assert.equal(again.data.summary.added, 0);
  assert.equal(again.data.summary.matched, 1);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS c FROM transactions WHERE user_id = ?').get(user.id).c, 1);
});

test('CSV validation: row errors, credits, bad mapping, non-CSV files and missing files', async () => {
  const c = createClient(ctx.base);
  await c.signup({ name: 'CSV Errors', email: 'csverr@example.com' });
  const today = todayIST();

  const csv = [
    'Date,Description,Debit,Credit,Reference,Account Number',
    `${today},UPI/GOOD SHOP,50.00,,R1,123456789012`,
    'not-a-date,UPI/BAD DATE,60.00,,R2,123456789012',
    `${today},UPI/BAD AMOUNT,abc,,R3,123456789012`,
    `${today},SALARY CREDIT,,1000.00,R4,123456789012`,
    `${today},NOTE ONLY,,,,R5,123456789012`,
  ].join('\n');

  const imp = await c.request('/api/statements/import', { method: 'POST', form: csvForm(csv, 'errors.csv', SAMPLE_MAPPING) });
  assert.equal(imp.status, 200);
  const s = imp.data.summary;
  assert.equal(s.added, 1);
  assert.equal(s.debits, 1);
  assert.equal(s.skippedCredits, 1);
  assert.equal(s.errorCount, 2);
  assert.equal(s.errors.length, 2);
  assert.equal(s.errors[0].row, 2);
  assert.match(s.errors[0].message, /not a valid date/i);
  assert.equal(s.errors[1].row, 3);
  assert.match(s.errors[1].message, /not valid/i);
  assert.equal(s.accountMasked, '•••• 9012');

  const badMapping = { ...SAMPLE_MAPPING, description: null, debit: null, credit: null };
  // Use a different file body so this is not treated as a re-upload of the same statement.
  const bad = await c.request('/api/statements/import', { method: 'POST', form: csvForm(`${csv}\n`, 'errors-copy.csv', badMapping) });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.error.code, 'BAD_MAPPING');
  assert.ok(Array.isArray(bad.data.error.problems) && bad.data.error.problems.length >= 2);

  const pdf = new FormData();
  pdf.append('file', new Blob(['%PDF-1.4 fake'], { type: 'application/pdf' }), 'notes.pdf');
  const notCsv = await c.request('/api/statements/preview', { method: 'POST', form: pdf });
  assert.equal(notCsv.status, 400);
  assert.equal(notCsv.data.error.code, 'INVALID_FILE');

  const missing = new FormData();
  missing.append('mapping', JSON.stringify(SAMPLE_MAPPING));
  const noFile = await c.request('/api/statements/import', { method: 'POST', form: missing });
  assert.equal(noFile.status, 400);
  assert.equal(noFile.data.error.code, 'FILE_REQUIRED');
});
