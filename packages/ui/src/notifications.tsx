/**
 * Notifications + email verification UI shared by the customer, organizer and admin apps.
 *
 * - NotificationBell / NotificationList / useNotifications: in-app notification centre (props-driven).
 * - OtpInput / VerifyEmailCard: the 6-digit email-code step shown after sign-up.
 *
 * Styles are injected once at runtime (this package's styles.css is owned elsewhere) and use the design tokens.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Alert, Button, Icon, cx, type IconName } from './index';
import { currentLanguage, uiT } from './i18n';
import { localeFor } from '@starticks/shared';

/* ------------------------------------------------------------------ Types (structural; mirrors @starticks/shared) */

export type NotificationKind =
  | 'account_verified'
  | 'order_confirmed'
  | 'ticket_checked_in'
  | 'new_sale'
  | 'event_published'
  | 'event_cancelled'
  | 'admin_granted'
  | 'order_refunded'
  | 'payout_sent'
  | 'verification_submitted'
  | 'organizer_verified'
  | 'verification_rejected'
  | 'new_event_followed'
  | 'new_follower'
  | 'new_rating'
  | 'support_reply'
  | 'support_ticket'
  | 'team_invite'
  | 'team_joined';

export interface NotificationItem {
  id: string;
  kind: NotificationKind | string;
  title: string;
  body: string;
  link?: string;
  app?: 'web' | 'organizer' | 'admin';
  readAt?: string;
  createdAt: string;
}

/* ------------------------------------------------------------------ Styles */

const CSS = `
.nb { position: relative; }
.nb__btn { position: relative; display: inline-grid; place-items: center; width: 40px; height: 40px; border-radius: 50%;
  border: 0; background: transparent; color: var(--c-ink); cursor: pointer; transition: background .15s; }
.nb__btn:hover { background: var(--c-surface-3); }
.nb__btn[aria-expanded='true'] { background: var(--c-surface-3); }
.nb__badge { position: absolute; top: 3px; right: 2px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px;
  background: var(--c-yellow); color: #000; font-size: 11px; font-weight: 800; line-height: 18px; text-align: center;
  box-shadow: 0 0 0 2px var(--c-surface); font-variant-numeric: tabular-nums; }
.nb__panel { position: absolute; right: 0; top: calc(100% + 10px); z-index: 120; width: 380px; max-height: min(560px, 75vh);
  display: flex; flex-direction: column; background: var(--c-surface); border: 1px solid var(--c-line); border-radius: var(--r-lg);
  box-shadow: var(--sh-lg); overflow: hidden; animation: nb-in .14s ease-out; text-align: left; }
@keyframes nb-in { from { opacity: 0; transform: translateY(-6px); } }
.nb__head { display: flex; align-items: center; gap: 8px; padding: 14px 16px; border-bottom: 1px solid var(--c-line); }
.nb__head strong { font-size: var(--fs-md); font-weight: 800; }
.nb__count { font-size: var(--fs-xs); font-weight: 700; color: var(--c-ink-3); }
.nb__mark { margin-left: auto; border: 0; background: none; padding: 4px 6px; border-radius: 6px; font: inherit; font-size: var(--fs-sm);
  font-weight: 700; color: var(--c-brand-ink); cursor: pointer; }
.nb__mark:hover { background: var(--c-teal-soft); }
.nb__mark:disabled { color: var(--c-ink-3); cursor: default; background: none; }
.nb__body { overflow-y: auto; }
.nb__foot { border-top: 1px solid var(--c-line); padding: 10px 16px; text-align: center; font-size: var(--fs-sm); font-weight: 700; }
.nb__foot a { color: var(--c-ink); }
@media (max-width: 520px) {
  .nb__panel { position: fixed; left: 12px; right: 12px; top: 68px; width: auto; max-height: calc(100vh - 88px); }
}
.nl { list-style: none; margin: 0; padding: 0; }
.nl__item { display: flex; gap: 12px; width: 100%; padding: 14px 16px; border: 0; border-bottom: 1px solid var(--c-line); background: none;
  font: inherit; color: inherit; text-align: left; cursor: pointer; transition: background .12s; }
.nl li:last-child .nl__item { border-bottom: 0; }
.nl__item:hover { background: var(--c-surface-2); }
.nl__item--unread { background: #fffcf2; }
.nl__item--unread:hover { background: var(--c-yellow-soft); }
.nl__icon { flex: none; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; }
.nl__icon--teal { background: var(--c-teal-soft); color: var(--c-brand-ink); }
.nl__icon--yellow { background: var(--c-yellow-soft); color: #7a5300; }
.nl__icon--ink { background: #000; color: var(--c-yellow); }
.nl__icon--danger { background: var(--c-danger-soft); color: var(--c-danger); }
.nl__text { flex: 1; min-width: 0; }
.nl__title { display: flex; align-items: baseline; gap: 8px; font-size: var(--fs-sm); font-weight: 800; color: var(--c-ink); }
.nl__title span { flex: 1; min-width: 0; }
.nl__time { flex: none; font-size: var(--fs-xs); font-weight: 600; color: var(--c-ink-3); }
.nl__body { margin-top: 2px; font-size: var(--fs-sm); color: var(--c-ink-2); line-height: 1.45; }
.nl__dot { flex: none; align-self: center; width: 8px; height: 8px; border-radius: 50%; background: var(--c-teal); box-shadow: 0 0 0 2px rgb(0 217 197 / .2); }
.nl__empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 40px 24px; text-align: center; color: var(--c-ink-3); font-size: var(--fs-sm); }
.nl__empty strong { color: var(--c-ink); font-size: var(--fs-md); }
.nl__emptyicon { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 50%; background: var(--c-surface-3); color: var(--c-ink-2); }
.nl__skel { display: flex; gap: 12px; padding: 14px 16px; border-bottom: 1px solid var(--c-line); }

.otp { display: flex; gap: 8px; }
.otp__box { width: 48px; height: 58px; padding: 0; border: 1.5px solid var(--c-line-strong); border-radius: 12px; background: var(--c-surface);
  text-align: center; font: 800 26px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--c-ink); caret-color: var(--c-teal);
  transition: border-color .15s, box-shadow .15s; }
.otp__box:focus { outline: none; border-color: var(--c-ink); box-shadow: var(--focus); }
.otp__box[aria-invalid='true'] { border-color: var(--c-danger); }
.otp__gap { width: 6px; }
@media (max-width: 400px) { .otp { gap: 6px; } .otp__box { width: 42px; height: 52px; font-size: 22px; } .otp__gap { width: 2px; } }

.vec { display: flex; flex-direction: column; gap: 18px; }
.vec__icon { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 16px; background: #000; color: var(--c-yellow); }
.vec__title { margin: 0; font-size: var(--fs-xl); font-weight: 800; letter-spacing: -0.02em; }
.vec__desc { margin-top: 6px; color: var(--c-ink-2); font-size: var(--fs-sm); line-height: 1.55; }
.vec__desc strong { color: var(--c-ink); word-break: break-all; }
.vec__row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; font-size: var(--fs-sm); color: var(--c-ink-3); }
.vec__link { border: 0; background: none; padding: 0; font: inherit; font-weight: 700; color: var(--c-brand-ink); cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
.vec__link:disabled { color: var(--c-ink-3); text-decoration: none; cursor: default; }
.vec__ok { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-radius: 12px; background: var(--c-teal-soft); color: var(--c-brand-ink); font-weight: 700; font-size: var(--fs-sm); }
`;

function useStyles() {
  useEffect(() => {
    if (typeof document === 'undefined' || document.getElementById('st-notify-css')) return;
    const el = document.createElement('style');
    el.id = 'st-notify-css';
    el.textContent = CSS;
    document.head.appendChild(el);
  }, []);
}

/* ------------------------------------------------------------------ Helpers */

const KIND: Record<string, { icon: IconName; tone: 'teal' | 'yellow' | 'ink' | 'danger' }> = {
  account_verified: { icon: 'check', tone: 'teal' },
  order_confirmed: { icon: 'ticket', tone: 'ink' },
  ticket_checked_in: { icon: 'qr', tone: 'teal' },
  new_sale: { icon: 'dollar', tone: 'yellow' },
  event_published: { icon: 'spark', tone: 'yellow' },
  event_cancelled: { icon: 'x', tone: 'danger' },
  admin_granted: { icon: 'shield', tone: 'ink' },
  order_refunded: { icon: 'arrowLeft', tone: 'teal' },
  payout_sent: { icon: 'dollar', tone: 'teal' },
  verification_submitted: { icon: 'file', tone: 'ink' },
  organizer_verified: { icon: 'verified', tone: 'teal' },
  verification_rejected: { icon: 'shield', tone: 'danger' },
  new_event_followed: { icon: 'spark', tone: 'yellow' },
  new_follower: { icon: 'users', tone: 'teal' },
  new_rating: { icon: 'star', tone: 'yellow' },
  support_reply: { icon: 'message', tone: 'teal' },
  support_ticket: { icon: 'help', tone: 'ink' },
  team_invite: { icon: 'users', tone: 'teal' },
  team_joined: { icon: 'users', tone: 'teal' },
};

/** "just now", "5 min ago", "3 h ago", "Yesterday", "Mon", "Dec 3". */
export function relativeTime(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return uiT('justNow');
  const m = Math.round(s / 60);
  if (m < 60) return uiT('minAgo', { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return uiT('hAgo', { n: h });
  const d = Math.floor(h / 24);
  if (d === 1) return uiT('yesterday');
  if (d < 7) return new Date(t).toLocaleDateString(localeFor(currentLanguage()), { weekday: 'short' });
  return new Date(t).toLocaleDateString(localeFor(currentLanguage()), { month: 'short', day: 'numeric' });
}

function BellIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9Z" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

/* ------------------------------------------------------------------ Data hook */

/**
 * Loads notifications and keeps them fresh: polls every `intervalMs` while the tab is visible and refreshes
 * whenever the window regains focus. Read-state updates are optimistic.
 */
export function useNotifications({
  enabled,
  load,
  markRead,
  limit = 20,
  intervalMs = 60_000,
}: {
  enabled: boolean;
  load: (limit: number) => Promise<{ items: NotificationItem[]; unread: number }>;
  markRead: (ids?: string[]) => Promise<unknown>;
  limit?: number;
  intervalMs?: number;
}) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  const markRef = useRef(markRead);
  markRef.current = markRead;

  const refresh = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      const r = await loadRef.current(limit);
      setItems(r.items);
      setUnread(r.unread);
      setLoaded(true);
    } catch {
      /* keep the last good list; the next poll retries */
    } finally {
      setLoading(false);
    }
  }, [enabled, limit]);

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      setUnread(0);
      setLoaded(false);
      return;
    }
    void refresh();
    const tick = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const id = window.setInterval(tick, intervalMs);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [enabled, intervalMs, refresh]);

  const markAll = useCallback(async () => {
    const at = new Date().toISOString();
    setItems((xs) => xs.map((n) => (n.readAt ? n : { ...n, readAt: at })));
    setUnread(0);
    try {
      await markRef.current();
    } finally {
      void refresh();
    }
  }, [refresh]);

  const markOne = useCallback(async (id: string) => {
    let changed = false;
    const at = new Date().toISOString();
    setItems((xs) =>
      xs.map((n) => {
        if (n.id !== id || n.readAt) return n;
        changed = true;
        return { ...n, readAt: at };
      }),
    );
    setUnread((u) => (changed ? Math.max(0, u - 1) : u));
    try {
      await markRef.current([id]);
    } catch {
      /* the next refresh corrects it */
    }
  }, []);

  return { items, unread, loading, loaded, refresh, markAll, markOne };
}

/* ------------------------------------------------------------------ List */

export function NotificationList({
  items,
  loading,
  onItem,
  now = Date.now(),
}: {
  items: NotificationItem[];
  loading?: boolean;
  onItem: (n: NotificationItem) => void;
  now?: number;
}) {
  useStyles();
  if (loading && !items.length)
    return (
      <div aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="nl__skel">
            <div className="skeleton" style={{ width: 36, height: 36, borderRadius: '50%' }} />
            <div style={{ flex: 1 }}>
              <div className="skeleton" style={{ height: 12, width: '55%', marginBottom: 8 }} />
              <div className="skeleton" style={{ height: 10, width: '85%' }} />
            </div>
          </div>
        ))}
      </div>
    );
  if (!items.length)
    return (
      <div className="nl__empty">
        <span className="nl__emptyicon">
          <BellIcon size={24} />
        </span>
        <strong>{uiT('caughtUp')}</strong>
        <span>{uiT('caughtUpBody')}</span>
      </div>
    );
  return (
    <ul className="nl">
      {items.map((n) => {
        const k = KIND[n.kind] ?? { icon: 'spark' as IconName, tone: 'teal' as const };
        return (
          <li key={n.id}>
            <button className={cx('nl__item', !n.readAt && 'nl__item--unread')} onClick={() => onItem(n)}>
              <span className={`nl__icon nl__icon--${k.tone}`}>
                <Icon name={k.icon} size={18} />
              </span>
              <span className="nl__text">
                <span className="nl__title">
                  <span>{n.title}</span>
                  <time className="nl__time" dateTime={n.createdAt} title={new Date(n.createdAt).toLocaleString(localeFor(currentLanguage()))}>
                    {relativeTime(n.createdAt, now)}
                  </time>
                </span>
                <span className="nl__body" style={{ display: 'block' }}>
                  {n.body}
                </span>
              </span>
              {!n.readAt && <span className="nl__dot" aria-label={uiT('unread')} />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ Bell + dropdown */

export function NotificationBell({
  items,
  unread,
  loading,
  onOpen,
  onMarkAll,
  onItem,
  footer,
}: {
  items: NotificationItem[];
  unread: number;
  loading?: boolean;
  /** Called when the panel opens (e.g. to refresh). */
  onOpen?: () => void;
  onMarkAll: () => void;
  onItem: (n: NotificationItem) => void;
  /** Optional footer content, e.g. a "View all notifications" link. */
  footer?: ReactNode;
}) {
  useStyles();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const label = unread ? uiT('notificationsUnread', { n: unread }) : uiT('notifications');
  return (
    <div className="nb" ref={ref}>
      <button
        type="button"
        className="nb__btn"
        aria-label={label}
        title={uiT('notifications')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) onOpen?.();
        }}
      >
        <BellIcon />
        {unread > 0 && <span className="nb__badge">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="nb__panel" id={panelId} role="dialog" aria-label={uiT('notifications')}>
          <div className="nb__head">
            <strong>{uiT('notifications')}</strong>
            {unread > 0 && <span className="nb__count">{uiT('newCount', { n: unread })}</span>}
            <button type="button" className="nb__mark" onClick={onMarkAll} disabled={!unread}>
              {uiT('markAll')}
            </button>
          </div>
          <div className="nb__body">
            <NotificationList
              items={items}
              loading={loading}
              onItem={(n) => {
                setOpen(false);
                onItem(n);
              }}
            />
          </div>
          {footer && (
            <div className="nb__foot" onClick={() => setOpen(false)}>
              {footer}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ 6-digit code input */

export function OtpInput({
  value,
  onChange,
  onComplete,
  length = 6,
  disabled,
  invalid,
  autoFocus,
  label = uiT('verificationCode'),
}: {
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  length?: number;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  label?: string;
}) {
  useStyles();
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? '');

  useEffect(() => {
    if (autoFocus) refs.current[Math.min(value.length, length - 1)]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus]);

  const set = (next: string, focusAt?: number) => {
    const clean = next.replace(/\D/g, '').slice(0, length);
    onChange(clean);
    if (focusAt !== undefined) refs.current[Math.min(focusAt, length - 1)]?.focus();
    if (clean.length === length) onComplete?.(clean);
  };

  return (
    <div className="otp" role="group" aria-label={label}>
      {digits.map((d, i) => (
        <span key={i} style={{ display: 'contents' }}>
          {i === length / 2 && <span className="otp__gap" aria-hidden="true" />}
          <input
            ref={(el) => {
              refs.current[i] = el;
            }}
            className="otp__box"
            value={d}
            disabled={disabled}
            aria-invalid={invalid || undefined}
            aria-label={uiT('digit', { i: i + 1, n: length })}
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={i === 0 ? 'one-time-code' : 'off'}
            maxLength={length} // lets iOS/Android autofill drop the whole code into one box
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, '');
              if (!v) {
                set(value.slice(0, i) + value.slice(i + 1));
                return;
              }
              if (v.length > 1) {
                // Autofill or a multi-character paste into a box: fill from this position.
                set(value.slice(0, i) + v, i + v.length);
                return;
              }
              const arr = digits.slice();
              arr[i] = v;
              set(arr.join(''), i + 1);
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text').replace(/\D/g, '');
              if (!text) return;
              e.preventDefault();
              set(text, text.length);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' && !digits[i] && i > 0) {
                e.preventDefault();
                set(value.slice(0, i - 1) + value.slice(i), i - 1);
              } else if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
              else if (e.key === 'ArrowRight' && i < length - 1) refs.current[i + 1]?.focus();
            }}
          />
        </span>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Verify-email step */

/**
 * The "check your email" step. `onVerify` / `onResend` should throw an Error whose message is shown to the user
 * (ApiError messages from @starticks/client already read well).
 */
export function VerifyEmailCard({
  email,
  onVerify,
  onResend,
  onChangeEmail,
  changeLabel = uiT('useDifferentEmail'),
  onLater,
  laterLabel = uiT('later'),
  initialCooldown = 60,
  title = uiT('checkEmail'),
  reason,
}: {
  email: string;
  onVerify: (code: string) => Promise<void>;
  onResend: () => Promise<void>;
  onChangeEmail?: () => void;
  changeLabel?: string;
  onLater?: () => void;
  laterLabel?: string;
  /** Seconds before "Resend" is allowed (a code was usually just sent). */
  initialCooldown?: number;
  title?: string;
  reason?: string;
}) {
  useStyles();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cooldown, setCooldown] = useState(initialCooldown);
  const [resending, setResending] = useState(false);
  const [done, setDone] = useState(false);
  const [focusKey, setFocusKey] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  const submit = async (c = code) => {
    if (c.length !== 6 || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await onVerify(c);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : uiT('codeFailed'));
      setCode('');
      setFocusKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setResending(true);
    setError('');
    setNotice('');
    try {
      await onResend();
      setNotice(`We sent a new code to ${email}.`);
      setCooldown(60);
      setCode('');
      setFocusKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : uiT('resendFailed'));
    } finally {
      setResending(false);
    }
  };

  if (done)
    return (
      <div className="vec">
        <div className="vec__ok" role="status">
          <Icon name="check" size={18} /> {uiT('emailConfirmed')}
        </div>
      </div>
    );

  return (
    <form
      className="vec"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      noValidate
    >
      <span className="vec__icon" aria-hidden="true">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="m3 7 9 6 9-6" />
        </svg>
      </span>
      <div>
        <h2 className="vec__title">{title}</h2>
        <p className="vec__desc">
          {reason ? `${reason} ` : ''}
          {uiT('sentCode', { email })}
        </p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {notice && !error && <Alert tone="info">{notice}</Alert>}
      <OtpInput key={focusKey} value={code} onChange={setCode} onComplete={(c) => void submit(c)} disabled={busy} invalid={!!error} autoFocus />
      <Button type="submit" size="lg" block loading={busy} disabled={code.length !== 6}>
        {uiT('verifyEmail')}
      </Button>
      <div className="vec__row">
        <span>{uiT('didntGet')}</span>
        <button type="button" className="vec__link" onClick={resend} disabled={cooldown > 0 || resending}>
          {resending ? uiT('sending') : cooldown > 0 ? uiT('resendIn', { n: cooldown }) : uiT('resend')}
        </button>
      </div>
      {(onChangeEmail || onLater) && (
        <div className="vec__row">
          {onChangeEmail && (
            <button type="button" className="vec__link" onClick={onChangeEmail}>
              {changeLabel}
            </button>
          )}
          {onLater && (
            <button type="button" className="vec__link" style={{ marginLeft: onChangeEmail ? 'auto' : undefined }} onClick={onLater}>
              {laterLabel}
            </button>
          )}
        </div>
      )}
    </form>
  );
}
