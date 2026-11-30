import { ApiError } from '@starticks/client';
import type { PublicEvent } from '@starticks/shared';
import { locale } from './i18n';

export type EventPhase = 'draft' | 'on_sale' | 'sold_out' | 'ended';

export function phaseOf(e: Pick<PublicEvent, 'status' | 'endsAt' | 'soldOut'>, now = Date.now()): EventPhase {
  if (e.status !== 'published') return 'draft';
  if (Date.parse(e.endsAt) < now) return 'ended';
  if (e.soldOut) return 'sold_out';
  return 'on_sale';
}

export const sold = (e: PublicEvent) => e.tiers.reduce((s, t) => s + t.sold, 0);
export const capacity = (e: PublicEvent) => e.tiers.reduce((s, t) => s + t.capacity, 0);
export const gross = (e: PublicEvent) => e.tiers.reduce((s, t) => s + t.sold * t.price, 0);

export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' });
}

export function shortDateTime(iso: string) {
  return new Date(iso).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** True when the API refused because the account's email isn't confirmed yet. */
export function isUnverified(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403 && err.issues?.email === 'unverified';
}

/** Seconds left before "resend code" is allowed, counting from sign-up (when the first code was emailed). */
export function resendCooldown(createdAt: string, now = Date.now()): number {
  return Math.max(0, 60 - Math.floor((now - Date.parse(createdAt)) / 1000));
}

/**
 * The customer site for this deployment, worked out from where the organizer app runs:
 * organizer.starticks.com → https://starticks.com; localhost (dev) → http://localhost:5173.
 */
export function customerSiteUrl(loc: Pick<Location, 'protocol' | 'hostname'> = window.location): string {
  const env = import.meta.env.VITE_CUSTOMER_URL as string | undefined;
  if (env) return env.replace(/\/$/, '');
  if (/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(loc.hostname)) return 'http://localhost:5173';
  return `${loc.protocol}//${loc.hostname.replace(/^organizer\./, '')}`;
}

/** Public organizer page on the customer site. */
export const publicOrganizerUrl = (id: string) => `${customerSiteUrl()}/o/${id}`;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`;
}

export function longDate(iso: string) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(locale(), { month: 'long', day: 'numeric', year: 'numeric' });
}

/**
 * Dev only: the local API returns uploaded images as http://localhost:<api-port>/api/dev-uploads/…, which it serves
 * with a same-origin resource policy, so the browser won't show them on the organizer's port. Show them through
 * this app's /api proxy instead. Stored URLs are unchanged; production URLs pass straight through.
 */
export function displayUrl(url?: string): string | undefined {
  if (!url || !import.meta.env.DEV) return url;
  const m = /^https?:\/\/(?:localhost|127\.0\.0\.1):\d+(\/api\/dev-uploads\/.+)$/.exec(url);
  return m ? m[1] : url;
}
