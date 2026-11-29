import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { z, type ZodType } from 'zod';
import {
  BecomeOrganizerInput,
  CATEGORIES,
  CheckInInput,
  EventInput,
  EventQuery,
  LoginInput,
  OrderInput,
  SignupInput,
  serviceFee,
  slugify,
  type Attendee,
  type EventRecord,
  type Order,
  type OrderWithEvent,
  type OrganizerStats,
  type PublicEvent,
  type Ticket,
  type TicketTier,
  type User,
} from '@starticks/shared';
import { hashPassword, verifyPassword, type Tokens } from './auth';
import { newId, newTicketCode } from './ids';
import { MemoryMedia } from './media';
import {
  ALLOWED_IMAGE_TYPES,
  ConflictError,
  MAX_UPLOAD_BYTES,
  SoldOutError,
  type Media,
  type Store,
  type StoredEvent,
  type StoredUser,
} from './store/types';

export class ApiError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 413, message: string, public issues?: Record<string, string>) {
    super(message);
  }
}

function parse<T>(schema: ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  const issues: Record<string, string> = {};
  for (const i of r.error.issues) {
    const key = i.path.join('.') || '_';
    issues[key] ??= i.message;
  }
  throw new ApiError(400, Object.values(issues)[0] ?? 'Invalid request', issues);
}

async function body(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new ApiError(400, 'Expected a JSON body');
  }
}

export function toUser(u: StoredUser): User {
  return { id: u.id, name: u.name, email: u.email, organizerName: u.organizerName, createdAt: u.createdAt };
}

export function toPublic(e: StoredEvent): PublicEvent {
  const { version: _v, ...rest } = e;
  const prices = e.tiers.map((t) => t.price);
  return {
    ...rest,
    minPrice: prices.length ? Math.min(...prices) : 0,
    maxPrice: prices.length ? Math.max(...prices) : 0,
    soldOut: e.tiers.every((t) => t.sold >= t.capacity),
  };
}

function overlaps(e: EventRecord, from: number, to: number) {
  return Date.parse(e.startsAt) < to && Date.parse(e.endsAt) >= from;
}

function windowFor(when: NonNullable<EventQuery['when']>, now: Date): [number, number] {
  const day = 86_400_000;
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  switch (when) {
    case 'today':
      return [now.getTime(), startOfToday + day];
    case 'tomorrow':
      return [startOfToday + day, startOfToday + 2 * day];
    case 'weekend': {
      const dow = now.getUTCDay(); // 0 Sun … 6 Sat
      const sat = dow === 0 ? startOfToday - day : startOfToday + ((6 - dow) % 7) * day;
      return [Math.max(sat, now.getTime()), sat + 2 * day];
    }
    case 'week':
      return [now.getTime(), now.getTime() + 7 * day];
    case 'month':
      return [now.getTime(), now.getTime() + 30 * day];
  }
}

export function filterEvents(events: StoredEvent[], q: EventQuery, now = new Date()): StoredEvent[] {
  const needle = q.q?.toLowerCase();
  const city = q.city?.toLowerCase();
  return events.filter((e) => {
    if (Date.parse(e.endsAt) < now.getTime()) return false;
    if (q.category && e.category !== q.category) return false;
    if (q.format && e.format !== q.format) return false;
    if (city && e.venue?.city.toLowerCase() !== city) return false;
    if (q.price === 'free' && e.tiers.some((t) => t.price > 0)) return false;
    if (q.price === 'paid' && e.tiers.every((t) => t.price === 0)) return false;
    if (q.when) {
      const [from, to] = windowFor(q.when, now);
      if (!overlaps(e, from, to)) return false;
    }
    if (needle) {
      const hay = [e.title, e.summary, e.organizerName, e.venue?.name, e.venue?.city, ...e.tags].join(' ').toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}

/** Merge edited tiers into stored ones: keeps `sold`, refuses to drop or shrink below what's already sold. */
export function mergeTiers(existing: TicketTier[], incoming: EventInput['tiers']): TicketTier[] {
  const byId = new Map(existing.map((t) => [t.id, t]));
  const kept = new Set<string>();
  const merged = incoming.map((t, position) => {
    const prev = t.id ? byId.get(t.id) : undefined;
    if (prev) {
      kept.add(prev.id);
      if (t.capacity < prev.sold)
        throw new ApiError(400, `"${t.name}" already sold ${prev.sold}; capacity can't go below that`);
      return { ...t, id: prev.id, sold: prev.sold, position };
    }
    return { ...t, id: newId(), sold: 0, position };
  });
  for (const t of existing) {
    if (!kept.has(t.id) && t.sold > 0)
      throw new ApiError(400, `"${t.name}" has sales and can't be removed. Set it to hidden by lowering capacity instead.`);
  }
  return merged;
}

export interface AppDeps {
  store: Store;
  tokens: Tokens;
  media: Media;
  now?: () => Date;
}

type Env = { Variables: { user: StoredUser | null } };

export function createApp({ store, tokens, media, now = () => new Date() }: AppDeps) {
  const app = new Hono<Env>().basePath('/api');

  app.use(secureHeaders());
  const jsonLimit = bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: 'Request too large' }, 413) });
  app.use((c, next) => (c.req.path.startsWith('/api/dev-uploads/') ? next() : jsonLimit(c, next)));
  app.use(async (c, next) => {
    const h = c.req.header('authorization');
    const userId = h?.startsWith('Bearer ') ? await tokens.verify(h.slice(7)) : null;
    c.set('user', userId ? await store.getUser(userId) : null);
    await next();
  });

  const requireUser = (c: Context<Env>) => {
    const u = c.get('user');
    if (!u) throw new ApiError(401, 'Log in to continue');
    return u;
  };
  const requireOrganizer = (c: Context<Env>) => {
    const u = requireUser(c);
    if (!u.organizerName) throw new ApiError(403, 'Set up an organizer profile first');
    return u;
  };
  const ownedEvent = async (c: Context<Env>, id: string) => {
    const u = requireOrganizer(c);
    const e = await store.getEvent(id);
    if (!e || e.organizerId !== u.id) throw new ApiError(404, 'Event not found');
    return { u, e };
  };

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: err.message, issues: err.issues }, err.status);
    if (err instanceof ConflictError) return c.json({ error: err.message }, 409);
    if (err instanceof SoldOutError) return c.json({ error: err.message }, 409);
    console.error(err);
    return c.json({ error: 'Something went wrong. Please try again.' }, 500);
  });
  app.notFound((c) => c.json({ error: 'Not found' }, 404));

  app.get('/health', (c) => c.json({ ok: true }));
  app.get('/categories', (c) => c.json(CATEGORIES));

  // ---------- Auth ----------
  app.post('/auth/signup', async (c) => {
    const input = parse(SignupInput, await body(c));
    const user: StoredUser = {
      id: newId(),
      name: input.name,
      email: input.email,
      passwordHash: await hashPassword(input.password),
      organizerName: input.organizerName,
      createdAt: now().toISOString(),
    };
    try {
      await store.createUser(user);
    } catch (e) {
      if (e instanceof ConflictError)
        throw new ApiError(409, 'An account with this email already exists. Log in instead.', { email: 'Already registered' });
      throw e;
    }
    return c.json({ token: await tokens.sign(user.id), user: toUser(user) }, 201);
  });

  app.post('/auth/login', async (c) => {
    const input = parse(LoginInput, await body(c));
    const user = await store.getUserByEmail(input.email);
    // Same message either way so the endpoint doesn't reveal which emails are registered.
    if (!user || !(await verifyPassword(input.password, user.passwordHash)))
      throw new ApiError(401, 'Email or password is incorrect');
    return c.json({ token: await tokens.sign(user.id), user: toUser(user) });
  });

  app.get('/me', (c) => c.json(toUser(requireUser(c))));

  app.post('/me/organizer', async (c) => {
    const u = requireUser(c);
    const { organizerName } = parse(BecomeOrganizerInput, await body(c));
    await store.setOrganizerName(u.id, organizerName);
    return c.json(toUser({ ...u, organizerName }));
  });

  // ---------- Discovery ----------
  app.get('/events', async (c) => {
    const q = parse(EventQuery, c.req.query());
    const events = filterEvents(await store.listPublishedEvents(), q, now());
    events.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const cities = [...new Set(events.map((e) => e.venue?.city).filter(Boolean))];
    return c.json({ events: events.slice(0, q.limit).map(toPublic), total: events.length, cities });
  });

  app.get('/cities', async (c) => {
    const counts = new Map<string, number>();
    for (const e of filterEvents(await store.listPublishedEvents(), { limit: 60 }, now()))
      if (e.venue?.city) counts.set(e.venue.city, (counts.get(e.venue.city) ?? 0) + 1);
    return c.json([...counts].sort((a, b) => b[1] - a[1]).map(([city, count]) => ({ city, count })));
  });

  app.get('/events/:id', async (c) => {
    const e = await store.getEvent(c.req.param('id'));
    const u = c.get('user');
    // Drafts are visible only to their organizer (for previews).
    if (!e || (e.status !== 'published' && e.organizerId !== u?.id)) throw new ApiError(404, 'Event not found');
    const more = filterEvents(await store.listPublishedEvents(), { limit: 4 }, now())
      .filter((x) => x.id !== e.id && (x.organizerId === e.organizerId || x.category === e.category))
      .slice(0, 4)
      .map(toPublic);
    return c.json({ event: toPublic(e), related: more });
  });

  // ---------- Likes ----------
  app.get('/me/likes', async (c) => {
    const u = requireUser(c);
    const ids = await store.listLikes(u.id);
    const events = (await Promise.all(ids.map((id) => store.getEvent(id)))).filter(
      (e): e is StoredEvent => !!e && e.status === 'published',
    );
    return c.json({ ids, events: events.map(toPublic) });
  });
  app.put('/me/likes/:id', async (c) => {
    const u = requireUser(c);
    const e = await store.getEvent(c.req.param('id'));
    if (!e || e.status !== 'published') throw new ApiError(404, 'Event not found');
    await store.setLike(u.id, e.id, true);
    return c.json({ liked: true });
  });
  app.delete('/me/likes/:id', async (c) => {
    const u = requireUser(c);
    await store.setLike(u.id, c.req.param('id'), false);
    return c.json({ liked: false });
  });

  // ---------- Orders ----------
  const withEvent = async (orders: Order[]): Promise<OrderWithEvent[]> => {
    const cache = new Map<string, StoredEvent | null>();
    const out: OrderWithEvent[] = [];
    for (const o of orders) {
      if (!cache.has(o.eventId)) cache.set(o.eventId, await store.getEvent(o.eventId));
      const e = cache.get(o.eventId);
      if (!e) continue;
      const { id, title, startsAt, endsAt, timezone, coverUrl, format, venue, onlineUrl, organizerName } = e;
      out.push({ ...o, event: { id, title, startsAt, endsAt, timezone, coverUrl, format, venue, onlineUrl, organizerName } });
    }
    return out;
  };

  app.post('/orders', async (c) => {
    const u = requireUser(c);
    const input = parse(OrderInput, await body(c));
    const qty = new Map<string, number>();
    for (const i of input.items) qty.set(i.tierId, (qty.get(i.tierId) ?? 0) + i.quantity);
    const totalQty = [...qty.values()].reduce((a, b) => a + b, 0);
    if (totalQty > 10) throw new ApiError(400, 'You can buy up to 10 tickets per order');

    for (let attempt = 0; ; attempt++) {
      const e = await store.getEvent(input.eventId);
      if (!e || e.status !== 'published') throw new ApiError(404, 'Event not found');
      if (Date.parse(e.endsAt) < now().getTime()) throw new ApiError(400, 'This event has ended');

      const orderId = newId();
      const tickets: Ticket[] = [];
      for (const [tierId, n] of qty) {
        const tier = e.tiers.find((t) => t.id === tierId);
        if (!tier) throw new ApiError(400, 'That ticket type is no longer available');
        if (n > tier.maxPerOrder) throw new ApiError(400, `Limit ${tier.maxPerOrder} "${tier.name}" per order`);
        if (tier.sold + n > tier.capacity)
          throw new ApiError(409, tier.sold >= tier.capacity ? `"${tier.name}" is sold out` : `Only ${tier.capacity - tier.sold} "${tier.name}" left`);
        for (let k = 0; k < n; k++)
          tickets.push({
            code: newTicketCode(),
            orderId,
            eventId: e.id,
            tierId,
            tierName: tier.name,
            holderName: input.buyer.name,
            holderEmail: input.buyer.email,
            price: tier.price,
          });
      }
      const subtotal = tickets.reduce((s, t) => s + t.price, 0);
      const fees = tickets.reduce((s, t) => s + serviceFee(t.price), 0);
      const order: Order = {
        id: orderId,
        eventId: e.id,
        userId: u.id,
        buyerName: input.buyer.name,
        buyerEmail: input.buyer.email,
        currency: e.currency,
        subtotal,
        fees,
        total: subtotal + fees,
        // PAYMENTS: simulated. Replace with a Stripe PaymentIntent confirmed via webhook before going live.
        status: 'paid',
        tickets,
        createdAt: now().toISOString(),
      };
      try {
        await store.createOrder(order, e, [...qty].map(([tierId, quantity]) => ({ tierId, quantity })));
      } catch (err) {
        // A concurrent sale or tier edit raced us: re-read once and re-check availability.
        if (err instanceof SoldOutError && attempt < 2) continue;
        throw err;
      }
      const [full] = await withEvent([order]);
      return c.json(full, 201);
    }
  });

  app.get('/me/orders', async (c) => {
    const u = requireUser(c);
    return c.json(await withEvent(await store.listUserOrders(u.id)));
  });

  // ---------- Organizer ----------
  app.get('/organizer/events', async (c) => {
    const u = requireOrganizer(c);
    return c.json((await store.listOrganizerEvents(u.id)).map(toPublic));
  });

  app.post('/organizer/events', async (c) => {
    const u = requireOrganizer(c);
    const input = parse(EventInput, await body(c));
    const ts = now().toISOString();
    const id = newId();
    const e: StoredEvent = {
      ...input,
      id,
      slug: slugify(input.title),
      organizerId: u.id,
      organizerName: u.organizerName!,
      status: 'draft',
      tiers: mergeTiers([], input.tiers.map(({ id: _drop, ...t }) => t)),
      createdAt: ts,
      updatedAt: ts,
      version: 1,
    };
    await store.createEvent(e);
    return c.json(toPublic(e), 201);
  });

  app.get('/organizer/events/:id', async (c) => {
    const { e } = await ownedEvent(c, c.req.param('id'));
    return c.json(toPublic(e));
  });

  const mutate = async (c: Context<Env>, change: (e: StoredEvent) => StoredEvent) => {
    for (let attempt = 0; ; attempt++) {
      const { e } = await ownedEvent(c, c.req.param('id')!);
      const next = { ...change(e), version: e.version + 1, updatedAt: now().toISOString() };
      try {
        await store.replaceEvent(next);
        return next;
      } catch (err) {
        if (err instanceof ConflictError && attempt < 3) continue;
        throw err;
      }
    }
  };

  app.put('/organizer/events/:id', async (c) => {
    const input = parse(EventInput, await body(c));
    const e = await mutate(c, (cur) => {
      const sold = cur.tiers.some((t) => t.sold > 0);
      if (sold && input.currency !== cur.currency) throw new ApiError(400, "Currency can't change after tickets are sold");
      return { ...cur, ...input, slug: slugify(input.title), tiers: mergeTiers(cur.tiers, input.tiers) };
    });
    return c.json(toPublic(e));
  });

  app.post('/organizer/events/:id/publish', async (c) => {
    const e = await mutate(c, (cur) => {
      if (!cur.coverUrl) throw new ApiError(400, 'Add a cover image before publishing — events with images sell far better');
      return { ...cur, status: 'published' };
    });
    return c.json(toPublic(e));
  });

  app.post('/organizer/events/:id/unpublish', async (c) => {
    const e = await mutate(c, (cur) => ({ ...cur, status: 'draft' }));
    return c.json(toPublic(e));
  });

  app.delete('/organizer/events/:id', async (c) => {
    const { e } = await ownedEvent(c, c.req.param('id'));
    if (e.tiers.some((t) => t.sold > 0)) throw new ApiError(409, "Events with sales can't be deleted. Unpublish it instead.");
    await store.deleteEvent(e.id);
    return c.json({ deleted: true });
  });

  app.get('/organizer/events/:id/attendees', async (c) => {
    const { e } = await ownedEvent(c, c.req.param('id'));
    const [tickets, orders] = await Promise.all([store.listEventTickets(e.id), store.listEventOrders(e.id)]);
    const created = new Map(orders.map((o) => [o.id, o.createdAt]));
    const attendees: Attendee[] = tickets
      .map((t) => ({ ...t, orderCreatedAt: created.get(t.orderId) ?? '' }))
      .sort((a, b) => b.orderCreatedAt.localeCompare(a.orderCreatedAt));
    return c.json(attendees);
  });

  app.get('/organizer/stats', async (c) => {
    const u = requireOrganizer(c);
    const events = await store.listOrganizerEvents(u.id);
    const day = 86_400_000;
    const today = Date.UTC(now().getUTCFullYear(), now().getUTCMonth(), now().getUTCDate());
    const days = new Map<string, { amount: number; tickets: number }>();
    for (let i = 29; i >= 0; i--) days.set(new Date(today - i * day).toISOString().slice(0, 10), { amount: 0, tickets: 0 });

    let grossSales = 0;
    let ticketsSold = 0;
    let ordersCount = 0;
    let checkedIn = 0;
    const topEvents: OrganizerStats['topEvents'] = [];
    for (const e of events) {
      const [orders, tickets] = await Promise.all([store.listEventOrders(e.id), store.listEventTickets(e.id)]);
      const gross = orders.reduce((s, o) => s + o.subtotal, 0);
      grossSales += gross;
      ordersCount += orders.length;
      ticketsSold += tickets.length;
      checkedIn += tickets.filter((t) => t.checkedInAt).length;
      for (const o of orders) {
        const d = days.get(o.createdAt.slice(0, 10));
        if (d) {
          d.amount += o.subtotal;
          d.tickets += o.tickets.length;
        }
      }
      topEvents.push({
        id: e.id,
        title: e.title,
        startsAt: e.startsAt,
        status: e.status,
        gross,
        sold: e.tiers.reduce((s, t) => s + t.sold, 0),
        capacity: e.tiers.reduce((s, t) => s + t.capacity, 0),
      });
    }
    const stats: OrganizerStats = {
      grossSales,
      ticketsSold,
      ordersCount,
      liveEvents: events.filter((e) => e.status === 'published' && Date.parse(e.endsAt) >= now().getTime()).length,
      draftEvents: events.filter((e) => e.status === 'draft').length,
      checkInRate: ticketsSold ? checkedIn / ticketsSold : 0,
      currency: events[0]?.currency ?? 'USD',
      salesByDay: [...days].map(([date, v]) => ({ date, ...v })),
      topEvents: topEvents.sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    };
    return c.json(stats);
  });

  app.post('/organizer/checkin', async (c) => {
    const u = requireOrganizer(c);
    const input = parse(CheckInInput, await body(c));
    const code = input.code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const t = await store.getTicket(code);
    const e = t ? await store.getEvent(t.eventId) : null;
    if (!t || !e || e.organizerId !== u.id) throw new ApiError(404, 'No ticket with that code');
    if (input.eventId && input.eventId !== e.id) throw new ApiError(400, `This ticket is for "${e.title}"`);
    if (t.checkedInAt)
      return c.json({ error: 'Already checked in', ticket: t, event: { id: e.id, title: e.title } }, 409);
    try {
      const ticket = await store.checkIn(code, now().toISOString());
      return c.json({ ticket, event: { id: e.id, title: e.title } });
    } catch (err) {
      if (err instanceof ConflictError)
        return c.json({ error: 'Already checked in', ticket: await store.getTicket(code), event: { id: e.id, title: e.title } }, 409);
      throw err;
    }
  });

  app.post('/organizer/uploads', async (c) => {
    requireOrganizer(c);
    const { contentType } = parse(z.object({ contentType: z.string() }), await body(c));
    if (!ALLOWED_IMAGE_TYPES[contentType]) throw new ApiError(400, 'Use a JPG, PNG or WebP image');
    return c.json(await media.createUpload(contentType));
  });

  // Local development only: emulate the S3 presigned POST and serve the file back.
  if (media instanceof MemoryMedia) {
    app.post('/dev-uploads/:key', bodyLimit({ maxSize: MAX_UPLOAD_BYTES + 10_000 }), async (c) => {
      const form = await c.req.formData();
      const file = form.get('file');
      if (!(file instanceof File)) throw new ApiError(400, 'Missing file');
      media.files.set(c.req.param('key'), { type: file.type, body: new Uint8Array(await file.arrayBuffer()) });
      return c.body(null, 204);
    });
    app.get('/dev-uploads/:key', (c) => {
      const f = media.files.get(c.req.param('key'));
      if (!f) return c.json({ error: 'Not found' }, 404);
      return c.body(f.body as Uint8Array<ArrayBuffer>, 200, { 'content-type': f.type, 'cache-control': 'public, max-age=3600' });
    });
  }

  return app;
}
