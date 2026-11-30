/* Shared bits for Starticks Ads screens in the organizer app (campaign list, wizard, Boost entry points). */
import { Link } from 'react-router-dom';
import { Badge, Icon, buttonClass, cx } from '@starticks/ui';
import type { AdChannel, CampaignStatus, ChannelStatus, PublicEvent } from '@starticks/shared';
import { t, locale } from './i18n';

/** Money is integer cents; always shown in dollars with cents, e.g. $1,234.50. */
export function usd(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '–';
  const sign = cents < 0 ? '−' : '';
  return sign + new Intl.NumberFormat(locale(), { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(cents) / 100);
}

export const num = (n: number) => n.toLocaleString(locale());

export const CHANNEL_LABEL: Record<AdChannel, string> = { starticks: 'Starticks', facebook: 'Facebook', instagram: 'Instagram' };

type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

export const CAMPAIGN_STATUS: Record<CampaignStatus, { label: string; tone: Tone; hint: string }> = {
  draft: { get label() { return t('common.draft'); }, tone: 'neutral', get hint() { return t('marketingShared.notSubmitted'); } },
  awaiting_payment: { get label() { return t('marketingShared.awaitingPayment'); }, tone: 'warning', get hint() { return t('marketingShared.completeCheckoutSendReview'); } },
  in_review: { get label() { return t('common.review'); }, tone: 'brand', get hint() { return t('marketingShared.starticksCheckingAd'); } },
  rejected: { get label() { return t('common.needsChanges'); }, tone: 'danger', get hint() { return t('marketingShared.editCreativeResubmit'); } },
  scheduled: { get label() { return t('marketingShared.scheduled'); }, tone: 'brand', get hint() { return t('marketingShared.approvedWaitingStartDate'); } },
  active: { get label() { return t('common.active'); }, tone: 'success', get hint() { return t('marketingShared.deliveringNow'); } },
  paused: { get label() { return t('common.paused'); }, tone: 'warning', get hint() { return t('marketingShared.notDelivering'); } },
  ended: { get label() { return t('common.ended'); }, tone: 'neutral', get hint() { return t('marketingShared.finished'); } },
  canceled: { get label() { return t('marketingShared.canceled'); }, tone: 'neutral', get hint() { return t('marketingShared.stoppedBeforeRan'); } },
};

export const CHANNEL_STATUS: Record<ChannelStatus, { label: string; tone: Tone }> = {
  draft: { get label() { return t('common.draft'); }, tone: 'neutral' },
  pending_review: { get label() { return t('common.review'); }, tone: 'brand' },
  rejected: { get label() { return t('common.rejected'); }, tone: 'danger' },
  provisioning: { get label() { return t('marketingShared.settingUp'); }, tone: 'brand' },
  ready: { get label() { return t('marketingShared.ready'); }, tone: 'brand' },
  active: { get label() { return t('common.active'); }, tone: 'success' },
  pause_requested: { get label() { return t('marketingShared.pausing'); }, tone: 'warning' },
  paused: { get label() { return t('common.paused'); }, tone: 'warning' },
  stop_requested: { get label() { return t('marketingShared.stopping'); }, tone: 'neutral' },
  ended: { get label() { return t('common.ended'); }, tone: 'neutral' },
  error: { get label() { return t('common.needsAttention'); }, tone: 'danger' },
};

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  const m = CAMPAIGN_STATUS[status] ?? { label: status, tone: 'neutral' as Tone };
  return (
    <Badge tone={m.tone === 'neutral' ? undefined : m.tone} dot>
      {m.label}
    </Badge>
  );
}

/** Small platform mark (letter monogram, not the platform's trademark logo). */
export function ChannelMark({ channel, size = 18 }: { channel: AdChannel; size?: number }) {
  return (
    <span className={cx('chmark', `chmark--${channel}`)} style={{ width: size, height: size, fontSize: Math.round(size * 0.58) }} aria-hidden="true">
      {channel === 'starticks' ? 'S' : channel === 'facebook' ? 'f' : (
        <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
        </svg>
      )}
    </span>
  );
}

/** One chip per enabled channel, each with its own status (an Instagram rejection shows on its own). */
export function ChannelChips({ channels }: { channels: { channel: AdChannel; status: string; reason?: string }[] }) {
  if (!channels.length) return null;
  return (
    <ul className="chchips" aria-label={t('marketingShared.channelStatus')}>
      {channels.map((c) => {
        const m = CHANNEL_STATUS[c.status as ChannelStatus] ?? { label: c.status, tone: 'neutral' as Tone };
        return (
          <li key={c.channel} className={cx('chchip', `chchip--${m.tone}`)} title={c.reason ?? undefined}>
            <ChannelMark channel={c.channel} size={16} />
            <span>
              <span className="chchip__name">{CHANNEL_LABEL[c.channel]}</span>
              <span className="sr-only">:</span> <span className="chchip__status">{m.label}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Whether an event can be promoted right now (published, not sold out, not started). */
export function boostState(e: Pick<PublicEvent, 'status' | 'startsAt' | 'soldOut'>, now = Date.now()): 'ok' | 'draft' | 'started' | 'sold_out' {
  if (e.status !== 'published') return 'draft';
  if (Date.parse(e.startsAt) <= now) return 'started';
  if (e.soldOut) return 'sold_out';
  return 'ok';
}

export const boostUrl = (eventId: string) => `/marketing/campaigns/new?eventId=${encodeURIComponent(eventId)}`;

/** "Boost event" call to action. Drafts get an explanation instead of the button. */
export function BoostButton({ event, size = 'sm', block, label = t('marketingShared.boostEvent') }: { event: Pick<PublicEvent, 'id' | 'status' | 'startsAt' | 'soldOut' | 'title'>; size?: 'sm' | 'md'; block?: boolean; label?: string }) {
  const s = boostState(event);
  if (s === 'draft')
    return (
      <span className="boost-note text-xs muted">
        <Icon name="lock" size={14} /> {t('marketingShared.publishEventBoost')}
      </span>
    );
  if (s !== 'ok') return null;
  return (
    <Link to={boostUrl(event.id)} className={cx(buttonClass('accent', size, { block }), 'boost-btn')} aria-label={`${label}: ${event.title}`}>
      <Icon name="spark" size={size === 'sm' ? 16 : 18} /> {label}
    </Link>
  );
}

/* ---------- Dates ---------- */

/** Local `YYYY-MM-DDTHH:mm` for <input type="datetime-local">. */
export function toLocalInput(iso: string | number | Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function fromLocalInput(v: string): string {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}
/** Local `YYYY-MM-DD`. */
export function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function dateRange(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  const sameYear = s.getFullYear() === e.getFullYear();
  const f = (d: Date, year: boolean) => d.toLocaleDateString(locale(), { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });
  return `${f(s, !sameYear)} – ${f(e, true)}`;
}
export const DAY_MS = 86_400_000;
export const daysBetween = (startIso: string, endIso: string) => Math.ceil((Date.parse(endIso) - Date.parse(startIso)) / DAY_MS);

/* ---------- Deltas ---------- */

/** Percentage change, or null when there's nothing to compare against. */
export function pctChange(cur: number, prev: number | null | undefined): number | null {
  if (prev === null || prev === undefined) return null;
  if (prev === 0) return cur === 0 ? 0 : null;
  return ((cur - prev) / prev) * 100;
}

/** "+12%" / "−5%" chip. `goodWhenUp=false` for costs, where a drop is good. */
export function Delta({ cur, prev, goodWhenUp = true, fmt = num }: { cur: number | null; prev: number | null | undefined; goodWhenUp?: boolean; fmt?: (n: number) => string }) {
  if (cur === null || prev === undefined) return null;
  if (cur === 0 && !prev) return null;
  const title = t('marketingShared.previousPeriod', { value: prev === null ? t('marketingShared.none') : fmt(prev) });
  const p = pctChange(cur, prev);
  if (p === null)
    return (
      <span className="delta delta--flat" title={title}>
        {t('marketingShared.new')}<span className="sr-only">, {title}</span>
      </span>
    );
  const r = Math.round(p);
  if (r === 0)
    return (
      <span className="delta delta--flat" title={title}>
        0%<span className="sr-only">, {title}</span>
      </span>
    );
  const good = r > 0 === goodWhenUp;
  return (
    <span className={cx('delta', good ? 'delta--good' : 'delta--bad')} title={title}>
      <span aria-hidden="true">{r > 0 ? '↑' : '↓'}</span>
      <span className="sr-only">{r > 0 ? 'up' : 'down'}</span> {Math.abs(r)}%<span className="sr-only">, {title}</span>
    </span>
  );
}

/* ---------- Switch ---------- */

/** Accessible on/off switch (a button with role="switch"). */
export function Switch({ checked, onChange, label, disabled, id, describedBy }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; id?: string; describedBy?: string }) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      className={cx('switch', checked && 'switch--on')}
      onClick={() => onChange(!checked)}
    >
      <span className="switch__knob" />
    </button>
  );
}
