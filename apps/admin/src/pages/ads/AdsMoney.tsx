import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, EmptyState, Icon, Tabs, useAsync, useToast } from '@starticks/ui';
import { api } from '../../api';
import { Kpi, SearchBox, TableSkeleton, useConfirm } from '../../components/bits';
import { ago, dateTime, money } from '../../lib';
import { useLive } from '../../live';
import { AdsHead, CHANNEL_LABEL, ChannelMark, LoadError, PermButton } from './common';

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
      <AdsHead title="Spend reconciliation" sub="Raw spend from each provider (Meta insights, Starticks impression counters) against the normalized spend posted to the ledger, per campaign channel." />
      {error && <LoadError what="spend" error={error} reload={reload} />}
      {data && (
        <div className="kpis kpis--3">
          <Kpi icon="chart" label="Provider spend" value={money(raw)} hint="Latest snapshot per day, plus Starticks counters" />
          <Kpi icon="list" tone="teal" label="Posted to ledger" value={money(posted)} hint="Media spend and adjustments" />
          <Kpi icon="help" tone={diffs.length ? 'yellow' : undefined} label="Channels with a difference" value={diffs.length} hint={diffs.length ? `${money(diffs.reduce((n, r) => n + Math.abs(r.differenceCents), 0))} total gap` : 'Everything matches'} />
        </div>
      )}
      <section className="card">
        <div className="toolbar">
          <label className="switch switch--sm" style={{ margin: '10px 0' }}>
            <input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} />
            <span className="switch__track" aria-hidden="true" />
            <span className="text-sm">Only differences</span>
          </label>
          <SearchBox label="Search campaigns" placeholder="Search campaign" value={q} onChange={setQ} />
        </div>
        {!data && !error && <TableSkeleton />}
        {data && rows.length === 0 && <EmptyState icon="check" title={onlyDiff ? 'No differences' : 'No spend yet'} body={onlyDiff ? 'Provider and ledger spend match on every channel.' : undefined} />}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Channel</th>
                  <th className="num">Provider (raw)</th>
                  <th className="num">Ledger (posted)</th>
                  <th className="num">Difference</th>
                  <th className="num">Snapshot versions</th>
                  <th>Last sync</th>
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
                          <span className="muted">Matches</span>
                        ) : (
                          <span className="diffpill" title={d > 0 ? 'Provider reports more than the ledger has posted (not yet posted)' : 'Ledger has more than the provider reports (restated down)'}>
                            {d > 0 ? '+' : '−'}
                            {money(Math.abs(d))}
                            <span className="sr-only">{d > 0 ? ' not yet posted' : ' over-posted'}</span>
                          </span>
                        )}
                      </td>
                      <td className="num">{r.channel === 'starticks' ? <span className="muted">Counters</span> : r.snapshotVersions}</td>
                      <td className="text-xs nowrap">{r.lastSyncAt ? <span title={dateTime(r.lastSyncAt)}>{ago(r.lastSyncAt)}</span> : <span className="muted">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted text-xs placetable__foot">A positive difference is provider spend the worker hasn’t posted yet (Starticks posts hourly, Meta on each sync). A negative one means the provider restated spend down; the next sync posts a correcting adjustment.</p>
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
      title: `Settle ${s.campaign}?`,
      body: (
        <>
          <p>
            Unused media (<strong>{money(s.funds.available)}</strong>) is released and handled under the package terms: refunded to the original card, newest payment first, or kept as credit.
          </p>
          {s.settleAt && s.settleAt > now && (
            <Alert tone="warning">
              <Icon name="clock" size={18} />
              <span>The settlement wait ends {dateTime(s.settleAt)}. Meta can still restate spend until then; late costs become adjustments or overage.</span>
            </Alert>
          )}
        </>
      ),
      confirmLabel: 'Settle now',
      run: async () => {
        await api.admin.ads.settle(s.campaignId);
        toast(`${s.campaign} settled`);
        reload();
        void live.reloadAds();
      },
    });

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead title="Settlements" sub="Ended campaigns wait a few days for provider numbers to settle, then unused media is refunded or credited. Overage is never charged to organizers." />
      {error && <LoadError what="settlements" error={error} reload={reload} />}
      {data && (
        <div className="kpis kpis--3">
          <Kpi icon="clock" tone="yellow" label="Pending settlement" value={pending.length} hint={`${money(pending.reduce((n, s) => n + s.funds.available + s.funds.pendingSettlement, 0))} unused media`} />
          <Kpi icon="check" tone="teal" label="Settled" value={settled.length} hint={`${money(settled.reduce((n, s) => n + s.funds.refunded, 0))} refunded · ${money(settled.reduce((n, s) => n + s.funds.credits, 0))} credit`} />
          <Kpi icon="shield" label="Overage absorbed" value={money(overage.reduce((n, s) => n + s.overage, 0))} hint={`${overage.length} campaign${overage.length === 1 ? '' : 's'} for platform review`} />
        </div>
      )}
      <section className="card">
        <div className="toolbar">
          <Tabs
            label="Settlement status"
            value={tab}
            onChange={(t) => setParams(t === 'pending' ? {} : { tab: t }, { replace: true })}
            items={[
              { value: 'pending', label: 'Pending', count: pending.length },
              { value: 'settled', label: 'Settled', count: settled.length },
              { value: 'overage', label: 'Overage review', count: overage.length },
            ]}
          />
        </div>
        {!data && !error && <TableSkeleton />}
        {data && rows.length === 0 && (
          <EmptyState
            icon="check"
            title={tab === 'pending' ? 'Nothing waiting to settle' : tab === 'settled' ? 'No settled campaigns yet' : 'No overage'}
            body={tab === 'overage' ? 'Provider spend above an approved budget shows here. Starticks absorbs it.' : undefined}
          />
        )}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Ended</th>
                  <th>{tab === 'settled' ? 'Settled' : 'Settles'}</th>
                  <th className="num">Paid</th>
                  <th className="num">Spent</th>
                  <th className="num">{tab === 'settled' ? 'Refunded' : 'Unused media'}</th>
                  <th className="num">{tab === 'settled' ? 'Credit' : 'Overage'}</th>
                  {tab !== 'settled' && <th aria-label="Actions" />}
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
                            <div className={due ? 'ads-warn' : 'muted'}>{due ? 'Due now' : 'Waiting for provider numbers'}</div>
                          </>
                        ) : (
                          <span className="muted">Not scheduled</span>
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
                              Settle now
                            </PermButton>
                          ) : (
                            <span className="muted text-xs">Settled</span>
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
        {tab === 'overage' && rows.length > 0 && <p className="muted text-xs placetable__foot">Overage is spend a provider reported above the organizer’s approved budget. It’s absorbed by Starticks and recorded as an overage review entry, never charged.</p>}
      </section>
      {confirm.node}
    </div>
  );
}
