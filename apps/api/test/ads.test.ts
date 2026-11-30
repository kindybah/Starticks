import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { Tokens } from '../src/auth';
import { MemoryMailer } from '../src/email';
import { FakePayments } from '../src/payments';
import { MemoryMedia } from '../src/media';
import { MemoryStore } from '../src/store/memory';
import { MetaFixture } from '../src/ads/meta-fixture';
import { AdServer } from '../src/ads/serving';
import type { AdsFlags } from '../src/ads/engine';

let app: ReturnType<typeof createApp>;
let store: MemoryStore;
let payments: FakePayments;
let meta: MetaFixture;
let clock: Date;

function setup(flags: Partial<AdsFlags> = {}, metaCfg: Record<string, string> = {}) {
  clock = new Date('2027-03-01T15:00:00Z');
  store = new MemoryStore();
  payments = new FakePayments();
  meta = new MetaFixture();
  AdServer.resetCache();
  app = createApp({
    store,
    tokens: new Tokens('x'.repeat(40)),
    media: new MemoryMedia('http://localhost'),
    mailer: new MemoryMailer(),
    payments,
    emailVerification: false,
    now: () => clock,
    ads: { secret: 's'.repeat(40), graph: meta, flags, meta: metaCfg, settlementDays: 3 },
  });
}

const advance = (ms: number) => {
  clock = new Date(clock.getTime() + ms);
};
const H = 3_600_000;
const D = 24 * H;

async function call(method: string, path: string, opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const res = await app.request(`/api${path}`, {
    method,
    redirect: 'manual',
    headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...opts.headers },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json, location: res.headers.get('location') };
}
async function webhook(obj: Record<string, unknown>, type = 'checkout.session.completed') {
  const r = await app.request('/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': 't=1,v1=x' }, body: JSON.stringify({ id: `evt_${Math.random()}`, type, data: { object: obj } }) });
  expect(r.status).toBe(200);
}

async function signup(email: string, organizerName?: string) {
  const r = await call('POST', '/auth/signup', { body: { name: 'Test Person', email, password: 'password123', organizerName } });
  expect(r.status).toBe(201);
  return { token: r.json.token as string, id: r.json.user.id as string };
}
async function admin(perms?: ('finance' | 'moderation' | 'ops')[], email = 'admin@example.com') {
  const a = await signup(email);
  await store.updateUser(a.id, { role: 'admin', ...(perms ? { adminPermissions: perms } : {}) });
  return a;
}
async function createEvent(orgToken: string, opts: { capacity?: number; price?: number; city?: string; title?: string } = {}) {
  const start = new Date(clock.getTime() + 30 * D).toISOString();
  const ev = await call('POST', '/organizer/events', {
    token: orgToken,
    body: { title: opts.title ?? 'Rooftop Jazz Night', category: 'music', startsAt: start, endsAt: new Date(Date.parse(start) + 4 * H).toISOString(), format: 'in_person', venue: { name: 'Hall', city: opts.city ?? 'Austin' }, coverUrl: 'https://example.com/a.jpg', tiers: [{ name: 'GA', price: opts.price ?? 2000, capacity: opts.capacity ?? 100 }] },
  });
  expect(ev.status).toBe(201);
  expect((await call('POST', `/organizer/events/${ev.json.id}/publish`, { token: orgToken })).status).toBe(200);
  return ev.json;
}
async function organizerWithEvent(opts: { capacity?: number; price?: number; email?: string; city?: string } = {}) {
  const org = await signup(opts.email ?? 'org@example.com', 'Pulse');
  await store.updateUser(org.id, { organizerVerification: 'approved' });
  return { org, event: await createEvent(org.token, opts) };
}
const img = (w: number, h: number) => ({ url: `https://example.com/${w}x${h}.jpg`, width: w, height: h });
function campaignBody(eventId: string, o: { pkg?: string; days?: number; channels?: ('starticks' | 'facebook' | 'instagram')[]; positions?: string[]; mode?: 'shared' | 'split'; postpaidCap?: number; headline?: string } = {}) {
  const channels = o.channels ?? ['starticks', 'facebook', 'instagram'];
  return {
    eventId,
    name: 'Spring push',
    objective: 'ticket_sales',
    funding: o.postpaidCap ? { model: 'postpaid', capCents: o.postpaidCap } : { model: 'prepaid', packageKey: o.pkg ?? 'social_boost' },
    schedule: { start: clock.toISOString(), end: new Date(clock.getTime() + (o.days ?? 5) * D).toISOString() },
    targeting: { cities: [], categories: [] },
    channels: (['starticks', 'facebook', 'instagram'] as const).map((ch) => ({ channel: ch, enabled: channels.includes(ch), positions: o.positions ?? ['feed'] })),
    metaBudgetMode: o.mode ?? 'shared',
    creative: { headline: o.headline ?? 'Jazz on the roof', primaryText: 'Sunset jazz with the best view in Austin.', cta: 'BUY_TICKETS', images: { square: img(1080, 1080) } },
  };
}

/** Draft → submit → Stripe webhook (paid) → moderator approval → jobs. Returns the campaign id. */
async function launch(orgToken: string, body: ReturnType<typeof campaignBody>, adminToken: string, opts: { approve?: boolean } = { approve: true }) {
  const draft = await call('POST', '/organizer/ads/campaigns', { token: orgToken, body });
  expect(draft.status).toBe(201);
  const id = draft.json.id as string;
  const sub = await call('POST', `/organizer/ads/campaigns/${id}/submit`, { token: orgToken, body: body.funding.model === 'postpaid' ? { consent: true } : {} });
  if (sub.status !== 200) throw new Error(`submit failed: ${JSON.stringify(sub.json)}`);
  if (body.funding.model === 'prepaid') {
    expect(sub.json.checkoutUrl).toMatch(/checkout\.stripe\.test/);
    const c = (await store.ads.getCampaign(id))!;
    const p = c.funding.model === 'prepaid' ? c.funding.payments[0]! : null;
    await webhook({ metadata: { orderId: p!.id }, payment_status: 'paid', payment_intent: `pi_${p!.id}` });
  }
  if (opts.approve !== false) {
    const q = await call('GET', '/admin/ads/moderation', { token: adminToken });
    const item = q.json.find((x: any) => x.campaign.id === id);
    expect(item).toBeTruthy();
    expect((await call('POST', `/admin/ads/campaigns/${id}/review`, { token: adminToken, body: { decision: 'approve', creativeId: item.pending[0].id } })).status).toBe(200);
    await runAll();
  }
  return id;
}
async function runAll() {
  for (let i = 0; i < 6; i++) {
    const r = await app.ads.runJobs();
    if (!r.ran) break;
  }
}
const get = async (id: string) => (await store.ads.getCampaign(id))!;
const ch = (c: Awaited<ReturnType<typeof get>>, name: string) => c.channels.find((x) => x.channel === name)!;

/** Anonymous viewer ids must be 8+ characters (shorter ones fall back to an IP/UA hash shared by every test request). */
const vid = (v: string) => `${v}-device0`.padEnd(8, '0');
async function serve(placement: string, viewer: string, extra = '', token?: string) {
  AdServer.resetCache();
  return call('GET', `/ads/serve?placement=${placement}${extra}`, { token, headers: { 'x-viewer-id': vid(viewer), 'user-agent': 'Mozilla/5.0' } });
}
async function impress(tokens: string[], viewer: string, token?: string) {
  return call('POST', '/ads/impressions', { token, body: { tokens }, headers: { 'x-viewer-id': vid(viewer), 'user-agent': 'Mozilla/5.0' } });
}
/** Meta review: first status read after activation is PENDING_REVIEW, the next is ACTIVE (fixture). */
async function passReview() {
  advance(2 * 60_000);
  await runAll();
  advance(31 * 60_000);
  await runAll();
}

beforeEach(() => setup());

/* ========================================================================================== */

describe('packages and checkout', () => {
  it('seeds versioned packages; edits create a new version without touching purchased snapshots', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    const pk = await call('GET', '/organizer/ads/packages', { token: org.token });
    expect(pk.json.packages.map((p: any) => [p.key, p.priceCents])).toEqual([
      ['marketplace_boost', 2500],
      ['social_boost', 9900],
      ['pro_campaign', 24900],
      ['managed_campaign', 49900],
    ]);
    const id = await launch(org.token, campaignBody(event.id), a.token, { approve: false });
    // Moderators can't change prices; finance can.
    const mod = await admin(['moderation'], 'mod@example.com');
    const pkgBody = { ...pk.json.packages[1], feeCents: 1900 };
    expect((await call('POST', '/admin/ads/packages', { token: mod.token, body: pkgBody })).status).toBe(403);
    const v2 = await call('POST', '/admin/ads/packages', { token: a.token, body: pkgBody });
    expect(v2.status).toBe(201);
    expect(v2.json.version).toBe(2);
    expect(v2.json.priceCents).toBe(10_400);
    const c = await get(id);
    expect(c.funding.model === 'prepaid' && [c.funding.package.version, c.funding.package.priceCents, c.funding.package.allocation.fee]).toEqual([1, 9900, 1400]);
    // Managed scales above base: rounding goes to the fee so totals match.
    const managed = await call('POST', '/organizer/ads/campaigns', { token: org.token, body: { ...campaignBody(event.id, { pkg: 'managed_campaign', days: 10 }), funding: { model: 'prepaid', packageKey: 'managed_campaign', priceCents: 99_900 } } });
    const al = managed.json.funding.package.allocation;
    expect(al.starticks + al.meta + al.fee).toBe(99_900);
    expect(al.starticks).toBe(7500 + 7500);
    expect(al.meta).toBe(35_000 + 35_000);
  });

  it('validates Meta minimum budgets before charging', async () => {
    const { org, event } = await organizerWithEvent();
    // Social Boost: $60 shared Meta budget over 14 days = $4.29/day < $5.00 account minimum for link clicks.
    const d = await call('POST', '/organizer/ads/campaigns', { token: org.token, body: campaignBody(event.id, { days: 14 }) });
    const r = await call('POST', `/organizer/ads/campaigns/${d.json.id}/submit`, { token: org.token, body: {} });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/needs at least \$5\.00 a day\. Shorten the schedule to 12 days/);
    expect(payments.sessions.size).toBe(0); // nobody was charged
    // A package with social budget can't be bought with social channels off (that media could never run).
    const noSocial = await call('POST', '/organizer/ads/campaigns', { token: org.token, body: campaignBody(event.id, { channels: ['starticks'] }) });
    expect(noSocial.status).toBe(400);
    expect(noSocial.json.error).toMatch(/Turn on at least one/);
    // Aspect ratios are validated; Stories/Reels need a vertical image.
    const bad = await call('POST', '/organizer/ads/campaigns', { token: org.token, body: { ...campaignBody(event.id, { positions: ['feed', 'story'] }), creative: { ...campaignBody(event.id).creative, images: { square: img(1200, 900) } } } });
    expect(bad.status).toBe(400);
    expect(bad.json.issues['creative.images.square']).toMatch(/1:1/);
    expect(bad.json.issues['creative.images.vertical']).toMatch(/9:16/);
  });

  it('retries a failed payment without double charging; delivery waits for payment and approval', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    const d = await call('POST', '/organizer/ads/campaigns', { token: org.token, body: campaignBody(event.id, { pkg: 'marketplace_boost', channels: ['starticks'] }) });
    await call('POST', `/organizer/ads/campaigns/${d.json.id}/submit`, { token: org.token, body: {} });
    let c = await get(d.json.id);
    const p1 = c.funding.model === 'prepaid' ? c.funding.payments[0]! : null;
    await webhook({ metadata: { orderId: p1!.id } }, 'checkout.session.expired');
    c = await get(d.json.id);
    expect(c.status).toBe('awaiting_payment');
    expect(c.funding.model === 'prepaid' && c.funding.payments[0]!.status).toBe('expired');
    // Not funded: moderation queue doesn't list it and nothing serves.
    expect((await call('GET', '/admin/ads/moderation', { token: a.token })).json).toHaveLength(0);
    const retry = await call('POST', `/organizer/ads/campaigns/${d.json.id}/retry-payment`, { token: org.token });
    expect(retry.json.checkoutUrl).toBeTruthy();
    c = await get(d.json.id);
    const p2 = c.funding.model === 'prepaid' ? c.funding.payments[1]! : null;
    await webhook({ metadata: { orderId: p2!.id }, payment_status: 'paid', payment_intent: 'pi_2' });
    await webhook({ metadata: { orderId: p2!.id }, payment_status: 'paid', payment_intent: 'pi_2' }); // Stripe retry: idempotent
    const ledger = await store.ads.listLedger(d.json.id);
    expect(ledger.filter((e) => e.type === 'cash_received').map((e) => e.amountCents)).toEqual([2500]);
    expect((await get(d.json.id)).status).toBe('in_review');
    expect((await serve('search', 'viewer-1', '&q=jazz')).json).toHaveLength(0);
  });

  it('blocks package checkout in Stripe live mode until live charges are enabled', async () => {
    const { org, event } = await organizerWithEvent();
    (payments as any).mode = 'live';
    const d = await call('POST', '/organizer/ads/campaigns', { token: org.token, body: campaignBody(event.id, { pkg: 'marketplace_boost', channels: ['starticks'] }) });
    const r = await call('POST', `/organizer/ads/campaigns/${d.json.id}/submit`, { token: org.token, body: {} });
    expect(r.status).toBe(403);
    expect(r.json.error).toMatch(/Live ad payments/);
  });
});

describe('Starticks marketplace delivery', () => {
  it('serves a labelled sponsored placement after payment + approval and bills qualified impressions only', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    const id = await launch(org.token, campaignBody(event.id, { pkg: 'marketplace_boost', channels: ['starticks'] }), a.token);
    expect(ch(await get(id), 'starticks').status).toBe('active');
    const units = (await serve('search', 'viewer-1', '&q=jazz')).json;
    expect(units).toHaveLength(1);
    expect(units[0].label).toBe('Sponsored');
    expect(units[0].clickUrl).toContain('/ads/c/');
    // Irrelevant query: nothing.
    expect((await serve('search', 'viewer-1', '&q=pottery')).json).toHaveLength(0);
    // The organizer never sees (or pays for) their own ad.
    expect((await serve('search', 'viewer-x', '&q=jazz', org.token)).json).toHaveLength(0);

    const r1 = await impress([units[0].impressionToken], 'viewer-1');
    expect(r1.json).toEqual({ accepted: 1, billed: 1 });
    expect((await impress([units[0].impressionToken], 'viewer-1')).json.accepted).toBe(0); // dedupe per viewer per hour
    expect((await impress([units[0].impressionToken], 'someone-else')).json.accepted).toBe(0); // token bound to viewer
    expect((await call('POST', '/ads/impressions', { body: { tokens: [units[0].impressionToken] }, headers: { 'x-viewer-id': vid('viewer-1'), 'user-agent': 'Googlebot/2.1' } })).json.accepted).toBe(0);
    advance(31 * 60_000);
    expect((await impress([(await serve('search', 'viewer-2', '&q=jazz')).json[0].impressionToken], 'viewer-2')).json.billed).toBe(1);

    // $8 CPM → 0.8¢ per impression; two impressions accrue 1.6¢ and post 1¢ (fractions carry forward, never rounded up).
    await app.ads.postStarticksSpend(await get(id));
    const spend = (await store.ads.listLedger(id)).filter((e) => e.type === 'media_spend');
    expect(spend.reduce((n, e) => n + e.amountCents, 0)).toBe(1);
  });

  it('never bills past the budget cap and paces daily delivery', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    // $100 CPM = 10¢ per impression, so the $25 budget = 250 impressions; day one is paced to ~100 (120% of $8.33).
    const placements = (await call('GET', '/admin/ads/placements', { token: a.token })).json;
    await call('PUT', '/admin/ads/placements', { token: a.token, body: placements.map((p: any) => (p.placement === 'search' ? { ...p, cpmCents: 10_000 } : p)) });
    const id = await launch(org.token, campaignBody(event.id, { pkg: 'marketplace_boost', channels: ['starticks'], days: 3 }), a.token);
    let billed = 0;
    let servedDay1 = 0;
    for (let day = 0; day < 3; day++) {
      for (let v = 0; v < 130; v++) {
        const u = (await serve('search', `v${day}-${v}`, '&q=jazz')).json;
        if (!u.length) continue;
        if (day === 0) servedDay1++;
        billed += (await impress([u[0].impressionToken], `v${day}-${v}`)).json.billed;
      }
      advance(D);
    }
    const ctr = (await store.ads.getCounters(id)).find((x) => x.channel === 'starticks')!;
    expect(ctr.spentMicros).toBeLessThanOrEqual(2500 * 10_000);
    expect(billed).toBeLessThanOrEqual(250);
    expect(servedDay1).toBeLessThanOrEqual(101); // pacing held day one back
    expect(servedDay1).toBeGreaterThanOrEqual(99);
    // Once the budget is spent nothing more is served.
    advance(D);
    expect(ctr.spentMicros).toBe(billed * 100_000);
  });

  it('kill switch stops Starticks delivery immediately and is audited', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    await launch(org.token, campaignBody(event.id, { pkg: 'marketplace_boost', channels: ['starticks'] }), a.token);
    expect((await serve('search', 'v1', '&q=jazz')).json).toHaveLength(1);
    const ops = await admin(['moderation'], 'mod@example.com');
    expect((await call('PUT', '/admin/ads/controls', { token: ops.token, body: { killed: { starticks: true, facebook: false, instagram: false }, reason: 'Investigating' } })).status).toBe(403);
    await call('PUT', '/admin/ads/controls', { token: a.token, body: { killed: { starticks: true, facebook: false, instagram: false }, reason: 'Investigating' } });
    expect((await serve('search', 'v2', '&q=jazz')).json).toHaveLength(0);
    expect((await call('GET', '/admin/ads/audit', { token: a.token })).json.some((x: any) => x.action === 'kill_switch.update')).toBe(true);
  });
});

describe('Meta delivery (fixture)', () => {
  it('creates paused objects, activates after funding+approval, and shows per-channel status', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    const id = await launch(org.token, campaignBody(event.id), a.token);
    expect(meta.byKind('campaign')).toHaveLength(1);
    expect(meta.byKind('adset')).toHaveLength(2);
    expect(meta.byKind('ad')).toHaveLength(2);
    const createCalls = meta.calls.filter((x) => x.method === 'POST' && /\/(campaigns|adsets|ads)$/.test(x.path));
    expect(createCalls.filter((x) => x.params?.status !== 'PAUSED').map((x) => x.path)).toEqual([]);
    const igSet = meta.byKind('adset').find((s) => (s.params.targeting as any).publisher_platforms[0] === 'instagram')!;
    expect((igSet.params.targeting as any).instagram_positions).toEqual(['stream']);
    expect(meta.byKind('adcreative')[0]!.params.object_story_spec).toMatchObject({ instagram_user_id: 'fixture_ig', link_data: { call_to_action: { type: 'BUY_TICKETS' } } });

    let c = await get(id);
    expect(ch(c, 'facebook').status).toBe('pending_review'); // activated; Meta reviewing
    await passReview();
    c = await get(id);
    expect([ch(c, 'starticks').status, ch(c, 'facebook').status, ch(c, 'instagram').status]).toEqual(['active', 'active', 'active']);

    // Instagram ad rejected, Facebook paused by the organizer, Starticks keeps running.
    meta.reject(ch(c, 'instagram').provider!.adId!);
    const p = await call('POST', `/organizer/ads/campaigns/${id}/channels/facebook/pause`, { token: org.token });
    expect(p.json.channels.find((x: any) => x.channel === 'facebook').status).toBe('pause_requested');
    await runAll();
    advance(31 * 60_000);
    await runAll();
    const view = (await call('GET', `/organizer/ads/campaigns/${id}`, { token: org.token })).json;
    const st = Object.fromEntries(view.campaign.channels.map((x: any) => [x.channel, x]));
    expect(st.starticks.status).toBe('active');
    expect(st.facebook.status).toBe('paused');
    expect(st.instagram.status).toBe('rejected');
    expect(st.instagram.reason).toMatch(/Advertising Standards/);
    expect(view.actions.some((x: string) => x.startsWith('Instagram:'))).toBe(true);
    expect(st.facebook.lastSyncAt).toBeTruthy();
    expect(st.facebook.reportingLagHours).toBeGreaterThan(0);
  });

  it('recovers from a timeout after creation without duplicating objects', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    meta.fail({ kind: 'timeout_after_create', match: /^POST act_[^/]+\/campaigns$/ });
    meta.fail({ kind: 'timeout_after_create', match: /^POST act_[^/]+\/ads$/ });
    const id = await launch(org.token, campaignBody(event.id), a.token);
    for (let i = 0; i < 6; i++) {
      advance(5 * 60_000);
      await runAll();
    }
    expect(meta.byKind('campaign')).toHaveLength(1);
    expect(meta.byKind('adset')).toHaveLength(2);
    expect(meta.byKind('ad')).toHaveLength(2);
    expect(['pending_review', 'active']).toContain(ch(await get(id), 'facebook').status);
  });

  it('backs off on rate limits and surfaces token expiry to the organizer and admins', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    meta.fail({ kind: 'rate_limit', match: /^POST act_[^/]+\/adsets$/, minutes: 2 });
    const id = await launch(org.token, campaignBody(event.id), a.token);
    const job = (await store.ads.listJobs(id)).find((j) => j.type === 'provision')!;
    expect(job.status).toBe('pending');
    expect(Date.parse(job.runAt) - clock.getTime()).toBeGreaterThanOrEqual(2 * 60_000);
    expect(ch(await get(id), 'facebook').reason).toMatch(/limiting requests/);
    advance(3 * 60_000);
    await runAll();
    expect(meta.byKind('ad')).toHaveLength(2);

    meta.fail({ kind: 'auth', match: /^GET \d+$/ }, { sticky: true });
    advance(31 * 60_000);
    await runAll();
    const c = await get(id);
    expect(ch(c, 'facebook').status).toBe('error');
    expect(ch(c, 'facebook').reason).toMatch(/connection to Meta needs to be renewed/);
    const health = (await call('GET', '/admin/ads/provider', { token: a.token })).json;
    expect(health.status).toBe('down');
    expect(health.lastError.code).toBe(190);
  });

  it('records daily snapshots and posts late corrections as ledger deltas', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    const id = await launch(org.token, campaignBody(event.id), a.token);
    const c = await get(id);
    const fbSet = ch(c, 'facebook').provider!.adSetId!;
    const day1 = clock.toISOString().slice(0, 10);
    meta.setInsights(fbSet, [{ date: day1, platform: 'facebook', spendCents: 1000, impressions: 2000, clicks: 40, purchases: 3 }]);
    advance(31 * 60_000);
    await runAll();
    meta.setInsights(fbSet, [{ date: day1, platform: 'facebook', spendCents: 1250, impressions: 2300, clicks: 45, purchases: 3 }]);
    advance(31 * 60_000);
    await runAll();
    meta.setInsights(fbSet, [{ date: day1, platform: 'facebook', spendCents: 1100, impressions: 2300, clicks: 45, purchases: 3 }]);
    advance(31 * 60_000);
    await runAll();
    const snaps = (await store.ads.listSnapshots(id)).filter((s) => s.channel === 'facebook' && s.date === day1);
    expect(snaps.map((s) => s.version)).toEqual([1, 2, 3]);
    expect(snaps[2]!.correction).toEqual({ previousSpendCents: 1250, deltaCents: -150 });
    const ledger = (await store.ads.listLedger(id)).filter((e) => e.channel === 'facebook' && (e.type === 'media_spend' || e.type === 'adjustment'));
    expect(ledger.map((e) => e.amountCents)).toEqual([1000, 250, -150]);
    const perf = (await call('GET', `/organizer/ads/campaigns/${id}/performance`, { token: org.token })).json;
    const fb = perf.byChannel.find((x: any) => x.channel === 'facebook');
    expect(fb.spendCents).toBe(1100);
    expect(fb.providerConversions).toBe(3); // Meta-reported, labelled separately
    expect(perf.totals.attributedOrders).toBe(0); // never added to Starticks-attributed orders
  });

  it('kill switch pauses live Meta delivery and blocks activation of new campaigns', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    const id = await launch(org.token, campaignBody(event.id), a.token);
    await passReview();
    // A second campaign is paid and approved now but scheduled to start tomorrow.
    const e2 = await createEvent(org.token, { title: 'Second show' });
    const later = campaignBody(e2.id);
    later.schedule = { start: new Date(clock.getTime() + D).toISOString(), end: new Date(clock.getTime() + 6 * D).toISOString() };
    const id2 = await launch(org.token, later, a.token);
    expect(ch(await get(id2), 'facebook').status).toBe('ready');

    await call('PUT', '/admin/ads/controls', { token: a.token, body: { killed: { starticks: false, facebook: true, instagram: false }, reason: 'Meta incident' } });
    expect(ch(await get(id), 'facebook').status).toBe('pause_requested');
    await runAll();
    expect(ch(await get(id), 'facebook').status).toBe('paused');
    expect(ch(await get(id), 'instagram').status).toBe('active');
    expect(meta.objects.get(ch(await get(id), 'facebook').provider!.adId!)!.status).toBe('PAUSED');
    expect((await call('POST', `/organizer/ads/campaigns/${id}/channels/facebook/resume`, { token: org.token })).status).toBe(409);

    // Activation is blocked when the second campaign's start arrives; Instagram and Starticks still start.
    advance(D + 60_000);
    await app.ads.tick();
    await runAll();
    const c2 = await get(id2);
    expect(ch(c2, 'facebook').status).not.toBe('active');
    expect(meta.objects.get(ch(c2, 'facebook').provider!.adId!)!.status).toBe('PAUSED');
    expect(ch(c2, 'starticks').status).toBe('active');
    expect(ch(c2, 'instagram').status).toBe('pending_review');

    // New campaigns that include Facebook can't be paid for while the switch is on.
    const e3 = await createEvent(org.token, { title: 'Third show' });
    const d3 = await call('POST', '/organizer/ads/campaigns', { token: org.token, body: campaignBody(e3.id) });
    const s3 = await call('POST', `/organizer/ads/campaigns/${d3.json.id}/submit`, { token: org.token, body: {} });
    expect(s3.status).toBe(400);
    expect(s3.json.error).toMatch(/Facebook ads are temporarily unavailable/);
  });

  it('falls back to one combined ad set when Meta refuses single-platform placements', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    meta.fail({ kind: 'placement_rejected', match: /^POST act_[^/]+\/adsets$/ }, { sticky: true });
    const id = await launch(org.token, campaignBody(event.id), a.token);
    expect(meta.byKind('adset')).toHaveLength(1);
    const c = await get(id);
    expect(c.metaObjects!.structure).toBe('combined');
    expect(ch(c, 'instagram').provider!.adSetId).toBe(ch(c, 'facebook').provider!.adSetId);
  });
});

describe('attribution and access', () => {
  it('credits an order once to the last eligible click, adjusts for refunds, and keeps campaigns private to the org', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    const id = await launch(org.token, campaignBody(event.id), a.token);
    const buyer = await signup('buyer@example.com');
    // Meta click (Instagram) first, then a Starticks sponsored click: last click wins.
    const c = await get(id);
    const metaLink = app.ads.metaSpec(c).link.replace('http://localhost/api', '').replace('https://starticks.com/api', '');
    const m = await call('GET', `${metaLink}?src=ig&pl=instagram_stories`, { token: buyer.token, headers: { 'x-viewer-id': 'buyer-device' } });
    expect(m.status).toBe(302);
    advance(H);
    const unit = (await serve('search', 'buyer-device', '&q=jazz', buyer.token)).json[0];
    const click = await call('GET', unit.clickUrl.replace(/^.*\/api/, ''), { token: buyer.token, headers: { 'x-viewer-id': 'buyer-device' } });
    expect(click.status).toBe(302);
    expect(click.location).toContain(`/e/${event.slug}-${event.id}?sc=`);
    const sc = decodeURIComponent(new URL(click.location!).searchParams.get('sc')!);

    advance(2 * D);
    const order = await call('POST', '/orders', { token: buyer.token, body: { eventId: event.id, items: [{ tierId: event.tiers[0].id, quantity: 2 }], buyer: { name: 'Buyer Person', email: 'buyer@example.com' }, attributionClickId: sc } });
    expect(order.status).toBe(201);
    await webhook({ metadata: { orderId: order.json.id }, payment_status: 'paid', payment_intent: 'pi_order' });
    await webhook({ metadata: { orderId: order.json.id }, payment_status: 'paid', payment_intent: 'pi_order' });
    const attr = await store.ads.getAttribution(order.json.id);
    expect(attr).toMatchObject({ campaignId: id, channel: 'starticks', tickets: 2, netRevenueCents: 4000 });

    let perf = (await call('GET', `/organizer/ads/campaigns/${id}/performance`, { token: org.token })).json;
    expect(perf.totals.attributedOrders).toBe(1);
    expect(perf.totals.netRevenueCents).toBe(4000);
    expect(perf.totals.totalEventOrders).toBe(1);

    // An order 8 days after the click isn't attributed.
    advance(8 * D);
    const late = await call('POST', '/orders', { token: buyer.token, body: { eventId: event.id, items: [{ tierId: event.tiers[0].id, quantity: 1 }], buyer: { name: 'Buyer Person', email: 'buyer@example.com' }, attributionClickId: sc } });
    await webhook({ metadata: { orderId: late.json.id }, payment_status: 'paid', payment_intent: 'pi_late' });
    expect(await store.ads.getAttribution(late.json.id)).toBeNull();

    // Refund the attributed order: revenue goes to zero, order stays counted as refunded.
    expect((await call('POST', `/admin/orders/${order.json.id}/refund`, { token: a.token, body: { reason: 'Customer request' } })).status).toBe(200);
    perf = (await call('GET', `/organizer/ads/campaigns/${id}/performance`, { token: org.token })).json;
    expect(perf.totals.netRevenueCents).toBe(0);
    expect(perf.totals.netAttributedOrders).toBe(0);
    expect((await store.ads.getAttribution(order.json.id))!.status).toBe('refunded');

    // Organization-level access.
    const other = await signup('other@example.com', 'Other Co');
    expect((await call('GET', `/organizer/ads/campaigns/${id}`, { token: other.token })).status).toBe(404);
    expect((await call('GET', `/organizer/ads/campaigns/${id}/performance`, { token: other.token })).status).toBe(404);
    expect((await call('GET', '/organizer/ads/campaigns', { token: other.token })).json).toHaveLength(0);
    expect((await call('GET', `/admin/ads/campaigns/${id}`, { token: buyer.token })).status).toBe(403);
  });

  it('sends a Conversions API purchase with a shared event id only when the flag is on and the buyer consented', async () => {
    setup({ pixel: true }, { pixelId: 'px1' });
    const { event } = await organizerWithEvent({ price: 0 });
    const buyer = await signup('buyer@example.com');
    await call('POST', '/orders', { token: buyer.token, body: { eventId: event.id, items: [{ tierId: event.tiers[0].id, quantity: 1 }], buyer: { name: 'Buyer Person', email: 'Buyer@Example.com' } } });
    expect(meta.calls.filter((c) => c.path === 'px1/events')).toHaveLength(0); // no consent
    const o = await call('POST', '/orders', { token: buyer.token, body: { eventId: event.id, items: [{ tierId: event.tiers[0].id, quantity: 1 }], buyer: { name: 'Buyer Person', email: 'buyer@example.com' }, marketingConsent: true, fbp: 'fb.1.123.456' } });
    const sent = meta.calls.find((c) => c.path === 'px1/events')!;
    const ev = (sent.params as any).data[0];
    expect(ev.event_id).toBe(`order_${o.json.id}`);
    expect(ev.user_data.em[0]).toMatch(/^[a-f0-9]{64}$/);
    expect(ev.user_data.fbp).toBe('fb.1.123.456');
    expect((await call('GET', '/ads/config')).json.pixelId).toBe('px1');
    setup();
    expect((await call('GET', '/ads/config')).json.pixelId).toBeNull();
  });
});

describe('settlement and reconciliation', () => {
  async function liveSocial() {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    const id = await launch(org.token, campaignBody(event.id), a.token);
    await passReview();
    return { org, event, a, id };
  }

  it('refunds unused media after Meta underspends and settles; late costs never charge the organizer', async () => {
    const { org, id } = await liveSocial();
    const c = await get(id);
    const d1 = clock.toISOString().slice(0, 10);
    meta.setInsights(ch(c, 'facebook').provider!.adSetId!, [{ date: d1, platform: 'facebook', spendCents: 2000, impressions: 4000, clicks: 80 }]);
    meta.setInsights(ch(c, 'instagram').provider!.adSetId!, [{ date: d1, platform: 'instagram', spendCents: 1500, impressions: 3000, clicks: 60 }]);
    advance(31 * 60_000);
    await runAll();
    await call('POST', `/organizer/ads/campaigns/${id}/end`, { token: org.token });
    await runAll();
    expect(['ended']).toContain(ch(await get(id), 'facebook').status);
    advance(3 * D + H);
    await runAll();
    const settled = await get(id);
    expect(settled.settledAt).toBeTruthy();
    // Paid $99: $14 fee kept, Meta $35 spent → $25 unused; Starticks $25 unused → $50 refunded.
    expect(payments.refunds.reduce((n, r) => n + (r.amount ?? 0), 0)).toBe(5000);
    const billing = (await call('GET', `/organizer/ads/campaigns/${id}/billing`, { token: org.token })).json;
    expect(billing.funds).toMatchObject({ paid: 9900, fees: 1400, refunded: 5000 });
    // Meta restates after settlement: recorded, but nothing is charged.
    meta.setInsights(ch(c, 'facebook').provider!.adSetId!, [{ date: d1, platform: 'facebook', spendCents: 2300, impressions: 4100, clicks: 82 }]);
    advance(31 * 60_000);
    await runAll();
    const ledger = await store.ads.listLedger(id);
    expect(ledger.filter((e) => e.channel === 'facebook' && e.type === 'media_spend').reduce((n, e) => n + e.amountCents, 0)).toBe(2300);
    // $25 of Meta media was already refunded, so the $3 restatement exceeds what's left: Starticks absorbs it.
    expect(ledger.filter((e) => e.type === 'overage_review').reduce((n, e) => n + e.amountCents, 0)).toBe(300);
    expect(payments.sessions.size).toBe(1); // only the original consented charge
    const receipt = await call('GET', `/organizer/ads/campaigns/${id}/receipts/${(settled.funding as any).payments[0].id}`, { token: org.token });
    expect(receipt.json).toContain('Receipt');
    expect(receipt.json).toContain('$99.00');
  });

  it('absorbs Meta spend above the reserve for platform review and never refunds more than was paid', async () => {
    const { org, id, a } = await liveSocial();
    const c = await get(id);
    const d1 = clock.toISOString().slice(0, 10);
    meta.setInsights(ch(c, 'facebook').provider!.adSetId!, [{ date: d1, platform: 'facebook', spendCents: 4500, impressions: 9000, clicks: 100 }]);
    meta.setInsights(ch(c, 'instagram').provider!.adSetId!, [{ date: d1, platform: 'instagram', spendCents: 2500, impressions: 5000, clicks: 70 }]);
    advance(31 * 60_000);
    await runAll();
    // $70 reported against a $60 Meta reserve: $10 absorbed by Starticks; delivery paused at the threshold.
    const ledger = await store.ads.listLedger(id);
    expect(ledger.filter((e) => e.type === 'overage_review').reduce((n, e) => n + e.amountCents, 0)).toBe(1000);
    expect(['pause_requested', 'paused']).toContain(ch(await get(id), 'facebook').status);
    await call('POST', `/organizer/ads/campaigns/${id}/end`, { token: org.token });
    advance(3 * D + H);
    await runAll();
    const refunded = payments.refunds.reduce((n, r) => n + (r.amount ?? 0), 0);
    expect(refunded).toBe(2500); // only the unused Starticks media
    expect(refunded).toBeLessThanOrEqual(9900);
    const raw = (await call('GET', '/admin/ads/spend', { token: a.token })).json.filter((x: any) => x.campaignId === id);
    expect(raw.find((x: any) => x.channel === 'facebook')).toMatchObject({ rawProviderCents: 4500, postedLedgerCents: 4500, differenceCents: 0 });
  });

  it('stops delivery when the event is cancelled or sells out, and refunds per the terms', async () => {
    const { event, a, id } = await liveSocial();
    expect((await serve('search', 'v1', '&q=jazz')).json).toHaveLength(1);
    await call('PATCH', `/admin/events/${event.id}`, { token: a.token, body: { status: 'cancelled' } });
    let c = await get(id);
    expect(c.status).toBe('ended');
    expect(c.endReason).toBe('Event cancelled');
    expect(ch(c, 'starticks').status).toBe('ended');
    expect(ch(c, 'facebook').status).toBe('stop_requested');
    expect((await serve('search', 'v2', '&q=jazz')).json).toHaveLength(0);
    await runAll();
    expect(ch(await get(id), 'facebook').status).toBe('ended');
    expect(meta.byKind('campaign')[0]!.status).toBe('PAUSED');

    // Sold out (free event, capacity 2).
    setup();
    const s = await organizerWithEvent({ capacity: 2, price: 0 });
    const ad = await admin();
    const id2 = await launch(s.org.token, campaignBody(s.event.id, { pkg: 'marketplace_boost', channels: ['starticks'] }), ad.token);
    const buyer = await signup('b@example.com');
    await call('POST', '/orders', { token: buyer.token, body: { eventId: s.event.id, items: [{ tierId: s.event.tiers[0].id, quantity: 2 }], buyer: { name: 'Buyer Person', email: 'b@example.com' } } });
    c = await get(id2);
    expect(c.status).toBe('ended');
    expect(c.endReason).toBe('Event sold out');
    await runAll(); // never delivered → full refund incl. fee (none here) right away
    expect(payments.refunds.reduce((n, r) => n + (r.amount ?? 0), 0)).toBe(2500);
  });

  it('top-ups need explicit consent and raise budgets only after payment', async () => {
    const { org, id } = await liveSocial();
    expect((await call('POST', `/organizer/ads/campaigns/${id}/topups`, { token: org.token, body: { amounts: { starticks: 1000, meta: 2000 } } })).status).toBe(400);
    const t = await call('POST', `/organizer/ads/campaigns/${id}/topups`, { token: org.token, body: { amounts: { starticks: 1000, meta: 2000 }, consent: true } });
    expect(t.status).toBe(201);
    expect(ch(await get(id), 'starticks').budgetCents).toBe(2500);
    await webhook({ metadata: { orderId: t.json.payment.id }, payment_status: 'paid', payment_intent: 'pi_top' });
    const c = await get(id);
    expect(ch(c, 'starticks').budgetCents).toBe(3500);
    expect(ch(c, 'facebook').budgetCents + ch(c, 'instagram').budgetCents).toBe(8000);
    await runAll();
    expect(meta.byKind('campaign')[0]!.params.lifetime_budget).toBe(8000);
    expect((c.funding as any).payments[1].consent.text).toMatch(/I authorise Starticks to charge \$30\.00/);
  });
});

describe('postpaid, experiments and suggestions', () => {
  it('postpaid marketplace spend is capped and deducted from ticket-sales payouts', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    expect((await call('POST', '/organizer/ads/campaigns', { token: org.token, body: campaignBody(event.id, { postpaidCap: 1000 }) })).status).toBe(400); // social can't be postpaid
    const id = await launch(org.token, campaignBody(event.id, { postpaidCap: 1000, channels: ['starticks'] }), a.token);
    for (let v = 0; v < 3; v++) {
      const u = (await serve('search', `pv${v}`, '&q=jazz')).json[0];
      await impress([u.impressionToken], `pv${v}`);
    }
    const placements = (await call('GET', '/admin/ads/placements', { token: a.token })).json;
    await call('PUT', '/admin/ads/placements', { token: a.token, body: placements.map((p: any) => ({ ...p, cpmCents: 10_000 })) });
    for (let v = 3; v < 30; v++) {
      const u = (await serve('search', `pv${v}`, '&q=jazz')).json[0];
      if (u) await impress([u.impressionToken], `pv${v}`);
    }
    await app.ads.postStarticksSpend(await get(id));
    const ledger = await store.ads.listLedger(id);
    const spent = ledger.filter((e) => e.type === 'media_spend').reduce((n, e) => n + e.amountCents, 0);
    expect(spent).toBeGreaterThan(0);
    expect(spent).toBeLessThanOrEqual(1000);
    expect(ledger.filter((e) => e.type === 'payout_deduction').reduce((n, e) => n + e.amountCents, 0)).toBe(spent);
    expect(ledger.some((e) => e.type === 'cash_received')).toBe(false); // exactly one funding model
  });

  it('requires a single changed variable and reports insufficient data honestly', async () => {
    const { org, event } = await organizerWithEvent();
    const a = await admin();
    const id = await launch(org.token, campaignBody(event.id, { pkg: 'pro_campaign', days: 10 }), a.token);
    const base = campaignBody(event.id).creative;
    await call('POST', `/organizer/ads/campaigns/${id}/creatives`, { token: org.token, body: { ...base, headline: 'Two changes', images: { square: img(1200, 1200) } } });
    await call('POST', `/organizer/ads/campaigns/${id}/creatives`, { token: org.token, body: { ...base, headline: 'Rooftop jazz tonight' } });
    const c = await get(id);
    const [v1, v2, v3] = c.creatives;
    const window = { primaryMetric: 'ctr', allocationBps: 5000, start: clock.toISOString(), end: new Date(clock.getTime() + 5 * D).toISOString() };
    const many = await call('PUT', `/organizer/ads/campaigns/${id}/experiment`, { token: org.token, body: { ...window, variantA: v1!.id, variantB: v2!.id } });
    expect(many.status).toBe(400);
    expect(many.json.error).toMatch(/Change only one thing/);
    await call('POST', `/admin/ads/campaigns/${id}/review`, { token: a.token, body: { decision: 'approve', creativeId: v3!.id } });
    const ok = await call('PUT', `/organizer/ads/campaigns/${id}/experiment`, { token: org.token, body: { ...window, variantA: v1!.id, variantB: v3!.id } });
    expect(ok.status).toBe(200);
    expect(ok.json.experiment).toMatchObject({ changedVariable: 'headline', method: { starticks: 'randomized', meta: 'observational' } });
    const view = (await call('GET', `/organizer/ads/campaigns/${id}`, { token: org.token })).json;
    expect(view.experimentResult.state).toBe('insufficient_data');
    expect(view.experimentResult.note).toMatch(/observational/);
    // Marketplace Boost has no experiments.
    const s = await call('GET', `/organizer/ads/campaigns/${id}/suggestions`, { token: org.token });
    expect(s.json.enabled).toBe(false);
    expect(s.json.reason).toMatch(/unlock after 3 days/);
  });
});
