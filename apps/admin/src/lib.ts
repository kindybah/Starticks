import { currencyDecimals, fromMinor } from '@starticks/shared';
import { locale } from './i18n';
export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' });

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const compact = (n: number) => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/**
 * Money in the currency's minor unit → "$1,234", "50 000 GNF", "KWD 1.250" (always shows $0, unlike formatMoney's "Free").
 * Decimals follow the currency (2 for USD/EUR, 0 for GNF/XOF/JPY, 3 for KWD); whole amounts drop the decimals.
 */
export const money = (minor: number, currency = 'USD') => {
  const d = currencyDecimals(currency);
  const major = fromMinor(minor, currency);
  try {
    return new Intl.NumberFormat(locale(), { style: 'currency', currency, minimumFractionDigits: Number.isInteger(major) ? 0 : d, maximumFractionDigits: Number.isInteger(major) ? 0 : d }).format(major);
  } catch {
    return `${major.toFixed(Number.isInteger(major) ? 0 : d)} ${currency}`;
  }
};

export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Compact relative time for dense lists: "just now", "5m ago", "2h ago", "3d ago", then "Mar 4". */
export function ago(iso: string | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
}

/** Short age for queue rows: "2h", "3d". */
export function age(iso: string | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
