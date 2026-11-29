import type { Order, Ticket } from '@starticks/shared';
import {
  ConflictError,
  SoldOutError,
  type Reservation,
  type Store,
  type StoredEvent,
  type StoredUser,
} from './types';

const clone = <T>(v: T): T => structuredClone(v);

/** In-process store for local development and tests. Same semantics as the DynamoDB store. */
export class MemoryStore implements Store {
  private users = new Map<string, StoredUser>();
  private emails = new Map<string, string>();
  private events = new Map<string, StoredEvent>();
  private orders = new Map<string, Order>();
  private tickets = new Map<string, Ticket>();
  private likes = new Map<string, Set<string>>();

  async createUser(u: StoredUser) {
    if (this.emails.has(u.email)) throw new ConflictError('Email already registered');
    this.users.set(u.id, clone(u));
    this.emails.set(u.email, u.id);
  }
  async getUser(id: string) {
    const u = this.users.get(id);
    return u ? clone(u) : null;
  }
  async getUserByEmail(email: string) {
    const id = this.emails.get(email);
    return id ? this.getUser(id) : null;
  }
  async setOrganizerName(id: string, organizerName: string) {
    const u = this.users.get(id);
    if (u) u.organizerName = organizerName;
  }

  async createEvent(e: StoredEvent) {
    if (this.events.has(e.id)) throw new ConflictError('Event exists');
    this.events.set(e.id, clone(e));
  }
  async replaceEvent(e: StoredEvent) {
    const cur = this.events.get(e.id);
    if (!cur || cur.version !== e.version - 1) throw new ConflictError('Event changed, retry');
    this.events.set(e.id, clone(e));
  }
  async getEvent(id: string) {
    const e = this.events.get(id);
    return e ? clone(e) : null;
  }
  async deleteEvent(id: string) {
    this.events.delete(id);
  }
  async listPublishedEvents() {
    return [...this.events.values()]
      .filter((e) => e.status === 'published')
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .map(clone);
  }
  async listOrganizerEvents(organizerId: string) {
    return [...this.events.values()]
      .filter((e) => e.organizerId === organizerId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(clone);
  }

  async createOrder(order: Order, event: StoredEvent, reservations: Reservation[]) {
    const cur = this.events.get(event.id);
    if (!cur) throw new SoldOutError('Event not found');
    for (const r of reservations) {
      const t = cur.tiers.find((x) => x.id === r.tierId);
      if (!t || t.sold + r.quantity > t.capacity) throw new SoldOutError(`Not enough tickets left`);
    }
    for (const r of reservations) cur.tiers.find((x) => x.id === r.tierId)!.sold += r.quantity;
    cur.version += 1;
    this.orders.set(order.id, clone(order));
    for (const t of order.tickets) this.tickets.set(t.code, clone(t));
  }
  async listUserOrders(userId: string) {
    return [...this.orders.values()]
      .filter((o) => o.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(clone);
  }
  async listEventOrders(eventId: string) {
    return [...this.orders.values()].filter((o) => o.eventId === eventId).map(clone);
  }
  async listEventTickets(eventId: string) {
    return [...this.tickets.values()].filter((t) => t.eventId === eventId).map(clone);
  }
  async getTicket(code: string) {
    const t = this.tickets.get(code);
    return t ? clone(t) : null;
  }
  async checkIn(code: string, at: string) {
    const t = this.tickets.get(code);
    if (!t) throw new SoldOutError('Ticket not found');
    if (t.checkedInAt) throw new ConflictError(`Already checked in`);
    t.checkedInAt = at;
    return clone(t);
  }

  async setLike(userId: string, eventId: string, liked: boolean) {
    const s = this.likes.get(userId) ?? new Set<string>();
    if (liked) s.add(eventId);
    else s.delete(eventId);
    this.likes.set(userId, s);
  }
  async listLikes(userId: string) {
    return [...(this.likes.get(userId) ?? [])];
  }
}
