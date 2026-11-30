import type { Context, Hono } from 'hono';
import { z } from 'zod';
import {
  AdPackageInput,
  ASPECT_RATIOS,
  CampaignInput,
  CreativeInput,
  ExperimentInput,
  ImpressionReportInput,
  LedgerAdjustmentInput,
  PlacementConfigInput,
  STARTICKS_PLACEMENTS,
  TopUpInput,
  isMetaChannel,
  validateAspect,
  type AdCampaign,
  type AdChannel,
  type AdminPermission,
  type AspectRatioId,
  type ChannelState,
  type CreativeVersion,
} from '@starticks/shared';
import { ApiError, body, parse } from '../http';
import { newId } from '../ids';
import type { StoredUser } from '../store/types';
import { dollars, label, type AdsEngine } from './engine';
import { AdReports } from './reporting';
import { AdServer } from './serving';

type Env = { Variables: { user: StoredUser | null } };
type C = Context<Env>;

export interface AdRouteDeps {
  ads: AdsEngine;
  requireUser: (c: C) => StoredUser;
  requireOrganizer: (c: C) => StoredUser;
  requireAdmin: (c: C) => StoredUser;
}

/** Admins hold finance / moderation / ops permissions. Admins without an explicit list (existing admins) have all three. */
export const hasPermission = (u: StoredUser, p: AdminPermission) => u.role === 'admin' && (!u.adminPermissions || u.adminPermissions.includes(p));

const today = (d: Date) => d.toISOString().slice(0, 10);

export function registerAds(app: Hono<Env>, d: AdRouteDeps) {
  const { ads, requireUser, requireOrganizer, requireAdmin } = d;
  const server = new AdServer(ads);
  const reports = new AdReports(ads);
  const iso = () => ads.iso();
  const need = (c: C, p: AdminPermission) => {
    const u = requireAdmin(c);
    if (!hasPermission(u, p)) throw new ApiError(403, `This needs the ${p} permission`);
    return u;
  };
  const enabled = () => {
    if (!ads.d.flags.enabled) throw new ApiError(404, 'Not found');
  };

  /** Organization-level access: the organizer account owns its campaigns. */
  const owned = async (c: C, id: string) => {
    const u = requireOrganizer(c);
    const camp = await ads.store.getCampaign(id);
    if (!camp || camp.orgId !== u.id) throw new ApiError(404, 'Campaign not found');
    return { u, camp };
  };

  /* ====================================================================== Validation & drafts */

  const checkCreative = (cr: z.infer<typeof CreativeInput>, channels: { channel: AdChannel; enabled: boolean; positions: string[] }[]) => {
    const issues: Record<string, string> = {};
    for (const [k, img] of Object.entries(cr.images) as [AspectRatioId, { width: number; height: number } | undefined][]) {
      if (!img) continue;
      const err = validateAspect(k, img);
      if (err) issues[`creative.images.${k}`] = err;
    }
    const meta = channels.filter((x) => x.enabled && isMetaChannel(x.channel));
    if (meta.length && !cr.images.square && !cr.images.portrait) issues['creative.images.square'] = 'Facebook and Instagram feeds need a square (1:1) or portrait (4:5) image';
    if (meta.some((x) => x.positions.some((p) => p === 'story' || p === 'reels')) && !cr.images.vertical) issues['creative.images.vertical'] = 'Stories and Reels need a vertical (9:16) image, or turn those placements off';
    return issues;
  };

  const buildDraft = async (u: StoredUser, input: z.infer<typeof CampaignInput>, existing?: AdCampaign): Promise<AdCampaign> => {
    const e = await ads.d.store.getEvent(input.eventId);
    if (!e || e.organizerId !== u.id) throw new ApiError(404, 'Event not found');
    const issues: Record<string, string> = {};
    const start = Date.parse(input.schedule.start);
    const end = Date.parse(input.schedule.end);
    if (end <= start) issues['schedule.end'] = 'End after the start date';
    if (end > Date.parse(e.startsAt)) issues['schedule.end'] = 'The campaign must end before your event starts';
    if (start < ads.d.now().getTime() - 3_600_000 && !existing) issues['schedule.start'] = 'Start today or later';
    const days = Math.ceil((end - start) / 86_400_000);
    const wanted = input.channels.filter((x) => x.enabled).map((x) => x.channel);
    let funding: AdCampaign['funding'];
    let alloc = { starticks: 0, meta: 0 };
    if (input.funding.model === 'prepaid') {
      const snap = existing?.funding.model === 'prepaid' && existing.funding.payments.some((p) => p.status === 'paid') ? existing.funding.package : await ads.snapshot(input.funding.packageKey, input.funding.priceCents);
      const pkg = (await ads.latestPackages(true)).find((p) => p.key === snap.key)!;
      if (days < pkg.minDays || days > pkg.maxDays) issues['schedule.end'] = `${snap.name} runs for ${pkg.minDays}–${pkg.maxDays} days`;
      for (const ch of wanted) if (!snap.channels.includes(ch)) issues.channels = `${snap.name} doesn’t include ${label(ch)}`;
      if (wanted.some(isMetaChannel) && !snap.allocation.meta) issues.channels = `${snap.name} doesn’t include social ads`;
      // Never charge for media that can't run.
      if (snap.allocation.meta && !wanted.some(isMetaChannel)) issues.channels = `${snap.name} includes Facebook and Instagram budget. Turn on at least one, or choose Marketplace Boost.`;
      if (snap.allocation.starticks && !wanted.includes('starticks')) issues.channels = `${snap.name} includes Starticks placements. Keep them on so that budget is used.`;
      funding = { model: 'prepaid', package: snap, payments: existing?.funding.model === 'prepaid' ? existing.funding.payments : [] };
      alloc = { starticks: snap.allocation.starticks, meta: snap.allocation.meta };
    } else {
      if (wanted.some((ch) => ch !== 'starticks')) issues.channels = 'Pay-from-sales campaigns run on Starticks placements only';
      funding = { model: 'postpaid', capCents: input.funding.capCents };
      alloc = { starticks: input.funding.capCents, meta: 0 };
    }
    if (!wanted.length) issues.channels = 'Turn on at least one channel';
    if (input.metaBudgetMode === 'split' && !(wanted.includes('facebook') && wanted.includes('instagram'))) issues.metaBudgetMode = 'Split budgets need both Facebook and Instagram';
    Object.assign(issues, checkCreative(input.creative, input.channels));
    if (Object.keys(issues).length) throw new ApiError(400, Object.values(issues)[0]!, issues);
    const metaChannels = wanted.filter(isMetaChannel);
    const fbShare = input.metaBudgetMode === 'split' ? Math.round((alloc.meta * input.metaSplitFacebookBps) / 10_000) : metaChannels.length === 2 ? Math.round(alloc.meta / 2) : alloc.meta;
    const budgetFor = (ch: AdChannel) => (ch === 'starticks' ? alloc.starticks : ch === 'facebook' ? (metaChannels.includes('facebook') ? fbShare : 0) : metaChannels.length === 2 ? alloc.meta - fbShare : alloc.meta);
    const channels: ChannelState[] = (['starticks', 'facebook', 'instagram'] as AdChannel[])
      .filter((ch) => input.channels.some((x) => x.channel === ch))
      .map((ch) => {
        const cfg = input.channels.find((x) => x.channel === ch)!;
        const prev = existing?.channels.find((x) => x.channel === ch);
        return {
          channel: ch,
          enabled: cfg.enabled,
          status: prev?.status ?? 'draft',
          budgetCents: cfg.enabled ? budgetFor(ch) : 0,
          positions: cfg.positions,
          placements: ch === 'starticks' ? cfg.placements : [],
          reportingLagHours: isMetaChannel(ch) ? 6 : 0,
          updatedAt: iso(),
        };
      });
    const creatives: CreativeVersion[] = existing?.creatives ?? [];
    const last = creatives[creatives.length - 1];
    const changed = !last || JSON.stringify({ ...last, id: 0, version: 0, review: 0, createdAt: 0, createdBy: 0, reviewReason: 0, reviewedAt: 0, reviewedBy: 0 }) !== JSON.stringify({ ...input.creative, id: 0, version: 0, review: 0, createdAt: 0, createdBy: 0, reviewReason: 0, reviewedAt: 0, reviewedBy: 0 });
    if (changed) creatives.push({ ...input.creative, id: newId(), version: (last?.version ?? 0) + 1, review: 'pending', createdAt: iso(), createdBy: u.email });
    return {
      id: existing?.id ?? newId(),
      orgId: u.id,
      eventId: e.id,
      eventTitle: e.title,
      name: input.name,
      objective: input.objective,
      status: existing?.status ?? 'draft',
      funding,
      schedule: input.schedule,
      targeting: { ...input.targeting, cities: input.targeting.cities.length || input.targeting.radius ? input.targeting.cities : e.venue?.city ? [e.venue.city] : [], categories: input.targeting.categories.length ? input.targeting.categories : [e.category] },
      channels,
      metaBudgetMode: input.metaBudgetMode,
      metaSplitFacebookBps: input.metaSplitFacebookBps,
      creatives,
      liveCreativeId: existing?.liveCreativeId,
      linkId: existing?.linkId ?? newId(),
      createdAt: existing?.createdAt ?? iso(),
      updatedAt: iso(),
      version: existing ? existing.version : 0,
    };
  };

  /** Media allocation must clear Meta's account minimums for the objective and schedule before anyone is charged. */
  const providerCheck = async (camp: AdCampaign) => {
    const meta = camp.channels.filter((x) => x.enabled && isMetaChannel(x.channel));
    if (!meta.length) return { ok: true, issues: [] as string[] };
    if (!ads.socialAvailable()) return { ok: false, issues: ['Facebook and Instagram ads are coming soon. Turn them off to continue with Starticks placements.'] };
    const controls = await ads.controls();
    const issues: string[] = [];
    for (const m of meta) if (controls.killed[m.channel]) issues.push(`${label(m.channel)} ads are temporarily unavailable. Turn ${label(m.channel)} off to continue.`);
    const spec = ads.metaSpec({ ...camp, liveCreativeId: camp.creatives[camp.creatives.length - 1]!.id });
    const v = await ads.d.meta.validate(spec);
    return { ok: !issues.length && v.ok, issues: [...issues, ...v.issues], minDailyCents: v.minDailyCents, days: v.days };
  };

  /* ====================================================================== Organizer: catalogue */

  app.get('/organizer/ads/packages', async (c) => {
    enabled();
    requireOrganizer(c);
    return c.json({ packages: await ads.latestPackages(), aspectRatios: ASPECT_RATIOS, placements: (await ads.placements()).filter((p) => p.enabled).map((p) => p.placement), controls: (await ads.controls()).killed, socialAvailable: ads.socialAvailable(), mode: { payments: ads.d.payments?.mode ?? 'off', meta: ads.d.flags.metaLive ? 'live' : ads.d.flags.metaFixture ? 'test' : 'off' } });
  });

  app.post('/organizer/ads/validate', async (c) => {
    enabled();
    const u = requireOrganizer(c);
    const input = parse(CampaignInput, await body(c));
    const draft = await buildDraft(u, input);
    return c.json(await providerCheck(draft));
  });

  app.get('/organizer/ads/audience', async (c) => {
    requireOrganizer(c);
    const cities = (c.req.query('cities') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const categories = (c.req.query('categories') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    return c.json(await reports.audienceEstimate({ cities, categories, ageMin: 18 }));
  });

  /* ====================================================================== Organizer: campaigns */

  app.get('/organizer/ads/campaigns', async (c) => {
    enabled();
    const u = requireOrganizer(c);
    const q = c.req.query();
    const from = q.from ?? '2000-01-01';
    const to = q.to ?? today(ads.d.now());
    let list = await ads.store.listOrgCampaigns(u.id);
    if (q.eventId) list = list.filter((x) => x.eventId === q.eventId);
    if (q.status) list = list.filter((x) => x.status === q.status);
    if (q.objective) list = list.filter((x) => x.objective === q.objective);
    if (q.channel) list = list.filter((x) => x.channels.some((ch) => ch.enabled && ch.channel === q.channel));
    const rows = await Promise.all(
      list.map(async (camp) => {
        const perf = await reports.performance(camp, from, to, q.compare === '1');
        const funds = await ads.funds(camp);
        return {
          id: camp.id,
          name: camp.name,
          eventId: camp.eventId,
          eventTitle: camp.eventTitle,
          status: camp.status,
          objective: camp.objective,
          tier: camp.funding.model === 'prepaid' ? camp.funding.package.name : 'Pay from sales',
          schedule: camp.schedule,
          channels: camp.channels.filter((x) => x.enabled).map((x) => ({ channel: x.channel, status: x.status, reason: x.reason })),
          approvedBudgetCents: funds.channels.reduce((n, x) => n + x.approved, 0) || camp.channels.reduce((n, x) => n + x.budgetCents, 0),
          spendCents: perf.totals.spendCents,
          impressions: perf.totals.impressions,
          clicks: perf.totals.clicks,
          attributedOrders: perf.totals.netAttributedOrders,
          costPerOrderCents: perf.totals.costPerOrderCents,
          previous: perf.previous,
        };
      }),
    );
    return c.json(rows);
  });

  app.post('/organizer/ads/campaigns', async (c) => {
    enabled();
    const u = requireOrganizer(c);
    const input = parse(CampaignInput, await body(c));
    const camp = await buildDraft(u, input);
    camp.version = 1;
    await ads.store.putCampaign(camp);
    await ads.activity(camp, u.email, 'created', `Draft created (${camp.funding.model === 'prepaid' ? camp.funding.package.name : 'pay from sales'})`);
    return c.json(camp, 201);
  });

  app.get('/organizer/ads/campaigns/:id', async (c) => {
    const { camp } = await owned(c, c.req.param('id'));
    const [funds, experiment] = await Promise.all([ads.funds(camp), reports.experimentResult(camp)]);
    const jobs = (await ads.store.listJobs(camp.id)).filter((j) => j.status === 'pending' || j.status === 'failed').map((j) => ({ type: j.type, status: j.status, channel: j.channel, runAt: j.runAt, lastError: j.lastError?.message }));
    const actions: string[] = [];
    if (camp.status === 'draft') actions.push('Review and submit your campaign');
    if (camp.status === 'awaiting_payment') actions.push('Complete payment to send your campaign for review');
    for (const ch of camp.channels.filter((x) => x.enabled && x.action)) actions.push(`${label(ch.channel)}: ${ch.action}`);
    const rem = funds.channels.reduce((n, x) => n + x.remaining, 0);
    const appr = funds.channels.reduce((n, x) => n + x.approved, 0);
    if (camp.status === 'active' && appr && rem < appr * 0.1) actions.push('Budget almost spent: top up to keep delivering');
    return c.json({ campaign: camp, funds, experimentResult: experiment, jobs, actions });
  });

  app.put('/organizer/ads/campaigns/:id', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    if (!['draft', 'awaiting_payment'].includes(camp.status)) throw new ApiError(409, 'Only drafts can be fully edited. Use Creative to change the ad, or Billing to add budget.');
    const input = parse(CampaignInput, await body(c));
    const next = await buildDraft(u, input, camp);
    next.version = camp.version + 1;
    await ads.store.putCampaign(next);
    await ads.activity(next, u.email, 'edited', 'Draft edited');
    return c.json(next);
  });

  /** New creative version (needs review again; the approved version keeps delivering meanwhile). */
  app.post('/organizer/ads/campaigns/:id/creatives', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    if (['ended', 'canceled'].includes(camp.status)) throw new ApiError(409, 'This campaign has ended');
    const input = parse(CreativeInput, await body(c));
    const issues = checkCreative(input, camp.channels);
    if (Object.keys(issues).length) throw new ApiError(400, Object.values(issues)[0]!, issues);
    const next = await ads.mutate(camp.id, (cur) => {
      cur.creatives.push({ ...input, id: newId(), version: (cur.creatives[cur.creatives.length - 1]?.version ?? 0) + 1, review: 'pending', createdAt: iso(), createdBy: u.email });
      for (const st of cur.channels) if (st.enabled && st.status === 'rejected') ads.setChannel(cur, st.channel, { status: 'pending_review', reason: 'New version submitted for review' });
    });
    await ads.activity(next, u.email, 'edited', `Creative version ${next.creatives[next.creatives.length - 1]!.version} submitted for review`);
    return c.json(next, 201);
  });

  app.get('/organizer/ads/import/:eventId', async (c) => {
    const u = requireOrganizer(c);
    const e = await ads.d.store.getEvent(c.req.param('eventId'));
    if (!e || e.organizerId !== u.id) throw new ApiError(404, 'Event not found');
    return c.json({ headline: e.title.slice(0, 40), primaryText: (e.summary || e.description || e.title).slice(0, 500), cta: 'BUY_TICKETS', imageUrl: e.coverUrl, city: e.venue?.city, category: e.category, startsAt: e.startsAt });
  });

  /** Submit: prepaid → validated against provider minimums, then Stripe Checkout. Postpaid → explicit authorization. */
  app.post('/organizer/ads/campaigns/:id/submit', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    if (!['draft', 'awaiting_payment'].includes(camp.status)) throw new ApiError(409, 'Already submitted');
    if (!(u.isDemo || u.organizerVerification === 'approved')) throw new ApiError(403, 'Verify your organizer account before running ads.', { verification: u.organizerVerification ?? 'unverified' });
    const e = await ads.d.store.getEvent(camp.eventId);
    if (!e || e.status !== 'published') throw new ApiError(400, 'Publish your event before promoting it');
    const check = await providerCheck(camp);
    if (!check.ok) throw new ApiError(400, check.issues[0]!, { provider: check.issues.join(' ') });
    if (camp.funding.model === 'postpaid') {
      const { consent } = parse(z.object({ consent: z.literal(true, { message: 'Confirm the spending limit' }) }), await body(c));
      void consent;
      const next = await ads.mutate(camp.id, (cur) => {
        if (cur.funding.model === 'postpaid') Object.assign(cur.funding, { authorizedAt: iso(), authorizedBy: u.email });
        cur.status = 'in_review';
        cur.submittedAt = iso();
        for (const st of cur.channels) if (st.enabled) Object.assign(st, { status: 'pending_review', updatedAt: iso() });
      });
      await ads.activity(next, u.email, 'submitted', `Submitted with a ${dollars(next.funding.model === 'postpaid' ? next.funding.capCents : 0)} limit deducted from ticket sales`);
      return c.json({ campaign: next });
    }
    const pending = camp.funding.payments.find((p) => p.kind === 'package' && p.status === 'pending');
    if (pending?.checkoutUrl) return c.json({ campaign: camp, checkoutUrl: pending.checkoutUrl });
    const a = camp.funding.package.allocation;
    const p = await ads.startPayment(camp, 'package', { starticks: a.starticks, meta: a.meta, fee: a.fee }, u.email);
    const next = await ads.mutate(camp.id, (cur) => {
      cur.status = 'awaiting_payment';
      cur.submittedAt = iso();
    });
    await ads.activity(next, u.email, 'submitted', 'Submitted; waiting for payment');
    return c.json({ campaign: next, checkoutUrl: p.checkoutUrl });
  });

  /** Payment retry after a failed/expired checkout. */
  app.post('/organizer/ads/campaigns/:id/retry-payment', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    if (camp.funding.model !== 'prepaid' || camp.status !== 'awaiting_payment') throw new ApiError(409, 'Nothing to pay');
    const a = camp.funding.package.allocation;
    const p = await ads.startPayment(camp, 'package', { starticks: a.starticks, meta: a.meta, fee: a.fee }, u.email);
    return c.json({ checkoutUrl: p.checkoutUrl });
  });

  app.post('/organizer/ads/campaigns/:id/topups', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    if (camp.funding.model !== 'prepaid') throw new ApiError(400, 'Top-ups are for prepaid campaigns');
    if (['ended', 'canceled', 'draft', 'awaiting_payment'].includes(camp.status)) throw new ApiError(409, 'Top-ups are available once the campaign is paid and before it ends');
    const input = parse(TopUpInput, await body(c));
    if (!input.amounts.starticks && !input.amounts.meta) throw new ApiError(400, 'Choose an amount');
    if (input.amounts.meta && !camp.channels.some((x) => x.enabled && isMetaChannel(x.channel))) throw new ApiError(400, 'This campaign has no social channels');
    if (input.amounts.starticks && !camp.channels.some((x) => x.enabled && x.channel === 'starticks')) throw new ApiError(400, 'This campaign has no Starticks placements');
    const total = input.amounts.starticks + input.amounts.meta;
    const p = await ads.startPayment(camp, 'topup', { ...input.amounts, fee: 0 }, u.email, { at: iso(), by: u.email, text: `I authorise Starticks to charge ${dollars(total)} to add budget: Starticks ${dollars(input.amounts.starticks)}, Facebook & Instagram ${dollars(input.amounts.meta)}.` });
    return c.json({ checkoutUrl: p.checkoutUrl, payment: p }, 201);
  });

  app.post('/organizer/ads/campaigns/:id/pause', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    return c.json(await ads.pause(camp, u.email));
  });
  app.post('/organizer/ads/campaigns/:id/resume', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    return c.json(await ads.resume(camp, u.email));
  });
  app.post('/organizer/ads/campaigns/:id/channels/:channel/:action', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    const ch = c.req.param('channel') as AdChannel;
    if (!['starticks', 'facebook', 'instagram'].includes(ch)) throw new ApiError(400, 'Unknown channel');
    const action = c.req.param('action');
    if (action === 'pause') return c.json(await ads.pauseChannel(camp, ch, u.email));
    if (action === 'resume') return c.json(await ads.resumeChannel(camp, ch, u.email));
    throw new ApiError(400, 'Unknown action');
  });
  app.post('/organizer/ads/campaigns/:id/end', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    return c.json(await ads.end(camp, u.email, 'Ended by organizer'));
  });
  app.post('/organizer/ads/campaigns/:id/duplicate', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    const start = new Date(Math.max(ads.d.now().getTime() + 3_600_000, Date.parse(camp.schedule.start)));
    const span = Date.parse(camp.schedule.end) - Date.parse(camp.schedule.start);
    const latest = camp.creatives[camp.creatives.length - 1]!;
    const copy: AdCampaign = {
      ...structuredClone(camp),
      id: newId(),
      name: `${camp.name} (copy)`.slice(0, 80),
      status: 'draft',
      funding: camp.funding.model === 'prepaid' ? { model: 'prepaid', package: await ads.snapshot(camp.funding.package.key, camp.funding.package.priceCents), payments: [] } : { model: 'postpaid', capCents: camp.funding.capCents },
      schedule: { start: start.toISOString(), end: new Date(start.getTime() + span).toISOString() },
      channels: camp.channels.map((x) => ({ ...x, status: 'draft', reason: undefined, action: undefined, provider: undefined, lastSyncAt: undefined, updatedAt: iso() })),
      creatives: [{ ...latest, id: newId(), version: 1, review: 'pending', reviewReason: undefined, reviewedAt: undefined, reviewedBy: undefined, createdAt: iso(), createdBy: u.email }],
      liveCreativeId: undefined,
      experiment: undefined,
      metaObjects: undefined,
      linkId: newId(),
      submittedAt: undefined,
      endedAt: undefined,
      settledAt: undefined,
      endReason: undefined,
      createdAt: iso(),
      updatedAt: iso(),
      version: 1,
    };
    await ads.store.putCampaign(copy);
    await ads.activity(copy, u.email, 'created', `Duplicated from “${camp.name}”`);
    return c.json(copy, 201);
  });

  app.get('/organizer/ads/campaigns/:id/performance', async (c) => {
    const { camp } = await owned(c, c.req.param('id'));
    const from = c.req.query('from') ?? camp.schedule.start.slice(0, 10);
    const to = c.req.query('to') ?? today(ads.d.now());
    return c.json(await reports.performance(camp, from, to, c.req.query('compare') === '1'));
  });

  app.get('/organizer/ads/campaigns/:id/billing', async (c) => {
    const { camp } = await owned(c, c.req.param('id'));
    const [funds, ledger] = await Promise.all([ads.funds(camp), ads.store.listLedger(camp.id)]);
    return c.json({
      funding: camp.funding.model,
      package: camp.funding.model === 'prepaid' ? camp.funding.package : undefined,
      payments: camp.funding.model === 'prepaid' ? camp.funding.payments.map(({ checkoutUrl, ...p }) => ({ ...p, checkoutUrl: p.status === 'pending' ? checkoutUrl : undefined })) : [],
      funds,
      ledger: ledger.filter((e) => e.type !== 'overage_review').map(({ idempotencyKey: _k, ...e }) => e),
      absorbedByStarticksCents: ledger.filter((e) => e.type === 'overage_review').reduce((n, e) => n + e.amountCents, 0),
      settledAt: camp.settledAt,
    });
  });

  /** Printable HTML receipt (the app fetches it with the session token and offers it as a download). */
  app.get('/organizer/ads/campaigns/:id/receipts/:paymentId', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    if (camp.funding.model !== 'prepaid') throw new ApiError(404, 'Receipt not found');
    const p = camp.funding.payments.find((x) => x.id === c.req.param('paymentId') && x.status === 'paid');
    if (!p) throw new ApiError(404, 'Receipt not found');
    const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
    const row = (k: string, v: number) => (v ? `<tr><td>${esc(k)}</td><td style="text-align:right">${dollars(v)}</td></tr>` : '');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Starticks receipt ${esc(p.id)}</title><style>body{font:14px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;color:#111}h1{font-size:22px}table{width:100%;border-collapse:collapse}td{padding:8px 0;border-bottom:1px solid #eee}.t td{font-weight:700;border-top:2px solid #111}</style></head><body>
<h1>Receipt</h1><p>Starticks, Inc. · 228 Park Avenue S, New York, NY 10017</p>
<p><strong>Billed to:</strong> ${esc(u.organizerName ?? u.name)} (${esc(u.email)})<br><strong>Campaign:</strong> ${esc(camp.name)} · ${esc(camp.eventTitle)}<br><strong>Package:</strong> ${esc(camp.funding.package.name)} (v${camp.funding.package.version})<br><strong>Paid:</strong> ${esc(new Date(p.paidAt!).toUTCString())}<br><strong>Reference:</strong> ${esc(p.id)}</p>
<table>${row('Starticks placements (media)', p.amounts.starticks)}${row('Facebook & Instagram (media)', p.amounts.meta)}${row('Service fee', p.amounts.fee)}<tr class="t"><td>Total (USD)</td><td style="text-align:right">${dollars(p.totalCents)}</td></tr>${p.refundedCents ? `<tr><td>Refunded</td><td style="text-align:right">−${dollars(p.refundedCents)}</td></tr>` : ''}</table>
<p style="color:#555;font-size:12px">Media budgets are spent on delivery only. Unused media is ${camp.funding.package.unusedMedia === 'credit' ? 'kept as Starticks Ads credit' : 'refunded to your card'} after settlement under package terms ${esc(camp.funding.package.termsVersion)}.</p></body></html>`;
    return c.body(html, 200, { 'content-type': 'text/html; charset=utf-8', 'content-disposition': `attachment; filename="starticks-receipt-${p.id}.html"` });
  });

  app.get('/organizer/ads/campaigns/:id/activity', async (c) => {
    const { camp } = await owned(c, c.req.param('id'));
    return c.json(await ads.store.listActivity(camp.id));
  });

  app.put('/organizer/ads/campaigns/:id/experiment', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    const x = await reports.setExperiment(camp, parse(ExperimentInput, await body(c)));
    const next = await ads.mutate(camp.id, (cur) => {
      cur.experiment = x;
    });
    await ads.activity(next, u.email, 'experiment', `Experiment started: ${x.changedVariable} (${x.primaryMetric})`);
    return c.json(next);
  });
  app.delete('/organizer/ads/campaigns/:id/experiment', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    const result = await reports.experimentResult(camp);
    const next = await ads.mutate(camp.id, (cur) => {
      if (cur.experiment) Object.assign(cur.experiment, { status: 'ended', result, end: iso() });
    });
    await ads.activity(next, u.email, 'experiment', `Experiment ended${result ? ` (${result.state})` : ''}`);
    return c.json(next);
  });

  app.get('/organizer/ads/campaigns/:id/suggestions', async (c) => {
    const { camp } = await owned(c, c.req.param('id'));
    return c.json(await reports.suggestions(camp));
  });
  /** Applying a budget change needs explicit consent unless the organizer's saved rule covers it. */
  app.post('/organizer/ads/campaigns/:id/suggestions/:sid/apply', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    const s = (await reports.suggestions(camp)).items.find((x) => x.id === c.req.param('sid'));
    if (!s) throw new ApiError(404, 'Suggestion not found');
    const { consent } = parse(z.object({ consent: z.boolean().optional() }), await c.req.json().catch(() => ({})));
    if (s.change) {
      if (s.requiresApproval && !consent) throw new ApiError(400, 'Confirm the budget change to apply it', { consent: 'required' });
      const { from, to, amountCents } = s.change;
      await ads.ledger(camp, { type: 'media_reserve', channel: from, amountCents: -amountCents, source: 'admin', note: `Moved to ${label(to)} (${s.requiresApproval ? 'approved by organizer' : 'auto-rule'})`, createdBy: u.email, idempotencyKey: `${camp.id}:shift:${s.id}:${from}` });
      await ads.ledger(camp, { type: 'media_reserve', channel: to, amountCents, source: 'admin', note: `Moved from ${label(from)}`, createdBy: u.email, idempotencyKey: `${camp.id}:shift:${s.id}:${to}` });
      await ads.mutate(camp.id, (cur) => {
        cur.channels.find((x) => x.channel === from)!.budgetCents -= amountCents;
        cur.channels.find((x) => x.channel === to)!.budgetCents += amountCents;
        cur.dismissedSuggestions = [...(cur.dismissedSuggestions ?? []), s.id];
      });
      await ads.enqueue('update_budget', camp.id);
      await ads.activity(camp, u.email, 'budget', `Moved ${dollars(amountCents)} from ${label(from)} to ${label(to)}`);
    } else {
      await ads.mutate(camp.id, (cur) => {
        cur.dismissedSuggestions = [...(cur.dismissedSuggestions ?? []), s.id];
      });
      await ads.activity(camp, u.email, 'suggestion', `Marked “${s.title}” as done`);
    }
    return c.json({ ok: true });
  });
  app.post('/organizer/ads/campaigns/:id/suggestions/:sid/dismiss', async (c) => {
    const { camp } = await owned(c, c.req.param('id'));
    await ads.mutate(camp.id, (cur) => {
      cur.dismissedSuggestions = [...(cur.dismissedSuggestions ?? []), c.req.param('sid')];
    });
    return c.json({ ok: true });
  });
  app.put('/organizer/ads/campaigns/:id/auto-rule', async (c) => {
    const { u, camp } = await owned(c, c.req.param('id'));
    const rule = parse(z.object({ allowMetaReallocationBps: z.number().int().min(0).max(5000) }).nullable(), await body(c));
    const next = await ads.mutate(camp.id, (cur) => {
      cur.autoRule = rule ?? undefined;
    });
    await ads.activity(next, u.email, 'budget', rule ? `Automatic reallocation between Facebook and Instagram allowed up to ${rule.allowMetaReallocationBps / 100}%` : 'Automatic reallocation turned off');
    return c.json(next);
  });

  /* ====================================================================== Public: serving & tracking */

  const viewer = (c: C) =>
    AdServer.viewerKey(c.get('user')?.id, c.req.header('x-viewer-id'), c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? '', c.req.header('user-agent') ?? '');

  app.get('/ads/serve', async (c) => {
    const placement = c.req.query('placement') as (typeof STARTICKS_PLACEMENTS)[number];
    if (!STARTICKS_PLACEMENTS.includes(placement)) throw new ApiError(400, 'Unknown placement');
    const units = await server.serve({
      placement,
      viewerKey: viewer(c),
      userId: c.get('user')?.id,
      q: c.req.query('q')?.slice(0, 100),
      city: c.req.query('city')?.slice(0, 80),
      category: c.req.query('category')?.slice(0, 40),
      eventId: c.req.query('eventId')?.slice(0, 40),
    });
    return c.json(units, 200, { 'cache-control': 'no-store' });
  });

  app.post('/ads/impressions', async (c) => {
    const { tokens } = parse(ImpressionReportInput, await body(c));
    return c.json(await server.impressions(tokens, viewer(c), c.get('user')?.id, c.req.header('user-agent') ?? ''));
  });

  app.get('/ads/c/:token', async (c) => {
    const to = await server.click(c.req.param('token'), viewer(c), c.get('user')?.id);
    return c.redirect(to ?? ads.d.site, 302);
  });

  app.get('/ads/m/:token', async (c) => {
    const to = await server.metaClick(c.req.param('token'), c.req.query('src'), c.req.query('pl'), viewer(c), c.get('user')?.id);
    return c.redirect(to ?? ads.d.site, 302);
  });

  /** Pixel config for the web app (only when the flag is on and a Pixel is configured; consent still required client-side). */
  app.get('/ads/config', (c) => c.json({ pixelId: ads.d.flags.pixel && ads.d.meta.cfg.pixelId ? ads.d.meta.cfg.pixelId : null, sponsoredLabel: 'Sponsored' }));

  /* ====================================================================== Admin */

  app.get('/admin/ads/overview', async (c) => {
    requireAdmin(c);
    const all = await ads.store.listAllCampaigns();
    const ledger = await ads.store.listAllLedger();
    const sum = (t: string) => ledger.filter((e) => e.type === t).reduce((n, e) => n + e.amountCents, 0);
    return c.json({
      campaigns: { total: all.length, active: all.filter((x) => x.status === 'active').length, inReview: all.filter((x) => x.status === 'in_review').length, awaitingPayment: all.filter((x) => x.status === 'awaiting_payment').length },
      money: { cashReceived: sum('cash_received'), fees: sum('service_fee'), mediaSpend: sum('media_spend') + sum('adjustment'), refunds: sum('refund'), overageAbsorbed: sum('overage_review'), credits: sum('credit') },
      pendingSettlement: all.filter((x) => x.status === 'ended' && !x.settledAt && x.funding.model === 'prepaid').length,
      health: await ads.health(),
      controls: await ads.controls(),
      flags: ads.d.flags,
    });
  });

  app.get('/admin/ads/packages', async (c) => {
    requireAdmin(c);
    return c.json({ latest: await ads.latestPackages(true), versions: (await ads.packages()).sort((a, b) => a.key.localeCompare(b.key) || b.version - a.version) });
  });
  /** Editing a package creates a new immutable version; campaigns keep the snapshot they bought. */
  app.post('/admin/ads/packages', async (c) => {
    const u = need(c, 'finance');
    const input = parse(AdPackageInput, await body(c));
    const versions = (await ads.packages()).filter((p) => p.key === input.key);
    const version = Math.max(0, ...versions.map((p) => p.version)) + 1;
    const p = ads.packageVersion(input, version, u.email);
    await ads.store.putPackage(p);
    await ads.audit(u.email, 'finance', 'package.version', p.key, versions.find((x) => x.version === version - 1), p, (await c.req.json().catch(() => ({}))).reason);
    return c.json(p, 201);
  });

  app.get('/admin/ads/placements', async (c) => {
    requireAdmin(c);
    return c.json(await ads.placements());
  });
  app.put('/admin/ads/placements', async (c) => {
    const u = need(c, 'ops');
    const list = parse(z.array(PlacementConfigInput).length(4), await body(c));
    await ads.setPlacements(list, u.email);
    return c.json(list);
  });

  app.get('/admin/ads/controls', async (c) => {
    requireAdmin(c);
    return c.json(await ads.controls());
  });
  app.put('/admin/ads/controls', async (c) => {
    const u = need(c, 'ops');
    const input = parse(z.object({ killed: z.object({ starticks: z.boolean(), facebook: z.boolean(), instagram: z.boolean() }), reason: z.string().trim().min(5, 'Say why').max(300) }), await body(c));
    return c.json(await ads.setControls(input.killed, u.email, input.reason));
  });

  app.get('/admin/ads/provider', async (c) => {
    requireAdmin(c);
    return c.json(await ads.health());
  });
  app.post('/admin/ads/provider/check', async (c) => {
    const u = need(c, 'ops');
    const r = await ads.d.meta.health();
    if (r.ok) await ads.recordProviderSuccess();
    await ads.audit(u.email, 'ops', 'provider.check', 'meta', undefined, r);
    return c.json({ ...r, health: await ads.health() });
  });

  /** Creative moderation queue: paid (or authorised) campaigns with a creative version awaiting review. */
  app.get('/admin/ads/moderation', async (c) => {
    need(c, 'moderation');
    const all = await ads.store.listAllCampaigns();
    return c.json(
      all
        .filter((x) => ads.funded(x) && x.creatives.some((v) => v.review === 'pending'))
        .map((x) => ({ campaign: x, pending: x.creatives.filter((v) => v.review === 'pending'), live: x.creatives.find((v) => v.id === x.liveCreativeId) })),
    );
  });
  app.post('/admin/ads/campaigns/:id/review', async (c) => {
    const u = need(c, 'moderation');
    const input = parse(z.discriminatedUnion('decision', [z.object({ decision: z.literal('approve'), creativeId: z.string() }), z.object({ decision: z.literal('reject'), creativeId: z.string(), reason: z.string().trim().min(10, 'Tell the organizer what to change').max(500) })]), await body(c));
    const camp = await ads.store.getCampaign(c.req.param('id'));
    if (!camp) throw new ApiError(404, 'Campaign not found');
    const v = camp.creatives.find((x) => x.id === input.creativeId);
    if (!v) throw new ApiError(404, 'Creative not found');
    const next = await ads.mutate(camp.id, (cur) => {
      const cv = cur.creatives.find((x) => x.id === input.creativeId)!;
      Object.assign(cv, { review: input.decision === 'approve' ? 'approved' : 'rejected', reviewReason: input.decision === 'reject' ? input.reason : undefined, reviewedBy: u.email, reviewedAt: iso() });
      if (input.decision === 'approve') {
        const replacing = cur.liveCreativeId && cur.liveCreativeId !== cv.id;
        cur.liveCreativeId = cv.id;
        // A newer approved creative on live Meta delivery: new creative + ads are provisioned (paused), then swapped in.
        if (replacing && cur.metaObjects?.creativeId) {
          cur.metaObjects = { ...cur.metaObjects, imageHash: undefined, creativeId: undefined, ads: {}, retiredAds: [...(cur.metaObjects.retiredAds ?? []), ...Object.values(cur.metaObjects.ads).filter((x): x is string => !!x)] };
          for (const st of cur.channels) if (st.enabled && isMetaChannel(st.channel) && !['ended', 'paused', 'pause_requested'].includes(st.status)) ads.setChannel(cur, st.channel, { status: 'provisioning' });
        }
      } else if (cur.liveCreativeId) {
        // A newer version was rejected: channels waiting on it go back to their previous rejected state with the reason.
        for (const st of cur.channels) if (st.enabled && st.reason === 'New version submitted for review') ads.setChannel(cur, st.channel, { status: 'rejected', reason: input.reason, action: 'Edit the creative and submit a new version.' });
      } else if (!cur.liveCreativeId) {
        for (const st of cur.channels) if (st.enabled) ads.setChannel(cur, st.channel, { status: 'rejected', reason: input.reason, action: 'Edit the creative and submit a new version.' });
        cur.status = 'rejected';
      }
    });
    await ads.audit(u.email, 'moderation', `creative.${input.decision}`, `${camp.id}/${v.id}`, { review: v.review }, { review: input.decision }, input.decision === 'reject' ? input.reason : undefined);
    await ads.activity(next, u.email, 'review', input.decision === 'approve' ? `Creative version ${v.version} approved by Starticks` : `Creative version ${v.version} needs changes: ${input.reason}`);
    if (input.decision === 'approve') {
      await ads.afterApproval(next);
      if (next.metaObjects && !next.metaObjects.creativeId && next.channels.some((x) => x.status === 'provisioning')) await ads.enqueue('provision', next.id);
    }
    return c.json(await ads.store.getCampaign(camp.id));
  });

  app.get('/admin/ads/campaigns', async (c) => {
    requireAdmin(c);
    const all = await ads.store.listAllCampaigns();
    return c.json(await Promise.all(all.map(async (x) => ({ ...x, funds: await ads.funds(x) }))));
  });
  app.get('/admin/ads/campaigns/:id', async (c) => {
    requireAdmin(c);
    const camp = await ads.store.getCampaign(c.req.param('id'));
    if (!camp) throw new ApiError(404, 'Campaign not found');
    const [funds, ledger, activity, jobs, snapshots] = await Promise.all([ads.funds(camp), ads.store.listLedger(camp.id), ads.store.listActivity(camp.id), ads.store.listJobs(camp.id), ads.store.listSnapshots(camp.id)]);
    return c.json({ campaign: camp, funds, ledger, activity, jobs, snapshots });
  });
  app.post('/admin/ads/campaigns/:id/override', async (c) => {
    const u = need(c, 'ops');
    const input = parse(z.object({ action: z.enum(['pause', 'resume', 'end']), reason: z.string().trim().min(5, 'Say why').max(300) }), await body(c));
    const camp = await ads.store.getCampaign(c.req.param('id'));
    if (!camp) throw new ApiError(404, 'Campaign not found');
    const next = input.action === 'pause' ? await ads.pause(camp, `admin:${u.email}`) : input.action === 'resume' ? await ads.resume(camp, `admin:${u.email}`) : await ads.end(camp, `admin:${u.email}`, `Ended by Starticks: ${input.reason}`);
    await ads.audit(u.email, 'ops', `campaign.${input.action}`, camp.id, { status: camp.status }, { status: next.status }, input.reason);
    await ads.activity(next, 'Starticks', 'override', `Starticks ${input.action === 'end' ? 'ended' : input.action === 'pause' ? 'paused' : 'resumed'} this campaign: ${input.reason}`);
    return c.json(next);
  });

  /** Raw provider numbers vs normalized ledger spend, per campaign and channel. */
  app.get('/admin/ads/spend', async (c) => {
    requireAdmin(c);
    const out = [];
    for (const camp of await ads.store.listAllCampaigns()) {
      const ledger = await ads.store.listLedger(camp.id);
      const snaps = await ads.store.listSnapshots(camp.id);
      const ctr = await ads.store.getCounters(camp.id);
      for (const ch of camp.channels.filter((x) => x.enabled)) {
        const posted = ledger.filter((e) => e.channel === ch.channel && (e.type === 'media_spend' || e.type === 'adjustment')).reduce((n, e) => n + e.amountCents, 0);
        const raw = isMetaChannel(ch.channel)
          ? [...new Map(snaps.filter((s) => s.channel === ch.channel).sort((a, b) => a.version - b.version).map((s) => [s.date, s])).values()].reduce((n, s) => n + s.metrics.spendCents, 0)
          : Math.floor((ctr.find((x) => x.channel === 'starticks')?.spentMicros ?? 0) / 10_000);
        out.push({ campaignId: camp.id, campaign: camp.name, orgId: camp.orgId, channel: ch.channel, rawProviderCents: raw, postedLedgerCents: posted, differenceCents: raw - posted, snapshotVersions: snaps.filter((s) => s.channel === ch.channel).length, lastSyncAt: ch.lastSyncAt });
      }
    }
    return c.json(out);
  });

  app.get('/admin/ads/settlements', async (c) => {
    requireAdmin(c);
    const rows = [];
    for (const camp of (await ads.store.listAllCampaigns()).filter((x) => x.funding.model === 'prepaid' && ['ended', 'canceled'].includes(x.status))) {
      const funds = await ads.funds(camp);
      const job = await ads.store.getJob(`settle:${camp.id}:all`);
      rows.push({ campaignId: camp.id, campaign: camp.name, endedAt: camp.endedAt, settledAt: camp.settledAt, settleAt: job?.runAt, funds, overage: funds.channels.reduce((n, x) => n + x.overage, 0) });
    }
    return c.json(rows);
  });
  app.post('/admin/ads/campaigns/:id/settle', async (c) => {
    const u = need(c, 'finance');
    const camp = await ads.store.getCampaign(c.req.param('id'));
    if (!camp || !['ended', 'canceled'].includes(camp.status)) throw new ApiError(400, 'Only ended campaigns can be settled');
    await ads.enqueue('settle', camp.id, undefined, { runAt: ads.d.now() });
    const job = await ads.store.getJob(`settle:${camp.id}:all`);
    if (job && job.status === 'pending') await ads.store.putJob({ ...job, runAt: iso() });
    await ads.runJobs();
    await ads.audit(u.email, 'finance', 'campaign.settle', camp.id);
    return c.json(await ads.funds((await ads.store.getCampaign(camp.id))!));
  });
  app.post('/admin/ads/campaigns/:id/adjustments', async (c) => {
    const u = need(c, 'finance');
    const input = parse(LedgerAdjustmentInput, await body(c));
    const camp = await ads.store.getCampaign(c.req.param('id'));
    if (!camp) throw new ApiError(404, 'Campaign not found');
    const amount = input.direction === 'credit_organizer' ? -input.amountCents : input.amountCents;
    if (amount > 0) {
      const funds = await ads.funds(camp);
      const ch = funds.channels.find((x) => x.channel === input.channel);
      if (!ch || ch.posted + amount > ch.approved) throw new ApiError(400, 'Adjustments can’t take spend above the organizer’s approved budget');
    }
    await ads.ledger(camp, { type: 'adjustment', channel: input.channel, amountCents: amount, source: 'admin', note: input.reason, createdBy: u.email, idempotencyKey: `${camp.id}:adj:${newId()}` });
    await ads.audit(u.email, 'finance', 'ledger.adjustment', camp.id, undefined, input, input.reason);
    await ads.activity(camp, 'Starticks', 'finance', `Spend adjusted ${amount < 0 ? '−' : '+'}${dollars(Math.abs(amount))} on ${label(input.channel)}: ${input.reason}`);
    return c.json(await ads.funds(camp));
  });
  app.post('/admin/ads/campaigns/:id/refund', async (c) => {
    const u = need(c, 'finance');
    const input = parse(z.object({ amountCents: z.number().int().min(1), reason: z.string().trim().min(10).max(500) }), await body(c));
    const camp = await ads.store.getCampaign(c.req.param('id'));
    if (!camp || camp.funding.model !== 'prepaid') throw new ApiError(404, 'Campaign not found');
    const refundable = camp.funding.payments.reduce((n, p) => n + (p.status === 'paid' ? p.totalCents - p.refundedCents : 0), 0);
    if (input.amountCents > refundable) throw new ApiError(400, `At most ${dollars(refundable)} can be refunded`);
    const done = await ads.refund(camp, input.amountCents, 'admin', input.reason, u.email);
    await ads.audit(u.email, 'finance', 'payment.refund', camp.id, undefined, { amountCents: done }, input.reason);
    await ads.activity(camp, 'Starticks', 'finance', `Refunded ${dollars(done)}: ${input.reason}`);
    return c.json(await ads.funds((await ads.store.getCampaign(camp.id))!));
  });

  app.get('/admin/ads/audit', async (c) => {
    requireAdmin(c);
    return c.json(await ads.store.listAudit(Number(c.req.query('limit') ?? 200)));
  });
  app.get('/admin/ads/jobs', async (c) => {
    requireAdmin(c);
    return c.json((await ads.store.listJobs()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 300));
  });
  app.post('/admin/ads/jobs/:id/retry', async (c) => {
    const u = need(c, 'ops');
    const j = await ads.store.getJob(c.req.param('id'));
    if (!j) throw new ApiError(404, 'Job not found');
    await ads.store.putJob({ ...j, status: 'pending', runAt: iso(), attempts: 0, updatedAt: iso() });
    await ads.audit(u.email, 'ops', 'job.retry', j.id);
    return c.json(await ads.runJobs());
  });
  /** Runs the worker now (same code path as the scheduled run). */
  app.post('/admin/ads/worker/run', async (c) => {
    need(c, 'ops');
    return c.json(await ads.tick());
  });
  app.put('/admin/ads/users/:id/permissions', async (c) => {
    const u = need(c, 'ops');
    if (!(['finance', 'moderation', 'ops'] as AdminPermission[]).every((p) => hasPermission(u, p))) throw new ApiError(403, 'Only admins with every permission can change permissions');
    const perms = parse(z.object({ permissions: z.array(z.enum(['finance', 'moderation', 'ops'])) }), await body(c)).permissions;
    const target = await ads.d.store.getUser(c.req.param('id'));
    if (!target || target.role !== 'admin') throw new ApiError(404, 'Admin not found');
    await ads.d.store.updateUser(target.id, { adminPermissions: perms });
    await ads.audit(u.email, 'ops', 'admin.permissions', target.email, target.adminPermissions ?? ['finance', 'moderation', 'ops'], perms);
    return c.json({ id: target.id, permissions: perms });
  });

  return { server, reports };
}
