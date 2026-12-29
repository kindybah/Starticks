import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_FINANCE, addUsBusinessDays, eventLedgerBalance, isUsBusinessDay, type FinanceSettings } from '@starticks/shared';
import { createApp } from '../src/app';
import { Tokens } from '../src/auth';
import { MemoryMailer } from '../src/email';
import { FakePayments } from '../src/payments';
import { MemoryMedia } from '../src/media';
import { MemoryStore } from '../src/store/memory';

type App = ReturnType<typeof createApp>;
let app: App;
let store: MemoryStore;
let mailer: MemoryMailer;
let payments: FakePayments;
let clock: Date;
const DAY = 86_400_000;

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const res = await app.request(`/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let json: any = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* CSV */
  }
  return { status: res.status, json, text, headers: res.headers };
}

let evtN = 0;
/** Delivers a Stripe event to the webhook (FakePayments skips signature checks; the real check is tested in api.test). */
async function webhook(type: string, object: Record<string, unknown>, id = `evt_${++evtN}`, extra: Record<string, unknown> = {}) {
  const r = await app.request('/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': 't=1,v1=fake' }, body: JSON.stringify({ id, type, data: { object }, ...extra }) });
  return { status: r.status, json: (await r.json()) as any };
}

const lastCode = (email: string) => [...mailer.sent].reverse().find((m) => m.to === email && m.tag === 'verify_email')!.subject.slice(0, 6);
async function signup(email: string, organizerName?: string) {
  const r = await call('POST', '/auth/signup', { body: { name: 'Test User', email, password: 'password123', organizerName } });
  expect(r.status).toBe(201);
  const token = r.json.token as string;
  expect((await call('POST', '/auth/verify-email', { token, body: { code: lastCode(email) } })).status).toBe(200);
  return { token, id: r.json.user.id as string };
}

const venue = { name: 'Madison Hall', address: '4 Pennsylvania Plaza', city: 'New York', region: 'NY', postalCode: '10001', country: 'US' };
function eventBody(o: { capacity?: number; startsInDays?: number; currency?: string; venue?: Record<string, unknown>; title?: string } = {}) {
  const start = clock.getTime() + (o.startsInDays ?? 5) * DAY;
  return {
    title: o.title ?? 'Test Concert',
    category: 'music',
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + 4 * 3_600_000).toISOString(),
    format: 'in_person',
    country: 'US',
    venue: o.venue ?? venue,
    currency: o.currency ?? 'USD',
    coverUrl: 'https://example.com/a.jpg',
    tiers: [{ name: 'GA', price: 2000, capacity: o.capacity ?? 5 }],
  };
}

async function setFinance(patch: Partial<FinanceSettings>) {
  await store.putMeta('finance-settings', { ...DEFAULT_FINANCE, ...patch });
}

let org: { token: string; id: string };
let buyer: { token: string; id: string };
let admin: { token: string; id: string };

async function publishEvent(o: Parameters<typeof eventBody>[0] = {}) {
  const { json: ev } = await call('POST', '/organizer/events', { token: org.token, body: eventBody(o) });
  expect((await call('POST', `/organizer/events/${ev.id}/publish`, { token: org.token })).status).toBe(200);
  return ev as { id: string; tiers: { id: string }[] };
}

async function checkout(ev: { id: string; tiers: { id: string }[] }, quantity = 2, token: string | null = buyer.token) {
  return call('POST', '/checkout/sessions', { token: token ?? undefined, body: { eventId: ev.id, items: [{ tierId: ev.tiers[0]!.id, quantity }], buyer: { name: 'Buyer One', email: 'buyer@example.com' } } });
}

/** Buyer pays: Stripe completes the session (adding tax) and sends checkout.session.completed. */
async function pay(orderId: string, tax?: number, opts: { amountTotal?: number } = {}) {
  const o = (await store.getOrder(orderId))!;
  const sess = payments.completeElements(o.stripeSessionId!, { tax, amountTotal: opts.amountTotal });
  return webhook('checkout.session.completed', sess);
}

async function onboard(organizer = org) {
  const s = await call('POST', '/organizer/payouts/account-session', { token: organizer.token });
  expect(s.status).toBe(200);
  payments.accounts.set(s.json.accountId, { active: true });
  // Stripe tells us when onboarding completes (Connect endpoint).
  const acct = { id: s.json.accountId, type: 'none', details_submitted: true, payouts_enabled: true, capabilities: { transfers: 'active' }, requirements: { currently_due: [], past_due: [] }, metadata: { organizerId: organizer.id } };
  expect((await webhook('account.updated', acct, `evt_acct_${s.json.accountId}`, { account: s.json.accountId })).json.received).toBe(true);
  return s.json.accountId as string;
}

beforeEach(async () => {
  clock = new Date('2026-12-02T15:00:00.000Z'); // a Wednesday
  mailer = new MemoryMailer();
  store = new MemoryStore();
  store.clock = () => clock.getTime();
  payments = new FakePayments();
  app = createApp({ store, tokens: new Tokens('x'.repeat(40)), media: new MemoryMedia('http://localhost'), mailer, payments, organizerVerification: false, now: () => clock });
  org = await signup('org@example.com', 'Org Co');
  buyer = await signup('buyer@example.com');
  admin = await signup('boss@example.com');
  await store.updateUser(admin.id, { role: 'admin' });
});

describe('custom checkout (Checkout Sessions, ui_mode elements)', () => {
  // Stripe Tax is off by default (no registrations yet); these tests cover the Stripe Tax path.
  beforeEach(async () => {
    const cur = (await call('GET', '/admin/finance/settings', { token: admin.token })).json;
    await call('PUT', '/admin/finance/settings', { token: admin.token, body: { ...cur, automaticTax: true } });
  });
  it('creates the order, hold and session, then fulfils once with the amount check, tax from Stripe and ledger entries', async () => {
    const ev = await publishEvent();
    const r = await checkout(ev, 2);
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ paymentFlow: 'elements', simulated: true, summary: { subtotal: 4000, fees: 338, expectedAmount: 4338, feePaidBy: 'buyer', taxCalculatedBy: 'stripe' } });
    expect(r.json.clientSecret).toMatch(/_secret_/);
    const order = (await store.getOrder(r.json.orderId))!;
    expect(order).toMatchObject({ status: 'pending', paymentFlow: 'elements', organizerId: org.id, expectedAmount: 4338, feePolicy: { feePercentBps: 350, feeFixed: 99, feePaidBy: 'buyer' } });
    expect(order.expiresAt).toBe(r.json.expiresAt);
    expect(Date.parse(order.expiresAt!) - clock.getTime()).toBe(31 * 60_000);

    // What we sent to Stripe: per-tier line with the ticket tax code + venue tax location, a fee line, transfer group.
    const sent = payments.elements.get(order.stripeSessionId!)!.input;
    expect(sent).toMatchObject({ automaticTax: true, transferGroup: `event:${ev.id}`, customerEmail: 'buyer@example.com', organizerId: org.id, eventId: ev.id });
    expect(sent.lines[0]).toMatchObject({ unitAmount: 2000, quantity: 2, taxCode: 'txcd_50010003', performanceLocation: payments.taxLocations[0]!.id });
    expect(sent.lines[1]).toMatchObject({ name: 'Starticks service fee', unitAmount: 338, quantity: 1 });
    expect(sent.expiresAt.toISOString()).toBe(order.expiresAt);
    expect(sent.returnUrl).toContain(`order=${order.id}`);
    expect(sent.returnUrl).toContain('session_id={CHECKOUT_SESSION_ID}');
    // The venue's Stripe Tax Location is cached on the event and reused.
    await checkout(ev, 1);
    expect(payments.taxLocations).toHaveLength(1);

    const paid = await pay(order.id, 386);
    expect(paid.json.result).toBe('fulfilled');
    const after = (await store.getOrder(order.id))!;
    expect([after.status, after.tax, after.total, after.paymentIntentId]).toEqual(['paid', 386, 4724, `pi_${order.stripeSessionId}`]);
    expect(await store.listEventTickets(ev.id)).toHaveLength(2);
    const ledger = await store.listLedger({ eventId: ev.id });
    expect(ledger.map((e) => [e.kind, e.amount])).toEqual(
      expect.arrayContaining([
        ['ticket_revenue', 4000],
        ['platform_fee', 338],
        ['tax_collected', 386],
        ['stripe_fee', -59],
      ]),
    );
    expect(eventLedgerBalance(ledger)).toMatchObject({ earned: 4000, net: 4000, taxCollected: 386, platformFees: 338 });

    const status = await call('GET', `/orders/${order.id}/status`, { token: buyer.token });
    expect(status.json).toMatchObject({ status: 'paid', paymentFlow: 'elements', tax: 386, total: 4724, ticketCount: 2 });
    // Marketplace orders are paid per event, never through the legacy whole-balance payout.
    const legacy = (await call('GET', '/organizer/payouts', { token: org.token })).json;
    expect([legacy.balance.pending, legacy.balance.available]).toEqual([0, 0]);
  });

  it('processes a duplicated webhook once, and a second event for the same session idempotently', async () => {
    const ev = await publishEvent();
    const { json } = await checkout(ev, 1);
    const sess = payments.completeElements((await store.getOrder(json.orderId))!.stripeSessionId!, { tax: 100 });
    expect((await webhook('checkout.session.completed', sess, 'evt_dup')).json.result).toBe('fulfilled');
    expect((await webhook('checkout.session.completed', sess, 'evt_dup')).json).toMatchObject({ duplicate: true });
    expect((await webhook('checkout.session.async_payment_succeeded', sess, 'evt_other')).json.result).toBe('already_paid');
    expect(mailer.sent.filter((m) => m.tag === 'order_confirmation' && m.to === 'buyer@example.com')).toHaveLength(1);
    expect((await store.listLedger({ eventId: ev.id })).filter((e) => e.kind === 'ticket_revenue')).toHaveLength(1);
  });

  it('rejects a payment whose amount does not match the order and never issues tickets', async () => {
    const ev = await publishEvent();
    const { json } = await checkout(ev, 2);
    const r = await pay(json.orderId, 0, { amountTotal: 100 });
    expect(r.status).toBe(200); // acknowledged (retrying wouldn't change the amount), but not fulfilled
    expect(r.json.result).toBe('amount_mismatch');
    const o = (await store.getOrder(json.orderId))!;
    expect(o.status).toBe('pending');
    expect(o.paymentIssue?.reason).toBe('amount_mismatch');
    expect(await store.listEventTickets(ev.id)).toHaveLength(0);
    // The hold sweep leaves it for an admin instead of cancelling a charged order.
    clock = new Date(clock.getTime() + 40 * 60_000);
    await app.sweepExpiredHolds();
    expect((await store.getOrder(json.orderId))!.status).toBe('pending');
  });

  it('fulfils from the return-page poll when the webhook is late', async () => {
    const ev = await publishEvent();
    const { json } = await checkout(ev, 1, null); // guest
    expect(json.guestToken).toBeTruthy();
    payments.completeElements((await store.getOrder(json.orderId))!.stripeSessionId!, { tax: 0 });
    expect((await call('GET', `/orders/${json.orderId}/status`)).status).toBe(404); // no token
    const s = await call('GET', `/orders/${json.orderId}/status?token=${json.guestToken}`);
    expect(s.json).toMatchObject({ status: 'paid', checkout: 'complete' });
  });

  it('late payment after the hold expired: fulfilled when seats remain, refunded (idempotently) when sold out', async () => {
    const ev = await publishEvent({ capacity: 1 });
    const a = (await checkout(ev, 1)).json;
    expect((await call('POST', `/me/orders/${a.orderId}/cancel`, { token: buyer.token })).json.status).toBe('expired');
    expect((await pay(a.orderId)).json.result).toBe('late_fulfilled');
    expect((await store.getOrder(a.orderId))!.status).toBe('paid');
    expect((await store.getEvent(ev.id))!.tiers[0]!.sold).toBe(1);

    const ev2 = await publishEvent({ capacity: 1, title: 'Small Show' });
    const late = (await checkout(ev2, 1)).json;
    clock = new Date(clock.getTime() + 32 * 60_000);
    expect((await app.sweepExpiredHolds()).released).toBe(1);
    const other = await signup('other@example.com');
    const b = (await checkout(ev2, 1, other.token)).json; // someone else takes the seat
    await pay(b.orderId);
    const r = await pay(late.orderId, 50);
    expect(r.json.result).toBe('late_refunded');
    const o = (await store.getOrder(late.orderId))!;
    expect([o.status, o.refundReason, o.refundedAmount]).toEqual(['refunded', 'sold_out_after_expiry', 2219]);
    expect(payments.refunds.filter((x) => x.key === `refund-late-${late.orderId}`)).toHaveLength(1);
    expect(mailer.sent.some((m) => m.tag === 'refund' && m.to === 'buyer@example.com')).toBe(true);
    expect((await store.getEvent(ev2.id))!.tiers[0]!.sold).toBe(1); // never oversold
  });

  it('falls back to hosted Checkout for non-USD events and US venues without a postal code', async () => {
    const eur = await publishEvent({ currency: 'EUR', title: 'Paris Night' });
    expect((await checkout(eur, 1)).json).toMatchObject({ paymentFlow: 'hosted', reason: 'currency' });
    const noZip = await publishEvent({ venue: { name: 'Hall', city: 'Austin', country: 'US' }, title: 'No Zip' });
    const r = (await checkout(noZip, 1)).json;
    expect(r).toMatchObject({ paymentFlow: 'hosted', reason: 'venue_address_incomplete' });
    expect(r.checkoutUrl).toMatch(/checkout\.stripe\.test/);
  });

  it('can require Stripe onboarding before selling (off by default)', async () => {
    const ev = await publishEvent();
    await setFinance({ requireOnboardingToSell: true });
    const r = await checkout(ev, 1);
    expect([r.status, r.json.issues.code]).toEqual([403, 'organizer_onboarding_required']);
    await onboard();
    expect((await checkout(ev, 1)).status).toBe(201);
  });

  it('simulates payment locally for the dev UI', async () => {
    const ev = await publishEvent();
    const { json } = await checkout(ev, 1);
    const r = await call('POST', `/dev/checkout/${json.orderId}/simulate`, { body: { tax: 120 } });
    expect(r.json.status).toMatchObject({ status: 'paid', tax: 120 });
  });
});

describe('US business days', () => {
  it('skips weekends and federal holidays', () => {
    // Thu 2 Jul 2026 + 3: Fri 3 Jul is the observed Independence Day, then the weekend.
    expect(addUsBusinessDays(new Date('2026-07-02T20:00:00Z'), 3).toISOString()).toBe('2026-07-08T20:00:00.000Z');
    // Fri 4 Dec 2026 + 3 → Wed 9 Dec.
    expect(addUsBusinessDays(new Date('2026-12-04T23:00:00Z'), 3).toISOString()).toBe('2026-12-09T23:00:00.000Z');
    // Thanksgiving week 2026: Wed 25 Nov + 2 → Mon 30 Nov (Thu 26 holiday, Fri 27 business day → Fri is #1).
    expect(addUsBusinessDays(new Date('2026-11-25T12:00:00Z'), 2).toISOString()).toBe('2026-11-30T12:00:00.000Z');
    expect(isUsBusinessDay(new Date('2027-12-31T12:00:00Z'))).toBe(false); // observed New Year 2028
    expect(addUsBusinessDays(new Date('2026-12-02T12:00:00Z'), 0).toISOString()).toBe('2026-12-02T12:00:00.000Z');
  });
});

describe('Connect onboarding', () => {
  it('creates a recipient account and Account Session, reports status, and syncs on account.updated', async () => {
    let view = (await call('GET', '/organizer/payouts', { token: org.token })).json;
    expect(view.onboarding).toMatchObject({ status: 'not_started', transfersActive: false });
    const s = await call('POST', '/organizer/payouts/account-session', { token: org.token });
    expect(s.json).toMatchObject({ components: ['account_onboarding', 'notification_banner', 'payouts', 'account_management'], onboarding: { status: 'in_progress' } });
    expect(s.json.clientSecret).toMatch(/^accs_secret_/);
    // A second session reuses the same account.
    expect((await call('POST', '/organizer/payouts/account-session', { token: org.token })).json.accountId).toBe(s.json.accountId);
    view = (await call('GET', '/organizer/payouts', { token: org.token })).json;
    expect(view.onboarding.requirementsDue).toContain('external_account');

    const r = await webhook('account.updated', { id: s.json.accountId, type: 'none', details_submitted: true, payouts_enabled: true, capabilities: { transfers: 'active' }, requirements: { currently_due: [], past_due: [] }, metadata: { organizerId: org.id } }, 'evt_acct', { account: s.json.accountId });
    expect(r.json.received).toBe(true);
    expect((await store.getUser(org.id))!.stripeConnect).toMatchObject({ transfersActive: true, requirementsDue: [], kind: 'controller' });
    // The hosted-link fallback still works.
    expect((await call('POST', '/organizer/payouts/connect', { token: org.token, body: {} })).json.url).toMatch(/connect\.stripe\.test/);
  });
});

describe('per-event payouts', () => {
  /** Two events for the same organizer, each with one paid order of 2 × $20 (organizer share $40). */
  const twoEvents = async () => {
    const a = await publishEvent({ title: 'Event A', startsInDays: 1 });
    const b = await publishEvent({ title: 'Event B', startsInDays: 1 });
    for (const ev of [a, b]) await pay((await checkout(ev, 2)).json.orderId, 300);
    return { a, b };
  };
  const afterEligible = () => {
    clock = new Date(clock.getTime() + 10 * DAY);
  };
  const row = async (eventId: string) => (await call('GET', `/admin/payouts/events?eventId=${eventId}`, { token: admin.token })).json[0];

  it('transfers only the eligible event; the held one waits for an admin release (all audited)', async () => {
    const { a, b } = await twoEvents();
    await onboard();
    await setFinance({ autoPayouts: true });
    expect((await row(a.id)).status).toBe('pending');
    expect((await call('POST', `/admin/payouts/events/${b.id}/hold`, { token: admin.token, body: { reason: 'Venue complaint under review' } })).json.status).toBe('on_hold');
    expect((await call('POST', `/admin/payouts/events/${b.id}/hold`, { token: admin.token, body: {} })).status).toBe(400); // reason required

    expect((await app.runPayouts({ force: true })).transferred).toBe(0); // not eligible yet
    afterEligible();
    expect(await app.runPayouts({ force: true })).toMatchObject({ ran: true, transferred: 1 });
    expect([...payments.transfersByKey.keys()]).toEqual([`event-payout-${a.id}-1`]);
    const t = [...payments.transfersByKey.values()][0]!;
    expect(t).toMatchObject({ amount: 4000, transferGroup: `event:${a.id}`, metadata: { eventId: a.id, organizerId: org.id, attempt: '1' } });
    expect(await row(a.id)).toMatchObject({ status: 'transferred', transferred: 4000, dueNow: 0, transferId: t.id });
    expect(await row(b.id)).toMatchObject({ status: 'on_hold', holdReason: 'Venue complaint under review', dueNow: 4000 });
    expect((await app.runPayouts({ force: true })).transferred).toBe(0); // nothing twice

    const released = await call('POST', `/admin/payouts/events/${b.id}/release`, { token: admin.token, body: { reason: 'Complaint resolved' } });
    expect(released.json).toMatchObject({ status: 'transferred', transferred: 4000 });
    const audit = (await call('GET', '/admin/payouts/audit', { token: admin.token })).json.map((x: any) => x.action);
    expect(audit).toEqual(expect.arrayContaining(['hold', 'release', 'transfer']));

    const earnings = (await call('GET', '/organizer/earnings', { token: org.token })).json;
    expect(earnings.totals).toMatchObject({ gross: 8000, tax: 600, transferred: 8000, dueNow: 0 });
    expect(earnings.onboarding.status).toBe('complete');
    expect(mailer.sent.filter((m) => m.tag === 'payout' || m.subject.toLowerCase().includes('payout')).length).toBeGreaterThanOrEqual(2);
  });

  it('waits for onboarding, and with autoPayouts off only an admin release transfers', async () => {
    const { a } = await twoEvents();
    afterEligible();
    expect((await row(a.id)).status).toBe('onboarding_required');
    await onboard();
    expect((await row(a.id)).status).toBe('eligible');
    expect((await app.runPayouts({ force: true })).transferred).toBe(0); // autoPayouts defaults to off
    expect((await call('POST', `/admin/payouts/events/${a.id}/release`, { token: admin.token, body: { reason: 'Weekly payout run' } })).json.status).toBe('transferred');
  });

  it('declined transfer → failed; admin retry uses the next attempt key', async () => {
    const { a } = await twoEvents();
    await onboard();
    afterEligible();
    payments.transferFailures.push('declined');
    const r = await call('POST', `/admin/payouts/events/${a.id}/release`, { token: admin.token, body: { reason: 'Payout run' } });
    expect(r.json).toMatchObject({ status: 'failed', failureReason: 'Insufficient funds in Stripe balance', attempt: 1 });
    const retry = await call('POST', `/admin/payouts/events/${a.id}/retry`, { token: admin.token, body: { reason: 'Balance topped up' } });
    expect(retry.json).toMatchObject({ status: 'transferred', attempt: 2 });
    expect([...payments.transfersByKey.keys()]).toEqual([`event-payout-${a.id}-2`]);
  });

  it('network failure → stays transfer_pending; recovery replays the SAME idempotency key (one transfer)', async () => {
    const { a, b } = await twoEvents();
    await onboard();
    await setFinance({ autoPayouts: true });
    afterEligible();
    payments.transferFailures.push('network');
    await app.runPayouts({ force: true });
    expect(await store.getEventPayout(a.id)).toMatchObject({ state: 'transfer_pending', attempt: 1, idempotencyKey: `event-payout-${a.id}-1` });
    expect((await row(a.id)).status).toBe('transfer_pending');
    const keysFor = (id: string) => [...payments.transfersByKey.keys()].filter((k) => k.startsWith(`event-payout-${id}-`));
    expect(keysFor(b.id)).toEqual([`event-payout-${b.id}-1`]); // the other event isn't affected
    await app.runPayouts({ force: true }); // younger than 5 minutes: left alone
    expect(keysFor(a.id)).toEqual([]);
    clock = new Date(clock.getTime() + 6 * 60_000);
    expect((await app.runPayouts({ force: true })).recovered).toBe(1);
    expect(keysFor(a.id)).toEqual([`event-payout-${a.id}-1`]);
    expect((await row(a.id)).status).toBe('transferred');
  });

  it('crash after Stripe created the transfer: the pending row is resolved from transfer_group without a second transfer', async () => {
    const { a } = await twoEvents();
    await onboard();
    await setFinance({ autoPayouts: true });
    afterEligible();
    payments.transferFailures.push('network_after_create');
    await app.runPayouts({ force: true });
    expect((await store.getEventPayout(a.id))!.state).toBe('transfer_pending');
    const forA = () => [...payments.transfersByKey.values()].filter((t) => t.transferGroup === `event:${a.id}`);
    expect(forA()).toHaveLength(1); // Stripe has it, we don't know yet
    clock = new Date(clock.getTime() + 6 * 60_000);
    await app.runPayouts({ force: true });
    expect(forA()).toHaveLength(1);
    expect(payments.transfers).toHaveLength(2); // A once + B once
    expect(await store.getEventPayout(a.id)).toMatchObject({ state: 'transferred', transferId: forA()[0]!.id });
    expect((await store.listLedger({ eventId: a.id })).filter((e) => e.kind === 'transfer')).toHaveLength(1);
  });

  it('holds an event with an open dispute and releases it when the dispute is won', async () => {
    const { a } = await twoEvents();
    await onboard();
    afterEligible();
    const o = (await store.listEventOrders(a.id))[0]!;
    await webhook('charge.dispute.created', { id: 'dp_1', amount: o.total, charge: `ch_${o.paymentIntentId}`, payment_intent: o.paymentIntentId, status: 'needs_response' });
    expect(await row(a.id)).toMatchObject({ status: 'on_hold', held: 4000, holdReason: 'Open dispute' });
    await webhook('charge.dispute.closed', { id: 'dp_1', amount: o.total, charge: `ch_${o.paymentIntentId}`, payment_intent: o.paymentIntentId, status: 'won' });
    expect(await row(a.id)).toMatchObject({ status: 'eligible', held: 0, dueNow: 4000 });
  });

  it('admin refund of a marketplace order reverses revenue, fee and tax in the ledger', async () => {
    const { a } = await twoEvents();
    const o = (await store.listEventOrders(a.id))[0]!;
    expect((await call('POST', `/admin/orders/${o.id}/refund`, { token: admin.token, body: { reason: 'Customer request' } })).status).toBe(200);
    const bal = eventLedgerBalance(await store.listLedger({ eventId: a.id }));
    expect(bal).toMatchObject({ earned: 4000, refunded: 4000, net: 0, taxCollected: 0, platformFees: 0 });
    expect((await store.getOrder(o.id))!.refundReason).toBe('requested_by_admin');
  });
});

describe('ledger export', () => {
  it('exports CSV for a date range (admins only)', async () => {
    const ev = await publishEvent();
    await pay((await checkout(ev, 1)).json.orderId, 100);
    clock = new Date(clock.getTime() + 2 * DAY);
    const adj = await call('POST', '/admin/ledger/adjustments', { token: admin.token, body: { eventId: ev.id, amount: -500, reason: '=HYPERLINK("x") damage deposit' } });
    expect(adj.status).toBe(201);
    expect((await call('GET', '/admin/ledger/export', { token: org.token })).status).toBe(403);

    const all = await call('GET', '/admin/ledger/export', { token: admin.token });
    expect(all.headers.get('content-type')).toContain('text/csv');
    const lines = all.text.trim().split('\n');
    expect(lines[0]).toBe('id,createdAt,kind,organizerId,eventId,orderId,amount,currency,grossAmount,checkoutSessionId,paymentIntentId,chargeId,refundId,disputeId,transferId,balanceTransactionId,createdBy,note');
    expect(lines.some((l) => l.startsWith(`sale:`) && l.includes(',ticket_revenue,') && l.includes(',2000,USD,2000,'))).toBe(true);
    expect(lines.some((l) => l.includes(',adjustment,') && l.includes(`'=HYPERLINK`))).toBe(true); // formula injection neutralised

    const firstDay = await call('GET', `/admin/ledger/export?from=2026-12-02&to=2026-12-03`, { token: admin.token });
    expect(firstDay.text.includes(',adjustment,')).toBe(false);
    expect(firstDay.text.includes(',ticket_revenue,')).toBe(true);
    expect((await call('GET', '/admin/ledger/export?from=yesterday', { token: admin.token })).status).toBe(400);
  });
});

describe('finance settings', () => {
  it('keeps marketplace settings when an older admin form saves fees without them', async () => {
    const put = (b: Record<string, unknown>) => call('PUT', '/admin/finance/settings', { token: admin.token, body: b });
    const fees = { feePercentBps: 350, feeFixed: 99, feeMaxPerTicket: 0, feePaidBy: 'buyer', taxRateBps: 0, taxLabel: 'Sales tax', taxOnFees: false, payoutDelayDays: 2, minPayout: 1000, currency: 'USD', feeFixedByCurrency: {} };
    expect((await put({ ...fees, autoPayouts: true, payoutDelayBusinessDays: 5, serviceFeeTaxCode: 'txcd_20030000' })).json).toMatchObject({ autoPayouts: true, payoutDelayBusinessDays: 5 });
    const after = (await put({ ...fees, feePercentBps: 400 })).json;
    expect(after).toMatchObject({ feePercentBps: 400, autoPayouts: true, payoutDelayBusinessDays: 5, requireOnboardingToSell: false, automaticTax: false, serviceFeeTaxCode: 'txcd_20030000' });
    expect((await put({ ...fees, serviceFeeTaxCode: null })).json.serviceFeeTaxCode).toBeUndefined();
    expect((await put({ ...fees, serviceFeeTaxCode: 'general' })).status).toBe(400);
  });
});

describe('Stripe key pairing and admin flat tax', () => {
  it('only pairs keys from the same account and mode', async () => {
    const { sameStripeAccount } = await import('../src/lambda');
    const pkLive = 'pk_live_51UiH0RRFGZGkIjmQqaiczcbKMvl5x';
    expect(sameStripeAccount('sk_live_51UiH0RRFGZGkIjmQabcdef', pkLive)).toBe(true);
    expect(sameStripeAccount('rk_live_51UiH0RRFGZGkIjmQabcdef', pkLive)).toBe(true);
    expect(sameStripeAccount('sk_test_51UiH0RRFGZGkIjmQabcdef', pkLive)).toBe(false);
    expect(sameStripeAccount('sk_live_51UhHxcEqohi6jSOXabcdef', pkLive)).toBe(false);
  });
});

describe('admin flat sales tax while Stripe Tax is off', () => {
  it('charges no tax at 0% and the admin rate (as a manual Stripe Tax Rate) when set', async () => {
    const ev = await publishEvent();
    // Default: Stripe Tax off, admin rate 0 → no tax at all.
    const r0 = await checkout(ev, 1);
    expect(r0.json.summary).toMatchObject({ expectedAmount: 2000 + r0.json.summary.fees });
    const o0 = (await store.getOrder(r0.json.orderId))!;
    const sent0 = payments.elements.get(o0.stripeSessionId!)!.input;
    expect(sent0.automaticTax).toBe(false);
    expect(sent0.lines.every((l) => !l.taxRateId)).toBe(true);

    // Admin sets 8.875% (e.g. once the state registration arrives).
    const cur = (await call('GET', '/admin/finance/settings', { token: admin.token })).json;
    await call('PUT', '/admin/finance/settings', { token: admin.token, body: { ...cur, taxRateBps: 888, taxLabel: 'NY sales tax' } });
    const r = await checkout(ev, 2);
    const o = (await store.getOrder(r.json.orderId))!;
    const sent = payments.elements.get(o.stripeSessionId!)!.input;
    expect(sent.lines[0]!.taxRateId).toBe('txr_test_888');
    expect(sent.lines[1]!.taxRateId).toBeUndefined(); // fee line not taxed unless taxOnFees
    const paid = await pay(o.id);
    expect(paid.json.result).toBe('fulfilled');
    const after = (await store.getOrder(o.id))!;
    expect(after.status).toBe('paid');
    expect(after.tax).toBe(Math.round(4000 * 0.0888));
  });
});

describe('app Payment Sheet (PaymentIntent, Apple Pay / Google Pay / card)', () => {
  async function sheet(ev: { id: string; tiers: { id: string }[] }, quantity = 2, token: string | null = buyer.token) {
    return call('POST', '/checkout/payment-sheet', { token: token ?? undefined, body: { eventId: ev.id, items: [{ tierId: ev.tiers[0]!.id, quantity }], buyer: { name: 'Buyer One', email: 'buyer@example.com' } } });
  }
  async function payIntent(orderId: string, amount?: number) {
    const o = (await store.getOrder(orderId))!;
    return webhook('payment_intent.succeeded', payments.completePaymentIntent(o.paymentIntentId!, { amount }));
  }

  it('holds the seats, creates one PaymentIntent with the transfer group, and fulfils once from the webhook', async () => {
    const ev = await publishEvent();
    const r = await sheet(ev, 2);
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ paymentFlow: 'payment_intent', merchantCountry: 'US', simulated: true, tax: 0 });
    expect(r.json.paymentIntentClientSecret).toMatch(/_secret_/);
    const o = (await store.getOrder(r.json.orderId))!;
    expect([o.status, o.paymentFlow]).toEqual(['pending', 'payment_intent']);
    expect((await store.getEvent(ev.id))!.tiers[0]!.sold).toBe(2); // held
    const pi = payments.intents.get(o.paymentIntentId!)!.input;
    expect(pi).toMatchObject({ amount: o.total, currency: 'USD', transferGroup: `event:${ev.id}`, orderId: o.id });
    expect(r.json.total).toBe(o.total);

    expect((await payIntent(o.id)).json.result).toBe('fulfilled');
    const paid = (await store.getOrder(o.id))!;
    expect(paid.status).toBe('paid');
    expect(paid.tickets).toHaveLength(2);
    // Duplicate delivery is a no-op.
    const again = await webhook('payment_intent.succeeded', { id: o.paymentIntentId, object: 'payment_intent', status: 'succeeded', amount: o.total, currency: 'usd', metadata: { orderId: o.id, tax: '0' } });
    expect(again.json.result).toBe('already_paid');
  });

  it('includes the admin flat tax in the charged amount', async () => {
    await setFinance({ taxRateBps: 888, taxLabel: 'NY sales tax' });
    const ev = await publishEvent();
    const r = (await sheet(ev, 2)).json;
    expect(r.tax).toBe(Math.round(4000 * 0.0888));
    expect(r.total).toBe(r.summary.expectedAmount + r.tax);
    expect((await payIntent(r.orderId)).json.result).toBe('fulfilled');
    expect((await store.getOrder(r.orderId))!.tax).toBe(r.tax);
  });

  it('rejects a payment whose amount does not match', async () => {
    const ev = await publishEvent();
    const r = (await sheet(ev, 1)).json;
    expect((await payIntent(r.orderId, 100)).json.result).toBe('amount_mismatch');
    expect((await store.getOrder(r.orderId))!.status).toBe('pending');
  });

  it('confirms from the status poll when the webhook is late, and releases seats on cancel', async () => {
    const ev = await publishEvent({ capacity: 2 });
    const r = (await sheet(ev, 1, null)).json; // guest
    payments.completePaymentIntent((await store.getOrder(r.orderId))!.paymentIntentId!);
    expect((await call('GET', `/orders/${r.orderId}/status?token=${r.guestToken}`)).json).toMatchObject({ status: 'paid' });

    const c = (await sheet(ev, 1)).json;
    expect((await call('POST', `/me/orders/${c.orderId}/cancel`, { token: buyer.token })).json.status).toBe('expired');
    const o = (await store.getOrder(c.orderId))!;
    expect(payments.intents.get(o.paymentIntentId!)!.status).toBe('canceled');
    expect((await store.getEvent(ev.id))!.tiers[0]!.sold).toBe(1);
  });

  it('falls back to hosted Checkout for non-USD events and while Stripe Tax is on', async () => {
    const eur = await publishEvent({ currency: 'EUR', title: 'Paris Night' });
    expect((await sheet(eur, 1)).json).toMatchObject({ paymentFlow: 'hosted', reason: 'currency' });
    await setFinance({ automaticTax: true });
    const ev = await publishEvent();
    expect((await sheet(ev, 1)).json).toMatchObject({ paymentFlow: 'hosted', reason: 'automatic_tax' });
  });

  it('falls back to hosted Checkout when Stripe refuses the PaymentIntent', async () => {
    const ev = await publishEvent();
    payments.failPaymentIntent = true;
    const r = await sheet(ev, 1);
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ paymentFlow: 'hosted', reason: 'not_configured' });
    const o = (await store.getOrder(r.json.orderId))!;
    expect([o.paymentFlow, o.status, o.checkoutUrl]).toEqual(['hosted', 'pending', r.json.checkoutUrl]);
  });

  it('simulates payment locally for the dev app', async () => {
    const ev = await publishEvent();
    const r = (await sheet(ev, 1)).json;
    const s = await call('POST', `/dev/checkout/${r.orderId}/simulate`, { body: {} });
    expect(s.json.status).toMatchObject({ status: 'paid' });
  });
});
