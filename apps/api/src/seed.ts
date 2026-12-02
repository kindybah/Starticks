import type { CategoryId, DemoSeedResult, Order, Ticket, TicketTemplate } from '@starticks/shared';
import { BUILTIN_TEMPLATES, serviceFee, slugify } from '@starticks/shared';
import { hashPassword } from './auth';
import { newId, newTicketCode } from './ids';
import type { Store, StoredEvent } from './store/types';

const img = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1200&q=70`;

interface SeedEvent {
  title: string;
  summary: string;
  category: CategoryId;
  cover: string;
  inDays: number;
  hour: number;
  hours: number;
  city?: string;
  venue?: string;
  tiers: [name: string, price: number, capacity: number][];
  tags: string[];
}

const EVENTS: SeedEvent[] = [
  { title: 'Midnight Frequencies: Deep House Rooftop', summary: 'Four DJs, one skyline. Sunset-to-late deep house on the city’s best rooftop.', category: 'nightlife', cover: 'photo-1514525253161-7a46d19cd819', inDays: 2, hour: 21, hours: 5, city: 'Brooklyn', venue: 'The Elevation Rooftop', tiers: [['Early bird', 1800, 80], ['General admission', 2500, 300], ['VIP table (4 guests)', 22000, 10]], tags: ['house', 'rooftop', 'dj'] },
  { title: 'Indie Live: The Paper Lanterns + Guests', summary: 'An intimate night of dreamy indie rock from the band behind “Harbor Lights”.', category: 'music', cover: 'photo-1501281668745-f7f57925c3b4', inDays: 5, hour: 20, hours: 3, city: 'Austin', venue: 'Mohawk Hall', tiers: [['General admission', 3200, 400]], tags: ['indie', 'live music'] },
  { title: 'Build With AI: Founders Summit 2027', summary: 'Two days of talks, demos and investor office hours for early-stage AI builders.', category: 'tech', cover: 'photo-1540575467063-178a50c2df87', inDays: 18, hour: 9, hours: 32, city: 'San Francisco', venue: 'Moscone West', tiers: [['Founder pass', 29900, 600], ['Student', 4900, 100]], tags: ['ai', 'startups', 'conference'] },
  { title: 'Natural Wine & Small Plates Night', summary: 'Taste 12 low-intervention wines paired with plates from Chef Ana Ruiz.', category: 'food-drink', cover: 'photo-1510812431401-41d2bd2722f3', inDays: 3, hour: 19, hours: 3, city: 'Brooklyn', venue: 'Vine & Vessel', tiers: [['Tasting ticket', 6500, 40]], tags: ['wine', 'tasting'] },
  { title: 'Saturday Morning 10K Run Club', summary: 'A friendly, all-paces 10K along the river followed by coffee on us.', category: 'sports-fitness', cover: 'photo-1461896836934-ffe607ba8211', inDays: 4, hour: 8, hours: 2, city: 'Austin', venue: 'Lady Bird Lake Trailhead', tiers: [['Free RSVP', 0, 150]], tags: ['running', 'free'] },
  { title: 'Improv Comedy: Yes, And… Live', summary: 'The city’s sharpest improv troupe builds a show from your suggestions.', category: 'performing-arts', cover: 'photo-1503095396549-807759245b35', inDays: 6, hour: 20, hours: 2, city: 'Chicago', venue: 'The Lantern Theater', tiers: [['Standard', 2200, 180], ['Front row', 3800, 20]], tags: ['comedy', 'improv'] },
  { title: 'Watercolor Basics: Paint & Sip', summary: 'No experience needed. Leave with your own framed landscape and a new hobby.', category: 'hobbies', cover: 'photo-1460661419201-fd4cecdf8a8b', inDays: 9, hour: 18, hours: 2, city: 'Chicago', venue: 'Studio Nine', tiers: [['Seat + materials', 4500, 24]], tags: ['art', 'workshop'] },
  { title: 'Neighborhood Makers Market', summary: '60+ local makers, live music and street food. Bring the family.', category: 'community', cover: 'photo-1488459716781-31db52582fe9', inDays: 11, hour: 10, hours: 7, city: 'Brooklyn', venue: 'Prospect Hall Yard', tiers: [['Free entry', 0, 2000]], tags: ['market', 'local', 'free'] },
  { title: 'Product Leaders Breakfast', summary: 'Candid roundtables on roadmaps, pricing and teams with senior product leaders.', category: 'business', cover: 'photo-1515187029135-18ee286d815b', inDays: 7, hour: 8, hours: 2, city: 'San Francisco', venue: 'The Commons', tiers: [['Breakfast seat', 3500, 60]], tags: ['product', 'networking'] },
  { title: 'Family Science Day', summary: 'Hands-on experiments, a planetarium show and slime lab for curious kids.', category: 'family', cover: 'photo-1530103862676-de8c9debad1d', inDays: 13, hour: 10, hours: 5, city: 'Austin', venue: 'Discovery Center', tiers: [['Child (3–12)', 1200, 200], ['Adult', 1500, 200]], tags: ['kids', 'science'] },
  { title: 'Jazz on the Water', summary: 'A three-hour sunset cruise with a live quintet and an open bar.', category: 'music', cover: 'photo-1415201364774-f6f0bb35f28f', inDays: 15, hour: 18, hours: 3, city: 'Chicago', venue: 'Navy Pier Dock 4', tiers: [['Cruise ticket', 7500, 120]], tags: ['jazz', 'cruise'] },
  { title: 'Intro to TypeScript (Online Workshop)', summary: 'A hands-on, beginner-friendly workshop. Live Q&A and a recording for all attendees.', category: 'tech', cover: 'photo-1498050108023-c5249f4df085', inDays: 1, hour: 17, hours: 2, tiers: [['Free', 0, 1000], ['Supporter', 1000, 200]], tags: ['online', 'coding'] },
];

/** Demo accounts. Passwords are never in code for production: the seed receives one from Secrets Manager. */
export const DEMO_ACCOUNTS = {
  admin: { email: 'demo-admin@starticks.com', name: 'Demo Admin' },
  organizer: { email: 'demo-organizer@starticks.com', name: 'Riley Organizer', organizerName: 'Pulse Collective' },
  attendee: { email: 'demo@starticks.com', name: 'Demo Attendee' },
} as const;

/** Local development only. */
export const DEV_DEMO_PASSWORD = 'starticks-demo';

const MARKER = 'demo-seed';
/** Written when an admin removes demo data, so automatic (deploy-time) seeding never brings it back. */
const REMOVED = 'demo-removed';
export const DEMO_SEED_VERSION = 3;

interface Marker {
  version: number;
  at: string;
  users: number;
  events: number;
  orders: number;
}

const accounts = (): DemoSeedResult['accounts'] => [
  { role: 'admin', email: DEMO_ACCOUNTS.admin.email },
  { role: 'organizer', email: DEMO_ACCOUNTS.organizer.email },
  { role: 'attendee', email: DEMO_ACCOUNTS.attendee.email },
];

/**
 * Creates demo accounts, events, orders and a custom ticket template, all flagged `isDemo`.
 * Idempotent: a marker record makes repeat calls no-ops unless `force` (which removes old demo data first).
 */
export async function seedDemo(store: Store, opts: { password: string; now?: Date; force?: boolean; auto?: boolean }): Promise<DemoSeedResult> {
  const now = opts.now ?? new Date();
  if (opts.auto && (await store.getMeta(REMOVED))) {
    // An admin removed the demo data: automatic seeding must respect that. Only an explicit admin seed brings it back.
    return { seeded: false, users: 0, events: 0, orders: 0, accounts: [] };
  }
  if (!opts.auto) await store.deleteMeta(REMOVED);
  const existing = await store.getMeta<Marker>(MARKER);
  if (existing && !opts.force && existing.version < 3) {
    // Additive upgrade for databases seeded before profiles/verification/ratings existed.
    const org = await store.getUserByEmail(DEMO_ACCOUNTS.organizer.email);
    const att = await store.getUserByEmail(DEMO_ACCOUNTS.attendee.email);
    const extra = org?.isDemo && att?.isDemo ? await seedCommunity(store, { organizerId: org.id, attendeeId: att.id, now }) : { events: 0, orders: 0 };
    Object.assign(existing, { version: DEMO_SEED_VERSION, events: existing.events + extra.events, orders: existing.orders + extra.orders });
    await store.putMeta(MARKER, existing);
  }
  if (existing && !opts.force) {
    return { seeded: false, users: existing.users, events: existing.events, orders: existing.orders, accounts: accounts() };
  }
  if (existing || opts.force) await removeDemo(store);

  const ts = now.toISOString();
  const passwordHash = await hashPassword(opts.password);
  const ensureUser = async (u: { email: string; name: string; organizerName?: string; role?: 'admin' }) => {
    const found = await store.getUserByEmail(u.email);
    if (found) {
      // A real person may have registered this address; never take it over.
      if (!found.isDemo) throw new Error(`${u.email} belongs to a real account; not seeding over it`);
      return found.id;
    }
    const id = newId();
    await store.createUser({ id, name: u.name, email: u.email, passwordHash, organizerName: u.organizerName, role: u.role ?? 'user', isDemo: true, createdAt: ts });
    return id;
  };
  await ensureUser({ ...DEMO_ACCOUNTS.admin, role: 'admin' });
  const organizerId = await ensureUser(DEMO_ACCOUNTS.organizer);
  const attendeeId = await ensureUser(DEMO_ACCOUNTS.attendee);
  const organizerName = DEMO_ACCOUNTS.organizer.organizerName;

  const template: TicketTemplate = {
    ...BUILTIN_TEMPLATES[1]!,
    id: newId(),
    builtin: undefined,
    organizerId,
    name: 'Pulse Collective · Night Pass',
    colors: { background: '#000000', text: '#FFFFFF', accent: '#00D9C5', muted: '#9CA3AF' },
    createdAt: ts,
    updatedAt: ts,
  };
  await store.putTemplate(template);

  const day = 86_400_000;
  const base = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const events: StoredEvent[] = [];
  for (const [i, s] of EVENTS.entries()) {
    // Seed hours are Chicago local time (UTC-6 in the winter season).
    const start = new Date(base + s.inDays * day + (s.hour + 6) * 3_600_000);
    const e: StoredEvent = {
      id: newId(),
      slug: slugify(s.title),
      title: s.title,
      summary: s.summary,
      description: `${s.summary}\n\nWhat to expect\n• Doors open 30 minutes before start\n• Accessible venue with step-free access\n• Bring your ticket QR code on your phone\n\nThis is a demo event for testing Starticks. Tickets are not real.`,
      category: s.category,
      tags: s.tags,
      coverUrl: img(s.cover),
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + s.hours * 3_600_000).toISOString(),
      timezone: 'America/Chicago',
      format: s.city ? 'in_person' : 'online',
      venue: s.city ? { name: s.venue!, address: '', city: s.city, country: 'United States' } : undefined,
      onlineUrl: s.city ? undefined : 'https://example.com/live',
      currency: 'USD',
      refundPolicy: '7_days',
      ticketTemplateId: i % 3 === 0 ? template.id : BUILTIN_TEMPLATES[i % BUILTIN_TEMPLATES.length]!.id,
      organizerId,
      organizerName,
      status: 'published',
      featured: i < 4,
      isDemo: true,
      tiers: s.tiers.map(([name, price, capacity], position) => ({ id: newId(), name, description: '', price, capacity, maxPerOrder: 10, sold: 0, position })),
      createdAt: new Date(now.getTime() - (30 - s.inDays) * day).toISOString(),
      updatedAt: ts,
      version: 1,
    };
    await store.createEvent(e);
    events.push(e);
  }

  // A spread of past sales so the organizer and admin dashboards have realistic curves.
  let n = 0;
  let orderCount = 0;
  for (const e of events) {
    const orders = 3 + (n++ % 6);
    for (let k = 0; k < orders; k++) {
      const cur = (await store.getEvent(e.id))!;
      const tier = cur.tiers[k % cur.tiers.length]!;
      const quantity = 1 + (k % 3);
      if (tier.sold + quantity > tier.capacity) continue;
      const orderId = newId();
      const mine = k === 0 && n <= 4; // a few orders belong to the demo attendee, so "My tickets" isn't empty
      const buyerName = mine ? DEMO_ACCOUNTS.attendee.name : ['Jordan Lee', 'Sam Patel', 'Alex Kim', 'Taylor Brooks', 'Morgan Diaz', 'Casey Nguyen'][k % 6]!;
      const buyerEmail = mine ? DEMO_ACCOUNTS.attendee.email : `${buyerName.split(' ')[0]!.toLowerCase()}@example.com`;
      const tickets: Ticket[] = Array.from({ length: quantity }, () => ({
        code: newTicketCode(), orderId, eventId: e.id, tierId: tier.id, tierName: tier.name, holderName: buyerName, holderEmail: buyerEmail, price: tier.price,
      }));
      const subtotal = tier.price * quantity;
      const fees = serviceFee(tier.price) * quantity;
      const order: Order = {
        id: orderId, eventId: e.id, userId: mine ? attendeeId : newId(), buyerName, buyerEmail, currency: 'USD',
        subtotal, fees, total: subtotal + fees, status: 'paid', tickets,
        createdAt: new Date(now.getTime() - ((k * 5 + n * 3) % 28) * day - k * 3_600_000).toISOString(),
      };
      await store.createOrder(order, cur, [{ tierId: tier.id, quantity }]);
      orderCount++;
    }
  }

  // A few notifications so the bell isn't empty when testing with the demo accounts.
  const recent = (mins: number) => new Date(now.getTime() - mins * 60_000).toISOString();
  const first = events[0]!;
  await store.putNotification({ id: newId(), userId: attendeeId, kind: 'order_confirmed', title: 'Order confirmed', body: `Your tickets for ${first.title} are ready.`, link: '/tickets', app: 'web', createdAt: recent(90) });
  await store.putNotification({ id: newId(), userId: attendeeId, kind: 'account_verified', title: 'Welcome to Starticks', body: 'Your account is ready. Find your next night out.', link: '/search', app: 'web', createdAt: recent(600), readAt: recent(590) });
  await store.putNotification({ id: newId(), userId: organizerId, kind: 'new_sale', title: 'New sale 🎉', body: `Jordan Lee bought 2 tickets for ${first.title}.`, link: `/events/${first.id}/attendees`, app: 'organizer', createdAt: recent(25) });
  await store.putNotification({ id: newId(), userId: organizerId, kind: 'event_published', title: 'Your event is live', body: `${events[1]!.title} is now on sale.`, link: `/events/${events[1]!.id}/edit`, app: 'organizer', createdAt: recent(300) });

  const extra = await seedCommunity(store, { organizerId, attendeeId, now });
  const marker: Marker = { version: DEMO_SEED_VERSION, at: ts, users: 3, events: events.length + extra.events, orders: orderCount + extra.orders };
  await store.putMeta(MARKER, marker);
  return { seeded: true, users: 3, events: marker.events, orders: marker.orders, accounts: accounts() };
}

/** Deletes every demo-flagged event (with its orders and tickets), demo templates and demo users. Real data is untouched. */
export async function removeDemo(store: Store) {
  const events = (await store.listAllEvents()).filter((e) => e.isDemo);
  const demoEventIds = new Set(events.map((e) => e.id));
  let orders = 0;
  for (const o of await store.listAllOrders()) {
    if (demoEventIds.has(o.eventId)) {
      await store.deleteOrder(o);
      orders++;
    }
  }
  for (const e of events) await store.deleteEvent(e.id);
  const users = (await store.listUsers()).filter((u) => u.isDemo);
  for (const u of users) {
    for (const t of await store.listTemplates(u.id)) await store.deleteTemplate(t.id);
    for (const r of await store.listRatings(u.id)) await store.deleteRating(u.id, r.userId);
    await store.deleteUser(u.id);
  }
  await store.deleteMeta(MARKER);
  await store.putMeta(REMOVED, { at: new Date().toISOString() });
  return { users: users.length, events: events.length, orders };
}

/**
 * Profiles, a verified organizer page, a follow, and a past event with reviews, so the community features have
 * something to show. All demo-flagged (the past event) or attached to demo accounts.
 */
async function seedCommunity(store: Store, ids: { organizerId: string; attendeeId: string; now: Date }): Promise<{ events: number; orders: number }> {
  const { organizerId, attendeeId, now } = ids;
  const ts = now.toISOString();
  const day = 86_400_000;
  await store.updateUser(organizerId, {
    organizerVerification: 'approved',
    organizerProfile: {
      logoUrl: img('photo-1514525253161-7a46d19cd819'),
      coverUrl: img('photo-1470229722913-7c0e2dbbafd3'),
      bio: 'Pulse Collective throws rooftop sessions, warehouse nights and small-room concerts across Chicago. Good sound, good people, no dress code.',
      city: 'Chicago',
      website: 'https://starticks.com',
      instagram: 'pulsecollective',
    },
  });
  await store.putVerification({
    organizerId,
    organizerName: DEMO_ACCOUNTS.organizer.organizerName,
    status: 'approved',
    business: {
      legalName: 'Pulse Collective LLC (demo)',
      entityType: 'llc',
      ein: '00-0000000',
      formationState: 'Illinois',
      address: { line1: '123 Demo Street', city: 'Chicago', state: 'IL', postalCode: '60601', country: 'United States' },
      phone: '+1 312 555 0100',
      email: DEMO_ACCOUNTS.organizer.email,
      description: 'Demo organizer for testing Starticks. Not a real business.',
    },
    contact: { fullName: DEMO_ACCOUNTS.organizer.name, title: 'Owner', email: DEMO_ACCOUNTS.organizer.email, phone: '+1 312 555 0101', dateOfBirth: '1990-01-01' },
    documents: {},
    submittedAt: new Date(now.getTime() - 10 * day).toISOString(),
    reviewedAt: new Date(now.getTime() - 9 * day).toISOString(),
    reviewedBy: DEMO_ACCOUNTS.admin.email,
    internalNote: 'Demo record (no documents).',
    history: [
      { at: new Date(now.getTime() - 10 * day).toISOString(), status: 'pending', by: DEMO_ACCOUNTS.organizer.email },
      { at: new Date(now.getTime() - 9 * day).toISOString(), status: 'approved', by: DEMO_ACCOUNTS.admin.email },
    ],
    updatedAt: ts,
  });
  await store.updateUser(attendeeId, {
    profile: { avatarUrl: img('photo-1494790108377-be9c29b29330'), bio: 'Always looking for the next great show.', city: 'Chicago', country: 'United States', interests: ['music', 'food-drink', 'nightlife'] },
  });
  await store.setFollow(attendeeId, organizerId, true, ts);

  // A past event the demo attendee went to (so they can rate it) with a few reviews.
  const start = new Date(now.getTime() - 21 * day);
  const tierId = newId();
  const past: StoredEvent = {
    id: newId(),
    slug: 'summer-rooftop-session',
    title: 'Summer Rooftop Session',
    summary: 'Sunset sets on the rooftop with three local DJs.',
    description: 'Sunset sets on the rooftop with three local DJs.\n\nThis is a demo event for testing Starticks. Tickets are not real.',
    category: 'music',
    tags: ['rooftop', 'dj'],
    coverUrl: img('photo-1506157786151-b8491531f063'),
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 5 * 3_600_000).toISOString(),
    timezone: 'America/Chicago',
    format: 'in_person',
    venue: { name: 'The Roof at Hotel Demo', address: '', city: 'Chicago', country: 'United States' },
    currency: 'USD',
    refundPolicy: '7_days',
    ticketTemplateId: BUILTIN_TEMPLATES[0]!.id,
    organizerId,
    organizerName: DEMO_ACCOUNTS.organizer.organizerName,
    status: 'published',
    isDemo: true,
    announcedAt: new Date(start.getTime() - 30 * day).toISOString(),
    tiers: [{ id: tierId, name: 'General admission', description: '', price: 2500, capacity: 200, maxPerOrder: 10, sold: 0, position: 0 }],
    createdAt: new Date(start.getTime() - 40 * day).toISOString(),
    updatedAt: ts,
    version: 1,
  };
  await store.createEvent(past);
  const orderId = newId();
  const ticket: Ticket = { code: newTicketCode(), orderId, eventId: past.id, tierId, tierName: 'General admission', holderName: DEMO_ACCOUNTS.attendee.name, holderEmail: DEMO_ACCOUNTS.attendee.email, price: 2500, checkedInAt: new Date(start.getTime() + 3_600_000).toISOString() };
  await store.createOrder(
    { id: orderId, eventId: past.id, userId: attendeeId, buyerName: DEMO_ACCOUNTS.attendee.name, buyerEmail: DEMO_ACCOUNTS.attendee.email, currency: 'USD', subtotal: 2500, fees: serviceFee(2500), total: 2500 + serviceFee(2500), status: 'paid', tickets: [ticket], createdAt: new Date(start.getTime() - 7 * day).toISOString() },
    past,
    [{ tierId, quantity: 1 }],
  );
  const reviews: [string, number, string][] = [
    ['Jordan Lee', 5, 'Best sunset set of the summer. Sound was crisp and the crowd was lovely.'],
    ['Sam Patel', 4, 'Great vibe and easy entry. Drinks line got long around 9.'],
    ['Alex Kim', 5, 'Pulse never misses. Already following for the next one.'],
  ];
  for (const [i, [name, stars, comment]] of reviews.entries()) {
    const at = new Date(start.getTime() + (1 + i) * day).toISOString();
    await store.putRating({ organizerId, userId: `demo-rater-${i}`, userName: name, stars, comment, eventId: past.id, eventTitle: past.title, createdAt: at, updatedAt: at, ...(i === 0 ? { reply: { body: 'Thank you! See you at the next one 🌇', at } } : {}) });
  }
  return { events: 1, orders: 1 };
}
