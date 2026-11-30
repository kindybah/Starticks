import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, EmptyState, Icon, Skeleton, buttonClass } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import type { CampaignPerformance } from '@starticks/shared';
import { api } from '../../api';
import { usePageHeader } from '../../components/Shell';
import '../../workspace.css';
import { ActivityTab } from './workspace/Activity';
import { AudienceTab } from './workspace/Audience';
import { BillingTab } from './workspace/Billing';
import { ChannelCards } from './workspace/ChannelCards';
import { CreativeTab } from './workspace/Creative';
import { ExperimentsTab } from './workspace/Experiments';
import { errMsg, money } from './workspace/format';
import { WorkspaceHeader } from './workspace/Header';
import { OverviewTab } from './workspace/Overview';
import { PlacementsTab } from './workspace/Placements';
import { defaultRange, type Range } from './workspace/Range';
import { SalesTab } from './workspace/Sales';
import { t } from '../../i18n';

const TABS = [
  { id: 'overview', get label() { return t('campaignWorkspace.overview'); } },
  { id: 'placements', get label() { return t('campaignWorkspace.placements'); } },
  { id: 'audience', get label() { return t('campaignWorkspace.audience'); } },
  { id: 'creative', get label() { return t('common.creative'); } },
  { id: 'experiments', get label() { return t('campaignWorkspace.experiments'); } },
  { id: 'sales', get label() { return t('campaignWorkspace.sales'); } },
  { id: 'billing', get label() { return t('campaignWorkspace.billing'); } },
  { id: 'activity', get label() { return t('campaignWorkspace.activity'); } },
] as const;
type TabId = (typeof TABS)[number]['id'];

type PayState = null | { kind: 'confirming' } | { kind: 'confirmed'; text: string } | { kind: 'slow' } | { kind: 'cancelled' };

/** Settled = no longer waiting on Stripe for the most recent payment. */
function paymentSettled(v: CampaignView) {
  if (v.campaign.status === 'awaiting_payment') return false;
  if (v.campaign.funding.model !== 'prepaid') return true;
  const latest = [...v.campaign.funding.payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return !latest || latest.status !== 'pending';
}

/** Per-campaign workspace: header, per-channel status and tabs (route /marketing/campaigns/:id). */
export default function CampaignWorkspace() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get('tab'))?.id ?? 'overview') as TabId;
  const [view, setView] = useState<CampaignView>();
  const [error, setError] = useState<{ status?: number; message: string }>();
  const [perf, setPerf] = useState<CampaignPerformance>();
  const [perfError, setPerfError] = useState('');
  const [range, setRange] = useState<Range>();
  const [pay, setPay] = useState<PayState>(null);
  const handled = useRef(false);

  usePageHeader({
    title: view?.campaign.name ?? t('campaignWorkspace.campaign'),
    back: { to: '/marketing/campaigns', label: t('common.campaigns') },
    hideCreate: true,
  });

  const load = useCallback(async () => {
    try {
      const v = await api.organizer.ads.get(id);
      setView(v);
      setError(undefined);
      return v;
    } catch (e) {
      setError({
        status: (e as { status?: number }).status,
        message: errMsg(e),
      });
      return undefined;
    }
  }, [id]);

  useEffect(() => {
    setView(undefined);
    setRange(undefined);
    setPerf(undefined);
    void load();
  }, [load]);

  useEffect(() => {
    if (view && !range) setRange(defaultRange(view.campaign));
  }, [view, range]);

  // Performance follows the range and the campaign's version (a pause or sync changes numbers).
  const version = view?.campaign.version;
  useEffect(() => {
    if (!range || version === undefined) return;
    let live = true;
    setPerfError('');
    api.organizer.ads
      .performance(id, {
        from: range.from,
        to: range.to,
        compare: range.compare ? '1' : undefined,
      })
      .then(
        (p) => live && setPerf(p),
        (e) => live && setPerfError(errMsg(e, t('campaignWorkspace.couldntLoadPerformance'))),
      );
    return () => {
      live = false;
    };
  }, [id, range, version]);

  // Back from checkout: ?payment=success|cancelled. Poll until Stripe's confirmation lands.
  useEffect(() => {
    if (handled.current) return;
    const p = params.get('payment');
    if (!p) return;
    handled.current = true;
    const next = new URLSearchParams(params);
    next.delete('payment');
    setParams(next, { replace: true });
    if (p === 'cancelled') return setPay({ kind: 'cancelled' });
    setPay({ kind: 'confirming' });
    let tries = 0;
    let stop = false;
    const tick = async () => {
      if (stop) return;
      const v = await load();
      if (v && paymentSettled(v)) {
        const latest = v.campaign.funding.model === 'prepaid' ? [...v.campaign.funding.payments].sort((a, b) => (b.paidAt ?? '').localeCompare(a.paidAt ?? ''))[0] : undefined;
        setPay({
          kind: 'confirmed',
          text:
            latest?.kind === 'topup'
              ? t('campaignWorkspace.paymentTotalcentsConfirmedNew', { totalCents: money(latest.totalCents) })
              : v.campaign.status === 'in_review'
                ? t('campaignWorkspace.paymentConfirmedCampaignNow')
                : t('campaignWorkspace.paymentConfirmed'),
        });
        return;
      }
      if (++tries >= 30) return setPay({ kind: 'slow' });
      setTimeout(tick, 2000);
    };
    void tick();
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setTab = (t: TabId) => {
    const next = new URLSearchParams(params);
    if (t === 'overview') next.delete('tab');
    else next.set('tab', t);
    setParams(next, { replace: true });
  };

  const onTabKey = (e: React.KeyboardEvent, i: number) => {
    let j = -1;
    if (e.key === 'ArrowRight') j = (i + 1) % TABS.length;
    if (e.key === 'ArrowLeft') j = (i - 1 + TABS.length) % TABS.length;
    if (e.key === 'Home') j = 0;
    if (e.key === 'End') j = TABS.length - 1;
    if (j < 0) return;
    e.preventDefault();
    setTab(TABS[j]!.id);
    document.getElementById(`ws-tab-${TABS[j]!.id}`)?.focus();
  };

  if (error && !view)
    return (
      <div className="card">
        <EmptyState
          icon="x"
          title={error.status === 404 ? t('campaignWorkspace.campaignNotFound') : t('campaignWorkspace.couldntLoadCampaign')}
          body={error.status === 404 ? t('campaignWorkspace.mayHaveBeenRemoved') : error.message}
          action={
            error.status === 404 ? (
              <Link className={buttonClass('primary')} to="/marketing/campaigns">
                {t('campaignWorkspace.backCampaigns')}
              </Link>
            ) : (
              <Button onClick={() => void load()}>{t('common.tryAgain')}</Button>
            )
          }
        />
      </div>
    );

  if (!view || !range)
    return (
      <div className="ws">
        <Skeleton h={150} r={16} />
        <div className="ws-channels">
          <Skeleton h={190} r={16} />
          <Skeleton h={190} r={16} />
          <Skeleton h={190} r={16} />
        </div>
        <Skeleton h={360} r={16} />
      </div>
    );

  const reload = () => void load();
  const c = view.campaign;

  return (
    <div className="ws">
      {pay && <PaymentBanner state={pay} onClose={() => setPay(null)} awaiting={c.status === 'awaiting_payment'} campaignId={c.id} />}
      {error && <Alert tone="error">{error.message}</Alert>}
      <WorkspaceHeader view={view} onChange={reload} />
      <ChannelCards view={view} onChange={reload} />

      <div className="ws-tabs" role="tablist" aria-label={t('campaignWorkspace.campaignSections')}>
        {TABS.map((t, i) => (
          <button
            key={t.id}
            id={`ws-tab-${t.id}`}
            role="tab"
            className="tab"
            aria-selected={tab === t.id}
            aria-controls={`ws-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onTabKey(e, i)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div id={`ws-panel-${tab}`} role="tabpanel" aria-labelledby={`ws-tab-${tab}`} tabIndex={-1} className="ws-panel">
        {tab === 'overview' && <OverviewTab view={view} perf={perf} perfError={perfError} range={range} setRange={setRange} onChange={reload} />}
        {tab === 'placements' && <PlacementsTab view={view} perf={perf} range={range} setRange={setRange} />}
        {tab === 'audience' && <AudienceTab view={view} />}
        {tab === 'creative' && <CreativeTab view={view} onChange={reload} />}
        {tab === 'experiments' && <ExperimentsTab view={view} onChange={reload} />}
        {tab === 'sales' && <SalesTab view={view} perf={perf} range={range} setRange={setRange} />}
        {tab === 'billing' && <BillingTab view={view} onChange={reload} />}
        {tab === 'activity' && <ActivityTab view={view} />}
      </div>
    </div>
  );
}

function PaymentBanner({ state, onClose, awaiting, campaignId }: { state: NonNullable<PayState>; onClose: () => void; awaiting: boolean; campaignId: string }) {
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    try {
      const r = await api.organizer.ads.submit(campaignId);
      if (r.checkoutUrl) window.location.assign(r.checkoutUrl);
      else setBusy(false);
    } catch {
      setBusy(false);
    }
  };
  const cls = state.kind === 'confirmed' ? 'ws-banner--ok' : state.kind === 'cancelled' || state.kind === 'slow' ? 'ws-banner--warn' : 'ws-banner--info';
  return (
    <div className={`ws-banner ${cls}`} role="status" aria-live="polite">
      <span className="ws-banner__icon" aria-hidden="true">
        {state.kind === 'confirming' ? <span className="spinner" /> : <Icon name={state.kind === 'confirmed' ? 'check' : 'help'} size={18} />}
      </span>
      <div className="ws-banner__text">
        {state.kind === 'confirming' && (
          <>
            <strong>{t('campaignWorkspace.thanksConfirmingPaymentStripe')}</strong>
            <span>{t('campaignWorkspace.usuallyTakesFewSeconds')}</span>
          </>
        )}
        {state.kind === 'confirmed' && <strong>{state.text}</strong>}
        {state.kind === 'slow' && (
          <>
            <strong>{t('campaignWorkspace.paymentStillBeingConfirmed')}</strong>
            <span>{t('campaignWorkspace.stripeHasntToldUs')}</span>
          </>
        )}
        {state.kind === 'cancelled' && (
          <>
            <strong>{t('campaignWorkspace.checkoutCancelled')}</strong>
            <span>
              {t('campaignWorkspace.haventBeenCharged')}{awaiting ? t('campaignWorkspace.completePaymentWheneverYoure') : ''}
            </span>
          </>
        )}
      </div>
      {state.kind === 'cancelled' && awaiting && (
        <Button size="sm" loading={busy} onClick={retry}>
          {t('campaignWorkspace.completePayment')}
        </Button>
      )}
      {state.kind !== 'confirming' && <Button size="sm" variant="ghost" icon="x" aria-label={t('common.dismiss')} onClick={onClose} />}
    </div>
  );
}
