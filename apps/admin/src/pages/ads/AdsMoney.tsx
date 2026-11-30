import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, EmptyState, Icon, Tabs, useAsync, useToast } from '@starticks/ui';
import { api } from '../../api';
import { Kpi, SearchBox, TableSkeleton, useConfirm } from '../../components/bits';
import { ago, dateTime, money } from '../../lib';
import { useLive } from '../../live';
import { AdsHead, CHANNEL_LABEL, ChannelMark, LoadError, PermButton } from './common';
import { t } from '../../i18n';

/* ------------------------------------------------------------------ spend reconciliation */

export function AdsSpend() {
  const { data, error, reload } = useAsync(() => api.admin.ads.spend(), []);
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? [])
      .filter((r) => !onlyDiff || r.differenceCents !== 0)
      .filter((r) => !term || `${r.campaign} ${r.campaignId}`.toLowerCase().includes(term))
      .sort((a, b) => Math.abs(b.differenceCents) - Math.abs(a.differenceCents) || a.campaign.localeCompare(b.campaign));
  }, [data, onlyDiff, q]);
  const diffs = (data ?? []).filter((r) => r.differenceCents !== 0);
  const raw = (data ?? []).reduce((n, r) => n + r.rawProviderCents, 0);
  const posted = (data ?? []).reduce((n, r) => n + r.postedLedgerCents, 0);

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead title={t('adsMoney.spendReconciliation')} sub={t('adsMoney.rawSpendEachProvider')} />
      {error && <LoadError what="spend" error={error} reload={reload} />}
      {data && (
        <div className="kpis kpis--3">
          <Kpi icon="chart" label={t('adsMoney.providerSpend')} value={money(raw)} hint={t('adsMoney.latestSnapshotPerDay')} />
          <Kpi icon="list" tone="teal" label={t('adsMoney.postedLedger')} value={money(posted)} hint={t('adsMoney.mediaSpendAdjustments')} />
          <Kpi icon="help" tone={diffs.length ? 'yellow' : undefined} label={t('adsMoney.channelsDifference')} value={diffs.length} hint={diffs.length ? t('adsMoney.reduceTotalGap', { reduce: money(diffs.reduce((n, r) => n + Math.abs(r.differenceCents), 0)) }) : t('adsMoney.everythingMatches')} />
        </div>
      )}
      <section className="card">
        <div className="toolbar">
          <label className="switch switch--sm" style={{ margin: '10px 0' }}>
            <input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} />
            <span className="switch__track" aria-hidden="true" />
            <span className="text-sm">{t('adsMoney.onlyDifferences')}</span>
          </label>
          <SearchBox label={t('adsMoney.searchCampaigns')} placeholder={t('adsMoney.searchCampaign')} value={q} onChange={setQ} />
        </div>
        {!data && !error && <TableSkeleton />}
        {data && rows.length === 0 && <EmptyState icon="check" title={onlyDiff ? t('adsMoney.noDifferences') : t('adsMoney.noSpend')} body={onlyDiff ? t('adsMoney.providerLedgerSpendMatch') : undefined} />}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>{t('common.campaign')}</th>
                  <th>{t('adsMoney.channel')}</th>
                  <th className="num">{t('adsMoney.providerRaw')}</th>
                  <th className="num">{t('adsMoney.ledgerPosted')}</th>
                  <th className="num">{t('adsMoney.difference')}</th>
                  <th className="num">{t('adsMoney.snapshotVersions')}</th>
                  <th>{t('adsMoney.lastSync')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const d = r.differenceCents;
                  return (
                    <tr key={`${r.campaignId}-${r.channel}`} className={d ? 'row--flag' : ''}>
                      <td>
                        <Link to={`/ads/campaigns/${r.campaignId}`} className="rowlink">
                          <strong>{r.campaign}</strong>
                        </Link>
                      </td>
                      <td>
                        <span className="row" style={{ gap: 6 }}>
                          <ChannelMark channel={r.channel} size={18} /> {CHANNEL_LABEL[r.channel]}
                        </span>
                      </td>
                      <td className="num">{money(r.rawProviderCents)}</td>
                      <td className="num">{money(r.postedLedgerCents)}</td>
                      <td className="num">
                        {d === 0 ? (
                          <span className="muted">{t('adsMoney.matches')}</span>
                        ) : (
                          <span className="diffpill" title={d > 0 ? t('adsMoney.providerReportsMoreThan') : t('adsMoney.ledgerHasMoreThan')}>
                            {d > 0 ? '+' : '−'}
                            {money(Math.abs(d))}
                            <span className="sr-only">{d > 0 ? t('adsMoney.notPosted') : ' over-posted'}</span>
                          </span>
                        )}
                      </td>
                      <td className="num">{r.channel === 'starticks' ? <span className="muted">{t('adsMoney.counters')}</span> : r.snapshotVersions}</td>
                      <td className="text-xs nowrap">{r.lastSyncAt ? <span title={dateTime(r.lastSyncAt)}>{ago(r.lastSyncAt)}</span> : <span className="muted">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted text-xs placetable__foot">{t('adsMoney.positiveDifferenceProviderSpend')}</p>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ settlements */

type Tab = 'pending' | 'settled' | 'overage';

export function AdsSettlements() {
  const toast = useToast();
  const live = useLive();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) ?? 'pending';
  const { data, error, reload } = useAsync(() => api.admin.ads.settlements(), []);
  const confirm = useConfirm();
  const pending = (data ?? []).filter((s) => !s.settledAt);
  const settled = (data ?? []).filter((s) => s.settledAt);
  const overage = (data ?? []).filter((s) => s.overage > 0);
  const rows = tab === 'pending' ? pending : tab === 'settled' ? settled : overage;
  const now = new Date().toISOString();

  const settle = (s: (typeof pending)[number]) =>
    confirm.ask({
      title: t('adsMoney.settleCampaign', { campaign: s.campaign }),
      body: (
        <>
          <p>
            {t('adsMoney.unusedMedia')}<strong>{money(s.funds.available)}</strong>{t('adsMoney.releasedHandledUnderPackage')}
          </p>
          {s.settleAt && s.settleAt > now && (
            <Alert tone="warning">
              <Icon name="clock" size={18} />
              <span>{t('adsMoney.settlementWaitEndsDatetime', { dateTime: dateTime(s.settleAt) })}</span>
            </Alert>
          )}
        </>
      ),
      confirmLabel: t('adsMoney.settleNow'),
      run: async () => {
        await api.admin.ads.settle(s.campaignId);
        toast(`${s.campaign} settled`);
        reload();
        void live.reloadAds();
      },
    });

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead title={t('common.settlements')} sub={t('adsMoney.endedCampaignsWaitFew')} />
      {error && <LoadError what="settlements" error={error} reload={reload} />}
      {data && (
        <div className="kpis kpis--3">
          <Kpi icon="clock" tone="yellow" label={t('adsMoney.pendingSettlement')} value={pending.length} hint={t('adsMoney.reduceUnusedMedia', { reduce: money(pending.reduce((n, s) => n + s.funds.available + s.funds.pendingSettlement, 0)) })} />
          <Kpi icon="check" tone="teal" label={t('adsMoney.settled')} value={settled.length} hint={t('adsMoney.reduceRefundedReduce2Credit', { reduce: money(settled.reduce((n, s) => n + s.funds.refunded, 0)), reduce2: money(settled.reduce((n, s) => n + s.funds.credits, 0)) })} />
          <Kpi icon="shield" label={t('adsMoney.overageAbsorbed')} value={money(overage.reduce((n, s) => n + s.overage, 0))} hint={t('adsMoney.lengthCampaignValuePlatform', { count: overage.length })} />
        </div>
      )}
      <section className="card">
        <div className="toolbar">
          <Tabs
            label={t('adsMoney.settlementStatus')}
            value={tab}
            onChange={(t) => setParams(t === 'pending' ? {} : { tab: t }, { replace: true })}
            items={[
              { value: 'pending', label: t('common.pending'), count: pending.length },
              { value: 'settled', label: t('adsMoney.settled'), count: settled.length },
              { value: 'overage', label: t('adsMoney.overageReview'), count: overage.length },
            ]}
          />
        </div>
        {!data && !error && <TableSkeleton />}
        {data && rows.length === 0 && (
          <EmptyState
            icon="check"
            title={tab === 'pending' ? t('adsMoney.nothingWaitingSettle') : tab === 'settled' ? t('adsMoney.noSettledCampaigns') : t('adsMoney.noOverage')}
            body={tab === 'overage' ? t('adsMoney.providerSpendAboveApproved') : undefined}
          />
        )}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>{t('common.campaign')}</th>
                  <th>{t('adsMoney.ended')}</th>
                  <th>{tab === 'settled' ? t('adsMoney.settled') : t('adsMoney.settles')}</th>
                  <th className="num">{t('common.paid')}</th>
                  <th className="num">{t('adsMoney.spent')}</th>
                  <th className="num">{tab === 'settled' ? t('common.refunded') : t('common.unusedMedia')}</th>
                  <th className="num">{tab === 'settled' ? t('common.credit') : t('adsMoney.overage')}</th>
                  {tab !== 'settled' && <th aria-label={t('common.actions')} />}
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const spent = s.funds.channels.reduce((n, x) => n + x.posted, 0);
                  const due = s.settleAt && s.settleAt <= now;
                  return (
                    <tr key={s.campaignId}>
                      <td>
                        <Link to={`/ads/campaigns/${s.campaignId}`} className="rowlink">
                          <strong>{s.campaign}</strong>
                        </Link>
                      </td>
                      <td className="text-xs nowrap">{s.endedAt ? dateTime(s.endedAt) : '—'}</td>
                      <td className="text-xs nowrap">
                        {s.settledAt ? (
                          dateTime(s.settledAt)
                        ) : s.settleAt ? (
                          <>
                            {dateTime(s.settleAt)}
                            <div className={due ? 'ads-warn' : 'muted'}>{due ? t('adsMoney.dueNow') : t('adsMoney.waitingProviderNumbers')}</div>
                          </>
                        ) : (
                          <span className="muted">{t('adsMoney.notScheduled')}</span>
                        )}
                      </td>
                      <td className="num">{money(s.funds.paid)}</td>
                      <td className="num">{money(spent)}</td>
                      <td className="num">{tab === 'settled' ? money(s.funds.refunded) : money(s.funds.available + s.funds.pendingSettlement)}</td>
                      <td className={`num ${tab !== 'settled' && s.overage ? 'text-danger' : ''}`}>{tab === 'settled' ? money(s.funds.credits) : money(s.overage)}</td>
                      {tab !== 'settled' && (
                        <td className="actions-cell">
                          {!s.settledAt ? (
                            <PermButton perm="finance" size="sm" variant="secondary" onClick={() => settle(s)}>
                              {t('adsMoney.settleNow')}
                            </PermButton>
                          ) : (
                            <span className="muted text-xs">{t('adsMoney.settled')}</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {tab === 'overage' && rows.length > 0 && <p className="muted text-xs placetable__foot">{t('adsMoney.overageSpendProviderReported')}</p>}
      </section>
      {confirm.node}
    </div>
  );
}
