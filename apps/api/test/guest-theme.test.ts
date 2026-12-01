import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { Tokens } from '../src/auth';
import { MemoryMailer } from '../src/email';
import { FakePayments } from '../src/payments';
import { MemoryMedia } from '../src/media';
import { MemoryStore } from '../src/store/memory';

let app: ReturnType<typeof createApp>;
let store: MemoryStore;
let mailer: MemoryMailer;
let clock = new Date('2027-03-01T15:00:00Z');
const D = 86_400_000;

async function call(method: string, path: string, opts: { token?: string; body?: unknown; ip?: string } = {}) {
  const res = await app.request(`/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), 'x-forwarded-for': opts.ip ?? '10.0.0.1' },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function signup(email: string, organizerName?: string, verify = true) {
  const r = await call('POST', '/auth/signup', { body: { name: 'Test Person', email, password: 'password123', organizerName } });
  expect(r.status).toBe(201);
  if (verify) {
    const code = [...mailer.sent].reverse().find((m) => m.to === email && m.tag === 'verify_email')!.subject.slice(0, 6);
    expect((await call('POST', '/auth/verify-email', { token: r.json.token, body: { code } })).status).toBe(200);
  }
  return { token: r.json.token as string, id: r.json.user.id as string };
}
async function event(token: string, price: number, capacity = 50) {
  const start = new Date(clock.getTime() + 10 * D).toISOString();
  const e = await call('POST', '/organizer/events', {
    token,
    body: { title: 'Rooftop Jazz', category: 'music', startsAt: start, endsAt: new Date(Date.parse(start) + 3 * 3_600_000).toISOString(), format: 'in_person', venue: { name: 'Hall', city: 'Austin' }, coverUrl: 'https://example.com/a.jpg', tiers: [{ name: 'GA', price, capacity }] },
  });
  await call('POST', `/organizer/events/${e.json.id}/publish`, { token });
  return e.json;
}
const pay = (orderId: string) =>
  app.request('/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': 't=1,v1=x' }, body: JSON.stringify({ type: 'checkout.session.completed', data: { object: { metadata: { orderId }, payment_status: 'paid', payment_intent: `pi_${orderId}` } } }) });
const guestBody = (e: any, email: string, qty = 1) => ({ eventId: e.id, items: [{ tierId: e.tiers[0].id, quantity: qty }], buyer: { name: 'Guest Person', email }, successUrl: 'https://starticks.com/checkout/complete?order={ORDER_ID}&gt={GUEST_TOKEN}' });

beforeEach(() => {
  clock = new Date('2027-03-01T15:00:00Z');
  store = new MemoryStore();
  mailer = new MemoryMailer();
  app = createApp({ store, tokens: new Tokens('x'.repeat(40)), media: new MemoryMedia('http://localhost'), mailer, payments: new FakePayments(), organizerVerification: false, now: () => clock });
});

describe('guest checkout', () => {
  it('lets guests buy without an account, view the order with their token, and claim it after signing up', async () => {
    const org = await signup('org@example.com', 'Pulse');
    const e = await event(org.token, 2500);
    const r = await call('POST', '/orders/guest', { body: guestBody(e, 'Walk.In@Example.com', 2) });
    expect(r.status).toBe(201);
    expect(r.json.status).toBe('pending');
    expect(r.json.guestToken).toMatch(/^[a-f0-9]{48}$/);
    expect(r.json.guestTokenHash).toBeUndefined();
    expect(r.json.checkoutUrl).toBeTruthy();
    // The success URL carries the token so the confirmation page can load the order.
    const sess = [...(app as any).ads.d.payments.sessions.values()].pop();
    expect(sess.successUrl).toContain(`gt=${r.json.guestToken}`);

    await pay(r.json.id);
    const view = await call('GET', `/guest/orders/${r.json.id}?token=${r.json.guestToken}`);
    expect(view.json.status).toBe('paid');
    expect(view.json.tickets).toHaveLength(2);
    expect((await call('GET', `/guest/orders/${r.json.id}?token=${'f'.repeat(48)}`)).status).toBe(404);
    expect(mailer.sent.some((m) => m.to === 'walk.in@example.com' && m.tag === 'order_confirmation')).toBe(true);

    // Signing up and confirming that email moves the order into the account.
    const acct = await signup('walk.in@example.com');
    const mine = (await call('GET', '/me/orders', { token: acct.token })).json;
    expect(mine.map((o: any) => o.id)).toEqual([r.json.id]);
    expect(mine[0].guestTokenHash).toBeUndefined();
  });

  it('attaches straight to an existing account, supports free events, and rate-limits', async () => {
    const org = await signup('org@example.com', 'Pulse');
    const free = await event(org.token, 0);
    const existing = await signup('fan@example.com');
    const r = await call('POST', '/orders/guest', { body: guestBody(free, 'fan@example.com') });
    expect(r.json.status).toBe('paid');
    expect((await call('GET', '/me/orders', { token: existing.token })).json).toHaveLength(1);
    for (let i = 0; i < 19; i++) await call('POST', '/orders/guest', { body: guestBody(free, `g${i}@example.com`), ip: '10.9.9.9' });
    expect((await call('POST', '/orders/guest', { body: guestBody(free, 'last@example.com'), ip: '10.9.9.9' })).status).toBe(201);
    expect((await call('POST', '/orders/guest', { body: guestBody(free, 'over@example.com'), ip: '10.9.9.9' })).status).toBe(429);
  });
});

describe('door scanning diagnostics and held seats', () => {
  it('explains unpaid and other-account codes, and the sweep releases expired holds', async () => {
    const org = await signup('org@example.com', 'Pulse');
    const e = await event(org.token, 2500, 20);
    const buyer = await signup('buyer@example.com');
    const pending = await call('POST', '/orders', { token: buyer.token, body: guestBody(e, 'buyer@example.com', 10) });
    const code = (await store.getOrder(pending.json.id))!.tickets[0]!.code;
    const unpaid = await call('POST', '/organizer/checkin', { token: org.token, body: { code } });
    expect(unpaid.status).toBe(404);
    expect(unpaid.json.issues.code).toBe('unpaid');
    expect(unpaid.json.error).toMatch(/Not paid yet/);
    expect((await call('GET', `/organizer/events/${e.id}`, { token: org.token })).json.tiers[0].sold).toBe(10);

    // After the 30-minute hold, the worker sweep releases the seats.
    clock = new Date(clock.getTime() + 31 * 60_000);
    expect((await (app as any).sweepExpiredHolds()).released).toBe(1);
    expect((await call('GET', `/organizer/events/${e.id}`, { token: org.token })).json.tiers[0].sold).toBe(0);
    expect((await call('POST', '/organizer/checkin', { token: org.token, body: { code } })).json.error).toMatch(/never paid/);

    // A real ticket scanned while signed in to a different organizer account.
    const paid = await call('POST', '/orders', { token: buyer.token, body: guestBody(e, 'buyer@example.com', 1) });
    await pay(paid.json.id);
    const realCode = (await store.getOrder(paid.json.id))!.tickets[0]!.code;
    const other = await signup('other@example.com', 'Other Co');
    const wrongAccount = await call('POST', '/organizer/checkin', { token: other.token, body: { code: realCode } });
    expect(wrongAccount.json.issues.code).toBe('other_organizer');
    expect((await call('POST', '/organizer/checkin', { token: org.token, body: { code: 'ZZZZZZZZZZ' } })).json.issues.code).toBe('not_found');
    expect((await call('POST', '/organizer/checkin', { token: org.token, body: { code: realCode, eventId: e.id } })).status).toBe(200);
    expect((await call('POST', '/organizer/checkin', { token: org.token, body: { code: realCode, eventId: e.id } })).status).toBe(409);
    await call('POST', '/organizer/checkin', { token: org.token, body: { code: 'NOPE12345', eventId: e.id } });

    // Scan history: newest first, every attempt with who scanned and the result.
    const h = (await call('GET', `/organizer/checkin/history?eventId=${e.id}`, { token: org.token })).json;
    expect(h.scans.map((s: any) => s.result)).toEqual(['invalid', 'duplicate', 'valid']);
    expect(h.scans[1]).toMatchObject({ code: realCode, holderName: 'Guest Person', firstCheckedInAt: expect.any(String), scannedBy: 'org@example.com' });
    expect(h.scans[0].reason).toBe('not_found');
    expect(h.totals).toMatchObject({ admitted: 1, total: 1 });
    expect((await call('GET', `/organizer/checkin/history?eventId=${e.id}`, { token: other.token })).status).toBe(404);
  });
});

describe('themes', () => {
  it('saves the theme to the account', async () => {
    const u = await signup('t@example.com');
    expect((await call('PUT', '/me/preferences', { token: u.token, body: { theme: 'midnight' } })).json.theme).toBe('midnight');
    expect((await call('GET', '/me', { token: u.token })).json.theme).toBe('midnight');
    expect((await call('PUT', '/me/preferences', { token: u.token, body: { theme: 'purple-rain' } })).status).toBe(400);
    // Language is saved independently and keeps the theme.
    expect((await call('PUT', '/me/preferences', { token: u.token, body: { language: 'fr' } })).json).toMatchObject({ language: 'fr', theme: 'midnight' });
    expect((await call('GET', '/me', { token: u.token })).json.language).toBe('fr');
    expect((await call('PUT', '/me/preferences', { token: u.token, body: { language: 'de' } })).status).toBe(400);
    expect((await call('PUT', '/me/preferences', { token: u.token, body: {} })).status).toBe(400);
  });

  it('ranks trending events by tickets sold and skips sold-out ones', async () => {
    const org = await signup('org@example.com', 'Pulse');
    const quiet = await event(org.token, 0, 50);
    const hot = await event(org.token, 0, 50);
    const gone = await event(org.token, 0, 1);
    await call('POST', '/orders/guest', { body: guestBody(hot, 'a@example.com', 4) });
    await call('POST', '/orders/guest', { body: guestBody(quiet, 'b@example.com', 1) });
    await call('POST', '/orders/guest', { body: guestBody(gone, 'c@example.com', 1) });
    const t = (await call('GET', '/events/trending?limit=5')).json;
    expect(t.events.map((e: any) => e.id)).toEqual([hot.id, quiet.id]);
    expect(t.stats[hot.id]).toEqual({ sold: 4, left: 46 });
  });
});

describe('reporting and blocking (App Store guideline 1.2)', () => {
  it('files reports to the admin inbox and hides blocked organizers everywhere', async () => {
    const org = await signup('org@example.com', 'Pulse');
    const other = await signup('other@example.com', 'Other Co');
    const e1 = await event(org.token, 0);
    const e2 = await event(other.token, 0);
    const fan = await signup('fan@example.com');
    const admin = await signup('admin@example.com');
    await store.updateUser(admin.id, { role: 'admin' });

    expect((await call('POST', '/reports', { body: { targetType: 'event', targetId: e1.id, reason: 'spam' } })).status).toBe(401);
    const r = await call('POST', '/reports', { token: fan.token, body: { targetType: 'event', targetId: e1.id, reason: 'misleading', details: 'Fake lineup' } });
    expect(r.status).toBe(201);
    expect((await call('POST', '/reports', { token: fan.token, body: { targetType: 'review', targetId: `${org.id}:${other.id}`, reason: 'offensive' } })).status).toBe(201);
    expect((await call('POST', '/reports', { token: fan.token, body: { targetType: 'event', targetId: 'nope', reason: 'spam' } })).status).toBe(404);
    const inbox = (await call('GET', '/admin/support/tickets', { token: admin.token })).json;
    const tickets = Array.isArray(inbox) ? inbox : inbox.tickets;
    const report = tickets.find((t: any) => t.ref === r.json.ref);
    expect(report).toMatchObject({ category: 'report', priority: 'high', eventId: e1.id });

    const ids = async (token?: string) => (await call('GET', '/events', { token })).json.events.map((e: any) => e.id).sort();
    expect(await ids(fan.token)).toEqual([e1.id, e2.id].sort());
    expect((await call('PUT', `/me/blocks/${org.id}`, { token: fan.token })).json.blocked).toEqual([org.id]);
    expect(await ids(fan.token)).toEqual([e2.id]);
    expect((await call('GET', '/events/trending', { token: fan.token })).json.events.map((e: any) => e.id)).not.toContain(e1.id);
    expect(await ids()).toEqual([e1.id, e2.id].sort()); // others still see it
    expect((await call('GET', '/me/blocks', { token: fan.token })).json).toEqual([{ id: org.id, name: 'Pulse' }]);
    await call('DELETE', `/me/blocks/${org.id}`, { token: fan.token });
    expect(await ids(fan.token)).toEqual([e1.id, e2.id].sort());
  });
});
