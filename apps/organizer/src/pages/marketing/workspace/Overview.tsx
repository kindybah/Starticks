import { Alert, Icon, Skeleton } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import type { CampaignPerformance, ChannelFunds } from '@starticks/shared';
import { CHANNEL_LABEL, channelStatus, ctr, elapsed, isMeta, money, num } from './format';
import { PerfChart } from './PerfChart';
import { RangeBar, type Range } from './Range';
import { Suggestions } from './Suggestions';
import { ChannelGlyph, Delta, SectionCard, Stat, StatusBadge } from './ui';
import { t as tr } from '../../../i18n';

export function OverviewTab({
  view,
  perf,
  perfError,
  range,
  setRange,
  onChange,
}: {
  view: CampaignView;
  perf?: CampaignPerformance;
  perfError?: string;
  range: Range;
  setRange: (r: Range) => void;
  onChange: () => void;
}) {
  const c = view.campaign;
  const t = perf?.totals;
  const p = range.compare ? perf?.previous : undefined;
  const prevOr = (n: number | null | undefined) => (range.compare ? (n ?? null) : undefined);
  const failedJobs = view.jobs.filter((j) => j.status === 'failed');

  return (
    <div className="stack ws-tab" style={{ '--gap': '20px' } as React.CSSProperties}>
      <RangeBar value={range} onChange={setRange} campaign={c} />
      {perfError && <Alert tone="error">{perfError}</Alert>}

      <div className="ws-stats ws-stats--5">
        {!t ? (
          Array.from({ length: 5 }, (_, i) => <Skeleton key={i} h={104} r={16} />)
        ) : (
          <>
            <Stat label={tr('common.impressions')} value={num(t.impressions)} sub={tr('overview.starticksQualifiedMetaReported')} delta={<Delta cur={t.impressions} prev={prevOr(p?.impressions)} />} />
            <Stat label={tr('common.clicks')} value={num(t.clicks)} sub={tr('overview.ctrCtr', { ctr: ctr(t.clicks, t.impressions) })} delta={<Delta cur={t.clicks} prev={prevOr(p?.clicks)} />} />
            <Stat label={tr('common.spend')} value={money(t.spendCents)} sub={tr('overview.includesMetaReportedSpend')} delta={<Delta cur={t.spendCents} prev={prevOr(p?.spendCents)} format={money} />} />
            <Stat
              label={tr('common.attributedOrders')}
              value={num(t.netAttributedOrders)}
              sub={tr('overview.starticksAttributedNetRefunds')}
              delta={<Delta cur={t.netAttributedOrders} prev={prevOr(p?.netAttributedOrders)} />}
            />
            <Stat
              label={tr('overview.costPerOrder')}
              value={t.costPerOrderCents === null ? '—' : money(t.costPerOrderCents)}
              sub={tr('overview.spendAttributedOrders')}
              delta={<Delta cur={t.costPerOrderCents} prev={prevOr(p?.costPerOrderCents)} inverse format={money} />}
            />
          </>
        )}
      </div>

      <SectionCard title={tr('overview.dailyPerformance')} id="ov-perf" sub={tr('overview.impressionsClicksSpendAcross')}>
        {perf ? <PerfChart daily={perf.daily} /> : <Skeleton h={240} r={12} />}
      </SectionCard>

      <div className="ws-grid2">
        <Pacing view={view} />
        <SectionCard title={tr('overview.deliveryChannel')} id="ov-delivery">
          <ul className="ws-delivery">
            {c.channels
              .filter((x) => x.enabled)
              .map((st) => {
                const s = channelStatus(
                  st,
                  view.jobs.filter((j) => j.status === 'pending'),
                );
                const row = perf?.byChannel.find((x) => x.channel === st.channel);
                return (
                  <li key={st.channel}>
                    <ChannelGlyph channel={st.channel} size={24} />
                    <div className="ws-delivery__main">
                      <strong>{CHANNEL_LABEL[st.channel]}</strong>
                      <span className="muted text-xs">{row ? tr(isMeta(st.channel) ? 'overview.impressionsSpendMeta' : 'overview.impressionsSpend', { n: num(row.impressions), spend: money(row.spendCents) }) : tr('overview.noDelivery')}</span>
                    </div>
                    <StatusBadge tone={s.tone} icon={s.icon}>
                      {s.label}
                    </StatusBadge>
                  </li>
                );
              })}
          </ul>
          <h3 className="ws-subhead">{tr('overview.actionsNeedTake')}</h3>
          {view.actions.length || failedJobs.length ? (
            <ul className="ws-todo">
              {view.actions.map((a) => (
                <li key={a}>
                  <Icon name="arrowRight" size={16} /> {a}
                </li>
              ))}
              {failedJobs.map((j, i) => (
                <li key={`j${i}`}>
                  <Icon name="help" size={16} /> {j.channel ? `${CHANNEL_LABEL[j.channel]}: ` : ''}{tr('overview.couldntFinishSyncMeta')}{j.lastError ? ` (${j.lastError})` : ''}{tr('overview.wellRetryAutomatically')}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted text-sm ws-allgood">
              <Icon name="check" size={16} /> {tr('overview.nothingNeedsAttentionRight')}
            </p>
          )}
        </SectionCard>
      </div>

      <Suggestions view={view} onChange={onChange} />
    </div>
  );
}

/** Spent vs approved per channel, with the expected pace and estimated unreported Meta spend shown separately. */
function Pacing({ view }: { view: CampaignView }) {
  const c = view.campaign;
  const frac = elapsed(c);
  const rows = view.funds.channels.filter((f) => c.channels.some((x) => x.channel === f.channel && x.enabled));
  return (
    <SectionCard title={tr('overview.budgetPacing')} id="ov-pacing" sub={tr('overview.roundScheduleHasPassed', { round: Math.round(frac * 100) })}>
      {!rows.length ? (
        <p className="muted text-sm">{tr('overview.budgetsAppearHereOnce')}</p>
      ) : (
        <div className="stack" style={{ '--gap': '18px' } as React.CSSProperties}>
          {rows.map((f) => (
            <PaceRow key={f.channel} f={f} frac={frac} sharedMeta={c.metaBudgetMode === 'shared' && isMeta(f.channel) && rows.filter((r) => isMeta(r.channel)).length > 1} />
          ))}
          <div className="ws-legend text-xs" aria-hidden="true">
            <span>
              <i className="ws-key ws-key--spent" /> {tr('overview.spentPosted')}
            </span>
            <span>
              <i className="ws-key ws-key--est" /> {tr('overview.estimatedNotReportedMeta')}
            </span>
            <span>
              <i className="ws-key ws-key--pace" /> {tr('overview.expectedPace')}
            </span>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

/** In a shared Meta budget, Meta moves money between Facebook and Instagram; only the pool total is a limit. */
function PaceRow({ f, frac, sharedMeta }: { f: ChannelFunds; frac: number; sharedMeta?: boolean }) {
  const scale = Math.max(f.approved, f.posted + f.estimatedUnposted, 1);
  const spent = Math.min(f.posted, scale) / scale;
  const est = Math.min(f.estimatedUnposted, scale - Math.min(f.posted, scale)) / scale;
  const expected = f.approved * frac;
  const used = f.posted + f.estimatedUnposted;
  const ratio = expected ? used / expected : 0;
  const verdict = !f.approved ? '' : used >= f.approved ? tr('overview.budgetUsedUp') : frac === 0 ? tr('overview.notStarted') : ratio > 1.15 ? tr('overview.aheadPace') : ratio < 0.85 ? tr('overview.behindPace') : tr('overview.onPace');
  const over = f.posted - f.approved;
  return (
    <div className="ws-pace">
      <div className="ws-pace__top">
        <strong>{CHANNEL_LABEL[f.channel]}</strong>
        <span className="muted text-xs">{verdict}</span>
        <span className="spacer" />
        <span className="text-sm tnum">
          {money(f.posted)} <span className="muted">{tr('overview.approved', { approved: money(f.approved) })}</span>
        </span>
      </div>
      <div
        className="ws-pace__track"
        role="img"
        aria-label={tr('overview.channelLabelPostedSpent', { CHANNEL_LABEL: CHANNEL_LABEL[f.channel], posted: money(f.posted), value: f.estimatedUnposted ? tr('overview.aboutMoreUnreported', { amount: money(f.estimatedUnposted) }) : '', approved: money(f.approved), round: money(Math.round(expected)), verdict })}
      >
        <span className="ws-pace__spent" style={{ width: `${spent * 100}%` }} />
        {est > 0 && <span className="ws-pace__est" style={{ left: `${spent * 100}%`, width: `${est * 100}%` }} />}
        {f.approved > 0 && <span className="ws-pace__mark" style={{ left: `${(expected / scale) * 100}%` }} />}
      </div>
      <div className="ws-pace__sub text-xs muted">
        {f.estimatedUnposted > 0 && isMeta(f.channel) && <span>{tr('overview.estimatedunpostedEstimatedNotReporte', { estimatedUnposted: money(f.estimatedUnposted) })}{' '}</span>}
        <span>{f.released ? tr('overview.releasedUnusedReleasedAfter', { released: money(f.released) }) : tr('overview.remainingRemaining', { remaining: money(f.remaining) })}</span>
        {over > 0 && sharedMeta && <span> {tr('overview.sharedBudgetMetaMoved', { over: money(over) })}</span>}
        {over > 0 && !sharedMeta && <span className="ws-over"> {tr('overview.metaReportedOverAbove', { over: money(over) })}</span>}
      </div>
    </div>
  );
}
