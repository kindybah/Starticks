import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { Tokens } from '../src/auth';
import { MemoryMailer } from '../src/email';
import { MemoryMedia } from '../src/media';
import { MemoryStore } from '../src/store/memory';

type App = ReturnType<typeof createApp>;
let app: App;
let mailer: MemoryMailer;

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const res = await app.request(`/api${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return { status: res.status, json: (await res.json()) as any };
}

/** Latest verification code emailed to `email` (the subject starts with it). */
const lastCode = (email: string) => [...mailer.sent].reverse().find((m) => m.to === email && m.tag === 'verify_email')!.subject.slice(0, 6);

/** Signs up and confirms the email with the code from the (in-memory) inbox, like a real user. */
async function signup(email: string, organizerName?: string, opts: { verify?: boolean } = { verify: true }) {
  const r = await call('POST', '/auth/signup', { body: { name: 'Test User', email, password: 'password123', organizerName } });
  expect(r.status).toBe(201);
  const token = r.json.token as string;
  if (opts.verify !== false) expect((await call('POST', '/auth/verify-email', { token, body: { code: lastCode(email.toLowerCase()) } })).status).toBe(200);
  return token;
}

const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

const eventBody = (capacity = 2) => ({
  title: 'Test Concert',
  category: 'music',
  startsAt: future(5),
  endsAt: future(5.2),
  format: 'in_person',
  venue: { name: 'Hall', city: 'Austin' },
  coverUrl: 'https://example.com/a.jpg',
  tiers: [{ name: 'GA', price: 2000, capacity }],
});

beforeEach(() => {
  mailer = new MemoryMailer();
  app = createApp({ store: new MemoryStore(), tokens: new Tokens('x'.repeat(40)), media: new MemoryMedia('http://localhost'), mailer });
});

describe('auth', () => {
  it('signs up, logs in and rejects bad passwords and duplicate emails', async () => {
    await signup('a@example.com');
    expect((await call('POST', '/auth/signup', { body: { name: 'Dup', email: 'A@example.com', password: 'password123' } })).status).toBe(409);
    const ok = await call('POST', '/auth/login', { body: { email: 'a@example.com', password: 'password123' } });
    expect(ok.status).toBe(200);
    expect((await call('GET', '/me', { token: ok.json.token })).json.email).toBe('a@example.com');
    expect((await call('POST', '/auth/login', { body: { email: 'a@example.com', password: 'nope' } })).status).toBe(401);
  });

  it('returns field issues for invalid input', async () => {
    const r = await call('POST', '/auth/signup', { body: { name: 'A', email: 'bad', password: '1' } });
    expect(r.status).toBe(400);
    expect(Object.keys(r.json.issues)).toEqual(expect.arrayContaining(['name', 'email', 'password']));
  });
});

describe('events and orders', () => {
  it('only lists events once published, and only the owner can edit', async () => {
    const org = await signup('org@example.com', 'Org Co');
    const other = await signup('other@example.com', 'Other Co');
    const created = await call('POST', '/organizer/events', { token: org, body: eventBody() });
    expect(created.status).toBe(201);
    const id = created.json.id;

    expect((await call('GET', '/events')).json.total).toBe(0);
    expect((await call('GET', `/events/${id}`)).status).toBe(404);
    expect((await call('PUT', `/organizer/events/${id}`, { token: other, body: eventBody() })).status).toBe(404);

    expect((await call('POST', `/organizer/events/${id}/publish`, { token: org })).status).toBe(200);
    const list = await call('GET', '/events?q=concert&city=austin');
    expect(list.json.total).toBe(1);
    expect(list.json.events[0].minPrice).toBe(2000);
  });

  it('never oversells, even under concurrent orders', async () => {
    const org = await signup('org@example.com', 'Org Co');
    const buyer = await signup('buyer@example.com');
    const { json: ev } = await call('POST', '/organizer/events', { token: org, body: eventBody(3) });
    await call('POST', `/organizer/events/${ev.id}/publish`, { token: org });
    const tierId = ev.tiers[0].id;
    const order = () =>
      call('POST', '/orders', { token: buyer, body: { eventId: ev.id, items: [{ tierId, quantity: 1 }], buyer: { name: 'Buyer', email: 'b@example.com' } } });

    const results = await Promise.all([order(), order(), order(), order(), order()]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409)).toHaveLength(2);

    const first = results.find((r) => r.status === 201)!.json;
    expect(first.subtotal).toBe(2000);
    expect(first.fees).toBe(2000 * 0.035 + 99);
    expect((await call('GET', `/events/${ev.id}`)).json.event.soldOut).toBe(true);
    expect((await call('GET', '/me/orders', { token: buyer })).json).toHaveLength(3);
  });

  it('keeps sold counts when an organizer edits, and blocks unsafe edits', async () => {
    const org = await signup('org@example.com', 'Org Co');
    const buyer = await signup('buyer@example.com');
    const { json: ev } = await call('POST', '/organizer/events', { token: org, body: eventBody(5) });
    await call('POST', `/organizer/events/${ev.id}/publish`, { token: org });
    const tierId = ev.tiers[0].id;
    await call('POST', '/orders', { token: buyer, body: { eventId: ev.id, items: [{ tierId, quantity: 2 }], buyer: { name: 'Buyer', email: 'b@example.com' } } });

    const edited = await call('PUT', `/organizer/events/${ev.id}`, {
      token: org,
      body: { ...eventBody(10), title: 'Renamed', tiers: [{ id: tierId, name: 'GA', price: 2000, capacity: 10 }] },
    });
    expect(edited.status).toBe(200);
    expect(edited.json.tiers[0].sold).toBe(2);
    expect(edited.json.slug).toBe('renamed');

    const shrink = await call('PUT', `/organizer/events/${ev.id}`, { token: org, body: { ...eventBody(1), tiers: [{ id: tierId, name: 'GA', price: 2000, capacity: 1 }] } });
    expect(shrink.status).toBe(400);
    expect((await call('DELETE', `/organizer/events/${ev.id}`, { token: org })).status).toBe(409);
  });

  it('checks a ticket in exactly once and reports stats', async () => {
    const org = await signup('org@example.com', 'Org Co');
    const buyer = await signup('buyer@example.com');
    const { json: ev } = await call('POST', '/organizer/events', { token: org, body: eventBody(5) });
    await call('POST', `/organizer/events/${ev.id}/publish`, { token: org });
    const { json: order } = await call('POST', '/orders', {
      token: buyer,
      body: { eventId: ev.id, items: [{ tierId: ev.tiers[0].id, quantity: 2 }], buyer: { name: 'Buyer', email: 'b@example.com' } },
    });
    const code: string = order.tickets[0].code;

    expect((await call('POST', '/organizer/checkin', { token: buyer, body: { code } })).status).toBe(403);
    expect((await call('POST', '/organizer/checkin', { token: org, body: { code: code.toLowerCase() } })).status).toBe(200);
    expect((await call('POST', '/organizer/checkin', { token: org, body: { code } })).status).toBe(409);

    const stats = (await call('GET', '/organizer/stats', { token: org })).json;
    expect(stats.ticketsSold).toBe(2);
    expect(stats.grossSales).toBe(4000);
    expect(stats.checkInRate).toBe(0.5);
    expect((await call('GET', `/organizer/events/${ev.id}/attendees`, { token: org })).json).toHaveLength(2);
  });
});

describe('admin, CMS, templates and demo data', () => {
  const makeApp = () => {
    const store = new MemoryStore();
    mailer = new MemoryMailer();
    app = createApp({ store, tokens: new Tokens('x'.repeat(40)), media: new MemoryMedia('http://localhost'), demoPassword: async () => 'demo-pass-123', mailer });
    return store;
  };
  const loginAs = async (email: string, password = 'demo-pass-123') => (await call('POST', '/auth/login', { body: { email, password } })).json.token as string;

  it('seeds demo data once, flags it, and removes only demo data', async () => {
    const store = makeApp();
    const { seedDemo } = await import('../src/seed');
    const first = await seedDemo(store, { password: 'demo-pass-123' });
    expect(first.seeded).toBe(true);
    expect((await seedDemo(store, { password: 'demo-pass-123' })).seeded).toBe(false);

    const admin = await loginAs('demo-admin@starticks.com');
    const stats = (await call('GET', '/admin/stats', { token: admin })).json;
    expect(stats.demo.events).toBe(first.events);
    expect(stats.admins).toBe(1);

    // A real organizer's event survives demo removal.
    const realOrg = await signup('real@example.com', 'Real Co');
    await call('POST', '/organizer/events', { token: realOrg, body: eventBody() });
    // Demo admins can't delete the demo data they're signed in as; promote a real admin first.
    expect((await call('DELETE', '/admin/demo', { token: admin })).status).toBe(400);
    const realId = (await call('GET', '/me', { token: realOrg })).json.id;
    expect((await call('PATCH', `/admin/users/${realId}`, { token: admin, body: { role: 'admin' } })).json.role).toBe('admin');
    const removed = (await call('DELETE', '/admin/demo', { token: realOrg })).json;
    expect(removed.events).toBe(first.events);
    const left = (await call('GET', '/admin/events', { token: realOrg })).json;
    expect(left).toHaveLength(1);
    expect(left[0].isDemo).toBe(false);
  });

  it('protects admin routes and lets admins suspend users', async () => {
    const store = makeApp();
    const { seedDemo } = await import('../src/seed');
    await seedDemo(store, { password: 'demo-pass-123' });
    const user = await signup('u@example.com');
    expect((await call('GET', '/admin/stats', { token: user })).status).toBe(403);
    const admin = await loginAs('demo-admin@starticks.com');
    const adminId = (await call('GET', '/me', { token: admin })).json.id;
    expect((await call('PATCH', `/admin/users/${adminId}`, { token: admin, body: { suspended: true } })).status).toBe(400);

    const uid = (await call('GET', '/me', { token: user })).json.id;
    await call('PATCH', `/admin/users/${uid}`, { token: admin, body: { suspended: true } });
    expect((await call('GET', '/me', { token: user })).status).toBe(401);
    expect((await call('POST', '/auth/login', { body: { email: 'u@example.com', password: 'password123' } })).status).toBe(403);
  });

  it('serves CMS settings and featured events', async () => {
    const store = makeApp();
    const { seedDemo } = await import('../src/seed');
    await seedDemo(store, { password: 'demo-pass-123' });
    const admin = await loginAs('demo-admin@starticks.com');
    const site = (await call('GET', '/site')).json;
    expect(site.settings.hero.title).toMatch(/nights/);
    expect(site.featured.length).toBeGreaterThan(0);
    const put = await call('PUT', '/admin/site', {
      token: admin,
      body: { hero: { title: 'Live music tonight', accent: 'tonight', subtitle: '' }, announcement: { enabled: true, text: 'Launch week!', tone: 'promo' } },
    });
    expect(put.status).toBe(200);
    expect((await call('GET', '/site')).json.settings.announcement.text).toBe('Launch week!');
  });

  it('manages ticket templates and resolves them for events', async () => {
    makeApp();
    const org = await signup('org@example.com', 'Org Co');
    const other = await signup('other@example.com', 'Other Co');
    const list = (await call('GET', '/organizer/templates', { token: org })).json;
    expect(list.builtin.length).toBeGreaterThanOrEqual(6);
    const tpl = {
      name: 'Mine', layout: 'classic', size: 'ticket', font: 'jakarta',
      colors: { background: '#000000', text: '#FFFFFF', accent: '#FFC32C', muted: '#999999' },
      fields: { venue: true, date: true, price: true, holder: true, tier: true, orderId: true, organizer: true, terms: false },
    };
    const created = await call('POST', '/organizer/templates', { token: org, body: tpl });
    expect(created.status).toBe(201);
    expect((await call('POST', '/organizer/templates', { token: org, body: { ...tpl, colors: { ...tpl.colors, accent: 'yellow' } } })).status).toBe(400);

    // Another organizer can't attach or edit it.
    expect((await call('POST', '/organizer/events', { token: other, body: { ...eventBody(), ticketTemplateId: created.json.id } })).status).toBe(400);
    expect((await call('PUT', `/organizer/templates/${created.json.id}`, { token: other, body: tpl })).status).toBe(404);

    const ev = (await call('POST', '/organizer/events', { token: org, body: { ...eventBody(), ticketTemplateId: created.json.id } })).json;
    expect((await call('GET', `/events/${ev.id}/ticket-template`)).json.name).toBe('Mine');
    expect((await call('DELETE', `/organizer/templates/${created.json.id}`, { token: org })).status).toBe(409);
  });
});

describe('account deletion', () => {
  it('requires the password, frees the email, and protects live events and the last admin', async () => {
    const store = new MemoryStore();
    mailer = new MemoryMailer();
    app = createApp({ store, tokens: new Tokens('x'.repeat(40)), media: new MemoryMedia('http://localhost'), mailer });
    const t = await signup('bye@example.com');
    expect((await call('DELETE', '/me', { token: t, body: { password: 'wrong' } })).status).toBe(401);
    expect((await call('DELETE', '/me', { token: t, body: { password: 'password123' } })).status).toBe(200);
    expect((await call('GET', '/me', { token: t })).status).toBe(401);
    expect((await call('POST', '/auth/signup', { body: { name: 'Again', email: 'bye@example.com', password: 'password123' } })).status).toBe(201);

    const org = await signup('org@example.com', 'Org Co');
    const buyer = await signup('buyer@example.com');
    const { json: ev } = await call('POST', '/organizer/events', { token: org, body: eventBody(5) });
    await call('POST', `/organizer/events/${ev.id}/publish`, { token: org });
    const order = await call('POST', '/orders', { token: buyer, body: { eventId: ev.id, items: [{ tierId: ev.tiers[0].id, quantity: 1 }], buyer: { name: 'Buyer', email: 'b@example.com' } } });
    expect(order.status).toBe(201);
    expect((await call('DELETE', '/me', { token: org, body: { password: 'password123' } })).status).toBe(409);

    const orgId = (await call('GET', '/me', { token: org })).json.id;
    await store.updateUser(orgId, { role: 'admin' });
    expect((await call('DELETE', '/me', { token: org, body: { password: 'password123' } })).json.error).toMatch(/only admin/);
  });
});


describe('email verification, notifications and emails', () => {
  it('requires the emailed code before buying, with attempt limits and resend cooldown', async () => {
    const org = await signup('org@example.com', 'Org Co');
    const { json: ev } = await call('POST', '/organizer/events', { token: org, body: eventBody(5) });
    await call('POST', `/organizer/events/${ev.id}/publish`, { token: org });

    const t = await signup('new@example.com', undefined, { verify: false });
    expect((await call('GET', '/me', { token: t })).json.emailVerified).toBe(false);
    const buy = () => call('POST', '/orders', { token: t, body: { eventId: ev.id, items: [{ tierId: ev.tiers[0].id, quantity: 1 }], buyer: { name: 'New Person', email: 'new@example.com' } } });
    expect((await buy()).status).toBe(403);

    const code = lastCode('new@example.com');
    const wrong = code === '000000' ? '111111' : '000000';
    expect((await call('POST', '/auth/verify-email', { token: t, body: { code: wrong } })).status).toBe(400);
    expect((await call('POST', '/auth/resend-code', { token: t })).status).toBe(429); // 60 s cooldown
    expect((await call('POST', '/auth/verify-email', { token: t, body: { code } })).json.emailVerified).toBe(true);
    expect(mailer.sent.some((m) => m.to === 'new@example.com' && m.tag === 'welcome')).toBe(true);

    const order = await buy();
    expect(order.status).toBe(201);
    const confirmation = mailer.sent.find((m) => m.tag === 'order_confirmation')!;
    expect(confirmation.to).toBe('new@example.com');
    expect(confirmation.html).toContain(`/qr.png?d=${order.json.tickets[0].code}`);
    expect(confirmation.html).toContain('228 Park Avenue S');
  });

  it('notifies buyers and organizers, and marks notifications read', async () => {
    const org = await signup('org@example.com', 'Org Co');
    const buyer = await signup('buyer@example.com');
    const { json: ev } = await call('POST', '/organizer/events', { token: org, body: eventBody(5) });
    await call('POST', `/organizer/events/${ev.id}/publish`, { token: org });
    const { json: order } = await call('POST', '/orders', { token: buyer, body: { eventId: ev.id, items: [{ tierId: ev.tiers[0].id, quantity: 1 }], buyer: { name: 'Buyer One', email: 'buyer@example.com' } } });
    await call('POST', '/organizer/checkin', { token: org, body: { code: order.tickets[0].code } });

    const mine = (await call('GET', '/me/notifications', { token: buyer })).json;
    expect(mine.items.map((n: any) => n.kind)).toEqual(expect.arrayContaining(['account_verified', 'order_confirmed', 'ticket_checked_in']));
    expect(mine.unread).toBe(mine.items.length);
    const orgs = (await call('GET', '/me/notifications', { token: org })).json;
    expect(orgs.items.map((n: any) => n.kind)).toEqual(expect.arrayContaining(['event_published', 'new_sale']));

    await call('POST', '/me/notifications/read', { token: buyer, body: { ids: [mine.items[0].id] } });
    expect((await call('GET', '/me/notifications', { token: buyer })).json.unread).toBe(mine.items.length - 1);
    await call('POST', '/me/notifications/read', { token: buyer });
    expect((await call('GET', '/me/notifications', { token: buyer })).json.unread).toBe(0);
  });

  it('serves QR images only for valid codes', async () => {
    const ok = await app.request('/api/qr.png?d=ABCD2345EF');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect((await app.request('/api/qr.png?d=<script>')).status).toBe(400);
  });
});

describe('email verification switch', () => {
  it('when off, sign-ups are usable immediately and get a welcome email instead of a code', async () => {
    mailer = new MemoryMailer();
    app = createApp({ store: new MemoryStore(), tokens: new Tokens('x'.repeat(40)), media: new MemoryMedia('http://localhost'), mailer, emailVerification: false });
    const r = await call('POST', '/auth/signup', { body: { name: 'Quick Start', email: 'q@example.com', password: 'password123' } });
    expect(r.json.user.emailVerified).toBe(true);
    expect(mailer.sent.map((m) => m.tag)).toEqual(['welcome']);
  });
});
