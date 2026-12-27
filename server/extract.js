import { extractWithSarvam, isSarvamConfigured } from './sarvam.js';
import { guessCategory, localExtract } from './local-parser.js';
import { addDaysISO, httpError, isValidISODate, normalizeWhitespace, parseAmountToPaise, todayIST } from './util.js';

export const PAYMENT_METHODS = ['cash', 'upi', 'card'];
export const LANGUAGES = ['en', 'te', 'hi'];

export function normalizePaymentMethod(value) {
  const s = String(value ?? '').trim().toLowerCase();
  if (['upi', 'gpay', 'g pay', 'phonepe', 'paytm', 'bhim', 'యూపీఐ', 'यूपीआई'].includes(s)) return 'upi';
  if (['card', 'debit card', 'credit card', 'కార్డ్', 'कार्ड'].includes(s)) return 'card';
  return 'cash';
}

function coerceAmount(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
  }
  if (typeof value === 'string') {
    const paise = parseAmountToPaise(value);
    return paise !== null && paise > 0 ? paise / 100 : null;
  }
  return null;
}

function coerceDate(value, today, fallback) {
  const s = String(value ?? '').trim();
  if (isValidISODate(s)) return s;
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    if (isValidISODate(iso)) return iso;
  }
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const iso = `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    if (isValidISODate(iso)) return iso;
  }
  if (fallback && isValidISODate(fallback)) return fallback;
  return today;
}

function sanitizeMerchant(value, fallback) {
  let s = normalizeWhitespace(value)
    .replace(/^[\s\-–—:,.]+|[\s\-–—:,.]+$/g, '')
    .slice(0, 80);
  if (!s) s = fallback || 'Expense';
  if (/^[a-z]/.test(s)) s = s.charAt(0).toUpperCase() + s.slice(1);
  return s;
}

function resolveCategory(rawCategory, merchant, sourceText, categories) {
  const names = categories.map((c) => (typeof c === 'string' ? c : c.name));
  const wanted = normalizeWhitespace(rawCategory).toLowerCase();
  let match = names.find((n) => n.toLowerCase() === wanted);
  if (match) return match;
  match = guessCategory(`${rawCategory || ''} ${merchant}`, names);
  if (match) return match;
  return names.find((n) => n.toLowerCase() === 'other') || names[0] || 'Other';
}

/**
 * Validate and shape model output into the strict entry array:
 * [{amount, category, merchant, date, payment_method, confidence}] + follow_up.
 */
export function normalizeExtraction(raw, { text = '', categories = [], today = todayIST(), defaultDate = null, language = 'en' }) {
  let list = [];
  let rawFollowUp = null;
  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw && typeof raw === 'object') {
    if (Array.isArray(raw.expenses)) list = raw.expenses;
    else if (Array.isArray(raw.entries)) list = raw.entries;
    rawFollowUp = raw.follow_up ?? raw.followUp ?? null;
  }

  const expenses = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const amount = coerceAmount(item.amount);
    const rawCategory = typeof item.category === 'string' ? item.category : '';
    const merchant = sanitizeMerchant(item.merchant || item.description || item.name, null);
    const category = resolveCategory(rawCategory, merchant, text, categories);
    const date = coerceDate(item.date, today, defaultDate);
    const payment_method = normalizePaymentMethod(item.payment_method ?? item.paymentMethod ?? item.method);
    let confidence = Number(item.confidence);
    if (!Number.isFinite(confidence)) confidence = amount === null ? 0.4 : 0.7;
    confidence = Math.max(0, Math.min(1, Math.round(confidence * 100) / 100));
    if (amount === null) confidence = Math.min(confidence, 0.4);

    expenses.push({ amount, category, merchant, date, payment_method, confidence });
  }

  const missing = expenses.find((e) => e.amount === null);
  let followUp = null;
  if (missing) {
    const fromModel = typeof rawFollowUp === 'string' ? normalizeWhitespace(rawFollowUp).slice(0, 160) : '';
    followUp = fromModel || followUpFor(missing.merchant, language);
    if (!followUp.endsWith('?') && !followUp.endsWith('？')) followUp += '?';
  }

  return { expenses, follow_up: followUp };
}

export function followUpFor(merchant, language = 'en') {
  const label = merchant || 'that';
  if (language === 'hi') return `${label} कितने का था?`;
  if (language === 'te') return `${label} ఎంతకు కొన్నారు?`;
  return `How much did ${label.toLowerCase()} cost?`;
}

function runLocal(text, context, mode, notice = null) {
  const today = context.today || todayIST();
  const result = localExtract(text, { ...context, today });
  const shaped = normalizeExtraction(result, { ...context, today });
  if (!shaped.expenses.length) {
    throw httpError(422, 'NO_EXPENSE', 'I could not find an expense in that. Try something like "120 on auto".');
  }
  return { entries: shaped.expenses, follow_up: shaped.follow_up, mode, notice };
}

/**
 * Extract expenses from text using Sarvam-105B. Falls back to the simple local
 * parser when no key is configured, or when Sarvam fails and fallback is on.
 */
export async function extractExpenses(text, context = {}) {
  const cleanText = String(text ?? '').trim();
  if (!cleanText) throw httpError(400, 'EMPTY_TEXT', 'Type or say what you spent.');
  if (cleanText.length > 2000) {
    throw httpError(400, 'TEXT_TOO_LONG', 'That note is too long. Keep it under 2,000 characters.');
  }

  const today = context.today || todayIST();
  const defaultDate = context.defaultDate && isValidISODate(context.defaultDate) ? context.defaultDate : null;
  const language = LANGUAGES.includes(context.language) ? context.language : 'en';
  const categories = context.categories || [];
  const fullContext = { text: cleanText, language, categories, today, defaultDate };

  if (!isSarvamConfigured()) {
    return runLocal(cleanText, fullContext, 'local', 'Sarvam is not configured, so the built-in parser read your text.');
  }

  try {
    const raw = await extractWithSarvam({
      text: cleanText,
      language,
      categories,
      today,
      defaultDate,
    });
    const shaped = normalizeExtraction(raw, fullContext);
    if (!shaped.expenses.length) {
      // The LLM found nothing. Let the local parser have a look before giving up.
      return runLocal(cleanText, fullContext, 'local-fallback', 'The voice model found no clear expense, so the built-in parser tried. Check each entry.');
    }
    return { entries: shaped.expenses, follow_up: shaped.follow_up, mode: 'sarvam', notice: null };
  } catch (err) {
    if (err?.sarvam) {
      console.warn(`[sarvam] text extraction failed: ${err.code} ${err.extra?.detail || err.message}`);
      if (process.env.SARVAM_FALLBACK !== 'false') {
        try {
          return runLocal(cleanText, fullContext, 'local-fallback', 'Sarvam is unavailable, so the built-in parser read your text. Check each entry.');
        } catch (fallbackErr) {
          if (fallbackErr?.status === 422) throw fallbackErr;
        }
      }
      throw httpError(err.status || 503, err.code || 'SARVAM_ERROR', err.message);
    }
    throw err;
  }
}

export { addDaysISO };
