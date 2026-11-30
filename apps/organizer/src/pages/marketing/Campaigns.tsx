import { useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError, type CampaignRow } from '@starticks/client';
import { AD_OBJECTIVES, CAMPAIGN_STATUSES, type AdChannel, type CampaignStatus } from '@starticks/shared';
import { Alert, Button, Icon, Input, Modal, Select, Skeleton, buttonClass, useAsync, useToast } from '@starticks/ui';
import { api } from '../../api';
import { usePageHeader } from '../../components/Shell';
import { ActionMenu, type MenuItem } from '../../components/bits';
import { downloadCsv } from '../../lib';
import {
  CAMPAIGN_STATUS,
  CHANNEL_LABEL,
  CHANNEL_STATUS,
  CampaignStatusBadge,
  ChannelChips,
  ChannelMark,
  DAY_MS,
  Delta,
  Switch,
  dateRange,
  num,
  usd,
  ymd,
} from '../../marketing-shared';

type Preset = '7' | '30' | '90' | 'all' | 'custom';
const PRESETS: { value: Preset; label: string }[] = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Custom range' },
];
const gap = (g: number) => ({ '--gap': `${g}px` }) as CSSProperties;

function rangeFor(preset: Preset, from: string, to: string): { from?: string; to?: string } {
  if (preset === 'all') return {};
  if (preset === 'custom') return { from: from || undefined, to: to || undefined };
  const end = new Date();
  return { from: ymd(new Date(end.getTime() - (Number(preset) - 1) * DAY_MS)), to: ymd(end) };
}

const editable = (s: CampaignStatus) => s === 'draft' || s === 'awaiting_payment';

export default function CampaignsPage() {
  usePageHeader({ title: 'Campaigns', hideCreate: true });
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const f = {
    eventId: sp.get('event') ?? '',
    channel: (sp.get('channel') ?? '') as AdChannel | '',
    status: sp.get('status') ?? '',
    objective: sp.get('objective') ?? '',
    preset: (sp.get('range') ?? '30') as Preset,
    from: sp.get('from') ?? '',
    to: sp.get('to') ?? '',
    compare: sp.get('compare') === '1',
  };
  const set = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k);
    setSp(next, { replace: true });
  };
  const range = rangeFor(f.preset, f.from, f.to);
  const canCompare = f.preset !== 'all' && !!range.from && !!range.to;
  const compare = f.compare && canCompare;

  const events = useAsync(() => api.organizer.events(), []);
  const rows = useAsync(
    () =>
      api.organizer.ads.campaigns({
        eventId: f.eventId || undefined,
        channel: f.channel || undefined,
        status: f.status || undefined,
        objective: f.objective || undefined,
        ...range,
        compare: compare ? '1' : undefined,
      }),
    [f.eventId, f.channel, f.status, f.objective, range.from, range.to, compare],
  );
  // Whether the organizer has any campaigns at all (so filters that match nothing don't show the first-run empty state).
  const any = useAsync(() => api.organizer.ads.campaigns({}), []);

  const [confirmEnd, setConfirmEnd] = useState<CampaignRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const list = rows.data ?? [];
  const totals = useMemo(() => {
    const t = { spend: 0, impressions: 0, clicks: 0, orders: 0, budget: 0 };
    const p = { spend: 0, impressions: 0, clicks: 0, orders: 0 };
    let hasPrev = false;
    for (const r of list) {
      t.spend += r.spendCents;
      t.impressions += r.impressions;
      t.clicks += r.clicks;
      t.orders += r.attributedOrders;
      t.budget += r.approvedBudgetCents;
      if (r.previous) {
        hasPrev = true;
        p.spend += r.previous.spendCents;
        p.impressions += r.previous.impressions;
        p.clicks += r.previous.clicks;
        p.orders += r.previous.netAttributedOrders;
      }
    }
    return { t, p: hasPrev ? p : null };
  }, [list]);
  const cpo = totals.t.orders ? Math.round(totals.t.spend / totals.t.orders) : null;
  const prevCpo = totals.p ? (totals.p.orders ? Math.round(totals.p.spend / totals.p.orders) : null) : undefined;

  async function act(r: CampaignRow, action: 'pause' | 'resume' | 'end' | 'duplicate') {
    setBusy(`${r.id}:${action}`);
    try {
      if (action === 'duplicate') {
        const copy = await api.organizer.ads.duplicate(r.id);
        toast('Copy saved as a draft');
        nav(`/marketing/campaigns/${copy.id}/edit`);
        return;
      }
      await api.organizer.ads[action](r.id);
      toast(action === 'pause' ? 'Campaign paused' : action === 'resume' ? 'Campaign resumed' : 'Campaign ended');
      setConfirmEnd(null);
      rows.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Something went wrong', 'error');
    } finally {
      setBusy(null);
    }
  }

  const menu = (r: CampaignRow): MenuItem[] => {
    const items: MenuItem[] = [{ label: 'Open', icon: 'chart', onClick: () => nav(`/marketing/campaigns/${r.id}`) }];
    if (editable(r.status)) items.push({ label: 'Edit draft', icon: 'edit', onClick: () => nav(`/marketing/campaigns/${r.id}/edit`) });
    items.push({ label: 'Duplicate', icon: 'copy', onClick: () => act(r, 'duplicate') });
    if (['active', 'scheduled', 'in_review'].includes(r.status)) items.push({ label: 'Pause', icon: 'clock', onClick: () => act(r, 'pause') });
    if (r.status === 'paused') items.push({ label: 'Resume', icon: 'spark', onClick: () => act(r, 'resume') });
    if (!['draft', 'ended', 'canceled'].includes(r.status)) items.push({ label: 'End campaign', icon: 'x', danger: true, onClick: () => setConfirmEnd(r) });
    return items;
  };

  function exportCsv() {
    const head = ['Campaign', 'Event', 'Tier', 'Status', 'Start', 'End', 'Approved budget (USD)', 'Spend (USD)', 'Impressions', 'Link clicks', 'Attributed orders', 'Cost per attributed order (USD)', 'Starticks', 'Facebook', 'Instagram'];
    if (compare) head.push('Previous spend (USD)', 'Previous impressions', 'Previous link clicks', 'Previous attributed orders');
    const d = (c: number | null) => (c === null ? '' : (c / 100).toFixed(2));
    const ch = (r: CampaignRow, c: AdChannel) => {
      const x = r.channels.find((y) => y.channel === c);
      return x ? (CHANNEL_STATUS[x.status as keyof typeof CHANNEL_STATUS]?.label ?? x.status) : 'Off';
    };
    const out: (string | number)[][] = [head];
    for (const r of list) {
      const line: (string | number)[] = [r.name, r.eventTitle, r.tier, CAMPAIGN_STATUS[r.status]?.label ?? r.status, r.schedule.start.slice(0, 10), r.schedule.end.slice(0, 10), d(r.approvedBudgetCents), d(r.spendCents), r.impressions, r.clicks, r.attributedOrders, d(r.costPerOrderCents), ch(r, 'starticks'), ch(r, 'facebook'), ch(r, 'instagram')];
      if (compare) line.push(d(r.previous?.spendCents ?? 0), r.previous?.impressions ?? 0, r.previous?.clicks ?? 0, r.previous?.netAttributedOrders ?? 0);
      out.push(line);
    }
    downloadCsv(`starticks-campaigns-${range.from ?? 'all'}-${range.to ?? ymd(new Date())}.csv`, out);
  }

  const firstRun = any.data && any.data.length === 0;
  const filtered = !!(f.eventId || f.channel || f.status || f.objective);

  if (any.error) return <Alert tone="error">Couldn’t load your campaigns. {any.error.message}</Alert>;
  if (firstRun) return <BoostIntro />;

  return (
    <div className="stack" style={gap(20)}>
      <div className="mk-head">
        <div>
          <h2 className="h3">Ads and boosts</h2>
          <p className="muted text-sm">Promote your events on Starticks, Facebook and Instagram. Results count ticket orders within 7 days of a click.</p>
        </div>
        <span className="spacer" />
        <Link to="/marketing/campaigns/new" className={buttonClass('accent')}>
          <Icon name="spark" size={18} /> Boost an event
        </Link>
      </div>

      <section className="card mk-filters" aria-label="Filters">
        <div className="mk-filters__grid">
          <label className="mk-filter">
            <span>Event</span>
            <Select value={f.eventId} onChange={(e) => set({ event: e.target.value })}>
              <option value="">All events</option>
              {(events.data ?? []).map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </Select>
          </label>
          <label className="mk-filter">
            <span>Channel</span>
            <Select value={f.channel} onChange={(e) => set({ channel: e.target.value })}>
              <option value="">All channels</option>
              {(['starticks', 'facebook', 'instagram'] as AdChannel[]).map((c) => (
                <option key={c} value={c}>
                  {CHANNEL_LABEL[c]}
                </option>
              ))}
            </Select>
          </label>
          <label className="mk-filter">
            <span>Status</span>
            <Select value={f.status} onChange={(e) => set({ status: e.target.value })}>
              <option value="">All statuses</option>
              {CAMPAIGN_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {CAMPAIGN_STATUS[s].label}
                </option>
              ))}
            </Select>
          </label>
          <label className="mk-filter">
            <span>Objective</span>
            <Select value={f.objective} onChange={(e) => set({ objective: e.target.value })}>
              <option value="">All objectives</option>
              {AD_OBJECTIVES.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="mk-filter">
            <span>Date range</span>
            <Select value={f.preset} onChange={(e) => set({ range: e.target.value === '30' ? undefined : e.target.value, ...(e.target.value === 'custom' && !f.from ? { from: ymd(new Date(Date.now() - 13 * DAY_MS)), to: ymd(new Date()) } : {}) })}>
              {PRESETS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </Select>
          </label>
          {f.preset === 'custom' && (
            <>
              <label className="mk-filter">
                <span>From</span>
                <Input type="date" value={f.from} max={f.to || undefined} onChange={(e) => set({ from: e.target.value })} />
              </label>
              <label className="mk-filter">
                <span>To</span>
                <Input type="date" value={f.to} min={f.from || undefined} onChange={(e) => set({ to: e.target.value })} />
              </label>
            </>
          )}
        </div>
        <div className="mk-filters__foot">
          <span className="mk-compare">
            <Switch id="mk-compare" checked={compare} disabled={!canCompare} onChange={(v) => set({ compare: v ? '1' : undefined })} label="Compare to previous period" />
            <label htmlFor="mk-compare" className="text-sm">
              Compare to previous period
              {!canCompare && <span className="muted text-xs"> · pick a date range first</span>}
            </label>
          </span>
          {filtered && (
            <button className="linkbtn text-sm" onClick={() => set({ event: undefined, channel: undefined, status: undefined, objective: undefined })}>
              Clear filters
            </button>
          )}
          <span className="spacer" />
          <Button variant="secondary" size="sm" icon="download" disabled={!list.length} onClick={exportCsv}>
            Export CSV
          </Button>
        </div>
      </section>

      <div className="kpis mk-kpis" aria-live="polite">
        {rows.data ? (
          <>
            <MkKpi label="Spend" value={usd(totals.t.spend)} sub={`of ${usd(totals.t.budget)} approved`} delta={compare && <Delta cur={totals.t.spend} prev={totals.p?.spend} goodWhenUp={false} fmt={usd} />} />
            <MkKpi label="Impressions" value={num(totals.t.impressions)} delta={compare && <Delta cur={totals.t.impressions} prev={totals.p?.impressions} />} />
            <MkKpi label="Link clicks" value={num(totals.t.clicks)} sub={totals.t.impressions ? `${((totals.t.clicks / totals.t.impressions) * 100).toFixed(2)}% click-through` : undefined} delta={compare && <Delta cur={totals.t.clicks} prev={totals.p?.clicks} />} />
            <MkKpi label="Attributed orders" value={num(totals.t.orders)} sub="Measured by Starticks" delta={compare && <Delta cur={totals.t.orders} prev={totals.p?.orders} />} />
            <MkKpi label="Cost per order" value={usd(cpo)} sub="Spend ÷ attributed orders" delta={compare && cpo !== null && <Delta cur={cpo} prev={prevCpo} goodWhenUp={false} fmt={usd} />} />
          </>
        ) : (
          Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="card kpi">
              <Skeleton h={14} w="50%" />
              <Skeleton h={28} w="70%" />
            </div>
          ))
        )}
      </div>

      {rows.error && (
        <Alert tone="error">
          Couldn’t load campaigns. <button className="linkbtn" onClick={rows.reload}>Try again</button>
        </Alert>
      )}

      {!rows.data && !rows.error ? (
        <div className="card section stack">{[0, 1, 2].map((i) => <Skeleton key={i} h={64} />)}</div>
      ) : rows.data && list.length === 0 ? (
        <div className="card empty">
          <div className="empty__icon">
            <Icon name="filter" size={28} />
          </div>
          <div className="empty__title">No campaigns match these filters</div>
          <button className="linkbtn" onClick={() => set({ event: undefined, channel: undefined, status: undefined, objective: undefined })}>
            Clear filters
          </button>
        </div>
      ) : (
        <>
          <div className="table-wrap card hide-md">
            <table className="table mk-table">
              <caption className="sr-only">Campaigns{compare ? ', with change compared to the previous period' : ''}</caption>
              <thead>
                <tr>
                  <th scope="col">Campaign</th>
                  <th scope="col">Schedule</th>
                  <th scope="col" className="num">Budget</th>
                  <th scope="col" className="num">Spend</th>
                  <th scope="col" className="num">Impr.</th>
                  <th scope="col" className="num">Clicks</th>
                  <th scope="col" className="num" title="Ticket orders attributed to a click in the last 7 days">Orders</th>
                  <th scope="col" className="num" title="Cost per attributed order">Cost / order</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id} aria-busy={busy?.startsWith(r.id) || undefined}>
                    <td>
                      <div className="mk-camp">
                        <div className="row" style={gap(8)}>
                          <Link to={`/marketing/campaigns/${r.id}`} className="mk-camp__name">
                            {r.name}
                          </Link>
                          <CampaignStatusBadge status={r.status} />
                        </div>
                        <span className="text-xs muted">
                          {r.eventTitle} · {r.tier}
                        </span>
                        <ChannelChips channels={r.channels} />
                      </div>
                    </td>
                    <td className="nowrap text-sm">{dateRange(r.schedule.start, r.schedule.end)}</td>
                    <td className="num">{usd(r.approvedBudgetCents)}</td>
                    <Metric v={usd(r.spendCents)} cur={r.spendCents} prev={compare ? r.previous?.spendCents : undefined} goodWhenUp={false} money />
                    <Metric v={num(r.impressions)} cur={r.impressions} prev={compare ? r.previous?.impressions : undefined} />
                    <Metric v={num(r.clicks)} cur={r.clicks} prev={compare ? r.previous?.clicks : undefined} />
                    <Metric v={num(r.attributedOrders)} cur={r.attributedOrders} prev={compare ? r.previous?.netAttributedOrders : undefined} />
                    <Metric v={usd(r.costPerOrderCents)} cur={r.costPerOrderCents} prev={compare && r.costPerOrderCents !== null ? r.previous?.costPerOrderCents : undefined} goodWhenUp={false} money />
                    <td style={{ textAlign: 'right' }}>
                      <ActionMenu label={`Actions for ${r.name}`} items={menu(r)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="mk-cards show-md">
            {list.map((r) => (
              <li key={r.id} className="card mk-card">
                <div className="mk-card__head">
                  <div className="mk-camp">
                    <Link to={`/marketing/campaigns/${r.id}`} className="mk-camp__name">
                      {r.name}
                    </Link>
                    <span className="text-xs muted">
                      {r.eventTitle} · {r.tier}
                    </span>
                  </div>
                  <ActionMenu label={`Actions for ${r.name}`} items={menu(r)} />
                </div>
                <div className="row" style={{ ...gap(8), flexWrap: 'wrap' }}>
                  <CampaignStatusBadge status={r.status} />
                  <span className="text-xs muted">{dateRange(r.schedule.start, r.schedule.end)}</span>
                </div>
                <ChannelChips channels={r.channels} />
                <dl className="mk-card__stats">
                  <CardStat label="Spend" v={`${usd(r.spendCents)}`} sub={`of ${usd(r.approvedBudgetCents)}`} cur={r.spendCents} prev={compare ? r.previous?.spendCents : undefined} goodWhenUp={false} money />
                  <CardStat label="Impressions" v={num(r.impressions)} cur={r.impressions} prev={compare ? r.previous?.impressions : undefined} />
                  <CardStat label="Link clicks" v={num(r.clicks)} cur={r.clicks} prev={compare ? r.previous?.clicks : undefined} />
                  <CardStat label="Orders" v={num(r.attributedOrders)} cur={r.attributedOrders} prev={compare ? r.previous?.netAttributedOrders : undefined} />
                  <CardStat label="Cost / order" v={usd(r.costPerOrderCents)} cur={r.costPerOrderCents} prev={compare && r.costPerOrderCents !== null ? r.previous?.costPerOrderCents : undefined} goodWhenUp={false} money />
                </dl>
              </li>
            ))}
          </ul>
          <p className="text-xs muted">
            Orders are ticket orders placed within 7 days of a click on your ad (last click wins, counted once). Facebook and Instagram numbers can take a few hours to arrive.
          </p>
        </>
      )}

      <Modal
        open={!!confirmEnd}
        onClose={() => setConfirmEnd(null)}
        title="End this campaign?"
        width={460}
        footer={
          <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <Button variant="secondary" onClick={() => setConfirmEnd(null)}>
              Keep running
            </Button>
            <Button variant="danger" loading={busy === `${confirmEnd?.id}:end`} onClick={() => confirmEnd && act(confirmEnd, 'end')}>
              End campaign
            </Button>
          </div>
        }
      >
        <div className="stack" style={gap(10)}>
          <p>
            <strong>{confirmEnd?.name}</strong> stops delivering on every channel. You can’t restart it, but you can duplicate it later.
          </p>
          <p className="muted text-sm">
            {confirmEnd?.tier === 'Pay from sales'
              ? 'You’re only charged for what was delivered.'
              : 'Unused media budget is refunded to your card once Facebook and Instagram costs settle, usually within 3 days.'}
          </p>
        </div>
      </Modal>
    </div>
  );
}

function MkKpi({ label, value, sub, delta }: { label: string; value: string; sub?: string; delta?: React.ReactNode }) {
  return (
    <div className="card kpi">
      <div className="kpi__label">{label}</div>
      <div className="kpi__value">{value}</div>
      {(sub || delta) && (
        <div className="kpi__sub row" style={{ ...gap(6), flexWrap: 'wrap' }}>
          {delta}
          {sub && <span>{sub}</span>}
        </div>
      )}
    </div>
  );
}

function Metric({ v, cur, prev, goodWhenUp, money }: { v: string; cur: number | null; prev?: number | null; goodWhenUp?: boolean; money?: boolean }) {
  return (
    <td className="num">
      <span className="mk-metric">
        <span>{v}</span>
        {prev !== undefined && <Delta cur={cur} prev={prev} goodWhenUp={goodWhenUp} fmt={money ? usd : num} />}
      </span>
    </td>
  );
}

function CardStat({ label, v, sub, cur, prev, goodWhenUp, money }: { label: string; v: string; sub?: string; cur: number | null; prev?: number | null; goodWhenUp?: boolean; money?: boolean }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <strong>{v}</strong>
        {sub && <span className="muted"> {sub}</span>}
        {prev !== undefined && <> <Delta cur={cur} prev={prev} goodWhenUp={goodWhenUp} fmt={money ? usd : num} /></>}
      </dd>
    </div>
  );
}

/** First-run empty state: what Boost is, and a way in. */
function BoostIntro() {
  return (
    <section className="card mk-intro" aria-labelledby="mk-intro-title">
      <div className="mk-intro__copy">
        <span className="eyebrow">Starticks Ads</span>
        <h2 id="mk-intro-title">Boost an event and sell more tickets</h2>
        <p className="muted">
          Put your event in front of people who are already looking for things to do. Pick a package, add an image, and we’ll handle the rest. You only see results that
          turned into ticket orders.
        </p>
        <ul className="mk-intro__list">
          <li>
            <ChannelMark channel="starticks" size={28} />
            <span>
              <strong>Sponsored spots on Starticks</strong>
              <span className="muted text-sm">Search, discovery, category pages and related events, from $25.00.</span>
            </span>
          </li>
          <li>
            <span className="mk-intro__pair">
              <ChannelMark channel="facebook" size={28} />
              <ChannelMark channel="instagram" size={28} />
            </span>
            <span>
              <strong>Facebook and Instagram ads</strong>
              <span className="muted text-sm">Feed, Stories and Reels, run for you from the Starticks account.</span>
            </span>
          </li>
          <li>
            <span className="mk-intro__icon" aria-hidden="true">
              <Icon name="dollar" size={18} />
            </span>
            <span>
              <strong>Pay up front or from ticket sales</strong>
              <span className="muted text-sm">Set a spending limit and it comes out of your payouts. Unused budget is refunded.</span>
            </span>
          </li>
        </ul>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <Link to="/marketing/campaigns/new" className={buttonClass('accent', 'lg')}>
            <Icon name="spark" size={18} /> Boost an event
          </Link>
          <Link to="/events" className={buttonClass('ghost')}>
            Go to events
          </Link>
        </div>
      </div>
      <div className="mk-intro__art" aria-hidden="true">
        <div className="mk-intro__card">
          <div className="mk-intro__img" />
          <div className="mk-intro__body">
            <span className="sponsored">Sponsored</span>
            <strong>Your event here</strong>
            <span className="muted text-xs">Sat, Dec 14 · 7:00 PM</span>
          </div>
        </div>
        <div className="mk-intro__stat">
          <Icon name="chart" size={16} /> 24 orders from ads
        </div>
      </div>
    </section>
  );
}
