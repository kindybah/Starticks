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
let payments: FakePayments;
const clock = new Date('2027-03-01T15:00:00Z');
const D = 86_400_000;

async function call(method: string, path: string, opts: { token?: string; body?: unknown; org?: string } = {}) {
  const res = await app.request(`/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...(opts.org ? { 'x-org-id': opts.org } : {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function signup(email: string, organizerName?: string) {
  const r = await call('POST', '/auth/signup', { body: { name: email.split('@')[0]!.replace(/\W/g, ' ') + ' Person', email, password: 'password123', organizerName } });
  expect(r.status).toBe(201);
  return { token: r.json.token as string, id: r.json.user.id as string, email };
}
async function event(token: string, title: string, capacity = 10, price = 2500) {
  const start = new Date(clock.getTime() + 20 * D).toISOString();
  const e = await call('POST', '/organizer/events', {
    token,
    body: { title, category: 'music', startsAt: start, endsAt: new Date(Date.parse(start) + 3 * 3_600_000).toISOString(), format: 'in_person', venue: { name: 'Hall', city: 'Austin' }, coverUrl: 'https://example.com/a.jpg', tiers: [{ name: 'GA', price, capacity }] },
  });
  expect(e.status).toBe(201);
  expect((await call('POST', `/organizer/events/${e.json.id}/publish`, { token })).status).toBe(200);
  return e.json;
}
const inviteToken = (email: string) => {
  const m = [...mailer.sent].reverse().find((x) => x.to === email && x.tag === 'team_invite')!;
  return /token=([a-f0-9]+)/.exec(m.text)![1]!;
};
async function invite(ownerToken: string, email: string, role: string, eventIds: string[] = [], org?: string) {
  return call('POST', '/organizer/team/invites', { token: ownerToken, body: { email, role, eventIds }, org });
}

beforeEach(() => {
  store = new MemoryStore();
  mailer = new MemoryMailer();
  payments = new FakePayments();
  app = createApp({ store, tokens: new Tokens('x'.repeat(40)), media: new MemoryMedia('http://localhost'), mailer, payments, emailVerification: false, organizerVerification: false, now: () => clock });
});

describe('team members and roles', () => {
  it('invites by email, only the invited address can accept, and door staff are limited to their events', async () => {
    const owner = await signup('owner@example.com', 'Pulse');
    const e1 = await event(owner.token, 'Jazz Night');
    const e2 = await event(owner.token, 'Rock Night');
    const r = await invite(owner.token, 'door@example.com', 'box_office', [e1.id]);
    expect(r.status).toBe(201);
    expect(r.json.status).toBe('invited');
    const token = inviteToken('door@example.com');
    // Preview works without the right account; accepting needs the invited email.
    expect((await call('GET', `/team/invites/${token}`)).json).toMatchObject({ orgName: 'Pulse', roleLabel: 'Door staff', email: 'door@example.com' });
    const stranger = await signup('stranger@example.com');
    expect((await call('POST', '/team/accept', { token: stranger.token, body: { token } })).status).toBe(403);
    const door = await signup('door@example.com');
    const acc = await call('POST', '/team/accept', { token: door.token, body: { token } });
    expect(acc.status).toBe(200);
    expect(acc.json).toMatchObject({ orgId: owner.id, role: 'box_office', permissions: ['checkin'], eventIds: [e1.id] });
    expect((await call('POST', '/team/accept', { token: door.token, body: { token } })).status).toBe(404); // single use
    expect((await call('GET', '/me/orgs', { token: door.token })).json.map((o: any) => o.orgName)).toEqual(['Pulse']);

    // Without x-org-id they aren't an organizer; with it they act for Pulse, within their role.
    expect((await call('GET', '/organizer/events', { token: door.token })).status).toBe(403);
    const list = await call('GET', '/organizer/events', { token: door.token, org: owner.id });
    expect(list.json.map((e: any) => e.title)).toEqual(['Jazz Night']);
    expect((await call('GET', `/organizer/events/${e2.id}`, { token: door.token, org: owner.id })).status).toBe(404);
    expect((await call('POST', '/organizer/events', { token: door.token, org: owner.id, body: {} })).status).toBe(403);
    expect((await call('GET', '/organizer/payouts', { token: door.token, org: owner.id })).status).toBe(403);
    expect((await call('GET', '/organizer/team', { token: door.token, org: owner.id })).status).toBe(403);
    expect((await call('GET', '/organizer/ads/campaigns', { token: door.token, org: owner.id })).status).toBe(403);
    expect((await call('GET', '/organizer/events', { token: stranger.token, org: owner.id })).status).toBe(403); // not a member

    // Check-in: allowed for their event, recorded with who scanned; other events refused.
    const buyer = await signup('buyer@example.com');
    const o1 = await call('POST', '/orders', { token: buyer.token, body: { eventId: e1.id, items: [{ tierId: e1.tiers[0].id, quantity: 1 }], buyer: { name: 'Buyer Person', email: 'buyer@example.com' } } });
    await call('POST', '/stripe/webhook', {}); // no-op guard
    const paid = await app.request('/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': 't=1,v1=x' }, body: JSON.stringify({ type: 'checkout.session.completed', data: { object: { metadata: { orderId: o1.json.id }, payment_status: 'paid', payment_intent: 'pi_1' } } }) });
    expect(paid.status).toBe(200);
    const code = (await store.getOrder(o1.json.id))!.tickets[0]!.code;
    const scan = await call('POST', '/organizer/checkin', { token: door.token, org: owner.id, body: { code } });
    expect(scan.status).toBe(200);
    expect(scan.json.ticket.checkedInBy).toBe('door@example.com');
    const o2 = await call('POST', '/orders', { token: buyer.token, body: { eventId: e2.id, items: [{ tierId: e2.tiers[0].id, quantity: 1 }], buyer: { name: 'Buyer Person', email: 'buyer@example.com' } } });
    await app.request('/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': 't=1,v1=x' }, body: JSON.stringify({ type: 'checkout.session.completed', data: { object: { metadata: { orderId: o2.json.id }, payment_status: 'paid', payment_intent: 'pi_2' } } }) });
    const code2 = (await store.getOrder(o2.json.id))!.tickets[0]!.code;
    expect((await call('POST', '/organizer/checkin', { token: door.token, org: owner.id, body: { code: code2 } })).status).toBe(403);

    // Removing the member revokes access immediately.
    const team = await call('GET', '/organizer/team', { token: owner.token });
    await call('DELETE', `/organizer/team/${team.json.members[0].id}`, { token: owner.token });
    expect((await call('GET', '/organizer/events', { token: door.token, org: owner.id })).status).toBe(403);
  });

  it('applies role permissions: event managers run events, admins manage the team but not admins', async () => {
    const owner = await signup('owner@example.com', 'Pulse');
    const mgr = await signup('mgr@example.com');
    const adm = await signup('adm@example.com');
    await invite(owner.token, 'mgr@example.com', 'event_manager');
    await call('POST', '/team/accept', { token: mgr.token, body: { token: inviteToken('mgr@example.com') } });
    await invite(owner.token, 'adm@example.com', 'admin');
    await call('POST', '/team/accept', { token: adm.token, body: { token: inviteToken('adm@example.com') } });

    const e = await event(mgr.token === '' ? '' : owner.token, 'Owner event');
    // Event manager acting for Pulse can create + publish events, print tickets; not payouts, team or ads.
    const ev = await call('POST', '/organizer/events', {
      token: mgr.token,
      org: owner.id,
      body: { title: 'Manager event', category: 'music', startsAt: new Date(clock.getTime() + 9 * D).toISOString(), endsAt: new Date(clock.getTime() + 9.1 * D).toISOString(), format: 'in_person', venue: { name: 'Hall', city: 'Austin' }, coverUrl: 'https://example.com/a.jpg', tiers: [{ name: 'GA', price: 0, capacity: 5 }] },
    });
    expect(ev.status).toBe(201);
    expect(ev.json.organizerId).toBe(owner.id); // created for the organization, not the member
    expect((await call('POST', `/organizer/events/${e.id}/print-batches`, { token: mgr.token, org: owner.id, body: { tierId: e.tiers[0].id, quantity: 2 } })).status).toBe(201);
    expect((await call('GET', '/organizer/payouts', { token: mgr.token, org: owner.id })).status).toBe(403);
    expect((await invite(mgr.token, 'x@example.com', 'box_office', [], owner.id)).status).toBe(403);

    // Admin can invite door staff but not other admins, and can't change their own role.
    expect((await invite(adm.token, 'door2@example.com', 'box_office', [], owner.id)).status).toBe(201);
    expect((await invite(adm.token, 'adm2@example.com', 'admin', [], owner.id)).status).toBe(403);
    const team = (await call('GET', '/organizer/team', { token: adm.token, org: owner.id })).json;
    const me = team.members.find((m: any) => m.email === 'adm@example.com');
    expect((await call('PATCH', `/organizer/team/${me.id}`, { token: adm.token, org: owner.id, body: { role: 'box_office' } })).status).toBe(400);
    // Only door staff can be event-scoped.
    expect((await invite(owner.token, 'fin@example.com', 'finance', [e.id])).status).toBe(400);
  });

  it('resending an invite cancels the older link; scans report other-event and who scanned', async () => {
    const owner = await signup('owner@example.com', 'Pulse');
    const e1 = await event(owner.token, 'Jazz Night');
    const e2 = await event(owner.token, 'Rock Night');
    const inv = await invite(owner.token, 'late@example.com', 'event_manager');
    const first = inviteToken('late@example.com');
    await call('POST', `/organizer/team/${inv.json.id}/resend`, { token: owner.token });
    const second = inviteToken('late@example.com');
    expect(second).not.toBe(first);
    expect((await call('GET', `/team/invites/${first}`)).status).toBe(404);
    const late = await signup('late@example.com');
    expect((await call('POST', '/team/accept', { token: late.token, body: { token: first } })).status).toBe(404);
    expect((await call('POST', '/team/accept', { token: late.token, body: { token: second } })).status).toBe(200);
    expect((await call('GET', '/organizer/team', { token: owner.token })).json.members[0].inviteNonce).toBeUndefined();

    const b = await call('POST', `/organizer/events/${e1.id}/print-batches`, { token: owner.token, body: { tierId: e1.tiers[0].id, quantity: 1 } });
    const wrong = await call('POST', '/organizer/checkin', { token: owner.token, body: { code: b.json.codes[0], eventId: e2.id } });
    expect(wrong.status).toBe(400);
    expect(wrong.json.issues.event).toBe('other_event');
    const ok = await call('POST', '/organizer/checkin', { token: owner.token, body: { code: b.json.codes[0] } });
    expect(ok.json.ticket.checkedInBy).toBe('owner@example.com');
  });
});

describe('printed (physical) tickets', () => {
  it('deducts printed tickets from inventory, scans them as physical, and voids unscanned ones', async () => {
    const owner = await signup('owner@example.com', 'Pulse');
    const e = await event(owner.token, 'Jazz Night', 10);
    const buyer = await signup('buyer@example.com');
    const online = await call('POST', '/orders', { token: buyer.token, body: { eventId: e.id, items: [{ tierId: e.tiers[0].id, quantity: 2 }], buyer: { name: 'Buyer Person', email: 'buyer@example.com' } } });
    await app.request('/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': 't=1,v1=x' }, body: JSON.stringify({ type: 'checkout.session.completed', data: { object: { metadata: { orderId: online.json.id }, payment_status: 'paid', payment_intent: 'pi_on' } } }) });

    const batch = await call('POST', `/organizer/events/${e.id}/print-batches`, { token: owner.token, body: { tierId: e.tiers[0].id, quantity: 5, label: 'Box office' } });
    expect(batch.status).toBe(201);
    expect(batch.json).toMatchObject({ quantity: 5, label: 'Box office', tierName: 'GA', scanned: 0 });
    expect((await call('GET', `/organizer/events/${e.id}`, { token: owner.token })).json.tiers[0].sold).toBe(7);
    // Can't print more than what's left.
    const over = await call('POST', `/organizer/events/${e.id}/print-batches`, { token: owner.token, body: { tierId: e.tiers[0].id, quantity: 4 } });
    expect(over.status).toBe(409);
    expect(over.json.error).toMatch(/Only 3/);
    // Online buyers can't oversell either.
    const tooMany = await call('POST', '/orders', { token: buyer.token, body: { eventId: e.id, items: [{ tierId: e.tiers[0].id, quantity: 4 }], buyer: { name: 'Buyer Person', email: 'buyer@example.com' } } });
    expect(tooMany.status).toBe(409);

    const attendees = (await call('GET', `/organizer/events/${e.id}/attendees`, { token: owner.token })).json;
    const physical = attendees.filter((a: any) => a.physical);
    expect(physical).toHaveLength(5);
    expect(physical.map((a: any) => a.serial).sort()).toEqual([1, 2, 3, 4, 5]);

    // Scanning a printed ticket shows it as physical; no notification is sent for it.
    const before = (await call('GET', '/me/notifications', { token: owner.token })).json.items.filter((n: any) => n.kind === 'ticket_checked_in').length;
    const scan = await call('POST', '/organizer/checkin', { token: owner.token, body: { code: batch.json.codes[0] } });
    expect(scan.json.ticket.physical).toBe(true);
    expect((await call('GET', '/me/notifications', { token: owner.token })).json.items.filter((n: any) => n.kind === 'ticket_checked_in').length).toBe(before);

    // Printed tickets aren't online sales: no revenue, no payout share, not in the organizer's own "My tickets".
    const stats = (await call('GET', '/organizer/stats', { token: owner.token })).json;
    expect(stats.grossSales ?? stats.gross ?? 0).toBe(5000);
    expect((await call('GET', '/me/orders', { token: owner.token })).json).toHaveLength(0);

    // Void: scanned ones are refused; voiding the rest returns 4 seats.
    const bad = await call('POST', `/organizer/events/${e.id}/print-batches/${batch.json.id}/void`, { token: owner.token, body: { codes: [batch.json.codes[0]] } });
    expect(bad.status).toBe(400);
    const v = await call('POST', `/organizer/events/${e.id}/print-batches/${batch.json.id}/void`, { token: owner.token, body: {} });
    expect(v.json).toMatchObject({ voidedNow: 4, quantity: 1, voided: 4, scanned: 1 });
    expect((await call('GET', `/organizer/events/${e.id}`, { token: owner.token })).json.tiers[0].sold).toBe(3);
    expect((await call('POST', '/organizer/checkin', { token: owner.token, body: { code: batch.json.codes[1] } })).status).toBe(404);
    const list = (await call('GET', `/organizer/events/${e.id}/print-batches`, { token: owner.token })).json;
    expect(list).toHaveLength(1);
  });

  it('stores advanced design options and fills defaults for templates saved before them', async () => {
    const owner = await signup('owner@example.com', 'Pulse');
    const t = await call('POST', '/organizer/templates', {
      token: owner.token,
      body: {
        name: 'Neon',
        layout: 'festival',
        size: 'ticket',
        font: 'display',
        colors: { background: '#0B0B0F', text: '#FFFFFF', accent: '#FFC32C', muted: '#9CA3AF' },
        qrPosition: 'right',
        fields: { venue: true, date: true, price: true, holder: true, tier: true, orderId: true, organizer: true, terms: false },
        design: { background: { type: 'gradient', color2: '#00D9C5', pattern: 'confetti' }, badge: { text: 'VIP' }, sheen: true, numbering: true, qr: { size: 'l', barcode: true }, customLines: [{ label: 'Gate', value: 'B' }] },
      },
    });
    expect(t.status).toBe(201);
    expect(t.json.design).toMatchObject({ background: { type: 'gradient', color2: '#00D9C5', pattern: 'confetti', angle: 135 }, badge: { text: 'VIP' }, sheen: true, qr: { size: 'l', barcode: true, frame: true }, radius: 12 });
    // A template stored before design options existed reads back with defaults.
    const legacy = { ...t.json, id: 'legacy1', name: 'Old' };
    delete legacy.design;
    await store.putTemplate(legacy);
    const list = (await call('GET', '/organizer/templates', { token: owner.token })).json.custom;
    expect(list.find((x: any) => x.id === 'legacy1').design).toMatchObject({ border: 'none', perforation: true, qr: { size: 'm' } });
  });
});
