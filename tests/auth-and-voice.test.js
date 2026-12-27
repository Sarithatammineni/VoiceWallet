import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, createClient, todayIST } from './helpers.js';

let ctx;

before(async () => {
  ctx = await startTestServer();
});

after(async () => {
  await ctx.close();
});

test('signup hashes passwords, sets an HttpOnly session cookie and rejects duplicates', async () => {
  const c = createClient(ctx.base);
  const res = await c.request('/api/auth/signup', {
    method: 'POST',
    json: { name: 'Asha Rao', email: 'Asha@Example.com', password: 'supersecret1', language: 'te' },
  });
  assert.equal(res.status, 201);
  assert.equal(res.data.user.email, 'asha@example.com');
  assert.equal(res.data.user.language, 'te');
  assert.equal(res.data.user.password_hash, undefined);
  assert.equal(res.data.user.password, undefined);

  const setCookie = res.headers.getSetCookie().join('\n');
  assert.match(setCookie, /spendsay_session=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);

  const row = ctx.db.prepare('SELECT * FROM users WHERE email = ?').get('asha@example.com');
  assert.ok(row.password_hash.startsWith('scrypt$'));
  assert.ok(!row.password_hash.includes('supersecret1'));

  const dup = await createClient(ctx.base).request('/api/auth/signup', {
    method: 'POST',
    json: { name: 'Another Asha', email: 'asha@example.com', password: 'password123' },
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.error.code, 'EMAIL_TAKEN');

  const weak = await createClient(ctx.base).request('/api/auth/signup', {
    method: 'POST',
    json: { name: 'Weak Pass', email: 'weak@example.com', password: 'short' },
  });
  assert.equal(weak.status, 400);
  assert.equal(weak.data.error.code, 'WEAK_PASSWORD');

  const badEmail = await createClient(ctx.base).request('/api/auth/signup', {
    method: 'POST',
    json: { name: 'Bad Email', email: 'not-an-email', password: 'password123' },
  });
  assert.equal(badEmail.status, 400);
  assert.equal(badEmail.data.error.code, 'INVALID_EMAIL');
});

test('logout clears the session and login works with the right password only', async () => {
  const c = createClient(ctx.base);
  await c.signup({ name: 'Login User', email: 'login@example.com', password: 'password123' });

  const out = await c.request('/api/auth/logout', { method: 'POST', json: {} });
  assert.equal(out.status, 200);
  assert.equal((await c.request('/api/auth/me')).data.user, null);

  const guarded = await c.request('/api/summary');
  assert.equal(guarded.status, 401);
  assert.equal(guarded.data.error.code, 'AUTH_REQUIRED');

  const bad = await c.request('/api/auth/login', {
    method: 'POST',
    json: { email: 'login@example.com', password: 'wrong-password' },
  });
  assert.equal(bad.status, 401);
  assert.equal(bad.data.error.code, 'INVALID_CREDENTIALS');

  const good = await c.request('/api/auth/login', {
    method: 'POST',
    json: { email: 'LOGIN@example.com', password: 'password123' },
  });
  assert.equal(good.status, 200);
  assert.equal(good.data.user.email, 'login@example.com');
  assert.equal((await c.request('/api/auth/me')).data.user.email, 'login@example.com');
});

test('done-when wording: 120 on auto and 80 on chai gives two strict, correct entries', async () => {
  const c = createClient(ctx.base);
  const user = await c.signup({ name: 'Voice User', email: 'voice@example.com' });

  const res = await c.request('/api/voice/extract', {
    method: 'POST',
    json: { text: 'I spent 120 on auto and 80 on chai', language: 'en' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.mode, 'local');
  assert.equal(res.data.entries.length, 2);
  assert.equal(res.data.follow_up, null);
  assert.match(res.data.notice, /Sarvam is not configured/i);
  for (const entry of res.data.entries) {
    assert.deepEqual(Object.keys(entry).sort(), ['amount', 'category', 'confidence', 'date', 'merchant', 'payment_method']);
  }

  const auto = res.data.entries.find((e) => /auto/i.test(e.merchant));
  const chai = res.data.entries.find((e) => /chai/i.test(e.merchant));
  assert.ok(auto && chai, 'both expenses should be detected');
  assert.deepEqual(
    { amount: auto.amount, category: auto.category, date: auto.date, payment_method: auto.payment_method },
    { amount: 120, category: 'Transport', date: todayIST(), payment_method: 'cash' }
  );
  assert.deepEqual(
    { amount: chai.amount, category: chai.category, date: chai.date, payment_method: chai.payment_method },
    { amount: 80, category: 'Food', date: todayIST(), payment_method: 'cash' }
  );
  assert.equal(user.email, 'voice@example.com');
});

test('missing amounts are never guessed; Hindi and Telugu notes are handled', async () => {
  const c = createClient(ctx.base);
  await c.signup({ name: 'Language User', email: 'lang@example.com' });

  const missing = await c.request('/api/voice/extract', {
    method: 'POST',
    json: { text: 'I spent 120 on auto and 80 on chai and on parking', language: 'en' },
  });
  assert.equal(missing.status, 200);
  const chai = missing.data.entries.find((e) => /chai/i.test(e.merchant));
  const parking = missing.data.entries.find((e) => /parking/i.test(e.merchant));
  assert.ok(chai && parking);
  assert.equal(chai.amount, 80);
  assert.equal(parking.amount, null, 'a missing amount must stay null');
  assert.equal(parking.category, 'Transport');
  assert.match(missing.data.follow_up, /parking/i);
  assert.ok(missing.data.follow_up.endsWith('?'));

  const hi = await c.request('/api/voice/extract', {
    method: 'POST',
    json: { text: 'मैंने ऑटो पर 120 और चाय पर 80 खर्च किए', language: 'hi' },
  });
  assert.equal(hi.status, 200);
  assert.deepEqual(hi.data.entries.map((e) => e.amount), [120, 80]);
  assert.deepEqual(hi.data.entries.map((e) => e.category), ['Transport', 'Food']);
  assert.equal(hi.data.follow_up, null);

  const te = await c.request('/api/voice/extract', {
    method: 'POST',
    json: { text: 'నేను ఆటోకి 120 ఖర్చు చేశాను', language: 'te' },
  });
  assert.equal(te.status, 200);
  assert.equal(te.data.entries.length, 1);
  assert.equal(te.data.entries[0].amount, 120);
  assert.equal(te.data.entries[0].category, 'Transport');

  const empty = await c.request('/api/voice/extract', { method: 'POST', json: { text: '   ' } });
  assert.equal(empty.status, 400);
  assert.equal(empty.data.error.code, 'EMPTY_TEXT');

  const nothing = await c.request('/api/voice/extract', { method: 'POST', json: { text: 'hello there' } });
  assert.equal(nothing.status, 422);
  assert.equal(nothing.data.error.code, 'NO_EXPENSE');
});

test('voice upload is auth-guarded and explains when Sarvam is not configured', async () => {
  const anon = createClient(ctx.base);
  const unauth = await anon.request('/api/voice/extract', { method: 'POST', json: { text: '120 auto' } });
  assert.equal(unauth.status, 401);

  const c = createClient(ctx.base);
  await c.signup({ name: 'Audio User', email: 'audio@example.com' });

  const form = new FormData();
  form.append('audio', new Blob([new Uint8Array([26, 69, 223, 163])], { type: 'audio/webm' }), 'voice-note.webm');
  const res = await c.request('/api/voice/transcribe', { method: 'POST', form });
  assert.equal(res.status, 503);
  assert.equal(res.data.error.code, 'VOICE_NOT_CONFIGURED');
  assert.match(res.data.error.message, /SARVAM_API_KEY/);

  const badForm = new FormData();
  badForm.append('audio', new Blob(['not audio'], { type: 'text/plain' }), 'notes.txt');
  const bad = await c.request('/api/voice/transcribe', { method: 'POST', form: badForm });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.error.code, 'UNSUPPORTED_AUDIO');
});
