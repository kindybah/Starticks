import type { Hono } from 'hono';
import type { AdCampaign, AdChannel } from '@starticks/shared';
import { newId } from '../ids';
import type { StoredUser } from '../store/types';
import type { AdsEngine } from './engine';
import type { MetaFixture } from './meta-fixture';

type Env = { Variables: { user: StoredUser | null } };

/**
 * Local development only (registered when Meta is the in-memory fixture): realistic ads demo data so the dashboards
 * have something to show, plus hooks to simulate Meta behaviour (insights, rejections, faults).
 */
export function registerAdsDevTools(app: Hono<Env>, ads: AdsEngine, fixture: MetaFixture) {
  app.post('/dev-ads/seed', async (c) => {
    const org = await ads.d.store.getUserByEmail('demo-organizer@starticks.com');
    const admin = await ads.d.store.getUserByEmail('demo-admin@starticks.com');
    if (!org || !admin) return c.json({ error: 'Seed the demo accounts first' }, 400);
    const events = (await ads.d.store.listOrganizerEvents(org.id)).filter((e) => e.status === 'published' && Date.parse(e.startsAt) > ads.d.now().getTime() + 6 * 86_400_000);
    if (events.length < 3) return c.json({ error: 'Need 3 upcoming demo events' }, 400);
    const now = ads.d.now().getTime();
    const day = 86_400_000;
    const iso = (t: number) => new Date(t).toISOString();
    const created: string[] = [];

    const base = async (e: (typeof events)[number], pkg: string, start: number, end: number, channels: AdChannel[]): Promise<AdCampaign> => {
      const snap = await ads.snapshot(pkg);
      const meta = snap.allocation.meta;
      return {
        id: newId(),
        orgId: org.id,
        eventId: e.id,
        eventTitle: e.title,
        name: `${e.title.split(':')[0]!.slice(0, 40)} · ${snap.name}`,
        objective: 'ticket_sales',
        status: 'draft',
        funding: { model: 'prepaid', package: snap, payments: [] },
        schedule: { start: iso(start), end: iso(end) },
        targeting: { cities: e.venue?.city ? [e.venue.city] : [], categories: [e.category], ageMin: 18 },
        channels: (['starticks', 'facebook', 'instagram'] as AdChannel[]).map((ch) => ({
          channel: ch,
          enabled: channels.includes(ch),
          status: 'draft',
          budgetCents: !channels.includes(ch) ? 0 : ch === 'starticks' ? snap.allocation.starticks : Math.round(meta / 2),
          positions: ['feed', 'story', 'reels'],
          placements: ch === 'starticks' ? ['search', 'discovery', 'category', 'related'] : [],
          reportingLagHours: ch === 'starticks' ? 0 : 6,
          updatedAt: iso(now),
        })),
        metaBudgetMode: 'shared',
        metaSplitFacebookBps: 5000,
        creatives: [
          {
            id: newId(),
            version: 1,
            headline: e.title.slice(0, 40),
            primaryText: e.summary || e.title,
            cta: 'BUY_TICKETS',
            images: { square: { url: e.coverUrl ?? 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819', width: 1080, height: 1080 }, vertical: { url: e.coverUrl ?? '', width: 1080, height: 1920 } },
            review: 'pending',
            createdAt: iso(start - day),
            createdBy: org.email,
          },
        ],
        linkId: newId(),
        createdAt: iso(start - day),
        updatedAt: iso(now),
        version: 1,
      };
    };
    const pay = async (c0: AdCampaign) => {
      await ads.store.putCampaign(c0);
      if (c0.funding.model !== 'prepaid') return c0;
      const a = c0.funding.package.allocation;
      const p = { id: `adpay_${newId()}`, kind: 'package' as const, amounts: { starticks: a.starticks, meta: a.meta, fee: a.fee }, totalCents: a.starticks + a.meta + a.fee, status: 'pending' as const, refundedCents: 0, createdAt: c0.createdAt };
      const withPay = await ads.mutate(c0.id, (cur) => {
        if (cur.funding.model === 'prepaid') cur.funding.payments.push(p);
        cur.status = 'awaiting_payment';
      });
      await ads.confirmPayment(withPay, p, `pi_demo_${p.id}`);
      return (await ads.store.getCampaign(c0.id))!;
    };
    const approve = async (c0: AdCampaign) => {
      const next = await ads.mutate(c0.id, (cur) => {
        Object.assign(cur.creatives[0]!, { review: 'approved', reviewedBy: admin.email, reviewedAt: cur.createdAt });
        cur.liveCreativeId = cur.creatives[0]!.id;
      });
      await ads.activity(next, admin.email, 'review', 'Creative version 1 approved by Starticks');
      await ads.afterApproval(next);
      for (let i = 0; i < 4; i++) await ads.runJobs();
      return (await ads.store.getCampaign(c0.id))!;
    };

    // 1) Social Boost, running for 5 days: Starticks live, Facebook paused, Instagram rejected by Meta.
    let social = await approve(await pay(await base(events[0]!, 'social_boost', now - 5 * day, now + 4 * day, ['starticks', 'facebook', 'instagram'])));
    for (let d = 5; d >= 1; d--) {
      const date = iso(now - d * day).slice(0, 10);
      const k = 6 - d;
      for (const [pl, imp] of [['search', 380], ['discovery', 520], ['category', 210], ['related', 140]] as const) {
        const impressions = Math.round(imp * (0.8 + k * 0.05));
        const clicks = Math.round(impressions * (pl === 'search' ? 0.032 : 0.018));
        const spendMicros = impressions * ({ search: 8000, discovery: 6000, category: 6000, related: 4000 }[pl]);
        await ads.store.bumpDaily({ campaignId: social.id, date, channel: 'starticks', key: pl, creativeId: social.liveCreativeId }, { impressions, clicks, spendMicros });
        await ads.store.addSpend(social.id, 'starticks', spendMicros, 2500 * 10_000);
      }
    }
    const fbSet = social.channels.find((x) => x.channel === 'facebook')!.provider!.adSetId!;
    const igSet = social.channels.find((x) => x.channel === 'instagram')!.provider!.adSetId!;
    const rows = (platform: 'facebook' | 'instagram', scale: number) =>
      Array.from({ length: 5 }, (_, i) => ({ date: iso(now - (5 - i) * day).slice(0, 10), platform, position: i % 2 ? 'feed' : platform === 'instagram' ? 'instagram_reels' : 'facebook_stories', spendCents: Math.round(520 * scale + i * 60), impressions: Math.round(2100 * scale + i * 180), clicks: Math.round(48 * scale + i * 4), reach: Math.round(1500 * scale + i * 120), purchases: i > 1 ? 1 : 0 }));
    fixture.setInsights(fbSet, rows('facebook', 1));
    fixture.setInsights(igSet, rows('instagram', 0.7).slice(0, 2));
    await ads.runJobs();
    fixture.reject(social.channels.find((x) => x.channel === 'instagram')!.provider!.adId!, 'Your ad uses text that implies personal attributes. Edit the text and resubmit.');
    social = (await ads.store.getCampaign(social.id))!;
    await ads.pauseChannel(social, 'facebook', org.email);
    // Sync now (jobs are due) so Meta statuses show.
    for (const j of await ads.store.listJobs(social.id)) if (j.status === 'pending') await ads.store.putJob({ ...j, runAt: iso(now) });
    for (let i = 0; i < 3; i++) await ads.runJobs();
    await ads.postStarticksSpend((await ads.store.getCampaign(social.id))!);
    // Attributed orders: a few demo orders for this event become attributed (clicks shortly before).
    const orders = (await ads.d.store.listEventOrders(events[0]!.id)).filter((o) => o.status === 'paid').slice(0, 4);
    for (const [i, o] of orders.entries()) {
      const ch: AdChannel = i % 3 === 2 ? 'facebook' : 'starticks';
      const click = { id: newId(), campaignId: social.id, orgId: org.id, eventId: o.eventId, channel: ch, placement: ch === 'starticks' ? 'search' : 'feed', viewerKey: `u:${o.userId}`, userId: o.userId, creativeId: social.liveCreativeId, at: iso(now - (4 - i) * day - 3_600_000) };
      await ads.store.putClick(click);
      await ads.store.putAttribution({ orderId: o.id, campaignId: social.id, orgId: org.id, eventId: o.eventId, channel: ch, clickId: click.id, clickedAt: click.at, orderedAt: iso(now - (4 - i) * day), tickets: o.tickets.length, netRevenueCents: o.subtotal, refundedCents: 0, status: 'credited' });
    }
    created.push(social.id);

    // 2) Marketplace Boost scheduled to start in 2 days.
    const scheduled = await approve(await pay(await base(events[1]!, 'marketplace_boost', now + 2 * day, now + 6 * day, ['starticks'])));
    created.push(scheduled.id);

    // 3) Draft Pro Campaign.
    const draft = await base(events[2]!, 'pro_campaign', now + 1 * day, now + 8 * day, ['starticks', 'facebook', 'instagram']);
    await ads.store.putCampaign(draft);
    await ads.activity(draft, org.email, 'created', 'Draft created (Pro Campaign)');
    created.push(draft.id);

    // 4) An ended, settled campaign (underspent → refund).
    const old = await approve(await pay(await base(events[1]!, 'marketplace_boost', now - 3 * day, now - 0.5 * day, ['starticks'])));
    await ads.store.bumpDaily({ campaignId: old.id, date: iso(now - 2 * day).slice(0, 10), channel: 'starticks', key: 'discovery', creativeId: old.liveCreativeId }, { impressions: 1800, clicks: 31, spendMicros: 1800 * 6000 });
    await ads.store.addSpend(old.id, 'starticks', 1800 * 6000, 2500 * 10_000);
    const ended = await ads.end((await ads.store.getCampaign(old.id))!, 'system', 'Schedule finished');
    const job = await ads.store.getJob(`settle:${ended.id}:all`);
    if (job) await ads.store.putJob({ ...job, runAt: iso(now) });
    await ads.runJobs();
    created.push(old.id);

    return c.json({ created });
  });

  /** Simulate Meta: daily insights rows for a campaign channel. */
  app.post('/dev-ads/meta/insights', async (c) => {
    const b = (await c.req.json()) as { campaignId: string; channel: 'facebook' | 'instagram'; rows: { date: string; spendCents: number; impressions: number; clicks: number; reach?: number; purchases?: number; position?: string }[] };
    const camp = await ads.store.getCampaign(b.campaignId);
    const adSet = camp?.channels.find((x) => x.channel === b.channel)?.provider?.adSetId;
    if (!adSet) return c.json({ error: 'Channel not provisioned' }, 400);
    fixture.setInsights(adSet, b.rows.map((r) => ({ ...r, platform: b.channel })));
    return c.json({ ok: true });
  });
  /** Simulate Meta rejecting an ad. */
  app.post('/dev-ads/meta/reject', async (c) => {
    const b = (await c.req.json()) as { campaignId: string; channel: 'facebook' | 'instagram'; feedback?: string };
    const camp = await ads.store.getCampaign(b.campaignId);
    const adId = camp?.channels.find((x) => x.channel === b.channel)?.provider?.adId;
    if (!adId) return c.json({ error: 'No ad yet' }, 400);
    fixture.reject(adId, b.feedback);
    return c.json({ ok: true });
  });
  /** Simulate Meta faults: { kind: 'rate_limit' | 'auth' | 'timeout', match: 'regex', sticky?: boolean } */
  app.post('/dev-ads/meta/fault', async (c) => {
    const b = (await c.req.json()) as { kind: 'rate_limit' | 'auth' | 'timeout'; match: string; sticky?: boolean };
    fixture.fail({ kind: b.kind, match: new RegExp(b.match) } as never, { sticky: b.sticky });
    return c.json({ ok: true });
  });
  app.post('/dev-ads/meta/clear-faults', (c) => {
    fixture.clearFaults();
    return c.json({ ok: true });
  });
}
