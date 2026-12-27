import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { createDb } from '../server/db.js';

const IST_OFFSET_MS = 330 * 60 * 1000;

/** Calendar date in Asia/Kolkata, matching the server. */
export function todayIST() {
  return new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDaysISO(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export async function startTestServer() {
  // Keep tests deterministic: never call the real Sarvam API, even if the shell has a key.
  const previousKey = process.env.SARVAM_API_KEY;
  process.env.SARVAM_API_KEY = '';

  const db = createDb(':memory:');
  const app = createApp(db, { distDir: path.join(os.tmpdir(), 'spendsay-test-no-dist') });
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  return {
    db,
    base,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
      if (previousKey === undefined) delete process.env.SARVAM_API_KEY;
      else process.env.SARVAM_API_KEY = previousKey;
    },
  };
}

/** Minimal fetch client with a cookie jar for one user. */
export function createClient(base) {
  let cookie = '';

  async function request(urlPath, { method = 'GET', json, form } = {}) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    let body;
    if (json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(json);
    } else if (form !== undefined) {
      body = form;
    }
    const res = await fetch(`${base}${urlPath}`, { method, headers, body });
    const setCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [res.headers.get('set-cookie')].filter(Boolean);
    for (const raw of setCookies) {
      const pair = raw.split(';')[0].trim();
      if (!pair.startsWith('spendsay_session=')) continue;
      const value = pair.slice('spendsay_session='.length);
      cookie = value ? pair : '';
    }
    const text = await res.text();
    let data = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // CSV and other text responses stay as text.
    }
    return { status: res.status, data, headers: res.headers, text };
  }

  async function signup({ name = 'Test User', email, password = 'password123', language = 'en' }) {
    const res = await request('/api/auth/signup', { method: 'POST', json: { name, email, password, language } });
    if (res.status !== 201) {
      throw new Error(`Signup failed for ${email}: ${res.status} ${JSON.stringify(res.data)}`);
    }
    return res.data.user;
  }

  return { request, signup, getCookie: () => cookie };
}

export function csvForm(csv, filename = 'statement.csv', mapping) {
  const form = new FormData();
  form.append('file', new Blob([csv], { type: 'text/csv' }), filename);
  if (mapping !== undefined) form.append('mapping', JSON.stringify(mapping));
  return form;
}

export const SAMPLE_MAPPING = {
  date: 'Date',
  description: 'Description',
  debit: 'Debit',
  credit: 'Credit',
  amount: null,
  type: null,
  reference: 'Reference',
  account: 'Account Number',
};
