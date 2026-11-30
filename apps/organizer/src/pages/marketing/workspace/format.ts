import { ApiError } from '@starticks/client';
import type { AdCampaign, AdChannel, CampaignStatus, ChannelState, LedgerEntry } from '@starticks/shared';
import type { IconName } from '@starticks/ui';
import { t, locale } from '../../../i18n';

/** Balances and spend: always show cents-precision money, $0 rather than "Free". */
export const money = (cents: number, currency = 'USD') =>
  new Intl.NumberFormat(locale(), {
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
export const num = (n: number) => n.toLocaleString(locale());
export const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;
export const ctr = (clicks: number, impressions: number) => (impressions ? pct(clicks / impressions, 2) : '—');

export const dateShort = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString(locale(), {
    month: 'short',
    day: 'numeric',
    timeZone: iso.length === 10 ? 'UTC' : undefined,
  });
export const dateLong = (iso: string) =>
  new Date(iso).toLocaleDateString(locale(), {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString(locale(), {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
export const ymd = (d: Date) => d.toISOString().slice(0, 10);

export function ago(iso?: string, now = Date.now()) {
  if (!iso) return t('format.notSynced');
  const m = Math.round((now - Date.parse(iso)) / 60_000);
  if (m < 1) return t('format.justNow');
  if (m < 60) return t('format.minAgo', { n: m });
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
  get starticks() { return t('format.searchDiscoveryCategoryRelated'); },
  get facebook() { return t('format.feedStoriesReels'); },
  get instagram() { return t('format.feedStoriesReels'); },
};
export const isMeta = (c: AdChannel) => c !== 'starticks';

export type Tone = 'success' | 'warning' | 'danger' | 'brand' | undefined;

export const CAMPAIGN_STATUS: Record<CampaignStatus, { label: string; tone: Tone }> = {
  draft: { get label() { return t('common.draft'); }, tone: undefined },
  awaiting_payment: { get label() { return t('format.awaitingPayment'); }, tone: 'warning' },
  in_review: { get label() { return t('common.review'); }, tone: 'brand' },
  rejected: { get label() { return t('common.rejected'); }, tone: 'danger' },
  scheduled: { get label() { return t('format.scheduled'); }, tone: 'brand' },
  active: { get label() { return t('common.active'); }, tone: 'success' },
  paused: { get label() { return t('common.paused'); }, tone: 'warning' },
  ended: { get label() { return t('common.ended'); }, tone: undefined },
  canceled: { get label() { return t('format.cancelled'); }, tone: undefined },
};

/** Human label + tone + icon for one channel's own status. */
export function channelStatus(st: ChannelState, pendingJobs: { type: string; channel?: AdChannel }[] = []): { label: string; detail?: string; tone: Tone; icon: IconName } {
  const meta = isMeta(st.channel);
  const pending = (t: string) => pendingJobs.some((j) => j.type === t && (!j.channel || j.channel === st.channel));
  if (meta && st.status === 'paused' && (st.reason === 'Resume requested' || pending('resume')))
    return {
      label: t('format.resumeRequested'),
      detail: t('format.waitingMetaConfirmRestarts'),
      tone: 'warning',
      icon: 'clock',
    };
  if (!st.enabled)
    return {
      label: t('format.notIncluded'),
      detail: t('format.channelOffCampaign'),
      tone: undefined,
      icon: 'minus',
    };
  switch (st.status) {
    case 'draft':
      return {
        label: t('common.draft'),
        detail: t('format.notSubmitted'),
        tone: undefined,
        icon: 'edit',
      };
    case 'pending_review':
      return meta
        ? {
            label: t('common.review'),
            detail: t('format.waitingStarticksMetaApprove'),
            tone: 'brand',
            icon: 'clock',
          }
        : {
            label: t('common.review'),
            detail: t('format.waitingStarticksApproveAd'),
            tone: 'brand',
            icon: 'clock',
          };
    case 'rejected':
      return {
        label: meta ? t('format.rejectedMeta') : t('common.rejected'),
        tone: 'danger',
        icon: 'x',
      };
    case 'provisioning':
      return {
        label: t('format.settingUpMeta'),
        detail: t('format.creatingAdMetaStays'),
        tone: 'brand',
        icon: 'clock',
      };
    case 'ready':
      return {
        label: t('format.ready'),
        detail: t('format.approvedFundedStartsSchedule'),
        tone: 'brand',
        icon: 'check',
      };
    case 'active':
      return { label: t('format.delivering'), tone: 'success', icon: 'check' };
    case 'pause_requested':
      return {
        label: t('format.pauseRequested'),
        detail: t('format.waitingMetaConfirmDeliver'),
        tone: 'warning',
        icon: 'clock',
      };
    case 'paused':
      return {
        label: t('common.paused'),
        detail: t('format.notDeliveringResumeAny'),
        tone: 'warning',
        icon: 'clock',
      };
    case 'stop_requested':
      return {
        label: t('format.stopRequested'),
        detail: t('format.waitingMetaConfirm'),
        tone: 'warning',
        icon: 'clock',
      };
    case 'ended':
      return { label: t('common.ended'), tone: undefined, icon: 'check' };
    case 'error':
      return { label: t('common.needsAttention'), tone: 'danger', icon: 'help' };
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

export const errMsg = (e: unknown, fallback = t('common.somethingWentWrongTry')) => (e instanceof ApiError || e instanceof Error ? e.message || fallback : fallback);
export const isForbidden = (e: unknown) => e instanceof ApiError && e.status === 403;

/** Plain-language description of a ledger line. */
export function ledgerText(e: Pick<LedgerEntry, 'type' | 'channel' | 'amountCents' | 'source' | 'note'>): { title: string; sign: 1 | -1 | 0 } {
  const ch = e.channel ? CHANNEL_LABEL[e.channel] : '';
  switch (e.type) {
    case 'cash_received':
      return { title: t('format.paymentReceived'), sign: 1 };
    case 'service_fee':
      return { title: t('format.serviceFeeEarnedStarticks'), sign: -1 };
    case 'media_reserve':
      return e.amountCents < 0 ? { title: t('format.chBudgetMovedAnother', { ch }), sign: 0 } : { title: t('format.chBudgetSetAside', { ch }), sign: 0 };
    case 'media_spend':
      return {
        title: e.source === 'meta_reconciliation' ? t('format.chSpendReportedMeta', { ch }) : t('format.chSpendQualifiedImpressions', { ch }),
        sign: -1,
      };
    case 'adjustment':
      return {
        title: e.source === 'meta_reconciliation' ? t('format.chSpendCorrectedMeta', { ch }) : t('format.chSpendAdjustment', { ch }),
        sign: -1,
      };
    case 'release':
      return { title: t('format.unusedChBudgetReleased', { ch }), sign: 0 };
    case 'refund':
      return { title: t('format.refundedCard'), sign: -1 };
    case 'credit':
      return { title: t('format.keptStarticksAdsCredit'), sign: 0 };
    case 'overage_review':
      return { title: t('format.absorbedStarticks'), sign: 0 };
    case 'payout_deduction':
      return { title: t('format.deductedTicketSales'), sign: -1 };
  }
}

/** Fraction of the schedule elapsed (0–1). */
export function elapsed(c: Pick<AdCampaign, 'schedule'>, now = Date.now()) {
  const s = Date.parse(c.schedule.start);
  const e = Date.parse(c.schedule.end);
  if (e <= s) return 0;
  return Math.max(0, Math.min(1, (now - s) / (e - s)));
}

export const tierName = (c: AdCampaign) => (c.funding.model === 'prepaid' ? c.funding.package.name : t('format.paySales'));
export const hasFeature = (c: AdCampaign, f: 'experiments' | 'suggestions') => c.funding.model === 'prepaid' && c.funding.package.features.includes(f);
