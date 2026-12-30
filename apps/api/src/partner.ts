/**
 * Partner API: lets a trusted service (for example the Wontanara wallet) list an organizer's events and sell its tickets
 * to people who pay that service. Server to server only.
 *
 * - Off until PARTNER_KEYS is set. Only the SHA-256 of each key is configured; the key itself is never stored here.
 * - A partner sees only the organizers and the one currency listed for it.
 * - The partner collects the money and settles with the organizer outside Starticks. So, like printed tickets, these
 *   orders carry zero Stripe money: they can never add to sales totals, balances or payouts. What the buyer paid the
 *   partner is kept in `order.partner`.
 * - A test key can only read. Test money can never create a ticket that opens a real door.
 * - `ref` (the partner's own order number) makes every call safe to repeat.
 */
import { createHash } from 'node:crypto';
import type { Hono } from 'hono';
import { z } from 'zod';
import { computeTotals, type FinanceSettings, type Order, type Ticket } from '@starticks/shared';
import type { Env } from './app';
import { ApiError, body, parse } from './http';
import { newTicketCode } from './ids';
import { SoldOutError, type Reservation, type Store, type StoredEvent } from './store/types';

const DAY = 86_400_000;
const HOLD_MS = 15 * 60_000;
const REQUESTS_PER_MINUTE = 120;

const PartnerKey = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,40}$/),
  name: z.string().min(1).max(60),
  mode: z.enum(['test', 'live']),
  /** SHA-256 (hex) of the key. */
  keyHash: z.string().regex(/^[0-9a-f]{64}$/),
  organizerIds: z.array(z.string().min(1)).min(1),
  currency: z.string().length(3),
});
export type PartnerKey = z.infer<typeof PartnerKey>;

/** Reads PARTNER_KEYS. A mistake in it switches the whole partner API off rather than letting anyone in. */
export function readPartnerKeys(text: string | undefined): PartnerKey[] {
  if (!text?.trim()) return [];
  try {
    return z.array(PartnerKey).parse(JSON.parse(text));
  } catch (err) {
    console.error('PARTNER_KEYS is not valid: the partner API stays off', err instanceof Error ? err.name : '');
    return [];
  }
}

const Item = z.object({ tierId: z.string().min(1).max(40), quantity: z.number().int().min(1).max(10) }).strict();
const QuoteInput = z.object({ eventId: z.string().min(1).max(40), items: z.array(Item).min(1).max(10) }).strict();
const OrderInput = QuoteInput.extend({
  ref: z.string().regex(/^[A-Za-z0-9_.:-]{1,64}$/),
  buyerName: z.string().trim().min(1).max(80),
  /** What the partner is charging. The order is refused if it isn't today's price. */
  expectedTotal: z.number().int().min(0),
}).strict();

export interface PartnerDeps {
  store: Store;
  now: () => Date;
  keys: PartnerKey[];
  financeSettings: () => Promise<FinanceSettings>;
  reservationsOf: (o: Order) => Reservation[];
  notifyOrganizer: (organizerId: string, title: string, body: string, link: string) => Promise<void>;
}

export function registerPartner(app: Hono<Env>, d: PartnerDeps) {
  const { store, now } = d;

  /** Gives the seats of an unconfirmed order back, once, even when two workers try at the same moment. */
  const expire = async (o: Order): Promise<Order> => {
    const expired: Order = { ...o, status: 'expired' };
    if (!(await store.transitionOrder(expired, 'pending'))) return (await store.getOrder(o.id)) ?? o;
    await store.releaseInventory(o.eventId, d.reservationsOf(o));
    return expired;
  };
  if (!d.keys.length) return { expire };

  const partnerOf = async (authorization: string | undefined): Promise<PartnerKey> => {
    const key = /^Bearer (stk_(?:test|live)_[0-9a-f]{48})$/.exec(authorization ?? '')?.[1];
    const hash = key && createHash('sha256').update(key).digest('hex');
    const partner = hash ? d.keys.find((k) => k.keyHash === hash) : undefined;
    if (!partner || !key!.startsWith(`stk_${partner.mode}_`)) throw new ApiError(401, 'Unknown partner key', { code: 'key_invalid' });
    if (!(await store.ads.bump(`partner:${partner.id}:${now().toISOString().slice(0, 16)}`, REQUESTS_PER_MINUTE, 120)))
      throw new ApiError(429, 'Too many requests. Try again in a minute.', { code: 'rate_limited' });
    return partner;
  };
  const mustSell = (p: PartnerKey) => {
    if (p.mode !== 'live') throw new ApiError(403, 'A test key can look at events but cannot sell tickets', { code: 'test_key' });
  };
  const allowed = (p: PartnerKey, e: StoredEvent | null): e is StoredEvent =>
    !!e && e.status === 'published' && !e.isDemo && p.organizerIds.includes(e.organizerId) && e.currency.toUpperCase() === p.currency.toUpperCase();
  const onSale = (e: StoredEvent) => Date.parse(e.startsAt) > now().getTime();

  const eventView = (e: StoredEvent, f: FinanceSettings) => ({
    id: e.id,
    slug: e.slug,
    title: e.title,
    summary: e.summary,
    organizerName: e.organizerName,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    timezone: e.timezone,
    place: e.venue ? [e.venue.name, e.venue.city].filter(Boolean).join(', ') : 'Online',
    coverUrl: e.coverUrl,
    currency: e.currency,
    // The price of one ticket, with fees and tax: what a buyer really pays.
    tiers: e.tiers.map((t) => ({ id: t.id, name: t.name, price: computeTotals([t.price], f, e.currency).total, left: Math.max(0, t.capacity - t.sold), maxPerOrder: t.maxPerOrder })),
  });

  const quote = async (p: PartnerKey, input: z.infer<typeof QuoteInput>) => {
    const e = await store.getEvent(input.eventId);
    if (!allowed(p, e)) throw new ApiError(404, 'Event not found', { code: 'event_not_found' });
    if (!onSale(e)) throw new ApiError(409, 'This event has started', { code: 'event_started' });
    const qty = new Map<string, number>();
    for (const i of input.items) qty.set(i.tierId, (qty.get(i.tierId) ?? 0) + i.quantity);
    const lines = [...qty].map(([tierId, quantity]) => {
      const tier = e.tiers.find((t) => t.id === tierId);
      if (!tier) throw new ApiError(404, 'That ticket type is no longer available', { code: 'tier_not_found' });
      if (quantity > tier.maxPerOrder) throw new ApiError(400, `Limit ${tier.maxPerOrder} "${tier.name}" per order`, { code: 'too_many' });
      if (tier.sold + quantity > tier.capacity) throw new ApiError(409, 'There are not enough tickets left', { code: 'sold_out' });
      return { tier, quantity };
    });
    if (lines.reduce((n, l) => n + l.quantity, 0) > 10) throw new ApiError(400, 'You can buy up to 10 tickets per order', { code: 'too_many' });
    const totals = computeTotals(lines.flatMap((l) => Array<number>(l.quantity).fill(l.tier.price)), await d.financeSettings(), e.currency);
    return { e, lines, totals };
  };

  const orderIdOf = (p: PartnerKey, ref: string) => `p${createHash('sha256').update(`${p.id}:${ref}`).digest('hex').slice(0, 31)}`;
  const orderView = async (o: Order) => {
    const e = await store.getEvent(o.eventId);
    return {
      ref: o.partner!.ref,
      id: o.id,
      status: o.status,
      eventId: o.eventId,
      eventStatus: e?.status ?? 'cancelled',
      startsAt: e?.startsAt,
      currency: o.currency,
      total: o.partner!.total,
      expiresAt: o.status === 'pending' ? o.expiresAt : undefined,
      // Ticket codes are worth money: they are given only once the order is confirmed.
      tickets: o.status === 'paid' ? o.tickets.map((t) => ({ code: t.code, tierName: t.tierName })) : [],
    };
  };
  const fresh = async (o: Order) => (o.status === 'pending' && o.expiresAt && Date.parse(o.expiresAt) < now().getTime() ? expire(o) : o);
  const find = async (p: PartnerKey, ref: string): Promise<Order> => {
    const o = await store.getOrder(orderIdOf(p, ref));
    if (!o || o.source !== 'partner' || o.partner?.id !== p.id) throw new ApiError(404, 'Order not found', { code: 'order_not_found' });
    return fresh(o);
  };
  const same = (o: Order, input: z.infer<typeof OrderInput>) => {
    const wanted = new Map<string, number>();
    for (const i of input.items) wanted.set(i.tierId, (wanted.get(i.tierId) ?? 0) + i.quantity);
    const has = d.reservationsOf(o);
    return o.eventId === input.eventId && o.partner!.total === input.expectedTotal && has.length === wanted.size && has.every((r) => wanted.get(r.tierId) === r.quantity);
  };

  app.use('/partner/*', async (c, next) => {
    c.header('cache-control', 'no-store');
    await next();
  });

  app.get('/partner/v1/events', async (c) => {
    const p = await partnerOf(c.req.header('authorization'));
    const f = await d.financeSettings();
    const events = (await store.listPublishedEvents()).filter((e) => allowed(p, e) && onSale(e)).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return c.json({ mode: p.mode, events: events.slice(0, 100).map((e) => eventView(e, f)) });
  });

  app.post('/partner/v1/quotes', async (c) => {
    const p = await partnerOf(c.req.header('authorization'));
    const { e, totals } = await quote(p, parse(QuoteInput, await body(c)));
    return c.json({ eventId: e.id, currency: e.currency, subtotal: totals.subtotal, fees: totals.fees, tax: totals.tax, total: totals.total });
  });

  /** Holds the seats for 15 minutes. Nothing is valid at the door until the order is confirmed. */
  app.post('/partner/v1/orders', async (c) => {
    const p = await partnerOf(c.req.header('authorization'));
    mustSell(p);
    const input = parse(OrderInput, await body(c));
    const id = orderIdOf(p, input.ref);
    const again = async () => {
      const o = await store.getOrder(id);
      if (!o) return null;
      if (!same(o, input)) throw new ApiError(409, 'This ref was already used for another order', { code: 'ref_used' });
      return fresh(o);
    };
    for (let attempt = 0; ; attempt++) {
      const old = await again();
      if (old) return c.json(await orderView(old));
      const { e, lines, totals } = await quote(p, input);
      if (totals.total !== input.expectedTotal) throw new ApiError(409, 'The price has changed', { code: 'price_changed' });
      const tickets: Ticket[] = lines.flatMap(({ tier, quantity }) =>
        Array.from({ length: quantity }, () => ({ code: newTicketCode(), orderId: id, eventId: e.id, tierId: tier.id, tierName: tier.name, holderName: input.buyerName, holderEmail: '', price: tier.price })),
      );
      const order: Order = {
        id,
        eventId: e.id,
        userId: `partner_${p.id}`,
        buyerName: input.buyerName,
        buyerEmail: '',
        currency: e.currency,
        subtotal: 0,
        fees: 0,
        tax: 0,
        total: 0,
        organizerShare: 0,
        platformFee: 0,
        status: 'pending',
        expiresAt: new Date(now().getTime() + HOLD_MS).toISOString(),
        source: 'partner',
        partner: { id: p.id, name: p.name, ref: input.ref, subtotal: totals.subtotal, fees: totals.fees, tax: totals.tax, total: totals.total },
        organizerId: e.organizerId,
        tickets,
        createdAt: now().toISOString(),
      };
      try {
        await store.createOrder(order, e, lines.map((l) => ({ tierId: l.tier.id, quantity: l.quantity })), { writeTickets: false, onlyNew: true });
        return c.json(await orderView(order), 201);
      } catch (err) {
        // Another sale, an edit, or this same ref got in first: look again.
        if (!(err instanceof SoldOutError)) throw err;
        if (attempt >= 2) throw new ApiError(409, 'There are not enough tickets left', { code: 'sold_out' });
      }
    }
  });

  app.get('/partner/v1/orders/:ref', async (c) => c.json(await orderView(await find(await partnerOf(c.req.header('authorization')), c.req.param('ref')))));

  /** The buyer has paid the partner: the tickets become valid. */
  app.post('/partner/v1/orders/:ref/confirm', async (c) => {
    const p = await partnerOf(c.req.header('authorization'));
    mustSell(p);
    let o = await find(p, c.req.param('ref'));
    if (o.status === 'pending') {
      if (!allowed(p, await store.getEvent(o.eventId))) throw new ApiError(409, 'This event is no longer on sale', { code: 'event_not_found' });
      const paid: Order = { ...o, status: 'paid', paidAt: now().toISOString(), expiresAt: undefined };
      if (await store.transitionOrder(paid, 'pending')) {
        o = paid;
        const n = o.tickets.length;
        await d.notifyOrganizer(o.organizerId!, 'New sale 🎉', `${o.buyerName} bought ${n} ticket${n > 1 ? 's' : ''} through ${p.name}.`, `/events/${o.eventId}/attendees`);
      } else o = await find(p, c.req.param('ref'));
    }
    if (o.status !== 'paid') throw new ApiError(409, 'This order is no longer held', { code: `order_${o.status}` });
    // Written after the status, and again on a repeat if the first try stopped half-way. A ticket that exists is never
    // written twice, because that would clear its check-in.
    const live = await Promise.all(o.tickets.map((t) => store.getTicket(t.code)));
    const missing = o.tickets.filter((_, i) => !live[i]);
    if (missing.length) await store.putTickets(missing);
    return c.json(await orderView(o));
  });

  /** Until one day before the event, or at any time when the event is cancelled. Never after a ticket was scanned. */
  app.post('/partner/v1/orders/:ref/cancel', async (c) => {
    const p = await partnerOf(c.req.header('authorization'));
    mustSell(p);
    let o = await find(p, c.req.param('ref'));
    if (o.status === 'pending') o = await expire(o);
    if (o.status === 'paid') {
      const e = await store.getEvent(o.eventId);
      if (e && e.status !== 'cancelled' && Date.parse(e.startsAt) - DAY <= now().getTime()) throw new ApiError(409, 'It is too late to cancel', { code: 'too_late' });
      const live = await Promise.all(o.tickets.map((t) => store.getTicket(t.code)));
      if (live.some((t) => t?.checkedInAt)) throw new ApiError(409, 'A ticket was already used', { code: 'already_used' });
      const refunded: Order = { ...o, status: 'refunded', refundedAt: now().toISOString(), refundedAmount: 0 };
      if (await store.transitionOrder(refunded, 'paid')) {
        await store.deleteTickets(o.tickets.map((t) => t.code));
        await store.releaseInventory(o.eventId, d.reservationsOf(o));
        o = refunded;
      } else o = await find(p, c.req.param('ref'));
    } else if (o.status === 'refunded') await store.deleteTickets(o.tickets.map((t) => t.code)); // finishes a try that stopped half-way
    return c.json(await orderView(o));
  });

  return { expire };
}
