import type { AppNotification, Order, Payout, SiteSettings, Ticket, TicketTemplate } from '@starticks/shared';
import {
  ConflictError,
  SoldOutError,
  type Reservation,
  type Store,
  type StoredEvent,
  type StoredUser,
  type UserPatch,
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
  private templates = new Map<string, TicketTemplate>();
  private site: SiteSettings | null = null;
  private meta = new Map<string, unknown>();
  private notifications: AppNotification[] = [];
  private payouts: Payout[] = [];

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

  async createOrder(order: Order, event: StoredEvent, reservations: Reservation[], opts: { writeTickets?: boolean } = {}) {
    const cur = this.events.get(event.id);
    if (!cur) throw new SoldOutError('Event not found');
    for (const r of reservations) {
      const t = cur.tiers.find((x) => x.id === r.tierId);
      if (!t || t.sold + r.quantity > t.capacity) throw new SoldOutError(`Not enough tickets left`);
    }
    for (const r of reservations) cur.tiers.find((x) => x.id === r.tierId)!.sold += r.quantity;
    cur.version += 1;
    this.orders.set(order.id, clone(order));
    if (opts.writeTickets !== false) for (const t of order.tickets) this.tickets.set(t.code, clone(t));
  }
  async getOrder(id: string) {
    const o = this.orders.get(id);
    return o ? clone(o) : null;
  }
  async updateOrder(order: Order) {
    this.orders.set(order.id, clone(order));
  }
  async putTickets(tickets: Ticket[]) {
    for (const t of tickets) this.tickets.set(t.code, clone(t));
  }
  async deleteTickets(codes: string[]) {
    for (const c of codes) this.tickets.delete(c);
  }
  async releaseInventory(eventId: string, reservations: Reservation[]) {
    const e = this.events.get(eventId);
    if (!e) return;
    for (const r of reservations) {
      const t = e.tiers.find((x) => x.id === r.tierId);
      if (t) t.sold = Math.max(0, t.sold - r.quantity);
    }
    e.version += 1;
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

  async updateUser(id: string, patch: UserPatch) {
    const u = this.users.get(id);
    if (!u) return;
    if (patch.role !== undefined) u.role = patch.role;
    if (patch.emailVerified !== undefined) u.emailVerified = patch.emailVerified;
    if (patch.stripeAccountId !== undefined) u.stripeAccountId = patch.stripeAccountId;
    if (patch.tokenVersion !== undefined) u.tokenVersion = patch.tokenVersion;
    if (patch.passwordHash !== undefined) u.passwordHash = patch.passwordHash;
    if (patch.suspended !== undefined) u.suspended = patch.suspended;
    if (patch.organizerName === null) delete u.organizerName;
    else if (patch.organizerName !== undefined) u.organizerName = patch.organizerName;
  }
  async deleteUser(id: string) {
    const u = this.users.get(id);
    if (!u) return;
    this.users.delete(id);
    this.emails.delete(u.email);
    this.likes.delete(id);
    this.notifications = this.notifications.filter((n) => n.userId !== id);
  }
  async listUsers() {
    return [...this.users.values()].map(clone);
  }
  async listAllEvents() {
    return [...this.events.values()].map(clone);
  }
  async listAllOrders() {
    return [...this.orders.values()].map(clone);
  }
  async deleteOrder(order: Order) {
    this.orders.delete(order.id);
    for (const t of order.tickets) this.tickets.delete(t.code);
  }

  async getSiteSettings() {
    return this.site ? clone(this.site) : null;
  }
  async putSiteSettings(s: SiteSettings) {
    this.site = clone(s);
  }

  async listTemplates(organizerId: string) {
    return [...this.templates.values()]
      .filter((t) => t.organizerId === organizerId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(clone);
  }
  async getTemplate(id: string) {
    const t = this.templates.get(id);
    return t ? clone(t) : null;
  }
  async putTemplate(t: TicketTemplate) {
    this.templates.set(t.id, clone(t));
  }
  async deleteTemplate(id: string) {
    this.templates.delete(id);
  }

  async getMeta<T>(key: string) {
    return this.meta.has(key) ? clone(this.meta.get(key) as T) : null;
  }
  async putMeta<T>(key: string, value: T) {
    this.meta.set(key, clone(value));
  }
  async deleteMeta(key: string) {
    this.meta.delete(key);
  }

  async putNotification(n: AppNotification) {
    this.notifications.push(clone(n));
  }
  async listNotifications(userId: string, limit: number) {
    return this.notifications
      .filter((n) => n.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
      .slice(0, limit)
      .map(clone);
  }
  async markNotificationsRead(userId: string, ids: string[] | 'all', at: string) {
    for (const n of this.notifications)
      if (n.userId === userId && !n.readAt && (ids === 'all' || ids.includes(n.id))) n.readAt = at;
  }

  async putPayout(p: Payout) {
    this.payouts = this.payouts.filter((x) => x.id !== p.id).concat(clone(p));
  }
  async listPayouts(organizerId?: string) {
    return this.payouts
      .filter((p) => !organizerId || p.organizerId === organizerId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(clone);
  }
}
