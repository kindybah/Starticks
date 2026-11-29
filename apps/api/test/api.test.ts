import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { Tokens } from '../src/auth';
import { MemoryMedia } from '../src/media';
import { MemoryStore } from '../src/store/memory';

type App = ReturnType<typeof createApp>;
let app: App;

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

async function signup(email: string, organizerName?: string) {
  const r = await call('POST', '/auth/signup', { body: { name: 'Test User', email, password: 'password123', organizerName } });
  expect(r.status).toBe(201);
  return r.json.token as string;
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
  app = createApp({ store: new MemoryStore(), tokens: new Tokens('x'.repeat(40)), media: new MemoryMedia('http://localhost') });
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
