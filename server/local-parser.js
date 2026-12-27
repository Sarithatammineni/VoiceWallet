import { addDaysISO } from './util.js';

/**
 * Small rule-based parser used for typed text when Sarvam is not configured
 * (or as a fallback when the Sarvam text call fails). It is deliberately
 * conservative: it never invents an amount. The LLM path is the primary one.
 */

const CATEGORY_KEYWORDS = {
  Food: [
    'chai', 'tea', 'coffee', 'food', 'lunch', 'dinner', 'breakfast', 'snack', 'snacks', 'biryani',
    'dosa', 'idli', 'vada', 'samosa', 'restaurant', 'swiggy', 'zomato', 'hotel', 'tiffin', 'groceries',
    'grocery', 'vegetables', 'milk', 'curd', 'fruits', 'canteen', 'mess', 'pizza', 'burger', 'bakery',
    'sandwich', 'juice', 'meals', 'cafe', 'ఛాయ్', 'టీ', 'కాఫీ', 'భోజనం', 'టిఫిన్', 'టిఫ్ఫిన్', 'కూరగాయలు',
    'పాలు', 'స్నాక్స్', 'ఛాయికి', 'టీకి', 'కాఫీకి', 'భోజనానికి', 'టిఫిన్‌కి', 'టిఫిన్ కి', 'కూరగాయలకు',
    'పాలకు', 'चाय', 'खाना', 'नाश्ता', 'दोसा', 'समोसा', 'कॉफी', 'दूध', 'सब्जी', 'राशन',
  ],
  Transport: [
    'auto', 'rickshaw', 'cab', 'taxi', 'uber', 'ola', 'bus', 'metro', 'train', 'petrol', 'diesel',
    'fuel', 'parking', 'toll', 'rapido', 'bike', 'కార్', 'ఆటో', 'బస్సు', 'మెట్రో', 'ట్రైన్', 'పెట్రోల్',
    'డీజిల్', 'టాక్సీ', 'ఆటోరిక్షా', 'ఆటోకి', 'ఆటోకు', 'ఆటోలో', 'బస్సుకు', 'మెట్రోకి', 'ట్రైన్‌కి', 'ట్రైన్ కి',
    'ఆటోరిక్షాకి', 'ऑटो', 'बस', 'टैक्सी', 'मेट्रो', 'ट्रेन', 'पेट्रोल', 'डीज़ल', 'रिक्शा',
  ],
  Shopping: [
    'shirt', 'tshirt', 'shoes', 'clothes', 'amazon', 'flipkart', 'myntra', 'mall', 'dress', 'saree',
    'kurta', 'gift', 'shopping', 'electronics', 'mobile', 'headphones', 'చీర', 'బట్టలు', 'షర్ట్', 'చెప్పులు',
    'కూర్చెరు', 'कपड़े', 'शर्ट', 'साड़ी', 'जूते', 'खरीदारी', 'उपहार',
  ],
  Bills: [
    'bill', 'bills', 'electricity', 'current', 'water', 'recharge', 'internet', 'wifi', 'gas',
    'cylinder', 'rent', 'dth', 'broadband', 'emi', 'insurance', 'కరెంట్', 'బిల్లు', 'రీచార్జ్', 'ఇంటర్నెట్',
    'గ్యాస్', 'అద్దె', 'नियर', 'बिजली', 'पानी', 'रिचार्ज', 'इंटरनेट', 'गैस', 'किराया', 'बिल',
  ],
  Health: [
    'medicine', 'medicines', 'doctor', 'hospital', 'pharmacy', 'medical', 'tablet', 'tablets', 'lab',
    'clinic', 'dentist', 'chemist', 'మందులు', 'మందు', 'డాక్టర్', 'వైద్యం', 'ఆసుపత్రి', 'दवाई', 'दवा', 'डॉक्टर',
    'अस्पताल', 'फार्मेसी', 'इलाज',
  ],
  Fun: [
    'movie', 'movies', 'cinema', 'ticket', 'tickets', 'game', 'gaming', 'party', 'concert', 'outing',
    'picnic', 'netflix', 'spotify', 'సినిమా', 'టికెట్', 'టికెట్లు', 'పార్టీ', 'ఆట', 'సినిమాకి', 'టికెట్‌కి', 'టికెట్ కి',
    'टिकट',
    'पार्टी', 'खेल', 'घूमना',
  ],
  Education: [
    'book', 'books', 'stationery', 'pen', 'notebook', 'fees', 'fee', 'course', 'class', 'tuition',
    'exam', 'college', 'school', 'పుస్తకం', 'పుస్తకాలు', 'ఫీజు', 'కోర్సు', 'క్లాస్', 'పరీక్ష', 'పుస్తకానికి', 'పుస్తకాలకు',
    'किताब', 'कॉपी',
    'फीस', 'कोर्स', 'क्लास', 'परीक्षा', 'स्टेशनरी',
  ],
};

const PAYMENT_WORDS = {
  cash: ['cash', 'నగదు', 'कैश', 'नकद'],
  upi: ['upi', 'gpay', 'g pay', 'google pay', 'phonepe', 'phone pe', 'paytm', 'bhim', 'యూపీఐ', 'यूपीआई', 'फोनपे', 'पेटीएम'],
  card: ['card', 'debit card', 'credit card', 'swipe', 'కార్డ్', 'कार्ड'],
};

const STOP_TOKENS = new Set([
  'i', 'we', 'my', 'me', 'our', 'spent', 'spend', 'paid', 'pay', 'pays', 'bought', 'buy', 'gave', 'cost',
  'costs', 'was', 'were', 'is', 'are', 'for', 'on', 'at', 'of', 'to', 'by', 'via', 'using', 'with',
  'from', 'and', 'or', 'also', 'rs', 'inr', 'rupee', 'rupees', 'only', 'just', 'total', 'around', 'about',
  'approx', 'cash', 'upi', 'card', 'debit', 'credit', 'gpay', 'phonepe', 'paytm', 'today', 'yesterday',
  'kal', 'aaj', 'ninna', 'eeroju', 'morning', 'evening', 'night', 'noon', 'took', 'had', 'ate', 'ordered',
  'booked', 'it', 'that', 'this', 'a', 'an', 'some', 'gave', 'paying', 'spending', 'buying', 'made', 'k',
  'groceries', 'grocery', 'vegetables', 'vegetable', 'snacks', 'snack', 'lunch', 'dinner', 'breakfast',
  'tiffin', 'meals', 'items', 'stuff', 'things', 'కూరగాయలు', 'राशन', 'सब्जी',
  'मैं', 'मैंने', 'मेरा', 'मेरी', 'मेरे', 'पर', 'में', 'को', 'का', 'की', 'के', 'लिए', 'खर्च', 'किया', 'दिया',
  'दिए', 'हुआ', 'रुपये', 'रुपया', 'रु', 'नगद', 'कैश', 'यूपीआई', 'कार्ड', 'आज', 'कल', 'परसों', 'और', 'भी',
  'कर', 'वाले', 'से', 'पे', 'खरीदा', 'लिया', 'गया', 'था', 'थी', 'थे', 'मैंने', 'उस', 'इस',
  'నేను', 'నా', 'నాకు', 'కి', 'కు', 'లో', 'నుండి', 'కోసం', 'ఖర్చు', 'చేశాను', 'కొన్నాను', 'తీసుకున్నాను',
  'చెల్లించాను', 'రూపాయలు', 'రూపాయి', 'రూ', 'నగదు', 'యూపీఐ', 'కార్డ్', 'ఈరోజు', 'నేడు', 'నిన్న', 'మొన్న',
  'మరియు', 'కూడా', 'ఒక', 'జరిపాను', 'పెట్టాను', 'ఇచ్చాను', 'ఆఫ్', 'నించి',
]);

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function hasPhrase(haystack, phrase) {
  const hay = String(haystack ?? '').toLowerCase();
  const needle = String(phrase).toLowerCase();
  if (!needle) return false;
  const escaped = escapeRegex(needle).replace(/\s+/g, '\\s+');
  try {
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'iu').test(hay);
  } catch {
    return hay.includes(needle);
  }
}

export function guessCategory(text, categoryNames = []) {
  const hay = String(text ?? '').toLowerCase();
  const available = new Map(categoryNames.map((name) => [String(name).toLowerCase(), name]));
  for (const [key, original] of available) {
    if (key.length < 3 || key === 'other') continue;
    if (hasPhrase(hay, key)) return original;
  }
  for (const [name, words] of Object.entries(CATEGORY_KEYWORDS)) {
    const actual = available.get(name.toLowerCase());
    if (!actual) continue;
    if (words.some((word) => hasPhrase(hay, word))) return actual;
  }
  return null;
}

function detectPayment(text) {
  for (const [method, words] of Object.entries(PAYMENT_WORDS)) {
    if (words.some((word) => hasPhrase(text, word))) return method;
  }
  return null;
}

function detectDateOffset(text) {
  if (
    hasPhrase(text, 'day before yesterday') ||
    hasPhrase(text, 'parson') ||
    hasPhrase(text, 'మొన్న') ||
    hasPhrase(text, 'परसों')
  ) {
    return -2;
  }
  if (
    hasPhrase(text, 'yesterday') ||
    hasPhrase(text, 'ninna') ||
    hasPhrase(text, 'kal') ||
    hasPhrase(text, 'నిన్న') ||
    hasPhrase(text, 'कल')
  ) {
    return -1;
  }
  if (
    hasPhrase(text, 'today') ||
    hasPhrase(text, 'aaj') ||
    hasPhrase(text, 'eeroju') ||
    hasPhrase(text, 'ఈరోజు') ||
    hasPhrase(text, 'నేడు') ||
    hasPhrase(text, 'आज')
  ) {
    return 0;
  }
  return null;
}

function splitSegments(text) {
  let t = String(text);
  // Protect thousands separators inside numbers (1,200 -> 1\u0001200).
  let previous;
  do {
    previous = t;
    t = t.replace(/(\d),(\d{3})(?!\d)/g, '$1\u0001$2');
  } while (t !== previous);
  return t
    .split(/\s*(?:[,;|]|\band\b|\baur\b|\bor\b|&|మరియు|और|తర్వాత)\s*/iu)
    .map((s) => s.trim())
    .filter(Boolean);
}

function findAmount(segment) {
  const re = /\d[\d\u0001]*(?:\.\d{1,2})?/g;
  const candidates = [];
  let match;
  while ((match = re.exec(segment)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    const prev = segment.slice(Math.max(0, start - 18), start).toLowerCase();
    const next = segment.slice(end, end + 18).toLowerCase();
    const beforeChar = start > 0 ? segment[start - 1] : '';
    const afterChar = segment[end] ?? '';
    const currencyBefore = /(?:₹|rs\.?\s*|inr\s*|rupees?\s*|రూ\.?\s*|रुपये?\s*|रु\.?\s*)$/i.test(prev);
    const currencyAfter = /^\s*(rupees?|rs\b|inr\b|రూపాయలు|రూ\b|रुपये\b|रु\b|k\b)/i.test(next);
    if (/[\p{L}\p{N}]/u.test(beforeChar) && !currencyBefore) continue;
    if (/[\p{L}\p{N}]/u.test(afterChar) && !currencyAfter) continue;
    if (/^\s*:\d/.test(next)) continue;

    let numeric = match[0].replace(/\u0001/g, '');
    let multiplier = 1;
    if (/^\s*k\b/i.test(next) && numeric.length <= 4) multiplier = 1000;

    const unitAfter = /^\s*(am|pm|a\.m|p\.m|kg|kgs|kms?|ml|litres?|liters?|cups?|pcs|pieces?|%|days?|months?|years?|hrs?|hours?|mins?|minutes?)\b/i.test(next);
    if (unitAfter) continue;

    let score = 0;
    if (/(?:₹|rs\.?\s*|inr\s*|rupees?\s*|రూ\.?\s*|रुपये?\s*|रु\.?\s*)$/i.test(prev)) score += 5;
    if (/^\s*(rupees?|rs\b|inr\b|రూపాయలు|రూ\b|रुपये\b|रु\b|k\b)/i.test(next)) score += 3;
    if (/(?:spent|paid|pay|cost|costs|for|on|gave|bought|from|at|खर्च|दिया|कीमत|लिए|का|की|के|में|को|ఖర్చు|కొన్నాను|చెల్లించాను|కి|కు|కోసం)\s*$/i.test(prev)) {
      score += 2;
    }
    const numberValue = Number(numeric);
    if (!Number.isFinite(numberValue)) continue;
    if (!Number.isInteger(numberValue) && multiplier === 1) {
      // Decimal is allowed (rupees and paise).
    }
    if (numberValue >= 1900 && numberValue <= 2100 && multiplier === 1 && score < 5) score -= 3;

    candidates.push({ start, end, value: numeric, multiplier, score });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score || b.start - a.start);
  const best = candidates[0];
  if (best.score < -2) return null;
  const amount = Math.round(Number(best.value) * best.multiplier * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return { ...best, amount };
}

function removePhrase(text, phrases) {
  let out = text;
  for (const phrase of phrases) {
    const escaped = escapeRegex(phrase).replace(/\s+/g, '\\s+');
    out = out.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'giu'), ' ');
  }
  return out;
}

function cleanMerchant(segment, amountMatch) {
  let text = segment;
  if (amountMatch) {
    text = `${text.slice(0, amountMatch.start)} ${text.slice(amountMatch.end)}`;
  }
  text = removePhrase(text, [
    'day before yesterday', 'yesterday', 'today', 'ninna', 'kal', 'aaj', 'eeroju', 'parson',
    'g pay', 'google pay', 'phone pe', 'debit card', 'credit card',
    'cash', 'upi', 'gpay', 'phonepe', 'paytm', 'bhim', 'card',
    'నిన్న', 'మొన్న', 'ఈరోజు', 'నేడు', 'నగదు', 'యూపీఐ', 'కార్డ్', 'यूपीआई', 'कैश', 'नकद', 'कार्ड', 'परसों', 'आज', 'कल',
  ]);
  const tokens = text
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter((token) => !/\d/.test(token) && !STOP_TOKENS.has(token.toLowerCase()));
  const merchant = tokens.join(' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!merchant) return '';
  return merchant.charAt(0).toUpperCase() + merchant.slice(1);
}

function followUpQuestion(merchant, language) {
  const label = merchant || 'that';
  if (language === 'hi') return `${label} कितने का था?`;
  if (language === 'te') return `${label} ఎంతకు కొన్నారు?`;
  return `How much did ${label.toLowerCase()} cost?`;
}

export function localExtract(text, { language = 'en', categories = [], today, defaultDate = null } = {}) {
  const baseDate = defaultDate || today;
  const names = categories.map((c) => (typeof c === 'string' ? c : c.name));
  const otherName = names.find((n) => n.toLowerCase() === 'other') || names[0] || 'Other';
  const segments = splitSegments(text);

  let currentDate = baseDate;
  const expenses = [];

  for (const segment of segments) {
    const offset = detectDateOffset(segment);
    if (offset !== null) currentDate = addDaysISO(today, offset);

    const amountMatch = findAmount(segment);
    const dateText = segment;
    const paymentCue = detectPayment(dateText);
    const dateCue = offset !== null;
    const cleaned = cleanMerchant(segment, amountMatch);
    const category = guessCategory(`${cleaned} ${segment}`, names) || otherName;

    const cue =
      Boolean(amountMatch) ||
      Boolean(paymentCue) ||
      Boolean(guessCategory(`${cleaned} ${segment}`, names)) ||
      /\b(for|paid|spent|bought|cost|gave)\b|ఖర్చు|కొన్నాను|చెల్లించాను|खर्च|खरीदा|दिया|लिया/i.test(segment);

    if (!cue) continue;
    if (!amountMatch && !cleaned) {
      // Nothing to record and no amount to ask about.
      if (!category || category === otherName) continue;
    }
    // Skip date-only or filler segments such as "today" with no expense content.
    if (!amountMatch && !cleaned && !guessCategory(segment, names)) continue;
    if (dateCue && !amountMatch && !cleaned) continue;

    const merchant = cleaned || category || 'Expense';
    expenses.push({
      amount: amountMatch ? amountMatch.amount : null,
      category,
      merchant,
      date: currentDate,
      payment_method: paymentCue || 'cash',
      confidence: amountMatch ? 0.62 : 0.3,
    });
  }

  const missing = expenses.find((e) => e.amount === null);
  return {
    expenses,
    follow_up: missing ? followUpQuestion(missing.merchant, language) : null,
  };
}
