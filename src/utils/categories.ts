import type { Category, PaymentMethod } from '../types';

export interface CategoryMeta {
  icon: string;
  color: string;
}

export const DEFAULT_CATEGORY_META: Record<string, CategoryMeta> = {
  food: { icon: 'utensils', color: '#F7B267' },
  transport: { icon: 'bus', color: '#79C2C0' },
  shopping: { icon: 'shopping-bag', color: '#E7A6D9' },
  bills: { icon: 'receipt', color: '#B8A1E3' },
  health: { icon: 'heart-pulse', color: '#C5DD8B' },
  fun: { icon: 'clapperboard', color: '#FF9F8A' },
  education: { icon: 'book-open', color: '#8FB8E8' },
  other: { icon: 'shapes', color: '#D9C7A6' },
};

const FALLBACK_COLORS = ['#F7B267', '#79C2C0', '#E7A6D9', '#B8A1E3', '#C5DD8B', '#FF9F8A', '#8FB8E8', '#D9C7A6'];

export function resolveCategoryMeta(name: string, categories?: Category[]): CategoryMeta {
  const fromDb = categories?.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (fromDb) return { icon: fromDb.icon, color: fromDb.color };
  const fallback = DEFAULT_CATEGORY_META[name.toLowerCase()];
  if (fallback) return fallback;
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) % 997;
  return { icon: 'tag', color: FALLBACK_COLORS[hash % FALLBACK_COLORS.length] };
}

const CATEGORY_HINTS: Record<string, string[]> = {
  Food: ['chai', 'tea', 'coffee', 'food', 'lunch', 'dinner', 'breakfast', 'snack', 'biryani', 'dosa', 'idli', 'restaurant', 'swiggy', 'zomato', 'hotel', 'tiffin', 'grocer', 'vegetable', 'milk', 'cafe', 'bakery', 'pizza', 'burger', 'juice', 'mess', 'canteen'],
  Transport: ['auto', 'rickshaw', 'cab', 'taxi', 'uber', 'ola', 'bus', 'metro', 'train', 'petrol', 'diesel', 'fuel', 'parking', 'toll', 'rapido', 'bike'],
  Shopping: ['shirt', 'shoes', 'clothes', 'amazon', 'flipkart', 'myntra', 'mall', 'dress', 'saree', 'gift', 'shopping', 'electronics', 'mobile', 'bazaar'],
  Bills: ['bill', 'electricity', 'water', 'recharge', 'internet', 'wifi', 'gas', 'cylinder', 'rent', 'dth', 'broadband', 'emi', 'insurance', 'jio', 'airtel', 'vodafone', 'vi ', 'bescom', 'tata power'],
  Health: ['medicine', 'doctor', 'hospital', 'pharmacy', 'medical', 'tablet', 'lab', 'clinic', 'dentist', 'chemist'],
  Fun: ['movie', 'cinema', 'ticket', 'game', 'gaming', 'party', 'concert', 'outing', 'picnic', 'netflix', 'spotify'],
  Education: ['book', 'stationery', 'pen', 'notebook', 'fee', 'course', 'class', 'tuition', 'exam', 'college', 'school'],
};

function hasToken(haystack: string, needle: string): boolean {
  const escaped = needle.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!escaped) return false;
  try {
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(haystack);
  } catch {
    return haystack.includes(needle);
  }
}

/** Best-effort category guess used to prefill a bank debit. The user can change it. */
export function guessCategoryFromText(text: string, categories: Category[]): string {
  const hay = text.toLowerCase();
  for (const c of categories) {
    if (c.name.toLowerCase() !== 'other' && c.name.length >= 3 && hasToken(hay, c.name.toLowerCase())) return c.name;
  }
  for (const [name, words] of Object.entries(CATEGORY_HINTS)) {
    const actual = categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (actual && words.some((word) => hasToken(hay, word))) return actual.name;
  }
  return categories.find((c) => c.name.toLowerCase() === 'other')?.name || categories[0]?.name || 'Other';
}

/** Turn "UPI/JIO RECHARGE" into "Jio Recharge" for a friendlier prefilled merchant. */
export function merchantFromDescription(description: string): string {
  let text = description.trim();
  text = text.replace(/^(UPI|POS|CARD|NEFT|IMPS|RTGS|ATM|ACH|ECS|INB|SI|MMT)\s*[/\-:|]\s*/i, '');
  text = text.replace(/^(UPI|POS|CARD|NEFT|IMPS|RTGS|ATM|ACH|ECS|INB)\s+/i, '');
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) text = description.trim() || 'Bank debit';
  return text
    .split(' ')
    .map((word) => {
      if (/^[a-z]/.test(word)) return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      if (/^[A-Z]{2,}$/.test(word)) return word.charAt(0) + word.slice(1).toLowerCase();
      return word;
    })
    .join(' ')
    .slice(0, 60);
}

export function paymentFromDescription(description: string): PaymentMethod {
  const d = description.toLowerCase();
  if (/\b(card|pos|visa|mastercard|rupay|swipe)\b/.test(d)) return 'card';
  if (/\b(upi|gpay|phonepe|paytm|bhim|neft|imps|rtgs)\b/.test(d)) return 'upi';
  if (/\b(atm|cash)\b/.test(d)) return 'cash';
  return 'upi';
}
