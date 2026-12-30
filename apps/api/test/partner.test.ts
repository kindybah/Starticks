import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { Tokens } from '../src/auth';
import { MemoryMailer } from '../src/email';
import { MemoryMedia } from '../src/media';
import { readPartnerKeys, type PartnerKey } from '../src/partner';
import { FakePayments } from '../src/payments';
import { MemoryStore } from '../src/store/memory';

const LIVE = `stk_live_${'a'.repeat(48)}`;
const TEST = `stk_test_${'b'.repeat(48)}`;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const DAY = 86_400_000;

let app: ReturnType<typeof createApp>;
let store: MemoryStore;
let mailer: MemoryMailer;
let clock: number;
let organizer: string;
let eventId: string;
let tierId: string;

async function call(method: string, path: string, token?: string, data?: unknown) {
  const res = await app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: data === undefined ? undefined : JSON.stringify(data) });
  return { status: res.status, json: (await res.json()) as any };
}
const build = (partners?: PartnerKey[]) =>
  createApp({ store, tokens: new Tokens('x'.repeat(40)), media: new MemoryMedia('http://localhost'), mailer, payments: new FakePayments(), organizerVerification: false, emailVerification: false, now: () => new Date(clock), partners });
const eventBody = (over: object = {}) => ({
  title: 'Nuit de la kora', category: 'music', startsAt: new Date(clock + 5 * DAY).toISOString(), endsAt: new Date(clock + 5.2 * DAY).toISOString(), format: 'in_person', currency: 'GNF',
  venue: { name: 'Palais du Peuple', city: 'Conakry' }, coverUrl: 'https://example.com/a.jpg', tiers: [{ name: 'Standard', price: 50000, capacity: 3 }], ...over,
});
async function publish(token: string, over: object = {}) {
  const e = (await call('POST', '/organizer/events', token, eventBody(over))).json;
  expect((await call('POST', `/organizer/events/${e.id}/publish`, token)).status).toBe(200);
  return e;
}
const signup = async (email: string) => (await call('POST', '/auth/signup', undefined, { name: 'Org', email, password: 'password123', organizerName: 'Kora Live' })).json;
const sold = async () => (await store.getEvent(eventId))!.tiers[0]!.sold;
const order = (ref: string, quantity = 1, over: object = {}) => ({ ref, eventId, items: [{ tierId, quantity }], buyerName: 'Mariama Diallo', expectedTotal: 50000 * quantity, ...over });

beforeEach(async () => {
  store = new MemoryStore();
  mailer = new MemoryMailer();
  clock = Date.now();
  app = build();
  const o = await signup('org@example.com');
  organizer = o.token;
  const keys: PartnerKey[] = (['live', 'test'] as const).map((mode) => ({ id: `wallet-${mode}`, name: 'Wallet', mode, keyHash: hash(mode === 'live' ? LIVE : TEST), organizerIds: [o.user.id], currency: 'GNF' }));
  app = build(keys);
  const e = await publish(organizer);
  eventId = e.id;
  tierId = e.tiers[0].id;
  // Buyers pay no fee and no tax here, so that totals are easy to read.
  await store.putMeta('finance-settings', { feePercentBps: 0, feeFixed: 0, taxRateBps: 0 });
});

describe('partner keys', () => {
  it('is off without keys, and a mistake in the settings keeps it off', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(readPartnerKeys('')).toEqual([]);
    expect(readPartnerKeys('not json')).toEqual([]);
    expect(readPartnerKeys(JSON.stringify([{ id: 'x' }]))).toEqual([]);
    quiet.mockRestore();
    app = build();
    expect((await call('GET', '/partner/v1/events', LIVE)).status).toBe(404);
  });
  it('refuses unknown keys and ordinary sign-ins', async () => {
    for (const key of [undefined, 'x', organizer, `stk_live_${'c'.repeat(48)}`, hash(LIVE)]) expect((await call('GET', '/partner/v1/events', key)).status).toBe(401);
  });
  it('a test key can look but never sell', async () => {
    const r = await call('GET', '/partner/v1/events', TEST);
    expect([r.status, r.json.mode, r.json.events.length]).toEqual([200, 'test', 1]);
    for (const [path, data] of [['/partner/v1/orders', order('a')], ['/partner/v1/orders/a/confirm', {}], ['/partner/v1/orders/a/cancel', {}]] as const) expect((await call('POST', path, TEST, data)).status).toBe(403);
    expect(await sold()).toBe(0);
  });
  it('limits the number of requests', async () => {
    let last = 200;
    for (let i = 0; i <= 120; i++) last = (await call('GET', '/partner/v1/events', LIVE)).status;
    expect(last).toBe(429);
  });
});

describe('partner events', () => {
  it("shows only the listed organizers' own events, on sale, in the partner's currency", async () => {
    await publish(organizer, { currency: 'USD' });
    await call('POST', '/organizer/events', organizer, eventBody({ title: 'A draft' }));
    const other = (await signup('other@example.com')).token;
    const theirs = await publish(other);
    const r = await call('GET', '/partner/v1/events', LIVE);
    expect(r.json.events.map((e: any) => e.id)).toEqual([eventId]);
    expect(r.json.events[0]).toMatchObject({ place: 'Palais du Peuple, Conakry', currency: 'GNF', tiers: [{ price: 50000, left: 3 }] });
    expect((await call('POST', '/partner/v1/orders', LIVE, order('x', 1, { eventId: theirs.id, items: [{ tierId: theirs.tiers[0].id, quantity: 1 }] }))).status).toBe(404);
    clock += 6 * DAY;
    expect((await call('GET', '/partner/v1/events', LIVE)).json.events).toEqual([]);
  });
  it('prices include the fee that a buyer pays', async () => {
    await store.putMeta('finance-settings', { feePercentBps: 1000, feeFixed: 0, taxRateBps: 0, feePaidBy: 'buyer' });
    expect((await call('GET', '/partner/v1/events', LIVE)).json.events[0].tiers[0].price).toBe(55000);
    expect((await call('POST', '/partner/v1/quotes', LIVE, { eventId, items: [{ tierId, quantity: 2 }] })).json).toMatchObject({ subtotal: 100000, fees: 10000, total: 110000 });
    expect((await call('POST', '/partner/v1/orders', LIVE, order('cheap'))).json.issues.code).toBe('price_changed');
    expect(await sold()).toBe(0);
  });
});

describe('partner orders', () => {
  it('holds, confirms and gives codes that open the door once', async () => {
    const held = await call('POST', '/partner/v1/orders', LIVE, order('w1', 2));
    expect([held.status, held.json.status, held.json.tickets]).toEqual([201, 'pending', []]);
    expect(await sold()).toBe(2);
    const paid = await call('POST', '/partner/v1/orders/w1/confirm', LIVE, {});
    expect(paid.json.status).toBe('paid');
    expect(paid.json.tickets).toHaveLength(2);
    const code = paid.json.tickets[0].code;
    expect((await call('POST', '/organizer/checkin', organizer, { code, eventId })).status).toBe(200);
    // Repeating the confirmation must not clear the check-in.
    expect((await call('POST', '/partner/v1/orders/w1/confirm', LIVE, {})).json.tickets).toEqual(paid.json.tickets);
    expect((await call('POST', '/organizer/checkin', organizer, { code, eventId })).status).toBe(409);
    expect((await call('POST', '/partner/v1/orders/w1/cancel', LIVE, {})).json.issues.code).toBe('already_used');
    expect((await call('GET', `/organizer/events/${eventId}/attendees`, organizer)).json[0].holderName).toBe('Mariama Diallo');
    expect(mailer.sent.filter((m) => !m.to)).toEqual([]);
  });
  it('the same ref, even at the same moment, takes seats once', async () => {
    const r = await Promise.all([1, 2, 3].map(() => call('POST', '/partner/v1/orders', LIVE, order('same'))));
    expect(new Set(r.map((x) => x.json.id)).size).toBe(1);
    expect(await sold()).toBe(1);
    expect((await call('POST', '/partner/v1/orders', LIVE, order('same', 2))).json.issues.code).toBe('ref_used');
  });
  it('never sells more than there is', async () => {
    const r = await Promise.all([1, 2, 3, 4, 5].map((n) => call('POST', '/partner/v1/orders', LIVE, order(`n${n}`))));
    expect(r.map((x) => x.status).sort()).toEqual([201, 201, 201, 409, 409]);
    expect(await sold()).toBe(3);
  });
  it('an unconfirmed order gives its seats back once and cannot be confirmed later', async () => {
    await call('POST', '/partner/v1/orders', LIVE, order('late', 2));
    expect(await sold()).toBe(2);
    clock += 16 * 60_000;
    expect((await app.sweepExpiredHolds()).released).toBe(1);
    await app.sweepExpiredHolds();
    expect(await sold()).toBe(0);
    expect((await call('POST', '/partner/v1/orders/late/confirm', LIVE, {})).json.issues.code).toBe('order_expired');
  });
  it('a confirmation that stopped half-way is finished by repeating it', async () => {
    await call('POST', '/partner/v1/orders', LIVE, order('half'));
    const put = vi.spyOn(store, 'putTickets').mockRejectedValueOnce(new Error('database away'));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await call('POST', '/partner/v1/orders/half/confirm', LIVE, {})).status).toBe(500);
    quiet.mockRestore();
    put.mockRestore();
    const r = await call('POST', '/partner/v1/orders/half/confirm', LIVE, {});
    expect(await store.getTicket(r.json.tickets[0].code)).toBeTruthy();
  });
  it('can be cancelled until the day before, which frees the seat and voids the code', async () => {
    await call('POST', '/partner/v1/orders', LIVE, order('c'));
    const code = (await call('POST', '/partner/v1/orders/c/confirm', LIVE, {})).json.tickets[0].code;
    const all = await Promise.all([1, 2].map(() => call('POST', '/partner/v1/orders/c/cancel', LIVE, {})));
    expect(all.map((r) => r.json.status)).toEqual(['refunded', 'refunded']);
    expect(await sold()).toBe(0);
    expect((await call('POST', '/organizer/checkin', organizer, { code, eventId })).status).toBe(404);
    await call('POST', '/partner/v1/orders', LIVE, order('d'));
    await call('POST', '/partner/v1/orders/d/confirm', LIVE, {});
    clock += 4.5 * DAY;
    expect((await call('POST', '/partner/v1/orders/d/cancel', LIVE, {})).json.issues.code).toBe('too_late');
    // A cancelled event always gives the money back.
    const e = (await store.getEvent(eventId))!;
    await store.replaceEvent({ ...e, status: 'cancelled', version: e.version + 1 });
    expect((await call('GET', '/partner/v1/orders/d', LIVE)).json.eventStatus).toBe('cancelled');
    expect((await call('POST', '/partner/v1/orders/d/cancel', LIVE, {})).json.status).toBe('refunded');
  });
  it('never adds to what Starticks owes the organizer, because the partner holds the money', async () => {
    const before = (await call('GET', '/organizer/payouts', organizer)).json.balance;
    await call('POST', '/partner/v1/orders', LIVE, order('money', 3));
    await call('POST', '/partner/v1/orders/money/confirm', LIVE, {});
    clock += 60 * DAY;
    const after = (await call('GET', '/organizer/payouts', organizer)).json.balance;
    expect([after.available, after.pending, after.otherCurrencies?.map((b: any) => b.available + b.pending) ?? []].flat().every((n) => n === 0)).toBe(true);
    expect(before.available).toBe(0);
    expect(await store.listLedger({ eventId })).toEqual([]);
    expect((await store.listAllOrders())[0]!.partner).toMatchObject({ ref: 'money', total: 150000 });
  });
});
