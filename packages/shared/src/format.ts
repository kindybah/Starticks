import { currencyDecimals } from './money';
/**
 * Formatting follows the app's interface language: apps call setFormatLanguage() when the language changes,
 * so every existing formatMoney/formatCardDate/... call localises without threading a locale through.
 */
let LOC = 'en-US';
let LANG: 'en' | 'fr' = 'en';
const WORDS = { en: { free: 'Free', from: 'From' }, fr: { free: 'Gratuit', from: 'À partir de' } } as const;
export function setFormatLanguage(lang: 'en' | 'fr') {
  LANG = lang === 'fr' ? 'fr' : 'en';
  LOC = LANG === 'fr' ? 'fr-FR' : 'en-US';
}
export const formatLocale = () => LOC;

export function formatMoney(cents: number, currency = 'USD'): string {
  if (cents === 0) return WORDS[LANG].free;
  const d = currencyDecimals(currency);
  const major = cents / 10 ** d;
  try {
    return new Intl.NumberFormat(LOC, {
      style: 'currency',
      currency,
      minimumFractionDigits: Number.isInteger(major) ? 0 : d,
      maximumFractionDigits: d,
    })
      .format(major)
      .replace(/\u202f/g, '\u00a0');
  } catch {
    return `${major.toFixed(Number.isInteger(major) ? 0 : d)} ${currency}`;
  }
}

export function priceLabel(min: number, max: number, currency = 'USD'): string {
  if (max === 0) return WORDS[LANG].free;
  if (min === max) return formatMoney(min, currency);
  if (min === 0) return `${WORDS[LANG].free} – ${formatMoney(max, currency)}`;
  return `${WORDS[LANG].from} ${formatMoney(min, currency)}`;
}

const opts = (tz: string, o: Intl.DateTimeFormatOptions): Intl.DateTimeFormatOptions => ({ timeZone: tz, ...o });

/** "Sat, Dec 14 • 7:00 PM" — the scannable date line used on event cards. */
export function formatCardDate(iso: string, tz = 'UTC'): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString(LOC, opts(tz, { weekday: 'short', month: 'short', day: 'numeric' }));
  const time = d.toLocaleTimeString(LOC, opts(tz, { hour: 'numeric', minute: '2-digit' }));
  return `${day} • ${time}`;
}

export function formatDateRange(startIso: string, endIso: string, tz = 'UTC'): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  const sameDay =
    s.toLocaleDateString(LOC, opts(tz, {})) === e.toLocaleDateString(LOC, opts(tz, {}));
  const date = (d: Date) =>
    d.toLocaleDateString(LOC, opts(tz, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }));
  const time = (d: Date) => d.toLocaleTimeString(LOC, opts(tz, { hour: 'numeric', minute: '2-digit' }));
  if (sameDay) return `${date(s)} · ${time(s)} – ${time(e)}`;
  return `${date(s)}, ${time(s)} – ${date(e)}, ${time(e)}`;
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'event'
  );
}

export function eventPath(e: { id: string; slug: string }): string {
  return `/e/${e.slug}-${e.id}`;
}

/** Pulls the id back out of an /e/:slug-:id path segment. */
export function idFromEventParam(param: string): string {
  const i = param.lastIndexOf('-');
  return i === -1 ? param : param.slice(i + 1);
}

/** Like formatMoney, but prints $0 instead of "Free" (balances, payouts, refunds). */
export function formatAmount(cents: number, currency = 'USD'): string {
  if (cents !== 0) return formatMoney(cents, currency);
  try {
    return new Intl.NumberFormat(LOC, { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(0).replace(/\u202f/g, '\u00a0');
  } catch {
    return `0 ${currency}`;
  }
}
