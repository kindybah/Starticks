import { ApiError } from '@starticks/client';
import type { AdCampaign, AdChannel, CampaignStatus, ChannelState, LedgerEntry } from '@starticks/shared';
import type { IconName } from '@starticks/ui';

/** Balances and spend: always show cents-precision money, $0 rather than "Free". */
export const money = (cents: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
/** Short money for axes and tiles ($1.2k). */
export const moneyShort = (cents: number) => {
  const d = cents / 100;
  if (Math.abs(d) >= 1000) return `$${(d / 1000).toFixed(d >= 10_000 ? 0 : 1)}k`;
  return `$${d.toFixed(d % 1 === 0 ? 0 : 2)}`;
};
export const num = (n: number) => n.toLocaleString('en-US');
export const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;
export const ctr = (clicks: number, impressions: number) => (impressions ? pct(clicks / impressions, 2) : '—');

export const dateShort = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: iso.length === 10 ? 'UTC' : undefined,
  });
export const dateLong = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
export const ymd = (d: Date) => d.toISOString().slice(0, 10);

export function ago(iso?: string, now = Date.now()) {
  if (!iso) return 'Not synced yet';
  const m = Math.round((now - Date.parse(iso)) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return dateTime(iso);
}

export const CHANNEL_LABEL: Record<AdChannel, string> = {
  starticks: 'Starticks',
  facebook: 'Facebook',
  instagram: 'Instagram',
};
export const CHANNEL_SUB: Record<AdChannel, string> = {
  starticks: 'Search, Discovery, Category and Related',
  facebook: 'Feed, Stories and Reels',
  instagram: 'Feed, Stories and Reels',
};
export const isMeta = (c: AdChannel) => c !== 'starticks';

export type Tone = 'success' | 'warning' | 'danger' | 'brand' | undefined;

export const CAMPAIGN_STATUS: Record<CampaignStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: undefined },
  awaiting_payment: { label: 'Awaiting payment', tone: 'warning' },
  in_review: { label: 'In review', tone: 'brand' },
  rejected: { label: 'Rejected', tone: 'danger' },
  scheduled: { label: 'Scheduled', tone: 'brand' },
  active: { label: 'Active', tone: 'success' },
  paused: { label: 'Paused', tone: 'warning' },
  ended: { label: 'Ended', tone: undefined },
  canceled: { label: 'Cancelled', tone: undefined },
};

/** Human label + tone + icon for one channel's own status. */
export function channelStatus(st: ChannelState, pendingJobs: { type: string; channel?: AdChannel }[] = []): { label: string; detail?: string; tone: Tone; icon: IconName } {
  const meta = isMeta(st.channel);
  const pending = (t: string) => pendingJobs.some((j) => j.type === t && (!j.channel || j.channel === st.channel));
  if (meta && st.status === 'paused' && (st.reason === 'Resume requested' || pending('resume')))
    return {
      label: 'Resume requested',
      detail: 'Waiting for Meta to confirm. It restarts in a few minutes.',
      tone: 'warning',
      icon: 'clock',
    };
  if (!st.enabled)
    return {
      label: 'Not included',
      detail: 'This channel is off for this campaign.',
      tone: undefined,
      icon: 'minus',
    };
  switch (st.status) {
    case 'draft':
      return {
        label: 'Draft',
        detail: 'Not submitted yet.',
        tone: undefined,
        icon: 'edit',
      };
    case 'pending_review':
      return meta
        ? {
            label: 'In review',
            detail: 'Waiting for Starticks and Meta to approve the ad.',
            tone: 'brand',
            icon: 'clock',
          }
        : {
            label: 'In review',
            detail: 'Waiting for Starticks to approve the ad.',
            tone: 'brand',
            icon: 'clock',
          };
    case 'rejected':
      return {
        label: meta ? 'Rejected by Meta' : 'Rejected',
        tone: 'danger',
        icon: 'x',
      };
    case 'provisioning':
      return {
        label: 'Setting up on Meta',
        detail: 'Creating the ad on Meta. It stays paused until everything is ready.',
        tone: 'brand',
        icon: 'clock',
      };
    case 'ready':
      return {
        label: 'Ready',
        detail: 'Approved and funded. Starts with your schedule.',
        tone: 'brand',
        icon: 'check',
      };
    case 'active':
      return { label: 'Delivering', tone: 'success', icon: 'check' };
    case 'pause_requested':
      return {
        label: 'Pause requested',
        detail: 'Waiting for Meta to confirm. It can deliver for a few more minutes.',
        tone: 'warning',
        icon: 'clock',
      };
    case 'paused':
      return {
        label: 'Paused',
        detail: 'Not delivering. Resume any time before the schedule ends.',
        tone: 'warning',
        icon: 'clock',
      };
    case 'stop_requested':
      return {
        label: 'Stop requested',
        detail: 'Waiting for Meta to confirm.',
        tone: 'warning',
        icon: 'clock',
      };
    case 'ended':
      return { label: 'Ended', tone: undefined, icon: 'check' };
    case 'error':
      return { label: 'Needs attention', tone: 'danger', icon: 'help' };
  }
}

export const canPauseChannel = (c: AdCampaign, st: ChannelState) =>
  st.enabled && !['ended', 'canceled', 'draft', 'awaiting_payment'].includes(c.status) && ['active', 'ready', 'pending_review'].includes(st.status);
export const canResumeChannel = (c: AdCampaign, st: ChannelState, pendingJobs: { type: string; status: string; channel?: AdChannel }[] = []) =>
  st.enabled &&
  !['ended', 'canceled'].includes(c.status) &&
  st.status === 'paused' &&
  st.reason !== 'Resume requested' &&
  !pendingJobs.some((j) => j.type === 'resume' && j.status === 'pending' && j.channel === st.channel);

export const errMsg = (e: unknown, fallback = 'Something went wrong. Try again.') => (e instanceof ApiError || e instanceof Error ? e.message || fallback : fallback);
export const isForbidden = (e: unknown) => e instanceof ApiError && e.status === 403;

/** Plain-language description of a ledger line. */
export function ledgerText(e: Pick<LedgerEntry, 'type' | 'channel' | 'amountCents' | 'source' | 'note'>): { title: string; sign: 1 | -1 | 0 } {
  const ch = e.channel ? CHANNEL_LABEL[e.channel] : '';
  switch (e.type) {
    case 'cash_received':
      return { title: 'Payment received', sign: 1 };
    case 'service_fee':
      return { title: 'Service fee (earned by Starticks)', sign: -1 };
    case 'media_reserve':
      return e.amountCents < 0 ? { title: `${ch} budget moved to another channel`, sign: 0 } : { title: `${ch} budget set aside`, sign: 0 };
    case 'media_spend':
      return {
        title: e.source === 'meta_reconciliation' ? `${ch} spend reported by Meta` : `${ch} spend (qualified impressions)`,
        sign: -1,
      };
    case 'adjustment':
      return {
        title: e.source === 'meta_reconciliation' ? `${ch} spend corrected by Meta` : `${ch} spend adjustment`,
        sign: -1,
      };
    case 'release':
      return { title: `Unused ${ch} budget released`, sign: 0 };
    case 'refund':
      return { title: 'Refunded to your card', sign: -1 };
    case 'credit':
      return { title: 'Kept as Starticks Ads credit', sign: 0 };
    case 'overage_review':
      return { title: 'Absorbed by Starticks', sign: 0 };
    case 'payout_deduction':
      return { title: 'Deducted from your ticket sales', sign: -1 };
  }
}

/** Fraction of the schedule elapsed (0–1). */
export function elapsed(c: Pick<AdCampaign, 'schedule'>, now = Date.now()) {
  const s = Date.parse(c.schedule.start);
  const e = Date.parse(c.schedule.end);
  if (e <= s) return 0;
  return Math.max(0, Math.min(1, (now - s) / (e - s)));
}

export const tierName = (c: AdCampaign) => (c.funding.model === 'prepaid' ? c.funding.package.name : 'Pay from sales');
export const hasFeature = (c: AdCampaign, f: 'experiments' | 'suggestions') => c.funding.model === 'prepaid' && c.funding.package.features.includes(f);
