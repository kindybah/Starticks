import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AdChannel, AdsControls, CampaignStatus, ProviderHealth } from '@starticks/shared';
import { Alert, Badge, Button, Icon, Skeleton, useAsync, useToast } from '@starticks/ui';
import { api } from '../../api';
import { Kpi } from '../../components/bits';
import { ago, dateTime, money } from '../../lib';
import { useLive } from '../../live';
import { AdsHead, CHANNEL_LABEL, CHANNELS, ChannelMark, LoadError, PermButton, ReasonModal, statusLabel } from './common';
import { t } from '../../i18n';

type AuditRow = Awaited<ReturnType<typeof api.admin.ads.audit>>[number];

/** Last change per kill switch, read from the audit history (controls only store the latest writer). */
function lastSwitchChange(audit: AuditRow[], ch: AdChannel) {
  for (const a of audit) {
    if (a.action !== 'kill_switch.update') continue;
    const before = (a.before ?? {}) as Partial<Record<AdChannel, boolean>>;
    const after = (a.after ?? {}) as Partial<Record<AdChannel, boolean>>;
    if (!!before[ch] !== !!after[ch]) return { at: a.at, actor: a.actor, reason: a.reason, engaged: !!after[ch] };
  }
  return null;
}

const FLAGS: { key: string; env: string; label: string; on: string; off: string }[] = [
  { key: 'enabled', env: 'ADS_ENABLED', get label() { return t('adsOverview.ads'); }, get on() { return t('adsOverview.flagEnabledOn'); }, get off() { return t('adsOverview.flagEnabledOff'); } },
  { key: 'liveCharges', env: 'ADS_LIVE_CHARGES', get label() { return t('adsOverview.liveCharges'); }, get on() { return t('adsOverview.flagChargesOn'); }, get off() { return t('adsOverview.flagChargesOff'); } },
  { key: 'metaLive', env: 'ADS_META_LIVE', get label() { return t('adsOverview.metaLive'); }, get on() { return t('adsOverview.flagMetaOn'); }, get off() { return t('adsOverview.flagMetaOff'); } },
  { key: 'pixel', env: 'ADS_META_PIXEL', get label() { return t('adsOverview.metaPixel'); }, get on() { return t('adsOverview.flagPixelOn'); }, get off() { return t('adsOverview.flagPixelOff'); } },
  { key: 'metaSplitTests', env: 'ADS_META_SPLIT_TESTS', get label() { return t('adsOverview.metaSplitTests'); }, get on() { return t('adsOverview.flagSplitOn'); }, get off() { return t('adsOverview.flagSplitOff'); } },
  { key: 'metaFixture', env: 'local only', get label() { return t('adsOverview.metaFixture'); }, get on() { return t('adsOverview.flagFixtureOn'); }, get off() { return t('adsOverview.flagFixtureOff'); } },
];

export function AdsOverview() {
  const toast = useToast();
  const live = useLive();
  const { data, error, loading, reload } = useAsync(() => Promise.all([api.admin.ads.overview(), api.admin.ads.audit(200), api.admin.ads.campaigns(), api.admin.ads.settlements()]), []);
  const [ov, audit, campaigns, settlements] = data ?? [];
  const [switching, setSwitching] = useState<{ ch: AdChannel; engage: boolean } | null>(null);
  const [checking, setChecking] = useState(false);

  const statusCounts = useMemo(() => {
    const m = new Map<CampaignStatus, number>();
    for (const c of campaigns ?? []) m.set(c.status, (m.get(c.status) ?? 0) + 1);
    return m;
  }, [campaigns]);
  const pending = (settlements ?? []).filter((s) => !s.settledAt);
  const pendingCents = pending.reduce((n, s) => n + s.funds.available + s.funds.pendingSettlement, 0);

  /** Campaigns that would stop if this channel's switch were engaged. */
  const affected = (ch: AdChannel) => (campaigns ?? []).filter((c) => c.channels.some((x) => x.channel === ch && x.enabled && ['active', 'ready', 'pending_review', 'provisioning'].includes(x.status))).length;

  const check = async () => {
    setChecking(true);
    try {
      const r = await api.admin.ads.checkProvider();
      toast(r.ok ? t('adsOverview.metaConnectionWorking') : t('adsOverview.metaCheckFailed', { message: r.message ?? t('adsOverview.unknownError') }), r.ok ? 'success' : 'error');
      reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setChecking(false);
    }
  };

  if (error)
    return (
      <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
        <AdsHead title={t('adsOverview.ads')} />
        <LoadError what={t('adsOverview.adsOverview')} error={error} reload={reload} />
      </div>
    );

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead
        title={t('adsOverview.ads')}
        sub={t('adsOverview.deliveryControlsMoneyProvider')}
        actions={
          <Button variant="secondary" size="sm" icon="chart" onClick={reload} loading={loading && !!data}>
            {t('common.refresh')}
          </Button>
        }
      />

      <section className="card card--pad panel" aria-labelledby="kill-title">
        <div className="panel__head">
          <div>
            <h3 id="kill-title">{t('adsOverview.deliverySwitches')}</h3>
            <p className="muted text-sm">{t('adsOverview.eachChannelHasOwn')}</p>
          </div>
        </div>
        <div className="killgrid">
          {CHANNELS.map((ch) => {
            const killed = ov?.controls.killed[ch];
            const last = audit ? lastSwitchChange(audit, ch) : null;
            return (
              <div key={ch} className={`kill ${killed ? 'kill--on' : ''}`}>
                <div className="kill__top">
                  <ChannelMark channel={ch} size={28} />
                  <div className="kill__name">
                    <strong>{CHANNEL_LABEL[ch]}</strong>
                    {ov ? (
                      <span className={`kill__state ${killed ? 'is-stopped' : 'is-live'}`} role="status">
                        <span className="kill__dot" aria-hidden="true" />
                        {killed ? t('adsOverview.stoppedKillSwitch') : t('adsOverview.deliveringNormally')}
                      </span>
                    ) : (
                      <Skeleton h={14} w={120} />
                    )}
                  </div>
                </div>
                <div className="kill__meta text-xs">
                  {!audit ? (
                    <Skeleton h={12} w="80%" />
                  ) : last ? (
                    <>
                      <span>
                        {last.engaged ? t('adsOverview.engaged') : t('adsOverview.released')} {' '}{t('adsOverview.by')}{' '}<strong>{last.actor}</strong> · <time dateTime={last.at}>{dateTime(last.at)}
                      </time>
                      </span>
                      {last.reason && <span className="kill__reason">“{last.reason}”</span>}
                    </>
                  ) : (
                    <span className="muted">{t('adsOverview.neverEngaged')}</span>
                  )}
                </div>
                {ov && (
                  <PermButton
                    perm="ops"
                    variant={killed ? 'secondary' : 'danger'}
                    size="sm"
                    icon={killed ? 'check' : 'x'}
                    block
                    onClick={() => setSwitching({ ch, engage: !killed })}
                  >
                    {killed ? t('adsOverview.turnChannelLabelBack', { CHANNEL_LABEL: CHANNEL_LABEL[ch] }) : t('adsOverview.stopChannelLabelDelivery', { CHANNEL_LABEL: CHANNEL_LABEL[ch] })}
                  </PermButton>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <div className="kpis">
        {!ov ? (
          Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="kpi card">
              <Skeleton h={36} w={36} r={10} />
              <Skeleton h={12} w="60%" />
              <Skeleton h={28} w="70%" />
            </div>
          ))
        ) : (
          <>
            <Kpi icon="dollar" tone="yellow" label={t('adsOverview.cashReceived')} value={money(ov.money.cashReceived ?? 0)} hint={t('adsOverview.packageTopUpPayments')} />
            <Kpi icon="spark" tone="teal" label={t('adsOverview.serviceFees')} value={money(ov.money.fees ?? 0)} hint={t('adsOverview.earnedStarticks')} />
            <Kpi icon="chart" label={t('adsOverview.mediaSpend')} value={money(ov.money.mediaSpend ?? 0)} hint={t('adsOverview.postedSpendInclAdjustments')} />
            <Kpi icon="arrowLeft" label={t('adsOverview.refunds')} value={money(ov.money.refunds ?? 0)} hint={t('adsOverview.backOrganizersCards')} />
            <Kpi icon="shield" label={t('adsOverview.overageAbsorbed')} value={money(ov.money.overageAbsorbed ?? 0)} hint={<Link to="/ads/settlements?tab=overage">{t('adsOverview.platformReview')}</Link>} />
            <Kpi icon="star" label={t('adsOverview.credits')} value={money(ov.money.credits ?? 0)} hint={t('adsOverview.keptAdsCredit')} />
            <Kpi icon="clock" tone="yellow" label={t('adsOverview.pendingSettlement')} value={money(pendingCents)} hint={<Link to="/ads/settlements">{t('adsOverview.pendingsettlementCampaignValue', { count: ov.pendingSettlement })}</Link>} />
          </>
        )}
      </div>

      <div className="ads-ovgrid">
        <section className="card card--pad panel" aria-labelledby="camp-title">
          <div className="panel__head">
            <h3 id="camp-title">{t('common.campaigns')}</h3>
            <Link to="/ads/campaigns" className="text-sm">
              {t('adsOverview.viewAll')}
            </Link>
          </div>
          {!ov ? (
            <Skeleton h={160} />
          ) : (
            <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
              <div className="ads-counts">
                <div>
                  <span className="receipt__title">{t('common.total')}</span>
                  <strong>{ov.campaigns.total}</strong>
                </div>
                <div>
                  <span className="receipt__title">{t('common.active')}</span>
                  <strong>{ov.campaigns.active}</strong>
                </div>
                <div>
                  <span className="receipt__title">{t('adsOverview.review')}</span>
                  <strong>{ov.campaigns.inReview}</strong>
                </div>
                <div>
                  <span className="receipt__title">{t('adsOverview.awaitingPayment')}</span>
                  <strong>{ov.campaigns.awaitingPayment}</strong>
                </div>
              </div>
              <ul className="ads-statuslist">
                {[...statusCounts.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .map(([s, n]) => (
                    <li key={s}>
                      <Link to={`/ads/campaigns?status=${s}`}>{statusLabel(s)}</Link>
                      <span className="spacer" />
                      <strong>{n}</strong>
                    </li>
                  ))}
              </ul>
              {(live.adsAttention?.review ?? 0) > 0 && (
                <Link to="/ads/moderation" className="ads-inline-cta">
                  <Icon name="image" size={16} /> {' '}{t('adsOverview.reviewAwaitingCreativeReview', { review: live.adsAttention!.review })}{' '}<Icon name="arrowRight" size={14} />
                </Link>
              )}
            </div>
          )}
        </section>

        <ProviderCard health={ov?.health} checking={checking} onCheck={check} />

        <section className="card card--pad panel" aria-labelledby="flags-title">
          <div className="panel__head">
            <div>
              <h3 id="flags-title">{t('adsOverview.featureFlags')}</h3>
              <p className="muted text-sm">{t('adsOverview.readOnlyFlagsChanged')}</p>
            </div>
          </div>
          {!ov ? (
            <Skeleton h={200} />
          ) : (
            <ul className="flaglist">
              {FLAGS.filter((f) => f.key in ov.flags).map((f) => {
                const on = ov.flags[f.key];
                return (
                  <li key={f.key} className="flaglist__item">
                    <span className={`flag ${on ? 'flag--on' : 'flag--off'}`}>{on ? t('adsOverview.on') : t('adsOverview.off')}</span>
                    <div>
                      <div className="flaglist__name">
                        {f.label} <code className="code">{f.env}</code>
                      </div>
                      <div className="muted text-xs">{on ? f.on : f.off}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {switching && ov && (
        <KillSwitchModal
          ch={switching.ch}
          engage={switching.engage}
          affected={affected(switching.ch)}
          onClose={() => setSwitching(null)}
          onDone={(c) => {
            setSwitching(null);
            toast(c.killed[switching.ch] ? t('adsOverview.channelLabelDeliveryStopped', { CHANNEL_LABEL: CHANNEL_LABEL[switching.ch] }) : t('adsOverview.channelLabelSwitchTurned', { CHANNEL_LABEL: CHANNEL_LABEL[switching.ch] }));
            reload();
          }}
        />
      )}
    </div>
  );
}

function KillSwitchModal({ ch, engage, affected, onClose, onDone }: { ch: AdChannel; engage: boolean; affected: number; onClose: () => void; onDone: (c: AdsControls) => void }) {
  const name = CHANNEL_LABEL[ch];
  return (
    <ReasonModal
      open
      title={engage ? t('adsOverview.stopAllNameDelivery', { name }) : t('adsOverview.turnNameDeliveryBack', { name })}
      danger={engage}
      minReason={5}
      reasonLabel={engage ? t('adsOverview.whyStoppingDelivery') : t('adsOverview.whySafeTurnBack')}
      placeholder={engage ? t('adsOverview.eGMetaReporting') : t('adsOverview.eGMetaConfirmed')}
      confirmLabel={engage ? t('adsOverview.stopNameNow', { name }) : t('adsOverview.turnNameBack', { name })}
      onClose={onClose}
      onConfirm={async (reason) => {
        // Read the latest switches first so we never overwrite a change another admin just made.
        const cur = await api.admin.ads.controls();
        onDone(await api.admin.ads.saveControls({ ...cur.killed, [ch]: engage }, reason));
      }}
    >
      {engage ? (
        <>
          <p>
            {t('adsOverview.this')}{' '}<strong>{t('adsOverview.blocksActivationStopsDelivery')}</strong> {' '}{t('adsOverview.nameEveryCampaign', { name })}{' '}{ch === 'starticks' ? t('adsOverview.adServerStopsServing') : 'The worker sends pause requests to Meta; each ad shows paused once Meta confirms.'}
          </p>
          <Alert tone="warning">
            <Icon name="help" size={18} />
            <span>
              {t('adsOverview.affectedCampaign', { count: affected })} {' '}{t('adsOverview.currentlyDeliveringAboutDeliver', { name })}
            </span>
          </Alert>
        </>
      ) : (
        <p>
          {t('adsOverview.newActivationsNameAllowed', { name })}{' '}<strong>{t('adsOverview.stayPaused')}</strong> {' '}{t('adsOverview.untilAdminOrganizerResumes')}
        </p>
      )}
    </ReasonModal>
  );
}

function HealthBadge({ status }: { status: ProviderHealth['status'] }) {
  const tone = status === 'healthy' ? 'success' : status === 'degraded' ? 'warning' : status === 'down' ? 'danger' : undefined;
  return (
    <Badge tone={tone} dot>
      {status === 'not_configured' ? t('adsOverview.notConfigured') : statusLabel(status)}
    </Badge>
  );
}

function ProviderCard({ health: h, checking, onCheck }: { health?: ProviderHealth; checking: boolean; onCheck: () => void }) {
  return (
    <section className={`card card--pad panel provider ${h && h.status !== 'healthy' ? `provider--${h.status}` : ''}`} aria-labelledby="prov-title">
      <div className="panel__head">
        <div>
          <h3 id="prov-title">{t('adsOverview.metaProvider')}</h3>
          <p className="muted text-sm">{t('adsOverview.facebookInstagramDelivery')}</p>
        </div>
        {h && <HealthBadge status={h.status} />}
      </div>
      {!h ? (
        <Skeleton h={200} />
      ) : (
        <div className="stack" style={{ '--gap': '14px' } as React.CSSProperties}>
          {h.mode === 'fixture' && (
            <p className="provider__mode text-xs">
              <Icon name="shield" size={14} /> {' '}{t('adsOverview.fixtureModeNoReal')}
            </p>
          )}
          <dl className="facts facts--one">
            <div className="facts__item">
              <dt>{t('adsOverview.mode')}</dt>
              <dd>{h.mode === 'live' ? t('adsOverview.live') : t('adsOverview.fixture')}</dd>
            </div>
            <div className="facts__item">
              <dt>{t('adsOverview.apiVersion')}</dt>
              <dd>
                <code className="code">{h.apiVersion}</code>
              </dd>
            </div>
            <div className="facts__item">
              <dt>{t('adsOverview.accessToken')}</dt>
              <dd className={h.tokenValid ? '' : 'text-danger'}>
                {h.tokenValid ? t('adsOverview.valid') : t('adsOverview.invalid')}
                {h.tokenExpiresAt && <span className="muted"> {' '}{t('adsOverview.expiresDatetime', { dateTime: dateTime(h.tokenExpiresAt) })}</span>}
              </dd>
            </div>
            <div className="facts__item">
              <dt>{t('adsOverview.lastSuccess')}</dt>
              <dd>{h.lastSuccessAt ? <time dateTime={h.lastSuccessAt} title={dateTime(h.lastSuccessAt)}>{ago(h.lastSuccessAt)}</time> : t('adsOverview.never')}</dd>
            </div>
            <div className="facts__item">
              <dt>{t('adsOverview.rateLimit')}</dt>
              <dd>
                {h.rateLimit?.throttledUntil && h.rateLimit.throttledUntil > new Date().toISOString()
                  ? t('adsOverview.throttledUntilDatetime', { dateTime: dateTime(h.rateLimit.throttledUntil) })
                  : h.rateLimit?.usagePct !== undefined
                    ? t('adsOverview.usagepctUsed', { usagePct: h.rateLimit.usagePct })
                    : t('adsOverview.noThrottling')}
              </dd>
            </div>
            <div className="facts__item">
              <dt>{t('common.jobs')}</dt>
              <dd>
                <Link to="/ads/jobs?status=pending">{t('adsOverview.pendingjobsPending', { pendingJobs: h.pendingJobs })}</Link> ·{' '}
                <Link to="/ads/jobs?status=failed" className={h.failedJobs ? 'text-danger' : ''}>
                  {t('adsOverview.failedjobsFailed', { failedJobs: h.failedJobs })}
                </Link>
              </dd>
            </div>
            {h.adAccountId && (
              <div className="facts__item">
                <dt>{t('adsOverview.adAccount')}</dt>
                <dd>
                  <code className="code">{h.adAccountId}</code>
                </dd>
              </div>
            )}
          </dl>
          {h.lastError && (
            <div className="provider__err" role="note">
              <div className="cms__label">{t('adsOverview.lastErrorDatetime', { dateTime: dateTime(h.lastError.at) })}</div>
              <p className="text-sm">
                {h.lastError.code !== undefined && <code className="code">#{h.lastError.code}</code>} {h.lastError.message}
              </p>
            </div>
          )}
          <PermButton perm="ops" variant="secondary" size="sm" icon="spark" onClick={onCheck} loading={checking}>
            {t('adsOverview.checkConnection')}
          </PermButton>
        </div>
      )}
    </section>
  );
}
