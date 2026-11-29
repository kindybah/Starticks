import type { CategoryId, Order, Ticket } from '@starticks/shared';
import { serviceFee, slugify } from '@starticks/shared';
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

export const DEMO = {
  attendee: { email: 'demo@starticks.dev', password: 'starticks-demo' },
  organizer: { email: 'organizer@starticks.dev', password: 'starticks-demo' },
};

/** Demo data for local development only — never run against production. */
export async function seed(store: Store, now = new Date()) {
  const ts = now.toISOString();
  const organizerId = newId();
  const attendeeId = newId();
  const passwordHash = await hashPassword(DEMO.organizer.password);
  await store.createUser({ id: organizerId, name: 'Riley Organizer', email: DEMO.organizer.email, passwordHash, organizerName: 'Pulse Collective', createdAt: ts });
  await store.createUser({ id: attendeeId, name: 'Demo Attendee', email: DEMO.attendee.email, passwordHash, createdAt: ts });

  const day = 86_400_000;
  const base = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const events: StoredEvent[] = [];
  for (const s of EVENTS) {
    // Seed hours are Chicago local time (UTC-6 in the winter season).
    const start = new Date(base + s.inDays * day + (s.hour + 6) * 3_600_000);
    const e: StoredEvent = {
      id: newId(),
      slug: slugify(s.title),
      title: s.title,
      summary: s.summary,
      description: `${s.summary}\n\nWhat to expect\n• Doors open 30 minutes before start\n• Accessible venue with step-free access\n• Bring your ticket QR code on your phone\n\nQuestions? Message the organizer from this page.`,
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
      organizerId,
      organizerName: 'Pulse Collective',
      status: 'published',
      tiers: s.tiers.map(([name, price, capacity], position) => ({ id: newId(), name, description: '', price, capacity, maxPerOrder: 10, sold: 0, position })),
      createdAt: new Date(now.getTime() - (30 - s.inDays) * day).toISOString(),
      updatedAt: ts,
      version: 1,
    };
    await store.createEvent(e);
    events.push(e);
  }

  // A spread of past sales so the organizer dashboard has a realistic curve.
  let n = 0;
  for (const e of events) {
    const orders = 3 + (n++ % 6);
    for (let k = 0; k < orders; k++) {
      const cur = (await store.getEvent(e.id))!;
      const tier = cur.tiers[k % cur.tiers.length]!;
      const quantity = 1 + (k % 3);
      if (tier.sold + quantity > tier.capacity) continue;
      const orderId = newId();
      const buyerName = ['Jordan Lee', 'Sam Patel', 'Alex Kim', 'Taylor Brooks', 'Morgan Diaz', 'Casey Nguyen'][k % 6]!;
      const buyerEmail = `${buyerName.split(' ')[0]!.toLowerCase()}@example.com`;
      const tickets: Ticket[] = Array.from({ length: quantity }, () => ({
        code: newTicketCode(), orderId, eventId: e.id, tierId: tier.id, tierName: tier.name, holderName: buyerName, holderEmail: buyerEmail, price: tier.price,
      }));
      const subtotal = tier.price * quantity;
      const fees = serviceFee(tier.price) * quantity;
      const order: Order = {
        id: orderId, eventId: e.id, userId: k === 0 && n < 4 ? attendeeId : newId(), buyerName, buyerEmail, currency: 'USD',
        subtotal, fees, total: subtotal + fees, status: 'paid', tickets,
        createdAt: new Date(now.getTime() - ((k * 5 + n * 3) % 28) * day - k * 3_600_000).toISOString(),
      };
      await store.createOrder(order, cur, [{ tierId: tier.id, quantity }]);
    }
  }
  return { organizerId, attendeeId, events };
}
