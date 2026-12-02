import { useCallback, useEffect, useRef, useState } from 'react';
import { loadConnectAndInitialize, type StripeConnectInstance } from '@stripe/connect-js';
import {
  ConnectAccountManagement,
  ConnectAccountOnboarding,
  ConnectComponentsProvider,
  ConnectNotificationBanner,
  ConnectPayouts,
} from '@stripe/react-connect-js';
import { ApiError } from '@starticks/client';
import { formatAmount, type EventEarningsRow, type EventPayoutStatus, type OnboardingView, type OrganizerEarnings } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Icon, Skeleton } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { isUnverified, shortDate } from '../lib';
import { currentLanguage, t } from '../i18n';

const money = (amount: number, currency = 'USD') => formatAmount(amount, currency);

/** Connect embedded components follow the organizer theme (colors read from the CSS tokens). */
function connectAppearance() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    variables: {
      colorPrimary: v('--c-brand', '#000000'),
      colorBackground: v('--c-surface', '#ffffff'),
      colorText: v('--c-ink', '#000000'),
      colorDanger: v('--c-danger', '#c62a37'),
      fontFamily: v('--font', 'system-ui, sans-serif'),
      borderRadius: '12px',
    },
  };
}

export type ConnectPhase = 'idle' | 'starting' | 'ready' | 'unavailable' | 'error';

/**
 * One Connect.js instance per page visit. `fetchClientSecret` must create a new Account Session each time it's called
 * (client secrets are single use); Connect.js calls it again when a session expires. The first session's secret is
 * reused for the initial load so opening the page creates one session, not two.
 */
export function useConnect(onboarding: OnboardingView | undefined, onChanged: () => void) {
  const { requireVerified } = useAuth();
  const [phase, setPhase] = useState<ConnectPhase>('idle');
  const [error, setError] = useState('');
  const [instance, setInstance] = useState<StripeConnectInstance | null>(null);
  const started = useRef(false);

  const start = useCallback(async () => {
    if (started.current) return;
    started.current = true;
    setError('');
    try {
      await requireVerified(t('payouts.confirmEmailBeforeConnecting'));
      setPhase('starting');
      const first = await api.organizer.payoutsAccountSession();
      if (!first.publishableKey) {
        // Local development without Stripe keys: the API answers, but Connect.js can't load. Offer the hosted link.
        setPhase('unavailable');
        onChanged();
        return;
      }
      let pending: string | null = first.clientSecret;
      const inst = loadConnectAndInitialize({
        publishableKey: first.publishableKey,
        fetchClientSecret: async () => {
          if (pending) {
            const s = pending;
            pending = null;
            return s;
          }
          return (await api.organizer.payoutsAccountSession()).clientSecret;
        },
        locale: currentLanguage() === 'fr' ? 'fr-FR' : 'en-US',
        appearance: connectAppearance(),
      });
      setInstance(inst);
      setPhase('ready');
      onChanged();
    } catch (e) {
      started.current = false;
      setPhase('error');
      setError(isUnverified(e) ? t('payouts.confirmEmailFirstThen') : e instanceof ApiError ? e.message : t('payouts.couldntReachStripeTry'));
    }
  }, [requireVerified, onChanged]);

  // The connected account already exists: load the embedded components (and the notification banner) straight away.
  const hasAccount = !!onboarding && onboarding.status !== 'not_started';
  useEffect(() => {
    if (hasAccount && phase === 'idle') void start();
  }, [hasAccount, phase, start]);

  return { phase, error, instance, start };
}

const STATUS_TONE: Record<OnboardingView['status'], 'success' | 'warning' | 'danger' | undefined> = {
  not_started: undefined,
  in_progress: 'warning',
  action_required: 'danger',
  complete: 'success',
};

/** "individual.verification.document" → "Individual · verification · document" (Stripe's ids, made readable). */
const requirementLabel = (id: string) => {
  const known = t(`onboard.req.${id}`);
  if (known !== `onboard.req.${id}`) return known;
  const s = id.replace(/[._]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Status of the organizer's Stripe account + the "Set up payouts" call to action (embedded, with the hosted fallback). */
export function StripeSetupCard({
  onboarding,
  phase,
  error,
  disabled,
  onStart,
  onHosted,
  hostedBusy,
  hostedError,
}: {
  onboarding: OnboardingView;
  phase: ConnectPhase;
  error: string;
  disabled: boolean;
  onStart: () => void;
  onHosted: () => void;
  hostedBusy: boolean;
  hostedError: string;
}) {
  const s = onboarding.status;
  const done = s === 'complete';
  return (
    <section className={`card connect ${done ? 'connect--active' : s === 'not_started' ? '' : 'connect--pending'}`} aria-labelledby="connect-title">
      <span className={`connect__icon${done ? ' connect__icon--ok' : ''}`} aria-hidden="true">
        <Icon name={done ? 'check' : s === 'not_started' ? 'shield' : 'clock'} size={22} />
      </span>
      <div className="connect__text">
        <Badge tone={STATUS_TONE[s]} dot>
          {t(`onboard.status.${s}`)}
        </Badge>
        <h2 id="connect-title">{t(`onboard.title.${s}`)}</h2>
        <p className="muted text-sm">{t(`onboard.body.${s}`)}</p>
        {onboarding.requirementsDue.length > 0 && (
          <div className="onboard-reqs">
            <strong className="text-sm">{t('onboard.requirementsDue')}</strong>
            <ul>
              {onboarding.requirementsDue.slice(0, 6).map((r) => (
                <li key={r}>{requirementLabel(r)}</li>
              ))}
              {onboarding.requirementsDue.length > 6 && <li>{t('onboard.andMore', { count: onboarding.requirementsDue.length - 6 })}</li>}
            </ul>
          </div>
        )}
        {onboarding.disabledReason && <p className="text-sm">{t('onboard.disabledReason', { reason: onboarding.disabledReason.replace(/[._]/g, ' ') })}</p>}
        {done && (
          <p className="text-sm">
            {onboarding.payoutsEnabled ? t('onboard.bankPayoutsOn') : t('onboard.bankPayoutsOff')}
          </p>
        )}
        {(error || hostedError) && <Alert tone="error">{error || hostedError}</Alert>}
        {phase === 'unavailable' && <Alert tone="warning">{t('onboard.embeddedUnavailable')}</Alert>}
        {!done && (
          <div className="connect__actions">
            {phase !== 'ready' && phase !== 'unavailable' && (
              <Button variant={s === 'not_started' ? 'accent' : 'primary'} size="lg" loading={phase === 'starting'} disabled={disabled} onClick={onStart}>
                {s === 'not_started' ? t('onboard.setUpPayouts') : t('payouts.finishSetup')}
                {phase !== 'starting' && <Icon name="arrowRight" size={18} />}
              </Button>
            )}
            <Button variant={phase === 'unavailable' ? 'accent' : 'ghost'} size={phase === 'unavailable' ? 'lg' : 'md'} loading={hostedBusy} disabled={disabled} onClick={onHosted} className="connect__hosted">
              {t('onboard.hostedFallback')} <Icon name="external" size={16} />
            </Button>
            <span className="connect__secure text-xs muted">
              <Icon name="shield" size={14} /> {t('payouts.securedStripe')}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}

/** Embedded onboarding until the account is complete, then Stripe's payouts list and account management. */
export function StripeEmbedded({ instance, onboarding, onChanged }: { instance: StripeConnectInstance; onboarding: OnboardingView; onChanged: () => void }) {
  const [loadError, setLoadError] = useState('');
  const done = onboarding.status === 'complete';
  const onLoadError = ({ error }: { error: { message?: string } }) => setLoadError(error.message ?? t('payouts.couldntReachStripeTry'));
  return (
    <ConnectComponentsProvider connectInstance={instance}>
      <section className="card section stripe-embedded" aria-labelledby="stripe-embedded-title">
        <div className="section__head">
          <h2 id="stripe-embedded-title">{done ? t('onboard.yourStripeAccount') : t('onboard.setUpPayouts')}</h2>
        </div>
        {loadError && <Alert tone="error">{loadError}</Alert>}
        {done ? (
          <div className="stack" style={{ '--gap': '24px' } as React.CSSProperties}>
            <ConnectPayouts onLoadError={onLoadError} />
            <details className="stripe-manage">
              <summary>{t('onboard.manageAccount')}</summary>
              <ConnectAccountManagement onLoadError={onLoadError} />
            </details>
          </div>
        ) : (
          <ConnectAccountOnboarding onExit={onChanged} onLoadError={onLoadError} />
        )}
      </section>
    </ConnectComponentsProvider>
  );
}

/** Stripe's notification banner (new requirements, verification problems). Always shown on the payouts page. */
export function StripeBanner({ instance }: { instance: StripeConnectInstance }) {
  return (
    <ConnectComponentsProvider connectInstance={instance}>
      <ConnectNotificationBanner />
    </ConnectComponentsProvider>
  );
}

/* ---------------------------------------------------------------- Earnings per event */

const TONE: Partial<Record<EventPayoutStatus, 'brand' | 'success' | 'warning' | 'danger'>> = {
  eligible: 'brand',
  transfer_pending: 'brand',
  transferred: 'success',
  on_hold: 'warning',
  onboarding_required: 'warning',
  failed: 'danger',
  owed: 'danger',
};

function statusDetail(r: EventEarningsRow): string {
  switch (r.status) {
    case 'pending':
      return t('earnings.detail.pending', { date: shortDate(r.eligibleOn) });
    case 'on_hold':
      return r.holdReason ? t('earnings.detail.onHold', { reason: r.holdReason }) : '';
    case 'transferred':
      return r.transferredAt ? t('earnings.detail.transferred', { date: shortDate(r.transferredAt) }) : '';
    case 'owed':
      return t('earnings.detail.owed');
    case 'failed':
      return t('earnings.detail.failed');
    case 'onboarding_required':
      return t('earnings.detail.onboarding');
    default:
      return '';
  }
}

export function EarningsSection({ data, loading, error, onRetry }: { data?: OrganizerEarnings; loading: boolean; error?: Error | null; onRetry: () => void }) {
  const cur = data?.currency ?? 'USD';
  const days = data?.settings.payoutDelayBusinessDays ?? 3;
  return (
    <section className="card section earnings" aria-labelledby="earnings-title">
      <div className="section__head">
        <div>
          <h2 id="earnings-title">{t('earnings.title')}</h2>
          <p className="text-sm muted">{t('earnings.when', { count: days })}</p>
        </div>
      </div>
      {error ? (
        <EmptyState icon="x" title={t('earnings.loadFailed')} body={error.message} action={<Button onClick={onRetry}>{t('common.tryAgain')}</Button>} />
      ) : loading && !data ? (
        <Skeleton h={140} />
      ) : !data || data.events.length === 0 ? (
        <EmptyState icon="dollar" title={t('earnings.empty')} body={t('earnings.emptyBody', { count: days })} />
      ) : (
        <>
          <div className="table-wrap">
            <table className="table earnings__table">
              <thead>
                <tr>
                  <th scope="col">{t('earnings.event')}</th>
                  <th scope="col" className="num">{t('earnings.gross')}</th>
                  <th scope="col" className="num hide-sm">{t('earnings.refunds')}</th>
                  <th scope="col" className="num hide-sm">{t('earnings.fees')}</th>
                  <th scope="col" className="num hide-md">
                    <abbr title={t('earnings.taxHint')}>{t('earnings.tax')}</abbr>
                  </th>
                  <th scope="col" className="num">{t('earnings.net')}</th>
                  <th scope="col">{t('common.status')}</th>
                  <th scope="col" className="hide-sm">{t('earnings.transferDate')}</th>
                </tr>
              </thead>
              <tbody>
                {data.events.map((r) => {
                  const detail = statusDetail(r);
                  return (
                    <tr key={r.eventId}>
                      <td>
                        <div className="earnings__event">{r.title}</div>
                        <div className="text-xs muted">{t('earnings.ended', { date: shortDate(r.endsAt) })}</div>
                      </td>
                      <td className="num tnum">{money(r.gross, cur)}</td>
                      <td className="num tnum hide-sm">{r.refunds ? `−${money(r.refunds, cur)}` : '—'}</td>
                      <td className="num tnum hide-sm">{r.fees ? `−${money(r.fees, cur)}` : '—'}</td>
                      <td className="num tnum hide-md muted">{money(r.tax, cur)}</td>
                      <td className="num tnum strong">{money(r.net, cur)}</td>
                      <td>
                        <Badge tone={TONE[r.status]} dot>
                          {t(`earnings.status.${r.status}`)}
                        </Badge>
                        {detail && <div className="text-xs muted earnings__detail">{detail}</div>}
                      </td>
                      <td className="hide-sm nowrap text-sm">
                        {r.transferredAt ? shortDate(r.transferredAt) : r.status === 'pending' || r.status === 'eligible' ? <span className="muted">{t('earnings.expected', { date: shortDate(r.eligibleOn) })}</span> : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">{t('earnings.totals')}</th>
                  <td className="num tnum">{money(data.totals.gross, cur)}</td>
                  <td className="num tnum hide-sm">{data.totals.refunds ? `−${money(data.totals.refunds, cur)}` : '—'}</td>
                  <td className="num tnum hide-sm">{data.totals.fees ? `−${money(data.totals.fees, cur)}` : '—'}</td>
                  <td className="num tnum hide-md muted">{money(data.totals.tax, cur)}</td>
                  <td className="num tnum strong">{money(data.totals.net, cur)}</td>
                  <td colSpan={2} className="text-sm">
                    {t('earnings.sentDue', { sent: money(data.totals.transferred, cur), due: money(data.totals.dueNow, cur) })}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-xs muted earnings__note">
            <Icon name="help" size={14} /> {t('earnings.note')}
          </p>
        </>
      )}
    </section>
  );
}
