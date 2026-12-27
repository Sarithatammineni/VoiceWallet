const INR0 = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const INR2 = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Format rupees with Indian digit grouping. Whole amounts hide ".00". */
export function formatINR(value: number): string {
  const rounded = Math.round(Math.abs(value) * 100) / 100;
  const whole = Math.abs(rounded - Math.round(rounded)) < 0.005;
  const text = whole ? INR0.format(Math.round(rounded)) : INR2.format(rounded);
  return value < 0 ? `-${text}` : text;
}

export function formatINRShort(value: number): string {
  const n = Math.abs(value);
  let text: string;
  if (n >= 1_00_00_000) text = `${trimZero(n / 1_00_00_000)}Cr`;
  else if (n >= 1_00_000) text = `${trimZero(n / 1_00_000)}L`;
  else if (n >= 1_000) text = `${trimZero(n / 1_000)}k`;
  else text = String(Math.round(n));
  return `${value < 0 ? '-' : ''}₹${text}`;
}

function trimZero(n: number): string {
  return n.toFixed(1).replace(/\.0$/, '');
}

/** Today's date in Asia/Kolkata as YYYY-MM-DD, regardless of device time zone. */
export function todayISTClient(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function startOfWeekISO(today: string): string {
  const [y, m, d] = today.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  const offset = (dow + 6) % 7; // Monday = 0
  return addDaysISO(today, -offset);
}

function utcDate(iso: string): Date {
  return new Date(`${iso}T12:00:00Z`);
}

export function formatDateLong(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(utcDate(iso));
}

export function formatDateShort(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(utcDate(iso));
}

export function formatMonthYear(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(utcDate(iso));
}

export function relativeDayLabel(iso: string): string {
  const today = todayISTClient();
  if (iso === today) return 'Today';
  if (iso === addDaysISO(today, -1)) return 'Yesterday';
  return formatDateLong(iso);
}

export function relativeDayLabelShort(iso: string): string {
  const today = todayISTClient();
  if (iso === today) return 'Today';
  if (iso === addDaysISO(today, -1)) return 'Yesterday';
  return formatDateShort(iso);
}

export function dayGroupLabel(iso: string): string {
  return relativeDayLabel(iso);
}

export function monthLabel(month: string): string {
  return formatMonthYear(`${month}-01`);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return dt.toISOString().slice(0, 7);
}

export function currentMonthIST(): string {
  return todayISTClient().slice(0, 7);
}

export function greetingIST(): string {
  const hourText = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    hourCycle: 'h23',
  }).format(new Date());
  const hour = Number(hourText);
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function paymentLabel(method: string): string {
  if (method === 'upi') return 'UPI';
  if (method === 'card') return 'Card';
  return 'Cash';
}

export function confidenceLabel(confidence: number): string {
  if (confidence >= 0.85) return 'Looks clear';
  if (confidence >= 0.6) return 'Check once';
  return 'Please check';
}

/** Parse a typed amount. Returns rupees rounded to paise, or null when invalid. */
export function parseAmountInput(value: string): number | null {
  const clean = value.replace(/[,\s₹]/g, '');
  if (!clean || !/^\d+(?:\.\d{0,2})?$/.test(clean)) return null;
  const n = Number(clean);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

/** Keep only digits and one decimal point, with at most two decimal places. */
export function sanitizeAmountInput(value: string): string {
  let clean = value.replace(/[^\d.]/g, '');
  const firstDot = clean.indexOf('.');
  if (firstDot !== -1) {
    clean = `${clean.slice(0, firstDot + 1)}${clean.slice(firstDot + 1).replace(/\./g, '')}`;
    const [whole, fraction] = clean.split('.');
    clean = `${whole.slice(0, 9)}.${(fraction || '').slice(0, 2)}`;
  } else {
    clean = clean.slice(0, 9);
  }
  return clean;
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'S';
  const first = words[0][0] || '';
  const second = words.length > 1 ? words[words.length - 1][0] || '' : '';
  return `${first}${second}`.toUpperCase();
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || 'there';
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
