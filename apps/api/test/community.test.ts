import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { Tokens } from '../src/auth';
import { MemoryMailer } from '../src/email';
import { FakePayments } from '../src/payments';
import { MemoryMedia } from '../src/media';
import { MemorySender, handleSocket } from '../src/realtime';
import { MemoryStore } from '../src/store/memory';

let app: ReturnType<typeof createApp>;
let store: MemoryStore;
let mailer: MemoryMailer;
let sender: MemorySender;
let clock = new Date('2027-03-01T12:00:00Z');

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const res = await app.request(`/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return { status: res.status, json: (await res.json()) as any };
}

async function signup(email: string, organizerName?: string) {
  const r = await call('POST', '/auth/signup', { body: { name: 'Test Person', email, password: 'password123', organizerName } });
  expect(r.status).toBe(201);
  return { token: r.json.token as string, id: r.json.user.id as string };
}

const days = (n: number) => new Date(clock.getTime() + n * 86_400_000).toISOString();
const eventBody = (start = 5) => ({
  title: 'Rooftop Jazz',
  category: 'music',
  startsAt: days(start),
  endsAt: days(start + 0.2),
  format: 'in_person',
  venue: { name: 'Hall', city: 'Austin' },
  coverUrl: 'https://example.com/a.jpg',
  tiers: [{ name: 'GA', price: 0, capacity: 50 }],
});

const doc = (orgId: string, name: string) => ({ key: `verification/${orgId}/${name}.pdf`, name: `${name}.pdf`, contentType: 'application/pdf', size: 1000 });
const verificationBody = (orgId: string) => ({
  business: {
    legalName: 'Pulse Events LLC',
    entityType: 'llc',
    ein: '12-3456789',
    formationState: 'New York',
    address: { line1: '228 Park Ave S', city: 'New York', state: 'NY', postalCode: '10003', country: 'United States' },
    phone: '+1 212 555 0100',
    email: 'hello@pulse.example',
    description: 'We run rooftop jazz nights and summer festivals in New York.',
  },
  contact: { fullName: 'Jamie Rivera', title: 'Owner', email: 'jamie@pulse.example', phone: '+1 212 555 0101', dateOfBirth: '1990-05-01' },
  documents: { governmentIdFront: doc(orgId, 'id'), formationDocument: doc(orgId, 'articles') },
  attest: true,
});

async function makeAdmin() {
  const a = await signup('admin@example.com');
  await store.updateUser(a.id, { role: 'admin', emailVerified: true });
  return a;
}

beforeEach(() => {
  clock = new Date('2027-03-01T12:00:00Z');
  store = new MemoryStore();
  mailer = new MemoryMailer();
  sender = new MemorySender();
  app = createApp({
    store,
    tokens: new Tokens('x'.repeat(40)),
    media: new MemoryMedia('http://localhost'),
    mailer,
    payments: new FakePayments(),
    emailVerification: false,
    realtimeSender: sender,
    realtimeUrl: 'wss://rt.test',
    now: () => clock,
  });
});

describe('profile', () => {
  it('updates the profile and reports completion', async () => {
    const u = await signup('p@example.com');
    const before = (await call('GET', '/me', { token: u.token })).json.profileCompletion;
    const r = await call('PATCH', '/me/profile', {
      token: u.token,
      body: { name: 'Pat Doe', avatarUrl: 'https://starticks.com/media/a.jpg', phone: '+1 212 555 0100', bio: 'Live music fan', city: 'New York', birthday: '1995-04-02', interests: ['music', 'tech'] },
    });
    expect(r.status).toBe(200);
    expect(r.json.name).toBe('Pat Doe');
    expect(r.json.profileCompletion).toBe(100);
    expect(before).toBeLessThan(50);
    // Clearing a field removes it.
    const cleared = await call('PATCH', '/me/profile', { token: u.token, body: { name: 'Pat Doe', interests: [] } });
    expect(cleared.json.avatarUrl).toBeUndefined();
    expect((await call('PATCH', '/me/profile', { token: u.token, body: { name: 'Pat', phone: 'abc' } })).status).toBe(400);
  });
});

describe('organizer verification', () => {
  it('blocks publishing until an admin approves the documents', async () => {
    const org = await signup('org@example.com', 'Pulse');
    const admin = await makeAdmin();
    const ev = await call('POST', '/organizer/events', { token: org.token, body: eventBody() });
    const blocked = await call('POST', `/organizer/events/${ev.json.id}/publish`, { token: org.token });
    expect(blocked.status).toBe(403);
    expect(blocked.json.issues.verification).toBe('unverified');

    // Someone else's document key is refused.
    const stolen = { ...verificationBody(org.id), documents: { governmentIdFront: doc('other', 'id'), formationDocument: doc(org.id, 'a') } };
    expect((await call('POST', '/organizer/verification/submit', { token: org.token, body: stolen })).status).toBe(400);

    const sub = await call('POST', '/organizer/verification/submit', { token: org.token, body: verificationBody(org.id) });
    expect(sub.status).toBe(200);
    expect(sub.json.status).toBe('pending');
    expect((await call('GET', '/me', { token: org.token })).json.organizerVerification).toBe('pending');
    expect((await call('POST', `/organizer/events/${ev.json.id}/publish`, { token: org.token })).json.issues.verification).toBe('pending');

    // Admin queue + detail with private document links; organizers can't reach admin routes.
    expect((await call('GET', '/admin/verifications', { token: org.token })).status).toBe(403);
    const queue = await call('GET', '/admin/verifications?status=pending', { token: admin.token });
    expect(queue.json).toHaveLength(1);
    expect(queue.json[0].legalName).toBe('Pulse Events LLC');
    const detail = await call('GET', `/admin/verifications/${org.id}`, { token: admin.token });
    expect(detail.json.documentLinks.governmentIdFront.url).toContain('/dev-docs/');
    expect(detail.json.business.ein).toBe('12-3456789');

    // Reject with a reason → organizer sees it, can resubmit.
    expect((await call('POST', `/admin/verifications/${org.id}/decision`, { token: admin.token, body: { decision: 'reject', reason: 'short' } })).status).toBe(400);
    await call('POST', `/admin/verifications/${org.id}/decision`, { token: admin.token, body: { decision: 'reject', reason: 'The ID photo is blurry, please upload a clear one.' } });
    const mine = await call('GET', '/organizer/verification', { token: org.token });
    expect(mine.json.status).toBe('rejected');
    expect(mine.json.rejectionReason).toContain('blurry');
    expect(mailer.sent.some((m) => m.to === 'org@example.com' && m.tag === 'verification_rejected')).toBe(true);

    await call('POST', '/organizer/verification/submit', { token: org.token, body: verificationBody(org.id) });
    await call('POST', `/admin/verifications/${org.id}/decision`, { token: admin.token, body: { decision: 'approve' } });
    expect((await call('POST', `/organizer/events/${ev.json.id}/publish`, { token: org.token })).status).toBe(200);
    expect((await call('GET', `/organizers/${org.id}`)).json.organizer.verified).toBe(true);
    expect(mailer.sent.some((m) => m.to === 'org@example.com' && m.tag === 'organizer_verified')).toBe(true);
  });
});

describe('follows and ratings', () => {
  async function verifiedOrganizer() {
    const org = await signup('org@example.com', 'Pulse');
    await store.updateUser(org.id, { organizerVerification: 'approved' });
    return org;
  }

  it('notifies followers once when a new event goes live', async () => {
    const org = await verifiedOrganizer();
    const fan = await signup('fan@example.com');
    expect((await call('PUT', `/me/following/${org.id}`, { token: org.token })).status).toBe(400); // not yourself
    const f = await call('PUT', `/me/following/${org.id}`, { token: fan.token });
    expect(f.json).toEqual({ following: true, followers: 1 });
    expect((await call('GET', '/me/following', { token: fan.token })).json[0].name).toBe('Pulse');

    const ev = await call('POST', '/organizer/events', { token: org.token, body: eventBody() });
    await call('POST', `/organizer/events/${ev.json.id}/publish`, { token: org.token });
    await call('POST', `/organizer/events/${ev.json.id}/unpublish`, { token: org.token });
    await call('POST', `/organizer/events/${ev.json.id}/publish`, { token: org.token });
    const notes = (await call('GET', '/me/notifications', { token: fan.token })).json.items.filter((n: any) => n.kind === 'new_event_followed');
    expect(notes).toHaveLength(1);
    expect(notes[0].link).toContain(ev.json.id);

    await call('DELETE', `/me/following/${org.id}`, { token: fan.token });
    expect((await call('GET', `/organizers/${org.id}`, { token: fan.token })).json.organizer.viewer.following).toBe(false);
  });

  it('only lets attendees of a past event rate, once each', async () => {
    const org = await verifiedOrganizer();
    const fan = await signup('fan@example.com');
    const ev = await call('POST', '/organizer/events', { token: org.token, body: eventBody(2) });
    await call('POST', `/organizer/events/${ev.json.id}/publish`, { token: org.token });

    expect((await call('PUT', `/organizers/${org.id}/rating`, { token: fan.token, body: { stars: 5 } })).status).toBe(403);
    const order = await call('POST', '/orders', { token: fan.token, body: { eventId: ev.json.id, items: [{ tierId: ev.json.tiers[0].id, quantity: 1 }], buyer: { name: 'Fan Person', email: 'fan@example.com' } } });
    expect(order.status).toBe(201);
    expect((await call('PUT', `/organizers/${org.id}/rating`, { token: fan.token, body: { stars: 5 } })).status).toBe(403); // not happened yet

    clock = new Date(clock.getTime() + 3 * 86_400_000);
    expect((await call('GET', `/organizers/${org.id}`, { token: fan.token })).json.organizer.viewer.canRate).toBe(true);
    const r = await call('PUT', `/organizers/${org.id}/rating`, { token: fan.token, body: { stars: 4, comment: 'Great night' } });
    expect(r.status).toBe(200);
    expect(r.json.rating.eventTitle).toBe('Rooftop Jazz');
    await call('PUT', `/organizers/${org.id}/rating`, { token: fan.token, body: { stars: 5 } }); // edit, not a second rating
    const list = await call('GET', `/organizers/${org.id}/ratings`);
    expect(list.json.summary).toEqual({ average: 5, count: 1, distribution: [0, 0, 0, 0, 1] });

    expect((await call('POST', `/organizer/ratings/${fan.id}/reply`, { token: org.token, body: { body: 'Thanks for coming!' } })).json.reply.body).toBe('Thanks for coming!');
    expect((await call('PUT', `/organizers/${org.id}/rating`, { token: org.token, body: { stars: 5 } })).status).toBe(400); // self

    const admin = await makeAdmin();
    await call('PATCH', `/admin/ratings/${org.id}/${fan.id}`, { token: admin.token, body: { hidden: true } });
    expect((await call('GET', `/organizers/${org.id}/ratings`)).json.summary.count).toBe(0);
  });
});

describe('support', () => {
  it('runs a conversation between a customer and an agent, live', async () => {
    const admin = await makeAdmin();
    const user = await signup('help@example.com');

    // Both sides connect to the realtime socket with single-use tickets.
    const agentTicket = (await call('POST', '/realtime/ticket', { token: admin.token, body: { agent: true } })).json;
    expect(agentTicket.url).toBe('wss://rt.test');
    const userTicket = (await call('POST', '/realtime/ticket', { token: user.token })).json;
    const agentFrames: any[] = [];
    const userFrames: any[] = [];
    sender.sockets.set('c-agent', (d) => agentFrames.push(JSON.parse(d)));
    sender.sockets.set('c-user', (d) => userFrames.push(JSON.parse(d)));
    expect((await handleSocket({ route: '$connect', connectionId: 'c-agent', ticket: agentTicket.ticket }, { store, sender })).statusCode).toBe(200);
    expect((await handleSocket({ route: '$connect', connectionId: 'c-user', ticket: userTicket.ticket }, { store, sender })).statusCode).toBe(200);
    // Tickets are single use.
    expect((await handleSocket({ route: '$connect', connectionId: 'c-x', ticket: userTicket.ticket }, { store, sender })).statusCode).toBe(401);

    const t = await call('POST', '/support/tickets', { token: user.token, body: { subject: 'Missing tickets', category: 'orders', message: 'I paid but can’t see my tickets.' } });
    expect(t.status).toBe(201);
    expect(t.json.ticket.ref).toMatch(/^ST-/);
    expect(agentFrames.some((f) => f.type === 'support.message' && f.ticketId === t.json.ticket.id)).toBe(true);

    // Typing indicator relays to the other side.
    await handleSocket({ route: '$default', connectionId: 'c-user', body: JSON.stringify({ action: 'typing', ticketId: t.json.ticket.id }) }, { store, sender });
    expect(agentFrames.some((f) => f.type === 'support.typing' && f.role === 'user')).toBe(true);

    // Internal note: agents only.
    await call('POST', `/admin/support/tickets/${t.json.ticket.id}/messages`, { token: admin.token, body: { body: 'Checking Stripe', internal: true } });
    expect(userFrames.some((f) => f.message?.internal)).toBe(false);

    const reply = await call('POST', `/admin/support/tickets/${t.json.ticket.id}/messages`, { token: admin.token, body: { body: 'Found it. Your tickets are in the Tickets tab.' } });
    expect(reply.json.ticket.status).toBe('pending');
    expect(reply.json.ticket.assigneeId).toBe(admin.id);
    expect(userFrames.some((f) => f.type === 'support.message' && f.message.role === 'agent')).toBe(true);
    expect(userFrames.some((f) => f.type === 'notification')).toBe(true);
    // Connected → no email; offline → email.
    expect(mailer.sent.some((m) => m.tag === 'support_reply')).toBe(false);

    const thread = await call('GET', `/support/tickets/${t.json.ticket.id}`, { token: user.token });
    expect(thread.json.messages.map((m: any) => m.role)).toEqual(['user', 'agent']);
    expect(thread.json.ticket.unreadByUser).toBe(1);
    await call('POST', `/support/tickets/${t.json.ticket.id}/read`, { token: user.token });

    // Another customer can't read it.
    const other = await signup('other@example.com');
    expect((await call('GET', `/support/tickets/${t.json.ticket.id}`, { token: other.token })).status).toBe(404);

    await handleSocket({ route: '$disconnect', connectionId: 'c-user' }, { store, sender });
    await call('POST', `/admin/support/tickets/${t.json.ticket.id}/messages`, { token: admin.token, body: { body: 'Anything else?' } });
    expect(mailer.sent.some((m) => m.tag === 'support_reply' && m.to === 'help@example.com')).toBe(true);

    await call('PATCH', `/admin/support/tickets/${t.json.ticket.id}`, { token: admin.token, body: { status: 'resolved' } });
    expect((await call('POST', `/support/tickets/${t.json.ticket.id}/satisfaction`, { token: user.token, body: { rating: 'good' } })).json.satisfaction).toBe('good');
    // A new customer message reopens it.
    const again = await call('POST', `/support/tickets/${t.json.ticket.id}/messages`, { token: user.token, body: { body: 'One more thing' } });
    expect(again.json.ticket.status).toBe('open');

    const detail = await call('GET', `/admin/support/tickets/${t.json.ticket.id}`, { token: admin.token });
    expect(detail.json.messages.some((m: any) => m.internal)).toBe(true);
    expect(detail.json.customer.email).toBe('help@example.com');
  });

  it('seeds help articles and saved replies that admins can edit', async () => {
    const admin = await makeAdmin();
    const all = (await call('GET', '/help')).json;
    expect(all.length).toBeGreaterThanOrEqual(8);
    const org = (await call('GET', '/help?audience=organizers')).json;
    expect(org.every((a: any) => a.audience !== 'attendees')).toBe(true);
    const art = (await call('GET', `/help/${all[0].slug}`)).json;
    await call('POST', `/help/${art.id}/feedback`, { body: { helpful: true } });
    expect((await call('GET', `/help/${art.slug}`)).json.helpfulYes).toBe(1);

    const created = await call('POST', '/admin/help', { token: admin.token, body: { title: 'Accessibility at events', body: 'Every venue lists its accessibility details on the event page.', category: 'events', published: false } });
    expect(created.status).toBe(201);
    expect((await call('GET', `/help/${created.json.slug}`)).status).toBe(404); // unpublished

    const replies = (await call('GET', '/admin/support/replies', { token: admin.token })).json;
    expect(replies.length).toBeGreaterThanOrEqual(5);
    expect((await call('GET', '/admin/support/replies', { token: (await signup('x@example.com')).token })).status).toBe(403);
  });
});

describe('demo seed upgrade', () => {
  it('adds community demo data to a database seeded by an older version, once', async () => {
    const { seedDemo } = await import('../src/seed');
    await seedDemo(store, { password: 'demo-pass-123', now: clock });
    const org = (await store.getUserByEmail('demo-organizer@starticks.com'))!;
    // Simulate an older seed: drop the community data and the version.
    for (const r of await store.listRatings(org.id)) await store.deleteRating(org.id, r.userId);
    await store.putMeta('demo-seed', { ...(await store.getMeta<any>('demo-seed')), version: 2 });
    const r = await seedDemo(store, { password: 'demo-pass-123', now: clock });
    expect(r.seeded).toBe(false);
    expect((await store.listRatings(org.id)).length).toBe(3);
    await seedDemo(store, { password: 'demo-pass-123', now: clock });
    expect((await store.listRatings(org.id)).length).toBe(3); // not duplicated
    const page = (await call('GET', `/organizers/${org.id}`)).json;
    expect(page.organizer.verified).toBe(true);
    expect(page.organizer.rating.count).toBe(3);
  });
});

describe('verification input', () => {
  it('requires an EIN unless the business is a sole proprietorship', async () => {
    const org = await signup('ein@example.com', 'Solo');
    const body = verificationBody(org.id) as any;
    const noEin = { ...body, business: { ...body.business, ein: '' } };
    const r = await call('POST', '/organizer/verification/submit', { token: org.token, body: noEin });
    expect(r.status).toBe(400);
    expect(r.json.issues['business.ein']).toBeTruthy();
    const solo = { ...noEin, business: { ...noEin.business, entityType: 'sole_proprietor' } };
    expect((await call('POST', '/organizer/verification/submit', { token: org.token, body: solo })).status).toBe(200);
  });
});
