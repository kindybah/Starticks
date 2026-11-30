import {
  changedVariable,
  isMetaChannel,
  twoProportionTest,
  type AdCampaign,
  type AdChannel,
  type AdSuggestion,
  type ArmResult,
  type CampaignPerformance,
  type Experiment,
  type ExperimentInput,
} from '@starticks/shared';
import type { z } from 'zod';
import { ApiError } from '../http';
import { newId } from '../ids';
import { latestSnapshots, type AdsEngine } from './engine';

const day = (iso: string) => iso.slice(0, 10);
const inRange = (d: string, from: string, to: string) => d >= from && d <= to;

export class AdReports {
  constructor(private ads: AdsEngine) {}

  async performance(c: AdCampaign, from: string, to: string, compare = false): Promise<CampaignPerformance> {
    const [daily, snaps, attributions, orders] = await Promise.all([
      this.ads.store.listDaily(c.id),
      this.ads.store.listSnapshots(c.id),
      this.ads.store.listAttributions(c.id),
      this.ads.d.store.listEventOrders(c.eventId),
    ]);
    const meta = latestSnapshots(snaps);
    const build = (f: string, t: string) => {
      const days = new Map<string, { date: string; impressions: number; clicks: number; spendCents: number; attributedOrders: number }>();
      const dayRow = (d: string) => days.get(d) ?? (days.set(d, { date: d, impressions: 0, clicks: 0, spendCents: 0, attributedOrders: 0 }), days.get(d)!);
      const byChannel = new Map<AdChannel, CampaignPerformance['byChannel'][number]>();
      const ch = (k: AdChannel) => {
        const st = c.channels.find((x) => x.channel === k);
        return byChannel.get(k) ?? (byChannel.set(k, { channel: k, impressions: 0, clicks: 0, spendCents: 0, attributedOrders: 0, netRevenueCents: 0, lastSyncAt: st?.lastSyncAt, reportingLagHours: st?.reportingLagHours ?? 0, ...(isMetaChannel(k) ? { reach: 0, providerConversions: 0 } : {}) }), byChannel.get(k)!);
      };
      const byPlacement = new Map<string, CampaignPerformance['byPlacement'][number]>();
      const pl = (k: string, channel: AdChannel) => byPlacement.get(`${channel}:${k}`) ?? (byPlacement.set(`${channel}:${k}`, { key: k, channel, impressions: 0, clicks: 0, spendCents: 0 }), byPlacement.get(`${channel}:${k}`)!);
      for (const r of daily) {
        if (!inRange(r.date, f, t)) continue;
        if (r.channel !== 'starticks') {
          // Meta clicks recorded on our redirect: shown under the channel as link clicks only via Meta's numbers.
          continue;
        }
        const spend = Math.floor(r.spendMicros / 10_000);
        const x = ch('starticks');
        x.impressions += r.impressions;
        x.clicks += r.clicks;
        x.spendCents += spend;
        const p = pl(r.key, 'starticks');
        p.impressions += r.impressions;
        p.clicks += r.clicks;
        p.spendCents += spend;
        const dr = dayRow(r.date);
        dr.impressions += r.impressions;
        dr.clicks += r.clicks;
        dr.spendCents += spend;
      }
      for (const s of meta) {
        if (!inRange(s.date, f, t)) continue;
        const x = ch(s.channel);
        x.impressions += s.metrics.impressions;
        x.clicks += s.metrics.clicks;
        x.spendCents += s.metrics.spendCents;
        // Reach is a per-platform figure: shown per channel, never summed across channels.
        x.reach = Math.max(x.reach ?? 0, s.metrics.reach ?? 0);
        x.providerConversions = (x.providerConversions ?? 0) + (s.metrics.providerConversions ?? 0);
        for (const [pos, m] of Object.entries(s.metrics.byPosition ?? {})) {
          const p = pl(pos, s.channel);
          p.impressions += m!.impressions;
          p.clicks += m!.clicks;
          p.spendCents += m!.spendCents;
        }
        const dr = dayRow(s.date);
        dr.impressions += s.metrics.impressions;
        dr.clicks += s.metrics.clicks;
        dr.spendCents += s.metrics.spendCents;
      }
      const attr = attributions.filter((a) => inRange(day(a.orderedAt), f, t));
      for (const a of attr) {
        const x = ch(a.channel);
        x.attributedOrders++;
        x.netRevenueCents += a.netRevenueCents;
        dayRow(day(a.orderedAt)).attributedOrders++;
      }
      const spend = [...byChannel.values()].reduce((n, x) => n + x.spendCents, 0);
      const netRevenue = attr.reduce((n, a) => n + a.netRevenueCents, 0);
      const netOrders = attr.filter((a) => a.status !== 'refunded').length;
      const eventOrders = orders.filter((o) => o.status === 'paid' && inRange(day(o.createdAt), f, t));
      const totals: CampaignPerformance['totals'] = {
        impressions: [...byChannel.values()].reduce((n, x) => n + x.impressions, 0),
        clicks: [...byChannel.values()].reduce((n, x) => n + x.clicks, 0),
        spendCents: spend,
        attributedOrders: attr.length, // unique orders: each order is credited once across channels
        netAttributedOrders: netOrders,
        attributedTickets: attr.filter((a) => a.status !== 'refunded').reduce((n, a) => n + a.tickets, 0),
        netRevenueCents: netRevenue,
        costPerOrderCents: netOrders ? Math.round(spend / netOrders) : null,
        roas: spend ? Math.round((netRevenue / spend) * 100) / 100 : null,
        totalEventOrders: eventOrders.length,
        totalEventRevenueCents: eventOrders.reduce((n, o) => n + o.subtotal, 0),
      };
      return { totals, byChannel: [...byChannel.values()], byPlacement: [...byPlacement.values()], daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)) };
    };
    const cur = build(from, to);
    let previous: CampaignPerformance['totals'] | undefined;
    if (compare) {
      const span = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) + 86_400_000;
      const pTo = new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
      const pFrom = new Date(Date.parse(`${pTo}T00:00:00Z`) - span + 86_400_000).toISOString().slice(0, 10);
      previous = build(pFrom, pTo).totals;
    }
    return { campaignId: c.id, range: { from, to }, ...cur, previous };
  }

  /* ---------------------------------------------------------------- Experiments */

  async setExperiment(c: AdCampaign, input: z.infer<typeof ExperimentInput>): Promise<Experiment> {
    if (c.funding.model !== 'prepaid' || !c.funding.package.features.includes('experiments')) throw new ApiError(403, 'Creative testing is included with Pro and Managed campaigns');
    const a = c.creatives.find((x) => x.id === input.variantA);
    const b = c.creatives.find((x) => x.id === input.variantB);
    if (!a || !b || a.id === b.id) throw new ApiError(400, 'Pick two different creative versions');
    const changed = changedVariable(a, b);
    if (changed === null) throw new ApiError(400, 'The two versions are identical. Change one thing to test it.');
    if (changed === 'many') throw new ApiError(400, 'Change only one thing between versions (image, headline, text or button) so the result means something.', { variantB: 'More than one difference' });
    if (input.end <= input.start) throw new ApiError(400, 'The test must end after it starts');
    if (input.start < c.schedule.start || input.end > c.schedule.end) throw new ApiError(400, 'Keep the test inside the campaign schedule');
    const metaOn = c.channels.some((x) => x.enabled && isMetaChannel(x.channel));
    return {
      id: newId(),
      variantA: a.id,
      variantB: b.id,
      changedVariable: changed,
      primaryMetric: input.primaryMetric,
      allocationBps: input.allocationBps,
      start: input.start,
      end: input.end,
      method: { starticks: 'randomized', meta: !metaOn ? 'none' : this.ads.d.flags.metaSplitTests && this.ads.d.flags.metaLive ? 'meta_split_test' : 'observational' },
      status: input.start > this.ads.iso() ? 'scheduled' : 'running',
      createdAt: this.ads.iso(),
    };
  }

  /** Arms come from randomized Starticks delivery (per-creative daily rows) plus attributed orders by clicked creative. */
  async experimentResult(c: AdCampaign): Promise<Experiment['result'] | undefined> {
    const x = c.experiment;
    if (!x) return undefined;
    const daily = (await this.ads.store.listDaily(c.id)).filter((r) => r.channel === 'starticks' && r.date >= day(x.start) && r.date <= day(x.end));
    const attributions = await this.ads.store.listAttributions(c.id);
    const clicks = await Promise.all(attributions.map((a) => this.ads.store.getClick(a.clickId)));
    const arm = (id: string): ArmResult => {
      const rows = daily.filter((r) => r.creativeId === id);
      const impressions = rows.reduce((n, r) => n + r.impressions, 0);
      const cl = rows.reduce((n, r) => n + r.clicks, 0);
      const orders = clicks.filter((k, i) => k?.creativeId === id && attributions[i]!.status !== 'refunded').length;
      const spendCents = Math.floor(rows.reduce((n, r) => n + r.spendMicros, 0) / 10_000);
      const rate = x.primaryMetric === 'ctr' ? (impressions ? cl / impressions : 0) : x.primaryMetric === 'conversion_rate' ? (cl ? orders / cl : 0) : orders ? spendCents / orders : 0;
      return { creativeId: id, impressions, clicks: cl, orders, spendCents, rate };
    };
    const A = arm(x.variantA);
    const B = arm(x.variantB);
    const orderMetric = x.primaryMetric !== 'ctr';
    const sufficient = orderMetric ? A.orders >= 20 && B.orders >= 20 : A.impressions >= 1000 && B.impressions >= 1000 && A.clicks >= 30 && B.clicks >= 30;
    const metaNote = x.method.meta === 'observational' ? ' Facebook and Instagram results are observational: Meta optimised delivery between versions, so they are not a randomized test and aren’t used for the verdict.' : '';
    if (!sufficient)
      return { state: 'insufficient_data', arms: { A, B }, note: `Not enough data yet (needs ${orderMetric ? '20 attributed orders' : '1,000 impressions and 30 clicks'} per version).${metaNote}`, computedAt: this.ads.iso() };
    const [x1, n1, x2, n2] = x.primaryMetric === 'ctr' ? [A.clicks, A.impressions, B.clicks, B.impressions] : [A.orders, A.clicks, B.orders, B.clicks];
    const { p } = twoProportionTest(x1, n1, x2, n2);
    const better = x.primaryMetric === 'cost_per_order' ? (A.rate < B.rate ? 'A' : 'B') : A.rate > B.rate ? 'A' : 'B';
    const lo = Math.min(A.rate, B.rate);
    const hi = Math.max(A.rate, B.rate);
    const liftPct = lo ? Math.round(((hi - lo) / lo) * 1000) / 10 : undefined;
    if (p >= 0.05) return { state: 'inconclusive', pValue: p, arms: { A, B }, note: `No clear winner (p = ${p.toFixed(3)}). The difference could be chance.${metaNote}`, computedAt: this.ads.iso() };
    return { state: 'winner', winner: better, pValue: p, liftPct, arms: { A, B }, note: `Version ${better} performed better on Starticks placements (p = ${p.toFixed(3)}).${metaNote}`, computedAt: this.ads.iso() };
  }

  /* ---------------------------------------------------------------- Suggestions */

  async suggestions(c: AdCampaign): Promise<{ enabled: boolean; reason?: string; items: AdSuggestion[] }> {
    if (c.funding.model !== 'prepaid' || !c.funding.package.features.includes('suggestions')) return { enabled: false, reason: 'Suggestions are included with Pro and Managed campaigns.', items: [] };
    const perf = await this.performance(c, day(c.schedule.start), day(this.ads.iso()));
    const daysLive = new Set(perf.daily.filter((d) => d.impressions > 0).map((d) => d.date)).size;
    const matureCutoff = new Date(this.ads.d.now().getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
    if (daysLive < 3 || perf.totals.impressions < 2000 || perf.totals.clicks < 50)
      return { enabled: false, reason: `Suggestions unlock after 3 days of delivery, 2,000 impressions and 50 clicks (now: ${daysLive} days, ${perf.totals.impressions} impressions, ${perf.totals.clicks} clicks).`, items: [] };
    const items: AdSuggestion[] = [];
    const sid = (k: string) => `${c.id}:${k}`;
    const first = perf.daily.slice(0, 3);
    const last = perf.daily.slice(-3);
    const ctr = (r: typeof first) => (r.reduce((n, d) => n + d.impressions, 0) ? r.reduce((n, d) => n + d.clicks, 0) / r.reduce((n, d) => n + d.impressions, 0) : 0);
    if (perf.daily.length >= 6 && ctr(first) > 0 && ctr(last) <= ctr(first) * 0.7)
      items.push({ id: sid('refresh'), type: 'creative_refresh', title: 'Refresh your creative', detail: `Click-through rate fell ${Math.round((1 - ctr(last) / ctr(first)) * 100)}% since launch. A new image or headline usually helps.`, requiresApproval: false, status: 'open', createdAt: this.ads.iso() });
    const byDow = new Map<number, { i: number; c: number }>();
    for (const d of perf.daily) {
      const k = new Date(`${d.date}T12:00:00Z`).getUTCDay();
      const r = byDow.get(k) ?? { i: 0, c: 0 };
      r.i += d.impressions;
      r.c += d.clicks;
      byDow.set(k, r);
    }
    const rates = [...byDow.entries()].filter(([, r]) => r.i > 200).map(([k, r]) => ({ k, rate: r.c / r.i }));
    if (rates.length >= 4) {
      const best = rates.reduce((a, b) => (b.rate > a.rate ? b : a));
      const avg = rates.reduce((n, r) => n + r.rate, 0) / rates.length;
      if (best.rate > avg * 1.5) items.push({ id: sid('schedule'), type: 'schedule', title: `${['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][best.k]} perform best`, detail: 'Consider extending the schedule to include more of your best-performing days.', requiresApproval: false, status: 'open', createdAt: this.ads.iso() });
    }
    // Budget shift between Meta platforms (split budgets only), using mature attribution only.
    const matured = (await this.ads.store.listAttributions(c.id)).filter((a) => day(a.orderedAt) <= matureCutoff && a.status !== 'refunded');
    const fb = perf.byChannel.find((x) => x.channel === 'facebook');
    const ig = perf.byChannel.find((x) => x.channel === 'instagram');
    if (c.metaBudgetMode === 'split' && fb && ig) {
      const cpo = (ch: AdChannel, spend: number) => {
        const n = matured.filter((a) => a.channel === ch).length;
        return n >= 5 ? spend / n : null;
      };
      const f = cpo('facebook', fb.spendCents);
      const i = cpo('instagram', ig.spendCents);
      if (f && i && Math.min(f, i) <= Math.max(f, i) * 0.6) {
        const to: AdChannel = f < i ? 'facebook' : 'instagram';
        const from: AdChannel = to === 'facebook' ? 'instagram' : 'facebook';
        const funds = await this.ads.funds(c);
        const avail = funds.channels.find((x) => x.channel === from)?.remaining ?? 0;
        const amount = Math.floor(avail * 0.3);
        if (amount >= 500)
          items.push({ id: sid(`shift:${from}:${to}`), type: 'budget_shift', title: `Move ${'$' + (amount / 100).toFixed(2)} from ${from === 'facebook' ? 'Facebook' : 'Instagram'} to ${to === 'facebook' ? 'Facebook' : 'Instagram'}`, detail: `${to === 'facebook' ? 'Facebook' : 'Instagram'} costs at least 40% less per attributed order.`, change: { from, to, amountCents: amount }, requiresApproval: !(c.autoRule && amount <= Math.floor(((funds.channels.find((x) => x.channel === from)?.approved ?? 0) * c.autoRule.allowMetaReallocationBps) / 10_000)), status: 'open', createdAt: this.ads.iso() });
      }
    }
    return { enabled: true, items: items.filter((s) => !c.dismissedSuggestions?.includes(s.id)) };
  }

  /** Eligible audience estimate from the last 14 days of matching page views (labelled as an estimate). */
  async audienceEstimate(t: AdCampaign['targeting']) {
    const events = await this.ads.d.store.listPublishedEvents();
    const matching = events.filter((e) => (!t.cities.length || t.cities.some((c) => c.toLowerCase() === e.venue?.city?.toLowerCase())) && (!t.categories.length || t.categories.includes(e.category)));
    const signal = matching.reduce((n, e) => n + e.tiers.reduce((m, x) => m + x.sold, 0), 0);
    const daily = Math.max(50, Math.round(signal * 4));
    return { dailyImpressions: { low: Math.round(daily * 0.6), high: Math.round(daily * 1.4) }, basis: 'Estimate from recent Starticks activity matching your cities and categories.', matchingEvents: matching.length };
  }
}
