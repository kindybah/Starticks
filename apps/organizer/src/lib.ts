import { ApiError } from '@starticks/client';
import type { PublicEvent } from '@starticks/shared';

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
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function shortDateTime(iso: string) {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** True when the API refused because the account's email isn't confirmed yet. */
export function isUnverified(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403 && err.issues?.email === 'unverified';
}

/** Seconds left before "resend code" is allowed, counting from sign-up (when the first code was emailed). */
export function resendCooldown(createdAt: string, now = Date.now()): number {
  return Math.max(0, 60 - Math.floor((now - Date.parse(createdAt)) / 1000));
}
