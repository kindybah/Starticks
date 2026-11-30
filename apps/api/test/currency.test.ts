import { beforeEach, describe, expect, it } from 'vitest';
import { COUNTRIES, CURRENCIES, computeTotals, currencyDecimals, DEFAULT_FINANCE, formatMoney, setFormatLanguage, toMinor, minorToInput } from '@starticks/shared';
import { createApp } from '../src/app';
import { Tokens } from '../src/auth';
import { MemoryMailer } from '../src/email';
import { FakePayments } from '../src/payments';
import { MemoryMedia } from '../src/media';
import { MemoryStore } from '../src/store/memory';

describe('countries and currencies', () => {
  it('covers the world and knows each currency’s decimals', () => {
    expect(COUNTRIES.length).toBeGreaterThan(240);
    expect(CURRENCIES.length).toBeGreaterThan(150);
    expect(new Set(COUNTRIES.map((c) => c.code)).size).toBe(COUNTRIES.length);
    // Every country's default currency exists in the list.
    const codes = new Set(CURRENCIES.map((c) => c.code));
    expect(COUNTRIES.filter((c) => !codes.has(c.currency)).map((c) => c.code)).toEqual([]);
    expect([currencyDecimals('USD'), currencyDecimals('GNF'), currencyDecimals('XOF'), currencyDecimals('KWD')]).toEqual([2, 0, 0, 3]);
  });

  it('parses and formats amounts in the currency’s own units', () => {
    setFormatLanguage('en');
    expect(toMinor('12.50', 'EUR')).toBe(1250);
    expect(toMinor('50 000', 'GNF')).toBe(50000);
    expect(toMinor('12,5', 'EUR')).toBe(1250);
    expect(toMinor('1.234', 'KWD')).toBe(1230);
    expect(Number.isNaN(toMinor('abc', 'USD'))).toBe(true);
    expect(minorToInput(50000, 'GNF')).toBe('50000');
    expect(minorToInput(1250, 'EUR')).toBe('12.50');
    expect(formatMoney(50000, 'GNF')).toMatch(/50,000/);
    expect(formatMoney(2500, 'USD')).toBe('$25');
    expect(formatMoney(1250, 'EUR')).toBe('€12.50');
  });

  it('applies the USD fixed fee only to USD events, or the per-currency one', () => {
    const f = { ...DEFAULT_FINANCE, feeFixedByCurrency: { GNF: 5000 } };
    expect(computeTotals([10_000], f, 'USD').fees).toBe(350 + 99);
    expect(computeTotals([100_000], f, 'GNF').fees).toBe(3500 + 5000);
    expect(computeTotals([1000], f, 'EUR').fees).toBe(35);
  });
});

describe('events in other currencies', () => {
  let app: ReturnType<typeof createApp>;
  let store: MemoryStore;
  let mailer: MemoryMailer;
  const clock = new Date('2027-03-01T15:00:00Z');
  beforeEach(() => {
    store = new MemoryStore();
    mailer = new MemoryMailer();
    app = createApp({ store, tokens: new Tokens('x'.repeat(40)), media: new MemoryMedia('http://localhost'), mailer, payments: new FakePayments(), organizerVerification: false, now: () => clock });
  });
  const call = async (method: string, path: string, opts: { token?: string; body?: unknown } = {}) => {
    const res = await app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) }, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  };
  const signup = async (email: string, organizerName?: string) => {
    const r = await call('POST', '/auth/signup', { body: { name: 'Test Person', email, password: 'password123', organizerName } });
    const code = [...mailer.sent].reverse().find((m) => m.to === email && m.tag === 'verify_email')!.subject.slice(0, 6);
    await call('POST', '/auth/verify-email', { token: r.json.token, body: { code } });
    return { token: r.json.token as string, id: r.json.user.id as string };
  };
  const bump = async (id: string, patch: Record<string, unknown>) => {
    const cur = (await store.getEvent(id))! as any;
    await store.replaceEvent({ ...cur, ...patch, version: (cur.version ?? 0) + 1 });
  };
  const eventBody = (extra: Record<string, unknown>, price: number) => {
    const start = new Date(clock.getTime() - 5 * 86_400_000).toISOString();
    return { title: 'Conakry Live', category: 'music', startsAt: start, endsAt: new Date(Date.parse(start) + 3 * 3_600_000).toISOString(), format: 'in_person', venue: { name: 'Palais', city: 'Conakry', country: 'Guinea' }, coverUrl: 'https://example.com/a.jpg', tiers: [{ name: 'GA', price, capacity: 50 }], ...extra };
  };

  it('sells in GNF, keeps a separate GNF balance, and records a manual payout', async () => {
    const org = await signup('org@example.com', 'Conakry Nights');
    expect((await call('POST', '/organizer/events', { token: org.token, body: eventBody({ currency: 'ZZZ' }, 50000) })).status).toBe(400);
    // Card payments aren't available in every currency; free events still are.
    expect((await call('POST', '/organizer/events', { token: org.token, body: eventBody({ currency: 'IRR', country: 'IR' }, 50000) })).status).toBe(400);
    expect((await call('POST', '/organizer/events', { token: org.token, body: eventBody({ currency: 'IRR', country: 'IR' }, 0) })).status).toBe(201);

    const e = (await call('POST', '/organizer/events', { token: org.token, body: eventBody({ currency: 'gnf', country: 'gn' }, 50000) })).json;
    expect([e.currency, e.country]).toEqual(['GNF', 'GN']);
    // Published so it can be bought (event dates are in the past for the payout delay; allow the order by publishing first).
    await bump(e.id, { status: 'published', startsAt: new Date(clock.getTime() + 86_400_000).toISOString(), endsAt: new Date(clock.getTime() + 2 * 86_400_000).toISOString() });
    const buyer = await signup('fan@example.com');
    const o = await call('POST', '/orders', { token: buyer.token, body: { eventId: e.id, items: [{ tierId: e.tiers[0].id, quantity: 2 }], buyer: { name: 'Fan', email: 'fan@example.com' } } });
    expect(o.status).toBe(201);
    expect(o.json.currency).toBe('GNF');
    expect(o.json.subtotal).toBe(100000);
    expect(o.json.fees).toBe(2 * 1750); // 3.5% only: no USD fixed fee on GNF tickets
    await app.request('/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': 't=1,v1=x' }, body: JSON.stringify({ type: 'checkout.session.completed', data: { object: { metadata: { orderId: o.json.id }, payment_status: 'paid', payment_intent: 'pi_1' } } }) });
    // Event over and past the payout delay.
    await bump(e.id, { startsAt: new Date(clock.getTime() - 9 * 86_400_000).toISOString(), endsAt: new Date(clock.getTime() - 8 * 86_400_000).toISOString() });

    const view = (await call('GET', '/organizer/payouts', { token: org.token })).json;
    expect(view.balance.available).toBe(0);
    expect(view.balance.otherCurrencies).toEqual([{ currency: 'GNF', available: 100000, pending: 0, paidOut: 0, refunded: 0 }]);

    const admin = await signup('boss@example.com');
    await store.updateUser(admin.id, { role: 'admin' });
    expect((await call('POST', '/admin/payouts', { token: admin.token, body: { organizerId: org.id, amount: 200000, currency: 'GNF' } })).status).toBe(400);
    const p = await call('POST', '/admin/payouts', { token: admin.token, body: { organizerId: org.id, amount: 60000, currency: 'GNF', note: 'Orange Money' } });
    expect(p.status).toBe(201);
    expect(p.json).toMatchObject({ currency: 'GNF', method: 'manual', status: 'paid' });
    expect((await call('GET', '/organizer/payouts', { token: org.token })).json.balance.otherCurrencies[0]).toMatchObject({ available: 40000, paidOut: 60000 });

    const stats = (await call('GET', '/organizer/stats', { token: org.token })).json;
    expect(stats.currency).toBe('GNF');
  });
});
