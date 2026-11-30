import { Alert, Icon, Skeleton } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import type { CampaignPerformance, ChannelFunds } from '@starticks/shared';
import { CHANNEL_LABEL, channelStatus, ctr, elapsed, isMeta, money, num } from './format';
import { PerfChart } from './PerfChart';
import { RangeBar, type Range } from './Range';
import { Suggestions } from './Suggestions';
import { ChannelGlyph, Delta, SectionCard, Stat, StatusBadge } from './ui';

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
            <Stat label="Impressions" value={num(t.impressions)} sub="Starticks qualified + Meta-reported" delta={<Delta cur={t.impressions} prev={prevOr(p?.impressions)} />} />
            <Stat label="Clicks" value={num(t.clicks)} sub={`CTR ${ctr(t.clicks, t.impressions)}`} delta={<Delta cur={t.clicks} prev={prevOr(p?.clicks)} />} />
            <Stat label="Spend" value={money(t.spendCents)} sub="Includes Meta-reported spend" delta={<Delta cur={t.spendCents} prev={prevOr(p?.spendCents)} format={money} />} />
            <Stat
              label="Attributed orders"
              value={num(t.netAttributedOrders)}
              sub="Starticks-attributed, net of refunds"
              delta={<Delta cur={t.netAttributedOrders} prev={prevOr(p?.netAttributedOrders)} />}
            />
            <Stat
              label="Cost per order"
              value={t.costPerOrderCents === null ? '—' : money(t.costPerOrderCents)}
              sub="Spend ÷ attributed orders"
              delta={<Delta cur={t.costPerOrderCents} prev={prevOr(p?.costPerOrderCents)} inverse format={money} />}
            />
          </>
        )}
      </div>

      <SectionCard title="Daily performance" id="ov-perf" sub="Impressions, clicks and spend across all channels. Orders are Starticks-attributed (7-day last click).">
        {perf ? <PerfChart daily={perf.daily} /> : <Skeleton h={240} r={12} />}
      </SectionCard>

      <div className="ws-grid2">
        <Pacing view={view} />
        <SectionCard title="Delivery by channel" id="ov-delivery">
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
                      <span className="muted text-xs">{row ? `${num(row.impressions)} impressions · ${money(row.spendCents)}${isMeta(st.channel) ? ' (Meta-reported)' : ''}` : 'No delivery yet'}</span>
                    </div>
                    <StatusBadge tone={s.tone} icon={s.icon}>
                      {s.label}
                    </StatusBadge>
                  </li>
                );
              })}
          </ul>
          <h3 className="ws-subhead">Actions you need to take</h3>
          {view.actions.length || failedJobs.length ? (
            <ul className="ws-todo">
              {view.actions.map((a) => (
                <li key={a}>
                  <Icon name="arrowRight" size={16} /> {a}
                </li>
              ))}
              {failedJobs.map((j, i) => (
                <li key={`j${i}`}>
                  <Icon name="help" size={16} /> {j.channel ? `${CHANNEL_LABEL[j.channel]}: ` : ''}We couldn’t finish a sync with Meta
                  {j.lastError ? ` (${j.lastError})` : ''}. We’ll retry automatically.
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted text-sm ws-allgood">
              <Icon name="check" size={16} /> Nothing needs your attention right now.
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
    <SectionCard title="Budget pacing" id="ov-pacing" sub={`${Math.round(frac * 100)}% of the schedule has passed. The line marks where spend would be at an even pace.`}>
      {!rows.length ? (
        <p className="muted text-sm">Budgets appear here once payment is confirmed.</p>
      ) : (
        <div className="stack" style={{ '--gap': '18px' } as React.CSSProperties}>
          {rows.map((f) => (
            <PaceRow key={f.channel} f={f} frac={frac} sharedMeta={c.metaBudgetMode === 'shared' && isMeta(f.channel) && rows.filter((r) => isMeta(r.channel)).length > 1} />
          ))}
          <div className="ws-legend text-xs" aria-hidden="true">
            <span>
              <i className="ws-key ws-key--spent" /> Spent (posted)
            </span>
            <span>
              <i className="ws-key ws-key--est" /> Estimated, not yet reported by Meta
            </span>
            <span>
              <i className="ws-key ws-key--pace" /> Expected pace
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
  const verdict = !f.approved ? '' : used >= f.approved ? 'Budget used up' : frac === 0 ? 'Not started' : ratio > 1.15 ? 'Ahead of pace' : ratio < 0.85 ? 'Behind pace' : 'On pace';
  const over = f.posted - f.approved;
  return (
    <div className="ws-pace">
      <div className="ws-pace__top">
        <strong>{CHANNEL_LABEL[f.channel]}</strong>
        <span className="muted text-xs">{verdict}</span>
        <span className="spacer" />
        <span className="text-sm tnum">
          {money(f.posted)} <span className="muted">of {money(f.approved)}</span>
        </span>
      </div>
      <div
        className="ws-pace__track"
        role="img"
        aria-label={`${CHANNEL_LABEL[f.channel]}: ${money(f.posted)} spent${f.estimatedUnposted ? `, about ${money(f.estimatedUnposted)} more not yet reported by Meta` : ''}, of ${money(f.approved)} approved. Expected by now: ${money(Math.round(expected))}. ${verdict}.`}
      >
        <span className="ws-pace__spent" style={{ width: `${spent * 100}%` }} />
        {est > 0 && <span className="ws-pace__est" style={{ left: `${spent * 100}%`, width: `${est * 100}%` }} />}
        {f.approved > 0 && <span className="ws-pace__mark" style={{ left: `${(expected / scale) * 100}%` }} />}
      </div>
      <div className="ws-pace__sub text-xs muted">
        {f.estimatedUnposted > 0 && isMeta(f.channel) && <span>~{money(f.estimatedUnposted)} estimated, not yet reported · </span>}
        <span>{f.released ? `${money(f.released)} unused, released after settlement` : `${money(f.remaining)} remaining`}</span>
        {over > 0 && sharedMeta && <span> · Shared budget: Meta moved {money(over)} here from the other platform.</span>}
        {over > 0 && !sharedMeta && <span className="ws-over"> · Meta reported {money(over)} above your approved budget. You’re never charged for that.</span>}
      </div>
    </div>
  );
}
