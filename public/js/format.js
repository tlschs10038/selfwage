// Selfwage — formatting & small date helpers (no dependencies).
// Dates are handled as local calendar dates in ISO form (YYYY-MM-DD) to avoid timezone drift.

export const CURRENCIES = [
  { code: 'USD', label: 'USD — US dollar', symbol: '$', decimals: 2, locale: 'en-US' },
  { code: 'EUR', label: 'EUR — Euro', symbol: '€', decimals: 2, locale: 'de-DE' },
  { code: 'GBP', label: 'GBP — British pound', symbol: '£', decimals: 2, locale: 'en-GB' },
  { code: 'CAD', label: 'CAD — Canadian dollar', symbol: 'CA$', decimals: 2, locale: 'en-CA' },
  { code: 'AUD', label: 'AUD — Australian dollar', symbol: 'A$', decimals: 2, locale: 'en-AU' },
  { code: 'KRW', label: 'KRW — Korean won', symbol: '₩', decimals: 0, locale: 'ko-KR' },
  { code: 'JPY', label: 'JPY — Japanese yen', symbol: '¥', decimals: 0, locale: 'ja-JP' },
  { code: 'CHF', label: 'CHF — Swiss franc', symbol: 'CHF', decimals: 2, locale: 'de-CH' },
  { code: 'SEK', label: 'SEK — Swedish krona', symbol: 'kr', decimals: 2, locale: 'sv-SE' },
  { code: 'SGD', label: 'SGD — Singapore dollar', symbol: 'S$', decimals: 2, locale: 'en-SG' },
  { code: 'INR', label: 'INR — Indian rupee', symbol: '₹', decimals: 2, locale: 'en-IN' },
];

const CURRENCY_MAP = Object.fromEntries(CURRENCIES.map((c) => [c.code, c]));

export function currencyInfo(code) {
  return CURRENCY_MAP[code] || CURRENCY_MAP.USD;
}

export function currencyDecimals(code) {
  return currencyInfo(code).decimals;
}

/** Round a money amount to the currency's smallest unit. */
export function roundMoney(value, currency = 'USD') {
  const d = currencyDecimals(currency);
  const f = 10 ** d;
  const sign = value < 0 ? -1 : 1;
  return (sign * Math.round((Math.abs(value) + Number.EPSILON) * f)) / f;
}

/** Parse a user-typed number; returns NaN when it is not a valid number. */
export function parseNumber(input) {
  if (typeof input === 'number') return input;
  if (input == null) return NaN;
  const cleaned = String(input).replace(/[\s,_]/g, '').replace(/[^\d.\-]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

export function formatMoney(value, currency = 'USD', opts = {}) {
  const info = currencyInfo(currency);
  const n = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: info.code,
      minimumFractionDigits: info.decimals,
      maximumFractionDigits: info.decimals,
      currencyDisplay: 'narrowSymbol',
      signDisplay: opts.sign ? 'exceptZero' : 'auto',
    }).format(n);
  } catch (e) {
    return `${info.symbol}${n.toFixed(info.decimals)}`;
  }
}

/** Format without cents when the amount is whole, e.g. for compact labels. */
export function formatMoneyCompact(value, currency = 'USD') {
  const d = currencyDecimals(currency);
  const n = Number.isFinite(value) ? value : 0;
  const isWhole = Math.abs(n - Math.round(n)) < 1e-9;
  return formatMoney(n, currency, {}) // keep consistent, then trim zeros only if whole
    .replace(d > 0 && isWhole ? new RegExp(`\\.${'0'.repeat(d)}$`) : /$^/, '');
}

export function formatPercent(value) {
  const n = Number.isFinite(value) ? value : 0;
  const rounded = Math.round(n * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
}

// ---------- Dates ----------

export function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Parse YYYY-MM-DD as a local date (not UTC). Returns null if invalid. */
export function parseISODate(iso) {
  if (typeof iso !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return date;
}

export function isValidISODate(iso) {
  return parseISODate(iso) !== null;
}

export function todayISO() {
  return toISODate(new Date());
}

export function addDaysISO(iso, days) {
  const d = parseISODate(iso);
  if (!d) return iso;
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

/** Add months while clamping the day-of-month to the target month's length. */
export function addMonthsISO(iso, months) {
  const d = parseISODate(iso);
  if (!d) return iso;
  const day = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return toISODate(target);
}

export function daysBetween(fromISO, toISO) {
  const a = parseISODate(fromISO);
  const b = parseISODate(toISO);
  if (!a || !b) return 0;
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatDate(iso, style = 'medium') {
  const d = parseISODate(iso);
  if (!d) return '—';
  const wd = WEEKDAYS_LONG[d.getDay()];
  const mon = MONTHS_SHORT[d.getMonth()];
  const monLong = MONTHS_LONG[d.getMonth()];
  const day = d.getDate();
  const year = d.getFullYear();
  if (style === 'long') return `${wd}, ${monLong} ${day}, ${year}`;
  if (style === 'short') return `${mon} ${day}`;
  if (style === 'monthYear') return `${monLong} ${year}`;
  return `${mon} ${day}, ${year}`;
}

export function formatMonthKey(key) {
  const [y, m] = key.split('-').map(Number);
  return `${MONTHS_SHORT[(m || 1) - 1]} ${String(y).slice(2)}`;
}

export function relativeDayLabel(days) {
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  if (days > 0) return `in ${days} days`;
  return `${Math.abs(days)} days ago`;
}

export function weekdayName(iso) {
  const d = parseISODate(iso);
  return d ? WEEKDAYS_LONG[d.getDay()] : '';
}

/** Friendly greeting by local hour. */
export function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 5) return 'Still up';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export function uid(prefix = 'id') {
  const rand = Math.random().toString(36).slice(2, 8);
  const time = Date.now().toString(36);
  return `${prefix}_${time}${rand}`;
}

/** Escape text for safe inclusion in HTML strings (only used for static templates). */
export function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
