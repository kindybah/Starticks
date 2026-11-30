import { useEffect, useId, useMemo, useState, type ButtonHTMLAttributes, type FormEvent, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { ADMIN_PERMISSIONS, type AdChannel, type AdCampaign, type AdminPermission, type CampaignStatus, type ChannelStatus } from '@starticks/shared';
import { Alert, Badge, Button, Field, Icon, Modal, Textarea, useAsync, type IconName } from '@starticks/ui';
import { api, errorMessage } from '../../api';
import { useAuth } from '../../auth';
import { PageHead } from '../../components/bits';
import { t, locale } from '../../i18n';

/* ------------------------------------------------------------------ permissions */

export const PERMISSION_LABEL: Record<AdminPermission, string> = { get finance() { return t('common.finance'); }, get moderation() { return t('common.moderation'); }, get ops() { return t('common.ops'); } };
export const PERMISSION_HINT: Record<AdminPermission, string> = {
  get finance() { return t('common.packagePricingSpendAdjustments'); },
  get moderation() { return t('common.creativeReview'); },
  get ops() { return t('common.killSwitchesPlacementsCampaign'); },
};

/** The signed-in admin's Ads permissions. Admins without an explicit list hold all three. */
export function usePerms() {
  const { user } = useAuth();
  const list = (user?.adminPermissions ?? ADMIN_PERMISSIONS) as AdminPermission[];
  return useMemo(() => ({ list, has: (p: AdminPermission) => list.includes(p), full: ADMIN_PERMISSIONS.every((p) => list.includes(p)) }), [list]);
}

export const needsText = (p: AdminPermission) => t('common.needsPPermission', { p });

/**
 * A button that requires a permission. Without it, the button stays focusable (so keyboard users can find out why)
 * but is inert, and shows a tooltip naming the permission.
 */
export function PermButton({
  perm,
  variant,
  size,
  icon,
  loading,
  block,
  children,
  onClick,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { perm: AdminPermission; variant?: 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md' | 'lg'; icon?: IconName; loading?: boolean; block?: boolean }) {
  const perms = usePerms();
  const tipId = useId();
  if (perms.has(perm))
    return (
      <Button variant={variant} size={size} icon={icon} loading={loading} block={block} onClick={onClick} {...rest}>
        {children}
      </Button>
    );
  return (
    <span className={`permtip ${block ? 'permtip--block' : ''}`}>
      <button
        type="button"
        className={`btn btn--${variant ?? 'primary'} ${size && size !== 'md' ? `btn--${size}` : ''} ${block ? 'btn--block' : ''} is-locked`}
        aria-disabled="true"
        aria-describedby={tipId}
        onClick={(e) => e.preventDefault()}
        {...(rest['aria-label'] ? { 'aria-label': rest['aria-label'] } : {})}
      >
        <Icon name="lock" size={size === 'sm' ? 14 : 16} />
        {children}
      </button>
      <span role="tooltip" id={tipId} className="permtip__tip">
        {needsText(perm)}
      </span>
    </span>
  );
}

/** Whole-page notice when a page's data needs a permission. */
export function NeedsPermission({ perm, what }: { perm: AdminPermission; what: string }) {
  return (
    <div className="card">
      <div className="empty">
        <div className="empty__icon">
          <Icon name="lock" size={28} />
        </div>
        <div className="empty__title">{needsText(perm)}</div>
        <p className="empty__body">
          {t('common.whatAskAdminEvery', { what })}{' '}<strong>{PERMISSION_LABEL[perm].toLowerCase()}</strong> {' '}{t('common.adminAccessTab')}
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ navigation */

const SECTIONS: { to: string; label: string; icon: IconName; end?: boolean }[] = [
  { to: '/ads', get label() { return t('common.overview'); }, icon: 'chart', end: true },
  { to: '/ads/campaigns', get label() { return t('common.campaigns'); }, icon: 'list' },
  { to: '/ads/moderation', get label() { return t('common.creativeReview'); }, icon: 'image' },
  { to: '/ads/packages', get label() { return t('common.packages'); }, icon: 'ticket' },
  { to: '/ads/placements', get label() { return t('common.placements'); }, icon: 'filter' },
  { to: '/ads/spend', get label() { return t('common.spend'); }, icon: 'dollar' },
  { to: '/ads/settlements', get label() { return t('common.settlements'); }, icon: 'check' },
  { to: '/ads/jobs', get label() { return t('common.jobs'); }, icon: 'clock' },
  { to: '/ads/audit', get label() { return t('common.audit'); }, icon: 'file' },
  { to: '/ads/access', get label() { return t('common.adminAccess'); }, icon: 'shield' },
];

export function AdsNav() {
  return (
    <nav className="subnav ads-subnav" aria-label={t('common.adsSections')}>
      {SECTIONS.map((s) => (
        <NavLink key={s.to} to={s.to} end={s.end} className="subnav__link">
          <Icon name={s.icon} size={16} /> {s.label}
        </NavLink>
      ))}
    </nav>
  );
}

export function AdsHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <>
      <PageHead title={title} sub={sub} actions={actions} />
      <AdsNav />
    </>
  );
}

export function LoadError({ what, error, reload }: { what: string; error: unknown; reload: () => void }) {
  return (
    <div className="card">
      <div className="empty">
        <div className="empty__icon">
          <Icon name="x" size={28} />
        </div>
        <div className="empty__title">{t('common.couldntLoadWhat', { what })}</div>
        <p className="empty__body">{errorMessage(error)}</p>
        <Button onClick={reload}>{t('common.tryAgain')}</Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ labels & badges */

export const CHANNEL_LABEL: Record<AdChannel, string> = { starticks: 'Starticks', facebook: 'Facebook', instagram: 'Instagram' };
export const CHANNELS: AdChannel[] = ['starticks', 'facebook', 'instagram'];

export function ChannelMark({ channel, size = 22 }: { channel: AdChannel; size?: number }) {
  return (
    <span className={`chmark chmark--${channel}`} style={{ '--s': `${size}px` } as React.CSSProperties} aria-hidden="true">
      {channel === 'starticks' ? 'S' : channel === 'facebook' ? 'f' : 'IG'}
    </span>
  );
}

type Tone = 'brand' | 'success' | 'warning' | 'danger' | undefined;
const CAMPAIGN_TONE: Record<CampaignStatus, Tone> = {
  draft: undefined,
  awaiting_payment: 'warning',
  in_review: 'warning',
  rejected: 'danger',
  scheduled: 'brand',
  active: 'success',
  paused: 'warning',
  ended: undefined,
  canceled: undefined,
};
export const statusLabel = (s: string) => {
  const t = s.replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};
export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  return (
    <Badge tone={CAMPAIGN_TONE[status]} dot>
      {statusLabel(status)}
    </Badge>
  );
}

const CHANNEL_TONE: Record<ChannelStatus, Tone> = {
  draft: undefined,
  pending_review: 'warning',
  rejected: 'danger',
  provisioning: 'brand',
  ready: 'brand',
  active: 'success',
  pause_requested: 'warning',
  paused: 'warning',
  stop_requested: 'warning',
  ended: undefined,
  error: 'danger',
};
export function ChannelStatusBadge({ status }: { status: ChannelStatus }) {
  return (
    <Badge tone={CHANNEL_TONE[status]} dot>
      {statusLabel(status)}
    </Badge>
  );
}

/** Compact per-channel status row for tables. */
export function ChannelChips({ c }: { c: AdCampaign }) {
  const on = c.channels.filter((x) => x.enabled);
  if (!on.length) return <span className="muted">—</span>;
  return (
    <ul className="chchips" aria-label={t('common.channels')}>
      {on.map((x) => (
        <li key={x.channel} className={`chchip chchip--${CHANNEL_TONE[x.status] ?? 'none'}`} title={x.reason ?? statusLabel(x.status)}>
          <ChannelMark channel={x.channel} size={18} />
          <span className="sr-only">{CHANNEL_LABEL[x.channel]}:</span>
          {statusLabel(x.status)}
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ money input */

const AMOUNT = /^\d+(\.\d{0,2})?$/;
/** "12.5" → 1250 cents (NaN when not a plain non-negative amount). */
export const parseCents = (s: string) => (AMOUNT.test(s.trim()) ? Math.round(Number(s.trim()) * 100) : NaN);
export const dollars = (cents: number) => (cents / 100).toFixed(2);

export function Affix({ prefix, suffix, children }: { prefix?: string; suffix?: string; children: ReactNode }) {
  return (
    <div className="affix">
      {prefix && (
        <span className="affix__part" aria-hidden="true">
          {prefix}
        </span>
      )}
      {children}
      {suffix && (
        <span className="affix__part" aria-hidden="true">
          {suffix}
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ action modal with a required reason */

export interface ReasonModalProps {
  open: boolean;
  title: string;
  /** What happens, in plain words. */
  children?: ReactNode;
  /** Extra fields above the reason (amounts, channel pickers). */
  fields?: ReactNode;
  reasonLabel?: string;
  reasonHint?: string;
  placeholder?: string;
  minReason?: number;
  confirmLabel: string;
  danger?: boolean;
  /** Extra validation from `fields`; return an error message to block. */
  blocker?: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}

/** Every money or delivery action needs a written reason; it goes into the audit history. */
export function ReasonModal({ open, title, children, fields, reasonLabel = t('common.reasonLabel'), reasonHint, placeholder, minReason = 10, confirmLabel, danger, blocker, onClose, onConfirm }: ReasonModalProps) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (open) {
      setReason('');
      setError('');
      setTouched(false);
    }
  }, [open]);
  const short = reason.trim().length < minReason;
  const reasonError = short ? t('common.writeLeastMinreasonCharacters', { minReason }) : undefined;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (short || blocker || busy) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm(reason.trim());
    } catch (ex) {
      setError(errorMessage(ex));
    } finally {
      setBusy(false);
    }
  };
  const formId = useId();
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title={title}
      width={520}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} variant={danger ? 'danger' : 'primary'} loading={busy} disabled={short || !!blocker}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <form id={formId} className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={submit} noValidate>
        {children && <div className="confirm__body">{children}</div>}
        {fields}
        <Field label={reasonLabel} hint={reasonHint ?? t('common.savedAuditHistoryLength', { length: reason.trim().length })} error={touched && reason ? reasonError : undefined}>
          {(p) => (
            <Textarea
              {...p}
              rows={3}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onBlur={() => reason && setTouched(true)}
              placeholder={placeholder}
              data-autofocus={fields ? undefined : true}
            />
          )}
        </Field>
        {error && (
          <Alert tone="error">
            <span>{error}</span>
          </Alert>
        )}
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ org names */

/** organizer id → organizer (or account) name, from the admin users list. */
export function useOrgNames() {
  const { data } = useAsync(() => api.admin.users(), []);
  return useMemo(() => {
    const m = new Map<string, { name: string; email: string }>();
    for (const u of data ?? []) m.set(u.id, { name: u.organizerName ?? u.name, email: u.email });
    return m;
  }, [data]);
}

/** Funded campaigns with a creative version waiting for review (mirrors the moderation queue). */
export const awaitingReview = (c: AdCampaign) =>
  (c.funding.model === 'postpaid' ? !!c.funding.authorizedAt : c.funding.payments.some((p) => p.kind === 'package' && p.status === 'paid')) && c.creatives.some((v) => v.review === 'pending');

export function JsonBlock({ value, label }: { value: unknown; label: string }) {
  return (
    <div className="jsonblock">
      <div className="cms__label">{label}</div>
      {value === undefined ? <p className="muted text-sm">{t('common.nothingRecorded')}</p> : <pre className="jsonblock__pre">{JSON.stringify(value, null, 2)}</pre>}
    </div>
  );
}

export const pctLabel = (bps: number) => `${(bps / 100).toLocaleString(locale(), { maximumFractionDigits: 2 })}%`;
