import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CAMPAIGN_STATUSES, type AdCampaign, type AdChannel, type CampaignFunds, type CampaignStatus, type LedgerEntry } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, Progress, Select, Skeleton, Tabs, useAsync, useToast } from '@starticks/ui';
import { api } from '../../api';
import { Kpi, SearchBox, TableSkeleton } from '../../components/bits';
import { ago, dateTime, money, shortDate } from '../../lib';
import {
  Affix,
  AdsHead,
  CHANNEL_LABEL,
  CHANNELS,
  CampaignStatusBadge,
  ChannelChips,
  ChannelMark,
  ChannelStatusBadge,
  LoadError,
  PermButton,
  ReasonModal,
  awaitingReview,
  dollars,
  parseCents,
  statusLabel,
  useOrgNames,
  usePerms,
} from './common';

const needsAttention = (c: AdCampaign) => awaitingReview(c) || c.channels.some((x) => x.enabled && (x.status === 'rejected' || x.status === 'error'));
const spentOf = (f: CampaignFunds) => f.channels.reduce((n, x) => n + x.posted, 0);
const approvedOf = (f: CampaignFunds) => f.channels.reduce((n, x) => n + x.approved, 0);
const fundingLabel = (c: AdCampaign) => (c.funding.model === 'prepaid' ? `${c.funding.package.name} v${c.funding.package.version}` : `Postpaid, cap ${money(c.funding.capCents)}`);

/* ------------------------------------------------------------------ list */

export function AdsCampaigns() {
  const orgs = useOrgNames();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data, error, reload } = useAsync(() => api.admin.ads.campaigns(), []);
  const status = (params.get('status') ?? 'all') as CampaignStatus | 'all';
  const channel = (params.get('channel') ?? 'all') as AdChannel | 'all';
  const attention = params.get('attention') === '1';
  const [q, setQ] = useState(params.get('q') ?? '');

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v === null || v === 'all' || v === '') next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: true });
  };

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of data ?? []) m.set(c.status, (m.get(c.status) ?? 0) + 1);
    return m;
  }, [data]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? [])
      .filter((c) => status === 'all' || c.status === status)
      .filter((c) => channel === 'all' || c.channels.some((x) => x.channel === channel && x.enabled))
      .filter((c) => !attention || needsAttention(c))
      .filter((c) => !term || [c.name, c.eventTitle, c.id, orgs.get(c.orgId)?.name, orgs.get(c.orgId)?.email].join(' ').toLowerCase().includes(term))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [data, status, channel, attention, q, orgs]);

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead title="Campaigns" sub="Every Starticks Ads campaign, with delivery per channel and funds from the ledger." />
      {error && <LoadError what="campaigns" error={error} reload={reload} />}
      <section className="card">
        <div className="toolbar">
          <div className="row toolbar__right filters">
            <label className="filters__item">
              <span className="sr-only">Status</span>
              <Select className="input--sm" value={status} onChange={(e) => setParam('status', e.target.value)}>
                <option value="all">All statuses ({data?.length ?? 0})</option>
                {CAMPAIGN_STATUSES.filter((s) => counts.get(s) || s === status).map((s) => (
                  <option key={s} value={s}>
                    {statusLabel(s)} ({counts.get(s) ?? 0})
                  </option>
                ))}
              </Select>
            </label>
            <label className="filters__item">
              <span className="sr-only">Channel</span>
              <Select className="input--sm" value={channel} onChange={(e) => setParam('channel', e.target.value)}>
                <option value="all">All channels</option>
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {CHANNEL_LABEL[c]}
                  </option>
                ))}
              </Select>
            </label>
            <label className="switch switch--sm filters__item">
              <input type="checkbox" checked={attention} onChange={(e) => setParam('attention', e.target.checked ? '1' : null)} />
              <span className="switch__track" aria-hidden="true" />
              <span className="text-sm">Needs attention</span>
            </label>
          </div>
          <SearchBox
            label="Search campaigns"
            placeholder="Search campaign, event or organizer"
            value={q}
            onChange={(v) => {
              setQ(v);
              setParam('q', v);
            }}
          />
        </div>
        {!data && !error && <TableSkeleton />}
        {data && rows.length === 0 && <EmptyState icon="list" title="No campaigns match" body="Try a different filter or search." />}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Organizer</th>
                  <th>Status</th>
                  <th>Channels</th>
                  <th>Funding</th>
                  <th>Spend</th>
                  <th className="num">Remaining</th>
                  <th>Schedule</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const spent = spentOf(c.funds);
                  const approved = approvedOf(c.funds);
                  return (
                    <tr key={c.id} className="is-clickable" onClick={(e) => !(e.target as HTMLElement).closest('a') && nav(`/ads/campaigns/${c.id}`)}>
                      <td>
                        <Link to={`/ads/campaigns/${c.id}`} className="rowlink">
                          <strong>{c.name}</strong>
                        </Link>
                        <div className="muted text-xs cell-clip">{c.eventTitle}</div>
                      </td>
                      <td className="text-sm">{orgs.get(c.orgId)?.name ?? <span className="muted">—</span>}</td>
                      <td>
                        <span className="stack" style={{ '--gap': '4px' } as React.CSSProperties}>
                          <CampaignStatusBadge status={c.status} />
                          {awaitingReview(c) && <span className="text-xs ads-warn">Creative to review</span>}
                        </span>
                      </td>
                      <td>
                        <ChannelChips c={c} />
                      </td>
                      <td className="text-sm nowrap">
                        {fundingLabel(c)}
                        <div className="muted text-xs">{c.funds.paid ? `${money(c.funds.paid)} paid` : 'Not paid'}</div>
                      </td>
                      <td style={{ minWidth: 140 }}>
                        <div className="text-xs nowrap">
                          <strong>{money(spent)}</strong> <span className="muted">of {money(approved)}</span>
                        </div>
                        <Progress value={approved ? spent / approved : 0} />
                      </td>
                      <td className="num">{money(c.funds.channels.reduce((n, x) => n + x.remaining, 0))}</td>
                      <td className="text-xs nowrap">
                        {shortDate(c.schedule.start)} –<br />
                        {shortDate(c.schedule.end)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ detail */

type Detail = Awaited<ReturnType<typeof api.admin.ads.campaign>>;
type Job = { id: string; type: string; channel?: AdChannel; status: string; runAt: string; attempts: number; lastError?: { at: string; code?: number; message: string }; updatedAt: string };
type Tab = 'ledger' | 'activity' | 'jobs' | 'snapshots' | 'package';

const LEDGER_LABEL: Record<string, string> = {
  cash_received: 'Cash received',
  service_fee: 'Service fee',
  media_reserve: 'Media reserve',
  media_spend: 'Media spend',
  adjustment: 'Adjustment',
  release: 'Release',
  refund: 'Refund',
  credit: 'Credit',
  overage_review: 'Overage review',
  payout_deduction: 'Payout deduction',
};

export function AdsCampaignDetail() {
  const { id } = useParams();
  const toast = useToast();
  const perms = usePerms();
  const orgs = useOrgNames();
  const { data, error, reload } = useAsync(() => api.admin.ads.campaign(id!), [id]);
  const [tab, setTab] = useState<Tab>('ledger');
  const [override, setOverride] = useState<'pause' | 'resume' | 'end' | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [refunding, setRefunding] = useState(false);

  if (error)
    return (
      <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
        <AdsHead title="Campaign" />
        <LoadError what="this campaign" error={error} reload={reload} />
      </div>
    );
  if (!data)
    return (
      <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
        <AdsHead title="Campaign" />
        <Skeleton h={160} />
        <Skeleton h={320} />
      </div>
    );

  const { campaign: c, funds, ledger, activity, snapshots } = data;
  const jobs = data.jobs as Job[];
  const org = orgs.get(c.orgId);
  const ended = c.status === 'ended' || c.status === 'canceled';
  const canPause = ['active', 'scheduled'].includes(c.status) || c.channels.some((x) => x.enabled && ['active', 'ready'].includes(x.status));
  const canResume = c.status === 'paused';
  // A kill switch pauses single channels and leaves the campaign active; the API only resumes whole campaigns.
  const pausedChannels = !ended && c.status !== 'paused' ? c.channels.filter((x) => x.enabled && x.status === 'paused') : [];
  const refundable = c.funding.model === 'prepaid' ? c.funding.payments.reduce((n, p) => n + (p.status === 'paid' ? p.totalCents - p.refundedCents : 0), 0) : 0;
  const live = c.creatives.find((v) => v.id === c.liveCreativeId);

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead
        title={c.name}
        sub={
          <>
            <CampaignStatusBadge status={c.status} /> {org?.name ?? 'Organizer'} · {c.eventTitle} · <code className="code">{c.id}</code>
          </>
        }
        actions={
          <>
            <Link to="/ads/campaigns" className="btn btn--ghost btn--sm">
              <Icon name="arrowLeft" size={16} /> Campaigns
            </Link>
            {!ended && canPause && (
              <PermButton perm="ops" variant="secondary" size="sm" onClick={() => setOverride('pause')}>
                Pause
              </PermButton>
            )}
            {!ended && canResume && (
              <PermButton perm="ops" variant="secondary" size="sm" onClick={() => setOverride('resume')}>
                Resume
              </PermButton>
            )}
            {!ended && (
              <PermButton perm="ops" variant="danger" size="sm" onClick={() => setOverride('end')}>
                End campaign
              </PermButton>
            )}
          </>
        }
      />

      {pausedChannels.length > 0 && (
        <Alert tone="warning">
          <Icon name="help" size={18} />
          <span>
            {pausedChannels.map((x) => CHANNEL_LABEL[x.channel]).join(' and ')} {pausedChannels.length === 1 ? 'is' : 'are'} paused while the campaign is active{pausedChannels.some((x) => x.reason?.startsWith('Paused by Starticks')) ? ' (by Starticks)' : ''}. Admins can only resume whole campaigns: pause it, then resume it. Resuming also restarts channels the organizer paused.
          </span>
        </Alert>
      )}
      {c.endReason && (
        <Alert tone="info">
          <span>{c.endReason}</span>
        </Alert>
      )}

      <div className="kpis kpis--6">
        <Kpi icon="dollar" tone="yellow" label="Paid" value={money(funds.paid)} hint={fundingLabel(c)} />
        <Kpi icon="spark" tone="teal" label="Fee" value={money(funds.fees)} hint="Earned by Starticks" />
        <Kpi icon="chart" label="Spent" value={money(spentOf(funds))} hint={`of ${money(approvedOf(funds))} approved`} />
        <Kpi icon="clock" label="Unspent media" value={money(funds.available)} hint={funds.pendingSettlement ? `${money(funds.pendingSettlement)} released, not yet refunded` : 'Not yet released'} />
        <Kpi icon="arrowLeft" label="Refunded" value={money(funds.refunded)} hint={`${money(refundable)} still refundable`} />
        <Kpi icon="star" label="Credits" value={money(funds.credits)} hint="Kept as Ads credit" />
      </div>

      {perms.has('finance') && (
        <section className="card card--pad financebar" aria-label="Finance actions">
          <div>
            <strong>Finance actions</strong>
            <p className="muted text-xs">Correct posted spend or refund the organizer’s card. Both need a reason and are audited.</p>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <Button variant="secondary" size="sm" icon="edit" onClick={() => setAdjusting(true)} disabled={!funds.channels.length}>
              Adjust spend
            </Button>
            <Button variant="secondary" size="sm" icon="arrowLeft" onClick={() => setRefunding(true)} disabled={refundable <= 0}>
              Refund
            </Button>
          </div>
        </section>
      )}

      <section className="card panel" aria-labelledby="ch-title">
        <div className="panel__head panel__head--pad">
          <h3 id="ch-title">Channels</h3>
          <span className="muted text-xs">{c.metaBudgetMode === 'shared' ? 'Meta budget shared across Facebook and Instagram' : `Meta budget split ${c.metaSplitFacebookBps / 100}% Facebook`}</span>
        </div>
        <div className="table-scroll">
          <table className="table table--flush">
            <thead>
              <tr>
                <th>Channel</th>
                <th>Status</th>
                <th className="num">Approved</th>
                <th className="num">Posted</th>
                <th className="num">Est. unposted</th>
                <th className="num">Remaining</th>
                <th>Provider ids</th>
                <th>Last sync</th>
              </tr>
            </thead>
            <tbody>
              {c.channels.map((st) => {
                const f = funds.channels.find((x) => x.channel === st.channel);
                const over = f && f.posted > f.approved;
                return (
                  <tr key={st.channel} className={st.enabled ? '' : 'is-muted'}>
                    <td>
                      <span className="row" style={{ gap: 8 }}>
                        <ChannelMark channel={st.channel} />
                        <strong>{CHANNEL_LABEL[st.channel]}</strong>
                      </span>
                    </td>
                    <td style={{ minWidth: 180, maxWidth: 300 }}>
                      {st.enabled ? <ChannelStatusBadge status={st.status} /> : <span className="muted">Not used</span>}
                      {st.reason && <div className={`text-xs ads-reason ${st.status === 'rejected' || st.status === 'error' ? 'is-bad' : ''}`}>{st.reason}</div>}
                      {st.action && <div className="muted text-xs">{st.action}</div>}
                    </td>
                    <td className="num">{f ? money(f.approved) : '—'}</td>
                    <td className={`num ${over ? 'text-danger' : ''}`}>
                      {f ? money(f.posted) : '—'}
                      {over && <div className="text-xs">over by {money(f.posted - f.approved)}</div>}
                    </td>
                    <td className="num">{f ? money(f.estimatedUnposted) : '—'}</td>
                    <td className="num">{f ? money(f.remaining) : '—'}</td>
                    <td className="text-xs">
                      {st.provider ? (
                        <dl className="ids">
                          {(['campaignId', 'adSetId', 'creativeId', 'adId'] as const).map((k) =>
                            st.provider![k] ? (
                              <div key={k}>
                                <dt>{k.replace('Id', '').replace('adSet', 'ad set')}</dt>
                                <dd className="mono">{st.provider![k]}</dd>
                              </div>
                            ) : null,
                          )}
                          {st.provider.effectiveStatus && (
                            <div>
                              <dt>Meta status</dt>
                              <dd className="mono">{st.provider.effectiveStatus}</dd>
                            </div>
                          )}
                        </dl>
                      ) : (
                        <span className="muted">{st.channel === 'starticks' ? 'First-party' : '—'}</span>
                      )}
                    </td>
                    <td className="text-xs nowrap">
                      {st.lastSyncAt ? <span title={dateTime(st.lastSyncAt)}>{ago(st.lastSyncAt)}</span> : '—'}
                      {st.channel !== 'starticks' && st.enabled && <div className="muted">~{st.reportingLagHours}h lag</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid-2">
        <section className="card panel">
          <div className="toolbar">
            <Tabs
              label="Campaign records"
              value={tab}
              onChange={setTab}
              items={[
                { value: 'ledger', label: 'Ledger', count: ledger.length },
                { value: 'activity', label: 'Activity', count: activity.length },
                { value: 'jobs', label: 'Jobs', count: jobs.length },
                { value: 'snapshots', label: 'Snapshots', count: snapshots.length },
                { value: 'package', label: 'Package snapshot' },
              ]}
            />
          </div>
          {tab === 'ledger' && <LedgerTable ledger={ledger} />}
          {tab === 'activity' && (
            <ol className="timeline ads-activity">
              {activity.length === 0 && <li className="muted text-sm">No activity yet.</li>}
              {[...activity]
                .sort((a, b) => b.at.localeCompare(a.at))
                .map((a) => (
                  <li key={a.id} className={`timeline__item ${a.kind === 'provider_error' ? 'timeline__item--rejected' : a.kind === 'override' || a.kind === 'finance' ? 'timeline__item--pending' : ''}`}>
                    <span className="timeline__dot" aria-hidden="true" />
                    <div>
                      <div className="timeline__title">{a.summary}</div>
                      <div className="muted text-xs">
                        {dateTime(a.at)} · {a.actor} · {statusLabel(a.kind)}
                      </div>
                    </div>
                  </li>
                ))}
            </ol>
          )}
          {tab === 'jobs' && (
            <div className="table-scroll">
              <table className="table table--flush">
                <thead>
                  <tr>
                    <th>Job</th>
                    <th>Status</th>
                    <th className="num">Attempts</th>
                    <th>Next run</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.length === 0 && (
                    <tr>
                      <td colSpan={4} className="muted">
                        No jobs.
                      </td>
                    </tr>
                  )}
                  {jobs.map((j) => (
                    <tr key={j.id}>
                      <td>
                        <strong>{statusLabel(j.type)}</strong> {j.channel && <span className="muted text-xs">{CHANNEL_LABEL[j.channel]}</span>}
                        {j.lastError && <div className="text-danger text-xs">{j.lastError.message}</div>}
                      </td>
                      <td>
                        <JobBadge status={j.status} />
                      </td>
                      <td className="num">{j.attempts}</td>
                      <td className="text-xs nowrap">{j.status === 'done' ? '—' : dateTime(j.runAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted text-xs" style={{ padding: '12px 20px' }}>
                <Link to={`/ads/jobs?campaign=${c.id}`}>Open in the job queue</Link> to retry.
              </p>
            </div>
          )}
          {tab === 'snapshots' && (
            <div className="table-scroll">
              <table className="table table--flush">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Channel</th>
                    <th className="num">Version</th>
                    <th className="num">Spend</th>
                    <th className="num">Impr.</th>
                    <th className="num">Clicks</th>
                    <th>Fetched</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshots.length === 0 && (
                    <tr>
                      <td colSpan={7} className="muted">
                        No provider snapshots yet.
                      </td>
                    </tr>
                  )}
                  {[...snapshots]
                    .sort((a, b) => b.date.localeCompare(a.date) || a.channel.localeCompare(b.channel) || b.version - a.version)
                    .map((s) => (
                      <tr key={`${s.channel}-${s.date}-${s.version}`}>
                        <td className="nowrap">{s.date}</td>
                        <td>{CHANNEL_LABEL[s.channel]}</td>
                        <td className="num">
                          v{s.version}
                          {s.correction && <div className="text-xs ads-warn">restated {s.correction.deltaCents >= 0 ? '+' : '−'}{money(Math.abs(s.correction.deltaCents))}</div>}
                        </td>
                        <td className="num">{money(s.metrics.spendCents)}</td>
                        <td className="num">{s.metrics.impressions.toLocaleString()}</td>
                        <td className="num">{s.metrics.clicks.toLocaleString()}</td>
                        <td className="text-xs nowrap">{dateTime(s.fetchedAt)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
          {tab === 'package' && (
            <div className="card--pad stack" style={{ '--gap': '12px' } as React.CSSProperties}>
              {c.funding.model === 'prepaid' ? (
                <>
                  <p className="text-sm">
                    Bought <strong>{c.funding.package.name}</strong> version {c.funding.package.version} for {money(c.funding.package.priceCents)} on {dateTime(c.funding.package.purchasedAt)}. This snapshot never changes, even when the package is edited.
                  </p>
                  <dl className="facts">
                    <div className="facts__item">
                      <dt>Starticks media</dt>
                      <dd>{money(c.funding.package.allocation.starticks)}</dd>
                    </div>
                    <div className="facts__item">
                      <dt>Meta media</dt>
                      <dd>{money(c.funding.package.allocation.meta)}</dd>
                    </div>
                    <div className="facts__item">
                      <dt>Fee</dt>
                      <dd>{money(c.funding.package.allocation.fee)}</dd>
                    </div>
                    <div className="facts__item">
                      <dt>Unused media</dt>
                      <dd>{c.funding.package.unusedMedia === 'refund' ? 'Refunded' : 'Kept as credit'}</dd>
                    </div>
                    <div className="facts__item">
                      <dt>Terms version</dt>
                      <dd className="mono">{c.funding.package.termsVersion}</dd>
                    </div>
                    <div className="facts__item">
                      <dt>Payments</dt>
                      <dd>
                        {c.funding.payments.map((p) => (
                          <div key={p.id} className="text-xs">
                            {statusLabel(p.kind)} {money(p.totalCents)} · {p.status}
                            {p.refundedCents > 0 && ` · ${money(p.refundedCents)} refunded`}
                          </div>
                        ))}
                      </dd>
                    </div>
                  </dl>
                  <details className="terms">
                    <summary>Terms text</summary>
                    <p className="prewrap text-sm">{c.funding.package.termsText}</p>
                  </details>
                </>
              ) : (
                <p className="text-sm">
                  Postpaid from the ticket payout balance, capped at {money(c.funding.capCents)}.{c.funding.authorizedAt && ` Authorized ${dateTime(c.funding.authorizedAt)} by ${c.funding.authorizedBy}.`}
                </p>
              )}
            </div>
          )}
        </section>

        <section className="card card--pad panel" aria-labelledby="facts-title">
          <div className="panel__head">
            <h3 id="facts-title">Details</h3>
          </div>
          <dl className="facts facts--one">
            <div className="facts__item">
              <dt>Organizer</dt>
              <dd>
                {org?.name ?? '—'}
                {org && <div className="muted text-xs">{org.email}</div>}
              </dd>
            </div>
            <div className="facts__item">
              <dt>Objective</dt>
              <dd>{statusLabel(c.objective)}</dd>
            </div>
            <div className="facts__item">
              <dt>Schedule</dt>
              <dd>
                {dateTime(c.schedule.start)} – {dateTime(c.schedule.end)}
              </dd>
            </div>
            <div className="facts__item">
              <dt>Location</dt>
              <dd>{c.targeting.radius ? `${c.targeting.radius.km} km around ${c.targeting.radius.label}` : c.targeting.cities.join(', ') || 'Event city'}</dd>
            </div>
            <div className="facts__item">
              <dt>Categories</dt>
              <dd>{c.targeting.categories.join(', ') || '—'}</dd>
            </div>
            <div className="facts__item">
              <dt>Live creative</dt>
              <dd>{live ? `v${live.version} · ${live.headline}` : 'None approved'}</dd>
            </div>
            <div className="facts__item">
              <dt>Creative versions</dt>
              <dd>
                {c.creatives.map((v) => (
                  <span key={v.id} className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                    v{v.version} <Badge tone={v.review === 'approved' ? 'success' : v.review === 'rejected' ? 'danger' : 'warning'}>{statusLabel(v.review)}</Badge>
                  </span>
                ))}
                {c.creatives.some((v) => v.review === 'pending') && (
                  <Link to={`/ads/moderation?id=${c.id}`} className="text-xs">
                    Review pending version
                  </Link>
                )}
              </dd>
            </div>
            {c.metaObjects?.campaignId && (
              <div className="facts__item">
                <dt>Meta campaign</dt>
                <dd className="mono">{c.metaObjects.campaignId}</dd>
              </div>
            )}
            <div className="facts__item">
              <dt>Created</dt>
              <dd>{dateTime(c.createdAt)}</dd>
            </div>
            {c.settledAt && (
              <div className="facts__item">
                <dt>Settled</dt>
                <dd>{dateTime(c.settledAt)}</dd>
              </div>
            )}
          </dl>
        </section>
      </div>

      {override && (
        <ReasonModal
          open
          title={override === 'pause' ? 'Pause this campaign?' : override === 'resume' ? 'Resume this campaign?' : 'End this campaign?'}
          danger={override === 'end'}
          minReason={5}
          confirmLabel={override === 'pause' ? 'Pause campaign' : override === 'resume' ? 'Resume campaign' : 'End campaign'}
          placeholder={override === 'end' ? 'e.g. Event details are misleading; organizer was contacted' : undefined}
          onClose={() => setOverride(null)}
          onConfirm={async (reason) => {
            await api.admin.ads.override(c.id, override, reason);
            toast(override === 'pause' ? 'Campaign paused' : override === 'resume' ? 'Campaign resumed' : 'Campaign ended');
            setOverride(null);
            reload();
          }}
        >
          {override === 'pause' && <p>Starticks delivery stops now. Facebook and Instagram are paused once Meta confirms. The organizer sees that Starticks paused it, with your reason.</p>}
          {override === 'resume' && <p>Delivery resumes on channels that are approved, funded and inside the schedule. Kill switches still apply.</p>}
          {override === 'end' && (
            <>
              <p>
                Delivery stops on every channel and <strong>can’t be restarted</strong>. Unused media is settled under the package terms after the settlement wait.
              </p>
              <Alert tone="warning">
                <span>The organizer sees “Ended by Starticks” with your reason.</span>
              </Alert>
            </>
          )}
        </ReasonModal>
      )}
      {adjusting && (
        <AdjustModal
          c={c}
          funds={funds}
          onClose={() => setAdjusting(false)}
          onDone={() => {
            setAdjusting(false);
            toast('Spend adjusted');
            reload();
          }}
        />
      )}
      {refunding && (
        <RefundModal
          refundable={refundable}
          onClose={() => setRefunding(false)}
          onConfirm={async (amount, reason) => {
            await api.admin.ads.refund(c.id, amount, reason);
            setRefunding(false);
            toast(`${money(amount)} refunded`);
            reload();
          }}
        />
      )}
    </div>
  );
}

export function JobBadge({ status }: { status: string }) {
  const tone = status === 'done' ? 'success' : status === 'failed' ? 'danger' : status === 'running' ? 'brand' : 'warning';
  return (
    <Badge tone={tone} dot>
      {statusLabel(status)}
    </Badge>
  );
}

function LedgerTable({ ledger }: { ledger: LedgerEntry[] }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const rows = [...ledger].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!rows.length) return <p className="muted text-sm card--pad">No ledger entries yet.</p>;
  return (
    <div className="table-scroll">
      <table className="table table--flush">
        <thead>
          <tr>
            <th>When</th>
            <th>Entry</th>
            <th>Channel</th>
            <th className="num">Amount</th>
            <th>Source</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id}>
              <td className="text-xs nowrap">{dateTime(e.createdAt)}</td>
              <td>
                <strong className="text-sm">{LEDGER_LABEL[e.type] ?? e.type}</strong>
                {e.note && <div className="text-xs muted cell-clip">{e.note}</div>}
                {expanded === e.id ? (
                  <div className="text-xs mono ledger__more">
                    <div>key {e.idempotencyKey}</div>
                    {e.reference && <div>ref {e.reference}</div>}
                    <div>by {e.createdBy}</div>
                  </div>
                ) : null}
                <button className="linkbtn text-xs ledger__toggle" onClick={() => setExpanded(expanded === e.id ? null : e.id)} aria-expanded={expanded === e.id}>
                  {expanded === e.id ? 'Hide details' : 'Details'}
                </button>
              </td>
              <td className="text-sm">{e.channel ? CHANNEL_LABEL[e.channel] : '—'}</td>
              <td className={`num ${e.amountCents < 0 ? 'text-danger' : ''}`}>
                {e.amountCents < 0 ? '−' : ''}
                {money(Math.abs(e.amountCents))}
              </td>
              <td className="text-xs">{statusLabel(e.source)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AdjustModal({ c, funds, onClose, onDone }: { c: AdCampaign; funds: CampaignFunds; onClose: () => void; onDone: () => void }) {
  const chans = funds.channels;
  const [channel, setChannel] = useState<AdChannel>(chans[0]?.channel ?? 'starticks');
  const [direction, setDirection] = useState<'credit_organizer' | 'debit_spend'>('credit_organizer');
  const [amount, setAmount] = useState('');
  const f = chans.find((x) => x.channel === channel);
  const cents = parseCents(amount);
  const max = !f ? 0 : direction === 'debit_spend' ? Math.max(0, f.approved - f.posted) : Math.max(0, f.posted);
  const amountError = !amount ? null : !(cents > 0) ? 'Enter an amount, e.g. 5.00' : cents > max ? (direction === 'debit_spend' ? `At most ${money(max)}: spend can’t go above the approved ${money(f!.approved)}.` : `At most ${money(max)}, the spend posted so far.`) : null;
  const after = f && cents > 0 ? f.posted + (direction === 'debit_spend' ? cents : -cents) : null;
  return (
    <ReasonModal
      open
      title="Adjust spend"
      confirmLabel={cents > 0 ? `${direction === 'credit_organizer' ? 'Credit' : 'Debit'} ${money(cents)}` : 'Adjust spend'}
      blocker={!amount ? 'Enter an amount' : amountError}
      placeholder="e.g. Meta restated Nov 26 spend; credit the difference"
      onClose={onClose}
      onConfirm={async (reason) => {
        await api.admin.ads.adjust(c.id, { channel, direction, amountCents: cents, reason });
        onDone();
      }}
      fields={
        <>
          <div className="field">
            <span className="field__label" id="adj-dir">
              Direction
            </span>
            <div className="seg" role="radiogroup" aria-labelledby="adj-dir">
              {(
                [
                  ['credit_organizer', 'Credit the organizer', 'Lowers posted spend'],
                  ['debit_spend', 'Debit spend', 'Raises posted spend'],
                ] as const
              ).map(([v, label, hint]) => (
                <label key={v} className={`seg__opt ${direction === v ? 'is-on' : ''}`}>
                  <input type="radio" name="adj-dir" value={v} checked={direction === v} onChange={() => setDirection(v)} />
                  <strong>{label}</strong>
                  <span className="muted text-xs">{hint}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="fees__row">
            <Field label="Channel">
              {(p) => (
                <Select {...p} value={channel} onChange={(e) => setChannel(e.target.value as AdChannel)}>
                  {chans.map((x) => (
                    <option key={x.channel} value={x.channel}>
                      {CHANNEL_LABEL[x.channel]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Amount" error={amountError ?? undefined} hint={`Up to ${money(max)}`}>
              {(p) => (
                <Affix prefix="$">
                  <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-autofocus placeholder={dollars(Math.min(max, 500))} />
                </Affix>
              )}
            </Field>
          </div>
          {f && (
            <div className="payout-sum">
              <div>
                <span className="receipt__title">Approved</span>
                <strong>{money(f.approved)}</strong>
              </div>
              <div>
                <span className="receipt__title">Posted now</span>
                <strong>{money(f.posted)}</strong>
              </div>
              <div>
                <span className="receipt__title">After</span>
                <strong className={after !== null && after > f.approved ? 'text-danger' : ''}>{after === null ? '—' : money(after)}</strong>
              </div>
            </div>
          )}
        </>
      }
    >
      <p>Writes an adjustment entry to the ledger. The organizer is never charged above the approved budget.</p>
    </ReasonModal>
  );
}

function RefundModal({ refundable, onClose, onConfirm }: { refundable: number; onClose: () => void; onConfirm: (amount: number, reason: string) => Promise<void> }) {
  const [amount, setAmount] = useState('');
  const cents = parseCents(amount);
  const amountError = !amount ? null : !(cents > 0) ? 'Enter an amount, e.g. 10.00' : cents > refundable ? `At most ${money(refundable)} can be refunded.` : null;
  return (
    <ReasonModal
      open
      title="Refund the organizer"
      danger
      confirmLabel={cents > 0 ? `Refund ${money(cents)}` : 'Refund'}
      blocker={!amount ? 'Enter an amount' : amountError}
      placeholder="e.g. Delivery was blocked by our outage on Nov 27"
      onClose={onClose}
      onConfirm={(reason) => onConfirm(cents, reason)}
      fields={
        <Field label="Amount" error={amountError ?? undefined} hint={`${money(refundable)} refundable across paid payments`}>
          {(p) => (
            <div className="row" style={{ gap: 8 }}>
              <Affix prefix="$">
                <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-autofocus />
              </Affix>
              <Button variant="ghost" size="sm" onClick={() => setAmount(dollars(refundable))}>
                Full amount
              </Button>
            </div>
          )}
        </Field>
      }
    >
      <p>Issues a Stripe refund to the original card, newest payment first, and records it in the ledger. This can’t be undone.</p>
    </ReasonModal>
  );
}

