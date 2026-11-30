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
import { t } from '../../i18n';

const needsAttention = (c: AdCampaign) => awaitingReview(c) || c.channels.some((x) => x.enabled && (x.status === 'rejected' || x.status === 'error'));
const spentOf = (f: CampaignFunds) => f.channels.reduce((n, x) => n + x.posted, 0);
const approvedOf = (f: CampaignFunds) => f.channels.reduce((n, x) => n + x.approved, 0);
const fundingLabel = (c: AdCampaign) => (c.funding.model === 'prepaid' ? `${c.funding.package.name} v${c.funding.package.version}` : t('adsCampaigns.postpaidCap', { cap: money(c.funding.capCents) }));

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
      <AdsHead title={t('common.campaigns')} sub={t('adsCampaigns.everyStarticksAdsCampaign')} />
      {error && <LoadError what="campaigns" error={error} reload={reload} />}
      <section className="card">
        <div className="toolbar">
          <div className="row toolbar__right filters">
            <label className="filters__item">
              <span className="sr-only">{t('common.status')}</span>
              <Select className="input--sm" value={status} onChange={(e) => setParam('status', e.target.value)}>
                <option value="all">{t('adsCampaigns.allStatuses')}{data?.length ?? 0})</option>
                {CAMPAIGN_STATUSES.filter((s) => counts.get(s) || s === status).map((s) => (
                  <option key={s} value={s}>
                    {statusLabel(s)} ({counts.get(s) ?? 0})
                  </option>
                ))}
              </Select>
            </label>
            <label className="filters__item">
              <span className="sr-only">{t('adsCampaigns.channel')}</span>
              <Select className="input--sm" value={channel} onChange={(e) => setParam('channel', e.target.value)}>
                <option value="all">{t('adsCampaigns.allChannels')}</option>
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
              <span className="text-sm">{t('adsCampaigns.needsAttention')}</span>
            </label>
          </div>
          <SearchBox
            label={t('adsCampaigns.searchCampaigns')}
            placeholder={t('adsCampaigns.searchCampaignEventOrganizer')}
            value={q}
            onChange={(v) => {
              setQ(v);
              setParam('q', v);
            }}
          />
        </div>
        {!data && !error && <TableSkeleton />}
        {data && rows.length === 0 && <EmptyState icon="list" title={t('adsCampaigns.noCampaignsMatch')} body={t('adsCampaigns.tryDifferentFilterSearch')} />}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>{t('common.campaign')}</th>
                  <th>{t('common.organizer')}</th>
                  <th>{t('common.status')}</th>
                  <th>{t('common.channels')}</th>
                  <th>{t('adsCampaigns.funding')}</th>
                  <th>{t('adsCampaigns.spend')}</th>
                  <th className="num">{t('adsCampaigns.remaining')}</th>
                  <th>{t('adsCampaigns.schedule')}</th>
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
                          {awaitingReview(c) && <span className="text-xs ads-warn">{t('adsCampaigns.creativeReview')}</span>}
                        </span>
                      </td>
                      <td>
                        <ChannelChips c={c} />
                      </td>
                      <td className="text-sm nowrap">
                        {fundingLabel(c)}
                        <div className="muted text-xs">{c.funds.paid ? t('adsCampaigns.paidPaid', { paid: money(c.funds.paid) }) : t('adsCampaigns.notPaid')}</div>
                      </td>
                      <td style={{ minWidth: 140 }}>
                        <div className="text-xs nowrap">
                          <strong>{money(spent)}</strong> <span className="muted">{t('adsCampaigns.approved', { approved: money(approved) })}</span>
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
  get cash_received() { return t('adsCampaigns.cashReceived'); },
  get service_fee() { return t('common.serviceFee'); },
  get media_reserve() { return t('adsCampaigns.mediaReserve'); },
  get media_spend() { return t('adsCampaigns.mediaSpend'); },
  get adjustment() { return t('adsCampaigns.adjustment'); },
  get release() { return t('adsCampaigns.release'); },
  get refund() { return t('common.refund'); },
  get credit() { return t('common.credit'); },
  get overage_review() { return t('adsCampaigns.overageReview'); },
  get payout_deduction() { return t('adsCampaigns.payoutDeduction'); },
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
        <AdsHead title={t('common.campaign')} />
        <LoadError what={t('adsCampaigns.campaign')} error={error} reload={reload} />
      </div>
    );
  if (!data)
    return (
      <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
        <AdsHead title={t('common.campaign')} />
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
            <CampaignStatusBadge status={c.status} /> {org?.name ?? t('common.organizer')} · {c.eventTitle} · <code className="code">{c.id}</code>
          </>
        }
        actions={
          <>
            <Link to="/ads/campaigns" className="btn btn--ghost btn--sm">
              <Icon name="arrowLeft" size={16} /> {' '}{t('common.campaigns')}
            </Link>
            {!ended && canPause && (
              <PermButton perm="ops" variant="secondary" size="sm" onClick={() => setOverride('pause')}>
                {t('adsCampaigns.pause')}
              </PermButton>
            )}
            {!ended && canResume && (
              <PermButton perm="ops" variant="secondary" size="sm" onClick={() => setOverride('resume')}>
                {t('adsCampaigns.resume')}
              </PermButton>
            )}
            {!ended && (
              <PermButton perm="ops" variant="danger" size="sm" onClick={() => setOverride('end')}>
                {t('adsCampaigns.endCampaign')}
              </PermButton>
            )}
          </>
        }
      />

      {pausedChannels.length > 0 && (
        <Alert tone="warning">
          <Icon name="help" size={18} />
          <span>
            {pausedChannels.map((x) => CHANNEL_LABEL[x.channel]).join(' and ')} {pausedChannels.length === 1 ? 'is' : 'are'} {' '}{t('adsCampaigns.pausedWhileCampaignActive')}{pausedChannels.some((x) => x.reason?.startsWith('Paused by Starticks')) ? t('adsCampaigns.starticks') : ''}{t('adsCampaigns.adminsOnlyResumeWhole')}
          </span>
        </Alert>
      )}
      {c.endReason && (
        <Alert tone="info">
          <span>{c.endReason}</span>
        </Alert>
      )}

      <div className="kpis kpis--6">
        <Kpi icon="dollar" tone="yellow" label={t('common.paid')} value={money(funds.paid)} hint={fundingLabel(c)} />
        <Kpi icon="spark" tone="teal" label={t('adsCampaigns.fee')} value={money(funds.fees)} hint={t('adsCampaigns.earnedStarticks')} />
        <Kpi icon="chart" label={t('adsCampaigns.spent')} value={money(spentOf(funds))} hint={t('adsCampaigns.approvedofApproved', { approvedOf: money(approvedOf(funds)) })} />
        <Kpi icon="clock" label={t('adsCampaigns.unspentMedia')} value={money(funds.available)} hint={funds.pendingSettlement ? t('adsCampaigns.pendingsettlementReleasedNotRefunded', { pendingSettlement: money(funds.pendingSettlement) }) : t('adsCampaigns.notReleased')} />
        <Kpi icon="arrowLeft" label={t('common.refunded')} value={money(funds.refunded)} hint={t('adsCampaigns.refundableStillRefundable', { refundable: money(refundable) })} />
        <Kpi icon="star" label={t('adsCampaigns.credits')} value={money(funds.credits)} hint={t('adsCampaigns.keptAdsCredit')} />
      </div>

      {perms.has('finance') && (
        <section className="card card--pad financebar" aria-label={t('adsCampaigns.financeActions')}>
          <div>
            <strong>{t('adsCampaigns.financeActions')}</strong>
            <p className="muted text-xs">{t('adsCampaigns.correctPostedSpendRefund')}</p>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <Button variant="secondary" size="sm" icon="edit" onClick={() => setAdjusting(true)} disabled={!funds.channels.length}>
              {t('adsCampaigns.adjustSpend')}
            </Button>
            <Button variant="secondary" size="sm" icon="arrowLeft" onClick={() => setRefunding(true)} disabled={refundable <= 0}>
              {t('common.refund')}
            </Button>
          </div>
        </section>
      )}

      <section className="card panel" aria-labelledby="ch-title">
        <div className="panel__head panel__head--pad">
          <h3 id="ch-title">{t('common.channels')}</h3>
          <span className="muted text-xs">{c.metaBudgetMode === 'shared' ? t('adsCampaigns.metaBudgetSharedAcross') : t('adsCampaigns.metaBudgetSplitMetasplitfacebookbps', { metaSplitFacebookBps: c.metaSplitFacebookBps / 100 })}</span>
        </div>
        <div className="table-scroll">
          <table className="table table--flush">
            <thead>
              <tr>
                <th>{t('adsCampaigns.channel')}</th>
                <th>{t('common.status')}</th>
                <th className="num">{t('adsCampaigns.approved2')}</th>
                <th className="num">{t('adsCampaigns.posted')}</th>
                <th className="num">{t('adsCampaigns.estUnposted')}</th>
                <th className="num">{t('adsCampaigns.remaining')}</th>
                <th>{t('adsCampaigns.providerIds')}</th>
                <th>{t('adsCampaigns.lastSync')}</th>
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
                      {st.enabled ? <ChannelStatusBadge status={st.status} /> : <span className="muted">{t('adsCampaigns.notUsed')}</span>}
                      {st.reason && <div className={`text-xs ads-reason ${st.status === 'rejected' || st.status === 'error' ? 'is-bad' : ''}`}>{st.reason}</div>}
                      {st.action && <div className="muted text-xs">{st.action}</div>}
                    </td>
                    <td className="num">{f ? money(f.approved) : '—'}</td>
                    <td className={`num ${over ? 'text-danger' : ''}`}>
                      {f ? money(f.posted) : '—'}
                      {over && <div className="text-xs">{t('adsCampaigns.overPosted', { posted: money(f.posted - f.approved) })}</div>}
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
                              <dt>{t('adsCampaigns.metaStatus')}</dt>
                              <dd className="mono">{st.provider.effectiveStatus}</dd>
                            </div>
                          )}
                        </dl>
                      ) : (
                        <span className="muted">{st.channel === 'starticks' ? t('adsCampaigns.firstParty') : '—'}</span>
                      )}
                    </td>
                    <td className="text-xs nowrap">
                      {st.lastSyncAt ? <span title={dateTime(st.lastSyncAt)}>{ago(st.lastSyncAt)}</span> : '—'}
                      {st.channel !== 'starticks' && st.enabled && <div className="muted">{t('adsCampaigns.reportinglaghoursHLag', { reportingLagHours: st.reportingLagHours })}</div>}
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
              label={t('adsCampaigns.campaignRecords')}
              value={tab}
              onChange={setTab}
              items={[
                { value: 'ledger', label: t('adsCampaigns.ledger'), count: ledger.length },
                { value: 'activity', label: t('adsCampaigns.activity'), count: activity.length },
                { value: 'jobs', label: t('common.jobs'), count: jobs.length },
                { value: 'snapshots', label: t('adsCampaigns.snapshots'), count: snapshots.length },
                { value: 'package', label: t('adsCampaigns.packageSnapshot') },
              ]}
            />
          </div>
          {tab === 'ledger' && <LedgerTable ledger={ledger} />}
          {tab === 'activity' && (
            <ol className="timeline ads-activity">
              {activity.length === 0 && <li className="muted text-sm">{t('adsCampaigns.noActivity')}</li>}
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
                    <th>{t('adsCampaigns.job')}</th>
                    <th>{t('common.status')}</th>
                    <th className="num">{t('adsCampaigns.attempts')}</th>
                    <th>{t('adsCampaigns.nextRun')}</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.length === 0 && (
                    <tr>
                      <td colSpan={4} className="muted">
                        {t('adsCampaigns.noJobs')}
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
                <Link to={`/ads/jobs?campaign=${c.id}`}>{t('adsCampaigns.openJobQueue')}</Link> {' '}{t('adsCampaigns.retry')}
              </p>
            </div>
          )}
          {tab === 'snapshots' && (
            <div className="table-scroll">
              <table className="table table--flush">
                <thead>
                  <tr>
                    <th>{t('common.date')}</th>
                    <th>{t('adsCampaigns.channel')}</th>
                    <th className="num">{t('adsCampaigns.version')}</th>
                    <th className="num">{t('adsCampaigns.spend')}</th>
                    <th className="num">{t('adsCampaigns.impr')}</th>
                    <th className="num">{t('adsCampaigns.clicks')}</th>
                    <th>{t('adsCampaigns.fetched')}</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshots.length === 0 && (
                    <tr>
                      <td colSpan={7} className="muted">
                        {t('adsCampaigns.noProviderSnapshots')}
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
                          {s.correction && <div className="text-xs ads-warn">{t('adsCampaigns.restated')}{' '}{s.correction.deltaCents >= 0 ? '+' : '−'}{money(Math.abs(s.correction.deltaCents))}</div>}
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
                    {t('adsCampaigns.bought')}{' '}<strong>{c.funding.package.name}</strong> {' '}{t('adsCampaigns.versionVersionPricecentsDatetime', { version: c.funding.package.version, priceCents: money(c.funding.package.priceCents), dateTime: dateTime(c.funding.package.purchasedAt) })}
                  </p>
                  <dl className="facts">
                    <div className="facts__item">
                      <dt>{t('adsCampaigns.starticksMedia')}</dt>
                      <dd>{money(c.funding.package.allocation.starticks)}</dd>
                    </div>
                    <div className="facts__item">
                      <dt>{t('adsCampaigns.metaMedia')}</dt>
                      <dd>{money(c.funding.package.allocation.meta)}</dd>
                    </div>
                    <div className="facts__item">
                      <dt>{t('adsCampaigns.fee')}</dt>
                      <dd>{money(c.funding.package.allocation.fee)}</dd>
                    </div>
                    <div className="facts__item">
                      <dt>{t('common.unusedMedia')}</dt>
                      <dd>{c.funding.package.unusedMedia === 'refund' ? t('common.refunded') : t('adsCampaigns.keptCredit')}</dd>
                    </div>
                    <div className="facts__item">
                      <dt>{t('adsCampaigns.termsVersion')}</dt>
                      <dd className="mono">{c.funding.package.termsVersion}</dd>
                    </div>
                    <div className="facts__item">
                      <dt>{t('adsCampaigns.payments')}</dt>
                      <dd>
                        {c.funding.payments.map((p) => (
                          <div key={p.id} className="text-xs">
                            {statusLabel(p.kind)} {money(p.totalCents)} · {p.status}
                            {p.refundedCents > 0 && t('adsCampaigns.refundedcentsRefunded', { refundedCents: money(p.refundedCents) })}
                          </div>
                        ))}
                      </dd>
                    </div>
                  </dl>
                  <details className="terms">
                    <summary>{t('adsCampaigns.termsText')}</summary>
                    <p className="prewrap text-sm">{c.funding.package.termsText}</p>
                  </details>
                </>
              ) : (
                <p className="text-sm">
                  {t('adsCampaigns.postpaidTicketPayoutBalance', { capCents: money(c.funding.capCents) })}{c.funding.authorizedAt && t('adsCampaigns.authorizedDatetimeAuthorizedby', { dateTime: dateTime(c.funding.authorizedAt), authorizedBy: c.funding.authorizedBy })}
                </p>
              )}
            </div>
          )}
        </section>

        <section className="card card--pad panel" aria-labelledby="facts-title">
          <div className="panel__head">
            <h3 id="facts-title">{t('common.details')}</h3>
          </div>
          <dl className="facts facts--one">
            <div className="facts__item">
              <dt>{t('common.organizer')}</dt>
              <dd>
                {org?.name ?? '—'}
                {org && <div className="muted text-xs">{org.email}</div>}
              </dd>
            </div>
            <div className="facts__item">
              <dt>{t('adsCampaigns.objective')}</dt>
              <dd>{statusLabel(c.objective)}</dd>
            </div>
            <div className="facts__item">
              <dt>{t('adsCampaigns.schedule')}</dt>
              <dd>
                {dateTime(c.schedule.start)} – {dateTime(c.schedule.end)}
              </dd>
            </div>
            <div className="facts__item">
              <dt>{t('adsCampaigns.location')}</dt>
              <dd>{c.targeting.radius ? t('adsCampaigns.kmKmAroundLabel', { km: c.targeting.radius.km, label: c.targeting.radius.label }) : c.targeting.cities.join(', ') || t('adsCampaigns.eventCity')}</dd>
            </div>
            <div className="facts__item">
              <dt>{t('adsCampaigns.categories')}</dt>
              <dd>{c.targeting.categories.join(', ') || '—'}</dd>
            </div>
            <div className="facts__item">
              <dt>{t('adsCampaigns.liveCreative')}</dt>
              <dd>{live ? `v${live.version} · ${live.headline}` : t('adsCampaigns.noneApproved')}</dd>
            </div>
            <div className="facts__item">
              <dt>{t('adsCampaigns.creativeVersions')}</dt>
              <dd>
                {c.creatives.map((v) => (
                  <span key={v.id} className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                    v{v.version} <Badge tone={v.review === 'approved' ? 'success' : v.review === 'rejected' ? 'danger' : 'warning'}>{statusLabel(v.review)}</Badge>
                  </span>
                ))}
                {c.creatives.some((v) => v.review === 'pending') && (
                  <Link to={`/ads/moderation?id=${c.id}`} className="text-xs">
                    {t('adsCampaigns.reviewPendingVersion')}
                  </Link>
                )}
              </dd>
            </div>
            {c.metaObjects?.campaignId && (
              <div className="facts__item">
                <dt>{t('adsCampaigns.metaCampaign')}</dt>
                <dd className="mono">{c.metaObjects.campaignId}</dd>
              </div>
            )}
            <div className="facts__item">
              <dt>{t('adsCampaigns.created')}</dt>
              <dd>{dateTime(c.createdAt)}</dd>
            </div>
            {c.settledAt && (
              <div className="facts__item">
                <dt>{t('adsCampaigns.settled')}</dt>
                <dd>{dateTime(c.settledAt)}</dd>
              </div>
            )}
          </dl>
        </section>
      </div>

      {override && (
        <ReasonModal
          open
          title={override === 'pause' ? t('adsCampaigns.pauseCampaign') : override === 'resume' ? t('adsCampaigns.resumeCampaign') : t('adsCampaigns.endCampaign2')}
          danger={override === 'end'}
          minReason={5}
          confirmLabel={override === 'pause' ? t('adsCampaigns.pauseCampaign2') : override === 'resume' ? t('adsCampaigns.resumeCampaign2') : t('adsCampaigns.endCampaign')}
          placeholder={override === 'end' ? 'e.g. Event details are misleading; organizer was contacted' : undefined}
          onClose={() => setOverride(null)}
          onConfirm={async (reason) => {
            await api.admin.ads.override(c.id, override, reason);
            toast(override === 'pause' ? t('adsCampaigns.campaignPaused') : override === 'resume' ? t('adsCampaigns.campaignResumed') : t('adsCampaigns.campaignEnded'));
            setOverride(null);
            reload();
          }}
        >
          {override === 'pause' && <p>{t('adsCampaigns.starticksDeliveryStopsNow')}</p>}
          {override === 'resume' && <p>{t('adsCampaigns.deliveryResumesChannelsApproved')}</p>}
          {override === 'end' && (
            <>
              <p>
                {t('adsCampaigns.deliveryStopsEveryChannel')}{' '}<strong>{t('adsCampaigns.cantRestarted')}</strong>{t('adsCampaigns.unusedMediaSettledUnder')}
              </p>
              <Alert tone="warning">
                <span>{t('adsCampaigns.organizerSeesEndedStarticks')}</span>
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
            toast(t('adsCampaigns.spendAdjusted'));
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
  if (!rows.length) return <p className="muted text-sm card--pad">{t('adsCampaigns.noLedgerEntries')}</p>;
  return (
    <div className="table-scroll">
      <table className="table table--flush">
        <thead>
          <tr>
            <th>{t('adsCampaigns.when')}</th>
            <th>{t('adsCampaigns.entry')}</th>
            <th>{t('adsCampaigns.channel')}</th>
            <th className="num">{t('adsCampaigns.amount')}</th>
            <th>{t('adsCampaigns.source')}</th>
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
                    <div>{t('adsCampaigns.keyIdempotencykey', { idempotencyKey: e.idempotencyKey })}</div>
                    {e.reference && <div>{t('adsCampaigns.refReference', { reference: e.reference })}</div>}
                    <div>{t('adsCampaigns.createdby', { createdBy: e.createdBy })}</div>
                  </div>
                ) : null}
                <button className="linkbtn text-xs ledger__toggle" onClick={() => setExpanded(expanded === e.id ? null : e.id)} aria-expanded={expanded === e.id}>
                  {expanded === e.id ? t('adsCampaigns.hideDetails') : t('common.details')}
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
  const amountError = !amount ? null : !(cents > 0) ? t('adsCampaigns.enterAmountEG') : cents > max ? (direction === 'debit_spend' ? t('adsCampaigns.mostMaxSpendCant', { max: money(max), approved: money(f!.approved) }) : t('adsCampaigns.mostMaxSpendPosted', { max: money(max) })) : null;
  const after = f && cents > 0 ? f.posted + (direction === 'debit_spend' ? cents : -cents) : null;
  return (
    <ReasonModal
      open
      title={t('adsCampaigns.adjustSpend')}
      confirmLabel={cents > 0 ? t(direction === 'credit_organizer' ? 'adsCampaigns.creditAmount' : 'adsCampaigns.debitAmount', { amount: money(cents) }) : t('adsCampaigns.adjustSpend')}
      blocker={!amount ? t('adsCampaigns.enterAmount') : amountError}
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
              {t('adsCampaigns.direction')}
            </span>
            <div className="seg" role="radiogroup" aria-labelledby="adj-dir">
              {(
                [
                  ['credit_organizer', t('adsCampaigns.creditOrganizer'), t('adsCampaigns.lowersPostedSpend')],
                  ['debit_spend', t('adsCampaigns.debitSpend'), t('adsCampaigns.raisesPostedSpend')],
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
            <Field label={t('adsCampaigns.channel')}>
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
            <Field label={t('adsCampaigns.amount')} error={amountError ?? undefined} hint={t('adsCampaigns.upMax', { max: money(max) })}>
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
                <span className="receipt__title">{t('adsCampaigns.approved2')}</span>
                <strong>{money(f.approved)}</strong>
              </div>
              <div>
                <span className="receipt__title">{t('adsCampaigns.postedNow')}</span>
                <strong>{money(f.posted)}</strong>
              </div>
              <div>
                <span className="receipt__title">{t('adsCampaigns.after')}</span>
                <strong className={after !== null && after > f.approved ? 'text-danger' : ''}>{after === null ? '—' : money(after)}</strong>
              </div>
            </div>
          )}
        </>
      }
    >
      <p>{t('adsCampaigns.writesAdjustmentEntryLedger')}</p>
    </ReasonModal>
  );
}

function RefundModal({ refundable, onClose, onConfirm }: { refundable: number; onClose: () => void; onConfirm: (amount: number, reason: string) => Promise<void> }) {
  const [amount, setAmount] = useState('');
  const cents = parseCents(amount);
  const amountError = !amount ? null : !(cents > 0) ? t('adsCampaigns.enterAmountEG2') : cents > refundable ? t('adsCampaigns.mostRefundableRefunded', { refundable: money(refundable) }) : null;
  return (
    <ReasonModal
      open
      title={t('adsCampaigns.refundOrganizer')}
      danger
      confirmLabel={cents > 0 ? t('adsCampaigns.refundCents', { cents: money(cents) }) : t('common.refund')}
      blocker={!amount ? t('adsCampaigns.enterAmount') : amountError}
      placeholder={t('adsCampaigns.eGDeliveryWas')}
      onClose={onClose}
      onConfirm={(reason) => onConfirm(cents, reason)}
      fields={
        <Field label={t('adsCampaigns.amount')} error={amountError ?? undefined} hint={t('adsCampaigns.refundableRefundableAcrossPaid', { refundable: money(refundable) })}>
          {(p) => (
            <div className="row" style={{ gap: 8 }}>
              <Affix prefix="$">
                <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-autofocus />
              </Affix>
              <Button variant="ghost" size="sm" onClick={() => setAmount(dollars(refundable))}>
                {t('adsCampaigns.fullAmount')}
              </Button>
            </div>
          )}
        </Field>
      }
    >
      <p>{t('adsCampaigns.issuesStripeRefundOriginal')}</p>
    </ReasonModal>
  );
}

