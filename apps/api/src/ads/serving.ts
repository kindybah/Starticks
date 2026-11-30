import { createHash } from 'node:crypto';
import { META_CHANNELS, type AdCampaign, type AdChannel, type Attribution, type Order, type SponsoredUnit, type StarticksPlacement } from '@starticks/shared';
import { newId } from '../ids';
import type { StoredEvent } from '../store/types';
import type { AdClick } from '../store/ads-types';
import { microsFromCents, type AdsEngine } from './engine';

const ATTRIBUTION_WINDOW_MS = 7 * 86_400_000;
const FREQUENCY_CAP_PER_DAY = 6;
const BOT_UA = /bot|crawl|spider|slurp|headless|preview|facebookexternalhit|curl|wget|python-requests|httpclient/i;

interface ImpressionClaims {
  c: string; // campaign
  p: StarticksPlacement;
  v: string; // viewer key
  t: number; // served at (ms)
  n: string; // nonce
  pr: number; // cpm cents at serve time
  cr?: string; // creative id
  e: string; // event id
}
interface ClickClaims {
  k: string; // click id
  e: string; // event id
  t: number;
}

export interface ServeQuery {
  placement: StarticksPlacement;
  viewerKey: string;
  userId?: string;
  q?: string;
  city?: string;
  category?: string;
  /** Related placement: the event being viewed. */
  eventId?: string;
  limit?: number;
}

/** Short-lived cache of candidate campaigns per Lambda instance; each pick is re-read before serving. */
let candidateCache: { at: number; list: AdCampaign[] } | null = null;

export class AdServer {
  constructor(private ads: AdsEngine) {}
  private get d() {
    return this.ads.d;
  }

  /** Stable viewer key: signed-in user, else the client's anonymous id, else a hash of IP + UA. */
  static viewerKey(userId: string | undefined, anonId: string | undefined, ip: string, ua: string) {
    if (userId) return `u:${userId}`;
    if (anonId && /^[a-zA-Z0-9-]{8,64}$/.test(anonId)) return `a:${anonId}`;
    return `h:${createHash('sha256').update(`${ip}|${ua}`).digest('hex').slice(0, 24)}`;
  }

  private async candidates(): Promise<AdCampaign[]> {
    const now = Date.now();
    if (!candidateCache || now - candidateCache.at > 30_000) {
      const all = await this.ads.store.listAllCampaigns();
      candidateCache = { at: now, list: all.filter((c) => c.status === 'active' && c.channels.some((x) => x.channel === 'starticks' && x.status === 'active')) };
    }
    return candidateCache.list;
  }
  static resetCache() {
    candidateCache = null;
  }

  private relevance(q: ServeQuery, c: AdCampaign, e: StoredEvent): number {
    const t = c.targeting;
    const city = q.city?.toLowerCase();
    const evCity = e.venue?.city?.toLowerCase();
    if (t.cities.length && city && !t.cities.some((x) => x.toLowerCase() === city)) return 0;
    if (t.categories.length && q.category && !t.categories.includes(q.category)) return 0;
    let score = 0.1;
    if (city && (evCity === city || t.cities.some((x) => x.toLowerCase() === city))) score += 0.3;
    switch (q.placement) {
      case 'search': {
        const words = (q.q ?? '').toLowerCase().split(/\s+/).filter((w) => w.length > 1);
        if (!words.length) return score + 0.1;
        const hay = [e.title, e.summary, e.organizerName, e.venue?.name, e.venue?.city, e.category, ...e.tags].join(' ').toLowerCase();
        const hit = words.filter((w) => hay.includes(w)).length / words.length;
        return hit ? score + 0.6 * hit : 0;
      }
      case 'category':
        return q.category && (e.category === q.category || t.categories.includes(q.category)) ? score + 0.6 : 0;
      case 'related': {
        if (!q.eventId || q.eventId === e.id) return 0;
        return score + 0.3;
      }
      default:
        return score + 0.3;
    }
  }

  private async pacing(c: AdCampaign): Promise<number> {
    const st = c.channels.find((x) => x.channel === 'starticks')!;
    const ctr = (await this.ads.store.getCounters(c.id)).find((x) => x.channel === 'starticks');
    const spent = (ctr?.spentMicros ?? 0) / 10_000;
    const remaining = st.budgetCents - spent;
    if (remaining <= 0.5) return 0;
    const now = this.d.now();
    const daysLeft = Math.max(1, Math.ceil((Date.parse(c.schedule.end) - now.getTime()) / 86_400_000));
    const today = now.toISOString().slice(0, 10);
    const todaySpent = (await this.ads.store.listDaily(c.id)).filter((r) => r.date === today && r.channel === 'starticks').reduce((n, r) => n + r.spendMicros, 0) / 10_000;
    // Daily target from the budget left at the start of today (so it doesn't shrink as today's spend grows).
    const target = (remaining + todaySpent) / daysLeft;
    if (todaySpent >= target * 1.2) return 0;
    return todaySpent < target * 0.5 && now.getUTCHours() >= 12 ? 1.3 : 1;
  }

  /** Sponsored units for one page. Every unit is labelled "Sponsored". */
  async serve(q: ServeQuery): Promise<SponsoredUnit[]> {
    if (!this.d.flags.enabled) return [];
    const controls = await this.ads.controls();
    if (controls.killed.starticks) return [];
    const cfg = (await this.ads.placements()).find((p) => p.placement === q.placement);
    if (!cfg?.enabled || !cfg.maxSlots) return [];
    const scored: { c: AdCampaign; e: StoredEvent; score: number }[] = [];
    for (const cached of await this.candidates()) {
      const st = cached.channels.find((x) => x.channel === 'starticks');
      if (!st?.placements.includes(q.placement)) continue;
      if (q.userId && q.userId === cached.orgId) continue; // organizers don't see (or pay for) their own ads
      const e = await this.d.store.getEvent(cached.eventId);
      if (!e) continue;
      const rel = this.relevance(q, cached, e);
      if (rel < cfg.minRelevance) continue;
      const pace = await this.pacing(cached);
      if (!pace) continue;
      const pop = Math.min(0.2, e.tiers.reduce((n, t) => n + t.sold, 0) / 500);
      scored.push({ c: cached, e, score: (rel + pop) * pace });
    }
    scored.sort((a, b) => b.score - a.score);
    const units: SponsoredUnit[] = [];
    for (const s of scored) {
      if (units.length >= Math.min(cfg.maxSlots, q.limit ?? cfg.maxSlots)) break;
      // Re-read the campaign: a pause, rejection or kill switch takes effect immediately.
      const fresh = await this.ads.store.getCampaign(s.c.id);
      if (!fresh || fresh.channels.find((x) => x.channel === 'starticks')?.status !== 'active') continue;
      if (await this.ads.blocker(fresh, 'starticks', s.e, controls)) continue;
      const creative = this.creativeFor(fresh, q.viewerKey);
      if (!creative) continue;
      const claims: ImpressionClaims = { c: fresh.id, p: q.placement, v: q.viewerKey, t: this.d.now().getTime(), n: newId(), pr: cfg.cpmCents, cr: creative.id, e: s.e.id };
      const token = this.ads.signer.sign(claims as unknown as Record<string, unknown>);
      units.push({
        campaignId: fresh.id,
        eventId: s.e.id,
        placement: q.placement,
        position: cfg.positions[units.length] ?? cfg.positions[cfg.positions.length - 1]!,
        impressionToken: token,
        clickUrl: `${this.d.api}/ads/c/${token}`,
        creative: { headline: creative.headline, primaryText: creative.primaryText, cta: creative.cta, imageUrl: creative.images.square?.url ?? s.e.coverUrl },
        label: 'Sponsored',
      });
    }
    return units;
  }

  /** Experiment arm (randomized by a stable hash of viewer + experiment), else the live creative. */
  private creativeFor(c: AdCampaign, viewerKey: string) {
    const x = c.experiment;
    const now = this.d.now().toISOString();
    if (x && x.status !== 'ended' && x.start <= now && now <= x.end) {
      const h = parseInt(createHash('sha256').update(`${viewerKey}|${x.id}`).digest('hex').slice(0, 8), 16) % 10_000;
      const id = h < x.allocationBps ? x.variantA : x.variantB;
      const cr = c.creatives.find((v) => v.id === id && v.review === 'approved');
      if (cr) return cr;
    }
    return c.creatives.find((v) => v.id === c.liveCreativeId);
  }

  /** Qualified impressions (≥50% visible for ≥1 s, reported by the client). Returns how many were billed. */
  async impressions(tokens: string[], viewerKey: string, userId: string | undefined, ua: string): Promise<{ accepted: number; billed: number }> {
    if (BOT_UA.test(ua)) return { accepted: 0, billed: 0 };
    let accepted = 0;
    let billed = 0;
    const now = this.d.now().getTime();
    for (const token of tokens) {
      const t = this.ads.signer.verify<ImpressionClaims>(token);
      if (!t || t.v !== viewerKey || now - t.t > 30 * 60_000 || t.t > now + 60_000) continue;
      const c = await this.ads.store.getCampaign(t.c);
      if (!c || (userId && userId === c.orgId)) continue;
      const hour = new Date(t.t).toISOString().slice(0, 13);
      const day = hour.slice(0, 10);
      if (!(await this.ads.store.bump(`imp:${c.id}:${viewerKey}:${hour}`, 1, 2 * 3600))) continue; // one per viewer per hour
      if (!(await this.ads.store.bump(`freq:${c.id}:${viewerKey}:${day}`, FREQUENCY_CAP_PER_DAY, 2 * 86_400))) continue;
      accepted++;
      const st = c.channels.find((x) => x.channel === 'starticks');
      if (!st) continue;
      const capCents = c.funding.model === 'postpaid' ? c.funding.capCents : st.budgetCents;
      const micros = t.pr * 10; // cpm cents per 1,000 → micros per impression
      const ok = st.status === 'active' && (await this.ads.store.addSpend(c.id, 'starticks', micros, microsFromCents(capCents)));
      await this.ads.store.bumpDaily({ campaignId: c.id, date: day, channel: 'starticks', key: t.p, creativeId: t.cr }, ok ? { impressions: 1, spendMicros: micros } : { impressions: 1, unbilled: 1 });
      if (ok) billed++;
    }
    return { accepted, billed };
  }

  /** Sponsored click → records a click and returns where to send the viewer (event page with a signed click id). */
  async click(token: string, viewerKey: string, userId?: string): Promise<string | null> {
    const t = this.ads.signer.verify<ImpressionClaims>(token);
    if (!t || this.d.now().getTime() - t.t > 24 * 3_600_000) return null;
    // Full-page navigations carry no viewer header: use the viewer the unit was served to (signed into the token).
    return this.recordClick(t.c, 'starticks', userId ? viewerKey : t.v, userId, t.p, t.cr);
  }

  /** Meta ad link: /ads/m/{signed campaign}?src={{site_source_name}}&pl={{placement}} */
  async metaClick(token: string, src: string | undefined, placement: string | undefined, viewerKey: string, userId?: string): Promise<string | null> {
    const t = this.ads.signer.verify<{ c: string }>(token);
    if (!t) return null;
    const channel: AdChannel = src === 'ig' ? 'instagram' : 'facebook';
    return this.recordClick(t.c, channel, viewerKey, userId, placement?.slice(0, 40));
  }

  private async recordClick(campaignId: string, channel: AdChannel, viewerKey: string, userId: string | undefined, placement?: string, creativeId?: string) {
    const c = await this.ads.store.getCampaign(campaignId);
    if (!c) return null;
    const e = await this.d.store.getEvent(c.eventId);
    if (!e) return null;
    const now = this.d.now();
    const click: AdClick = { id: newId(), campaignId: c.id, orgId: c.orgId, eventId: e.id, channel, placement, viewerKey, userId, creativeId, at: now.toISOString() };
    await this.ads.store.putClick(click);
    // Count one click per viewer per campaign per 30 minutes (attribution still uses the latest click).
    const bucket = Math.floor(now.getTime() / 1_800_000);
    if (await this.ads.store.bump(`clk:${c.id}:${viewerKey}:${bucket}`, 1, 3600))
      await this.ads.store.bumpDaily({ campaignId: c.id, date: now.toISOString().slice(0, 10), channel, key: channel === 'starticks' ? placement ?? 'all' : 'link', creativeId }, { clicks: 1 });
    const sc = this.ads.signer.sign({ k: click.id, e: e.id, t: now.getTime() } satisfies ClickClaims);
    return `${this.d.site}/e/${e.slug}-${e.id}?sc=${encodeURIComponent(sc)}`;
  }

  /* ---------------------------------------------------------------- Attribution */

  /** Seven-day last eligible click for the same event; credits each order once across all channels. */
  async creditOrder(o: Order & { attributionClickId?: string }) {
    if (o.status !== 'paid' || (await this.ads.store.getAttribution(o.id))) return null;
    const created = Date.parse(o.createdAt);
    const clicks: AdClick[] = [];
    if (o.attributionClickId) {
      const claims = this.ads.signer.verify<ClickClaims>(o.attributionClickId);
      const cl = claims ? await this.ads.store.getClick(claims.k) : null;
      if (cl) clicks.push(cl);
    }
    clicks.push(...(await this.ads.store.listUserClicks(o.userId)));
    const eligible = clicks.filter((cl) => cl.eventId === o.eventId && Date.parse(cl.at) <= created && created - Date.parse(cl.at) <= ATTRIBUTION_WINDOW_MS).sort((a, b) => b.at.localeCompare(a.at));
    const winner = eligible[0];
    if (!winner) return null;
    const a: Attribution = {
      orderId: o.id,
      campaignId: winner.campaignId,
      orgId: winner.orgId,
      eventId: o.eventId,
      channel: winner.channel,
      clickId: winner.id,
      clickedAt: winner.at,
      orderedAt: o.createdAt,
      tickets: o.tickets.length,
      netRevenueCents: o.subtotal,
      refundedCents: 0,
      status: 'credited',
    };
    if (!(await this.ads.store.putAttribution(a))) return null;
    return a;
  }

  /** Refunds reduce attributed net ticket revenue (fees and tax excluded, pro rata). */
  async refundOrder(o: Order, refundedAmount: number) {
    const a = await this.ads.store.getAttribution(o.id);
    if (!a) return;
    const ticketPart = o.total ? Math.round((refundedAmount * o.subtotal) / o.total) : o.subtotal;
    const refundedCents = Math.min(o.subtotal, a.refundedCents + ticketPart);
    await this.ads.store.putAttribution({ ...a, refundedCents, netRevenueCents: o.subtotal - refundedCents, status: refundedCents >= o.subtotal ? 'refunded' : 'partially_refunded' }, { overwrite: true });
  }
}

export const allMetaChannels = META_CHANNELS;
