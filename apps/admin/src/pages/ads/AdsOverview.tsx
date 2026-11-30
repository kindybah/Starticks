import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AdChannel, AdsControls, CampaignStatus, ProviderHealth } from '@starticks/shared';
import { Alert, Badge, Button, Icon, Skeleton, useAsync, useToast } from '@starticks/ui';
import { api } from '../../api';
import { Kpi } from '../../components/bits';
import { ago, dateTime, money } from '../../lib';
import { useLive } from '../../live';
import { AdsHead, CHANNEL_LABEL, CHANNELS, ChannelMark, LoadError, PermButton, ReasonModal, statusLabel } from './common';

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
  { key: 'enabled', env: 'ADS_ENABLED', label: 'Ads', on: 'Ads screens and APIs are on.', off: 'Ads screens and APIs are hidden.' },
  { key: 'liveCharges', env: 'ADS_LIVE_CHARGES', label: 'Live charges', on: 'Package checkout works with Stripe live mode.', off: 'Package checkout only in Stripe test mode.' },
  { key: 'metaLive', env: 'ADS_META_LIVE', label: 'Meta live', on: 'Real Graph API calls.', off: 'Meta uses fixtures and never touches a real ad account.' },
  { key: 'pixel', env: 'ADS_META_PIXEL', label: 'Meta Pixel', on: 'Browser Pixel and Conversions API, with visitor consent.', off: 'No Pixel or Conversions API.' },
  { key: 'metaSplitTests', env: 'ADS_META_SPLIT_TESTS', label: 'Meta split tests', on: 'Experiments use Meta split tests when available.', off: 'Meta experiments are observational.' },
  { key: 'metaFixture', env: 'local only', label: 'Meta fixture', on: 'In-memory Meta simulator (local development).', off: 'No simulator.' },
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
      toast(r.ok ? 'Meta connection is working' : `Meta check failed: ${r.message ?? 'unknown error'}`, r.ok ? 'success' : 'error');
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
        <AdsHead title="Ads" />
        <LoadError what="the ads overview" error={error} reload={reload} />
      </div>
    );

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead
        title="Ads"
        sub="Delivery controls, money and provider health for Starticks Ads. Amounts are lifetime, in USD."
        actions={
          <Button variant="secondary" size="sm" icon="chart" onClick={reload} loading={loading && !!data}>
            Refresh
          </Button>
        }
      />

      <section className="card card--pad panel" aria-labelledby="kill-title">
        <div className="panel__head">
          <div>
            <h3 id="kill-title">Delivery switches</h3>
            <p className="muted text-sm">Each channel has its own kill switch. Stopping one blocks activation and stops delivery on that channel now. Turning it back on doesn’t resume campaigns.</p>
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
                        {killed ? 'Stopped by kill switch' : 'Delivering normally'}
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
                        {last.engaged ? 'Engaged' : 'Released'} by <strong>{last.actor}</strong> · <time dateTime={last.at}>{dateTime(last.at)}</time>
                      </span>
                      {last.reason && <span className="kill__reason">“{last.reason}”</span>}
                    </>
                  ) : (
                    <span className="muted">Never engaged</span>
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
                    {killed ? `Turn ${CHANNEL_LABEL[ch]} back on` : `Stop ${CHANNEL_LABEL[ch]} delivery`}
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
            <Kpi icon="dollar" tone="yellow" label="Cash received" value={money(ov.money.cashReceived ?? 0)} hint="Package and top-up payments" />
            <Kpi icon="spark" tone="teal" label="Service fees" value={money(ov.money.fees ?? 0)} hint="Earned by Starticks" />
            <Kpi icon="chart" label="Media spend" value={money(ov.money.mediaSpend ?? 0)} hint="Posted spend incl. adjustments" />
            <Kpi icon="arrowLeft" label="Refunds" value={money(ov.money.refunds ?? 0)} hint="Back to organizers’ cards" />
            <Kpi icon="shield" label="Overage absorbed" value={money(ov.money.overageAbsorbed ?? 0)} hint={<Link to="/ads/settlements?tab=overage">Platform review →</Link>} />
            <Kpi icon="star" label="Credits" value={money(ov.money.credits ?? 0)} hint="Kept as Ads credit" />
            <Kpi icon="clock" tone="yellow" label="Pending settlement" value={money(pendingCents)} hint={<Link to="/ads/settlements">{`${ov.pendingSettlement} campaign${ov.pendingSettlement === 1 ? '' : 's'} →`}</Link>} />
          </>
        )}
      </div>

      <div className="ads-ovgrid">
        <section className="card card--pad panel" aria-labelledby="camp-title">
          <div className="panel__head">
            <h3 id="camp-title">Campaigns</h3>
            <Link to="/ads/campaigns" className="text-sm">
              View all
            </Link>
          </div>
          {!ov ? (
            <Skeleton h={160} />
          ) : (
            <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
              <div className="ads-counts">
                <div>
                  <span className="receipt__title">Total</span>
                  <strong>{ov.campaigns.total}</strong>
                </div>
                <div>
                  <span className="receipt__title">Active</span>
                  <strong>{ov.campaigns.active}</strong>
                </div>
                <div>
                  <span className="receipt__title">In review</span>
                  <strong>{ov.campaigns.inReview}</strong>
                </div>
                <div>
                  <span className="receipt__title">Awaiting payment</span>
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
                  <Icon name="image" size={16} /> {live.adsAttention!.review} awaiting creative review <Icon name="arrowRight" size={14} />
                </Link>
              )}
            </div>
          )}
        </section>

        <ProviderCard health={ov?.health} checking={checking} onCheck={check} />

        <section className="card card--pad panel" aria-labelledby="flags-title">
          <div className="panel__head">
            <div>
              <h3 id="flags-title">Feature flags</h3>
              <p className="muted text-sm">Read-only. Flags are changed by deploy configuration, not from this console.</p>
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
                    <span className={`flag ${on ? 'flag--on' : 'flag--off'}`}>{on ? 'On' : 'Off'}</span>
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
            toast(c.killed[switching.ch] ? `${CHANNEL_LABEL[switching.ch]} delivery stopped` : `${CHANNEL_LABEL[switching.ch]} switch turned off. Campaigns stay paused until resumed.`);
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
      title={engage ? `Stop all ${name} delivery?` : `Turn ${name} delivery back on?`}
      danger={engage}
      minReason={5}
      reasonLabel={engage ? 'Why are you stopping delivery?' : 'Why is it safe to turn back on?'}
      placeholder={engage ? 'e.g. Meta is reporting spend we can’t reconcile' : 'e.g. Meta confirmed the incident is resolved'}
      confirmLabel={engage ? `Stop ${name} now` : `Turn ${name} back on`}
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
            This <strong>blocks activation and stops delivery now</strong> on {name}, for every campaign. {ch === 'starticks' ? 'The ad server stops serving sponsored units immediately.' : 'The worker sends pause requests to Meta; each ad shows paused once Meta confirms.'}
          </p>
          <Alert tone="warning">
            <Icon name="help" size={18} />
            <span>
              {affected} campaign{affected === 1 ? '' : 's'} currently delivering or about to deliver on {name} will be paused. The other channels keep running.
            </span>
          </Alert>
        </>
      ) : (
        <p>
          New activations on {name} are allowed again. Campaigns paused by the switch <strong>stay paused</strong> until an admin or the organizer resumes them.
        </p>
      )}
    </ReasonModal>
  );
}

function HealthBadge({ status }: { status: ProviderHealth['status'] }) {
  const tone = status === 'healthy' ? 'success' : status === 'degraded' ? 'warning' : status === 'down' ? 'danger' : undefined;
  return (
    <Badge tone={tone} dot>
      {status === 'not_configured' ? 'Not configured' : statusLabel(status)}
    </Badge>
  );
}

function ProviderCard({ health: h, checking, onCheck }: { health?: ProviderHealth; checking: boolean; onCheck: () => void }) {
  return (
    <section className={`card card--pad panel provider ${h && h.status !== 'healthy' ? `provider--${h.status}` : ''}`} aria-labelledby="prov-title">
      <div className="panel__head">
        <div>
          <h3 id="prov-title">Meta provider</h3>
          <p className="muted text-sm">Facebook and Instagram delivery</p>
        </div>
        {h && <HealthBadge status={h.status} />}
      </div>
      {!h ? (
        <Skeleton h={200} />
      ) : (
        <div className="stack" style={{ '--gap': '14px' } as React.CSSProperties}>
          {h.mode === 'fixture' && (
            <p className="provider__mode text-xs">
              <Icon name="shield" size={14} /> Fixture mode: no real Meta account is touched.
            </p>
          )}
          <dl className="facts facts--one">
            <div className="facts__item">
              <dt>Mode</dt>
              <dd>{h.mode === 'live' ? 'Live' : 'Fixture'}</dd>
            </div>
            <div className="facts__item">
              <dt>API version</dt>
              <dd>
                <code className="code">{h.apiVersion}</code>
              </dd>
            </div>
            <div className="facts__item">
              <dt>Access token</dt>
              <dd className={h.tokenValid ? '' : 'text-danger'}>
                {h.tokenValid ? 'Valid' : 'Invalid'}
                {h.tokenExpiresAt && <span className="muted"> · expires {dateTime(h.tokenExpiresAt)}</span>}
              </dd>
            </div>
            <div className="facts__item">
              <dt>Last success</dt>
              <dd>{h.lastSuccessAt ? <time dateTime={h.lastSuccessAt} title={dateTime(h.lastSuccessAt)}>{ago(h.lastSuccessAt)}</time> : 'Never'}</dd>
            </div>
            <div className="facts__item">
              <dt>Rate limit</dt>
              <dd>
                {h.rateLimit?.throttledUntil && h.rateLimit.throttledUntil > new Date().toISOString()
                  ? `Throttled until ${dateTime(h.rateLimit.throttledUntil)}`
                  : h.rateLimit?.usagePct !== undefined
                    ? `${h.rateLimit.usagePct}% used`
                    : 'No throttling'}
              </dd>
            </div>
            <div className="facts__item">
              <dt>Jobs</dt>
              <dd>
                <Link to="/ads/jobs?status=pending">{h.pendingJobs} pending</Link> ·{' '}
                <Link to="/ads/jobs?status=failed" className={h.failedJobs ? 'text-danger' : ''}>
                  {h.failedJobs} failed
                </Link>
              </dd>
            </div>
            {h.adAccountId && (
              <div className="facts__item">
                <dt>Ad account</dt>
                <dd>
                  <code className="code">{h.adAccountId}</code>
                </dd>
              </div>
            )}
          </dl>
          {h.lastError && (
            <div className="provider__err" role="note">
              <div className="cms__label">Last error · {dateTime(h.lastError.at)}</div>
              <p className="text-sm">
                {h.lastError.code !== undefined && <code className="code">#{h.lastError.code}</code>} {h.lastError.message}
              </p>
            </div>
          )}
          <PermButton perm="ops" variant="secondary" size="sm" icon="spark" onClick={onCheck} loading={checking}>
            Check connection
          </PermButton>
        </div>
      )}
    </section>
  );
}
