import { normalizeTemplate } from '@starticks/shared';
import type { EventPayout, PaymentAuditEntry, PaymentLedgerEntry, ScanRecord, TeamMember } from '@starticks/shared';
import type { AppNotification, HelpArticle, Order, OrganizerRating, OrganizerVerification, Payout, SiteSettings, SupportMessage, SupportTicket, Ticket, TicketTemplate, VerificationStatus } from '@starticks/shared';
import {
  ConflictError,
  SoldOutError,
  type Reservation,
  type SocketConnection,
  type Store,
  type StoredEvent,
  type StoredUser,
  type UserPatch,
} from './types';

const clone = <T>(v: T): T => structuredClone(v);

/** In-process store for local development and tests. Same semantics as the DynamoDB store. */
import { MemoryAdsStore } from './ads-memory';

export class MemoryStore implements Store {
  readonly ads = new MemoryAdsStore();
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
  private verifications = new Map<string, OrganizerVerification>();
  /** userId → organizerIds */
  private follows = new Map<string, Set<string>>();
  private ratings = new Map<string, OrganizerRating>(); // `${orgId}#${userId}`
  private supportTickets = new Map<string, SupportTicket>();
  private supportMessages: SupportMessage[] = [];
  private help = new Map<string, HelpArticle>();
  private sockets = new Map<string, SocketConnection>();
  private team = new Map<string, TeamMember>(); // `${orgId}#${id}`
  private ledger = new Map<string, PaymentLedgerEntry>();
  private eventPayouts = new Map<string, EventPayout>();
  private audit: PaymentAuditEntry[] = [];
  private claims = new Map<string, number>(); // key → expiry (ms)
  /** Test hook: the clock used for claim expiry. */
  clock: () => number = () => Date.now();

  async putLedgerEntry(e: PaymentLedgerEntry) {
    if (this.ledger.has(e.id)) return false;
    this.ledger.set(e.id, clone(e));
    return true;
  }
  async listLedger(f: { organizerId?: string; eventId?: string; from?: string; to?: string } = {}) {
    return [...this.ledger.values()]
      .filter((e) => (!f.organizerId || e.organizerId === f.organizerId) && (!f.eventId || e.eventId === f.eventId) && (!f.from || e.createdAt >= f.from) && (!f.to || e.createdAt < f.to))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map(clone);
  }
  async getEventPayout(eventId: string) {
    const p = this.eventPayouts.get(eventId);
    return p ? clone(p) : null;
  }
  async putEventPayout(p: EventPayout) {
    const cur = this.eventPayouts.get(p.eventId);
    if ((cur?.version ?? 0) !== p.version - 1) throw new ConflictError('Payout changed, retry');
    this.eventPayouts.set(p.eventId, clone(p));
  }
  async listEventPayouts(organizerId?: string) {
    return [...this.eventPayouts.values()].filter((p) => !organizerId || p.organizerId === organizerId).map(clone);
  }
  async putPaymentAudit(a: PaymentAuditEntry) {
    this.audit.push(clone(a));
  }
  async listPaymentAudit(eventId?: string) {
    return this.audit.filter((a) => !eventId || a.eventId === eventId).sort((a, b) => b.at.localeCompare(a.at)).map(clone);
  }
  async claim(key: string, ttlSeconds: number) {
    const exp = this.claims.get(key);
    if (exp !== undefined && exp > this.clock()) return false;
    this.claims.set(key, this.clock() + ttlSeconds * 1000);
    return true;
  }
  async release(key: string) {
    this.claims.delete(key);
  }
  async reserveInventory(eventId: string, reservations: Reservation[]) {
    const cur = this.events.get(eventId);
    if (!cur) throw new SoldOutError('Event not found');
    for (const r of reservations) {
      const t = cur.tiers.find((x) => x.id === r.tierId);
      if (!t || t.sold + r.quantity > t.capacity) throw new SoldOutError('Not enough tickets left');
    }
    for (const r of reservations) cur.tiers.find((x) => x.id === r.tierId)!.sold += r.quantity;
    cur.version += 1;
  }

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

  async createOrder(order: Order, event: StoredEvent, reservations: Reservation[], opts: { writeTickets?: boolean; onlyNew?: boolean } = {}) {
    const cur = this.events.get(event.id);
    if (!cur) throw new SoldOutError('Event not found');
    if (opts.onlyNew && this.orders.has(order.id)) throw new SoldOutError('This order exists');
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
  async transitionOrder(order: Order, from: Order['status']) {
    if (this.orders.get(order.id)?.status !== from) return false;
    this.orders.set(order.id, clone(order));
    return true;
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
  async checkIn(code: string, at: string, by?: string) {
    const t = this.tickets.get(code);
    if (!t) throw new SoldOutError('Ticket not found');
    if (t.checkedInAt) throw new ConflictError(`Already checked in`);
    t.checkedInAt = at;
    if (by) t.checkedInBy = by;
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
    if (patch.stripeConnect !== undefined) u.stripeConnect = clone(patch.stripeConnect);
    if (patch.tokenVersion !== undefined) u.tokenVersion = patch.tokenVersion;
    if (patch.passwordHash !== undefined) u.passwordHash = patch.passwordHash;
    if (patch.suspended !== undefined) u.suspended = patch.suspended;
    if (patch.organizerName === null) delete u.organizerName;
    else if (patch.organizerName !== undefined) u.organizerName = patch.organizerName;
    if (patch.name !== undefined) u.name = patch.name;
    if (patch.profile) {
      for (const k of ['avatarUrl', 'phone', 'bio', 'city', 'country', 'birthday', 'interests'] as const) delete u[k];
      Object.assign(u, clone(patch.profile));
    }
    if (patch.organizerProfile !== undefined) u.organizerProfile = clone(patch.organizerProfile);
    if (patch.organizerVerification !== undefined) u.organizerVerification = patch.organizerVerification;
    if (patch.adminPermissions !== undefined) u.adminPermissions = [...patch.adminPermissions];
    if (patch.theme !== undefined) u.theme = patch.theme;
    if (patch.language !== undefined) u.language = patch.language;
    if (patch.blockedOrganizerIds !== undefined) u.blockedOrganizerIds = [...patch.blockedOrganizerIds];
  }
  async deleteUser(id: string) {
    const u = this.users.get(id);
    if (!u) return;
    this.users.delete(id);
    this.emails.delete(u.email);
    this.likes.delete(id);
    this.follows.delete(id);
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
      .map((t) => normalizeTemplate(clone(t)));
  }
  async getTemplate(id: string) {
    const t = this.templates.get(id);
    return t ? normalizeTemplate(clone(t)) : null;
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

  async getVerification(organizerId: string) {
    const v = this.verifications.get(organizerId);
    return v ? clone(v) : null;
  }
  async putVerification(v: OrganizerVerification) {
    this.verifications.set(v.organizerId, clone(v));
  }
  async listVerifications(status?: VerificationStatus) {
    return [...this.verifications.values()].filter((v) => !status || v.status === status).map(clone);
  }

  async setFollow(userId: string, organizerId: string, following: boolean) {
    const s = this.follows.get(userId) ?? new Set<string>();
    if (following) s.add(organizerId);
    else s.delete(organizerId);
    this.follows.set(userId, s);
  }
  async listFollowing(userId: string) {
    return [...(this.follows.get(userId) ?? [])];
  }
  async listFollowers(organizerId: string) {
    return [...this.follows].filter(([, s]) => s.has(organizerId)).map(([u]) => u);
  }
  async countFollowers(organizerId: string) {
    return (await this.listFollowers(organizerId)).length;
  }

  async putRating(r: OrganizerRating) {
    this.ratings.set(`${r.organizerId}#${r.userId}`, clone(r));
  }
  async getRating(organizerId: string, userId: string) {
    const r = this.ratings.get(`${organizerId}#${userId}`);
    return r ? clone(r) : null;
  }
  async deleteRating(organizerId: string, userId: string) {
    this.ratings.delete(`${organizerId}#${userId}`);
  }
  async listRatings(organizerId: string) {
    return [...this.ratings.values()].filter((r) => r.organizerId === organizerId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(clone);
  }
  async listAllRatings() {
    return [...this.ratings.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(clone);
  }

  async putSupportTicket(t: SupportTicket) {
    this.supportTickets.set(t.id, clone(t));
  }
  async getSupportTicket(id: string) {
    const t = this.supportTickets.get(id);
    return t ? clone(t) : null;
  }
  async listUserSupportTickets(userId: string) {
    return [...this.supportTickets.values()].filter((t) => t.userId === userId).sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt)).map(clone);
  }
  async listSupportTickets(status?: SupportTicket['status']) {
    return [...this.supportTickets.values()].filter((t) => !status || t.status === status).sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt)).map(clone);
  }
  async putSupportMessage(m: SupportMessage) {
    this.supportMessages.push(clone(m));
  }
  async listSupportMessages(ticketId: string) {
    return this.supportMessages.filter((m) => m.ticketId === ticketId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(clone);
  }

  async listHelpArticles() {
    return [...this.help.values()].map(clone);
  }
  async getHelpArticle(id: string) {
    const a = this.help.get(id);
    return a ? clone(a) : null;
  }
  async putHelpArticle(a: HelpArticle) {
    this.help.set(a.id, clone(a));
  }
  async deleteHelpArticle(id: string) {
    this.help.delete(id);
  }

  async putConnection(c: SocketConnection) {
    this.sockets.set(c.connectionId, clone(c));
  }
  async getConnection(id: string) {
    const c = this.sockets.get(id);
    return c ? clone(c) : null;
  }
  async deleteConnection(id: string) {
    this.sockets.delete(id);
  }
  async listUserConnections(userId: string) {
    return [...this.sockets.values()].filter((c) => c.userId === userId).map(clone);
  }
  async listAgentConnections() {
    return [...this.sockets.values()].filter((c) => c.agent).map(clone);
  }

  async putTeamMember(m: TeamMember) {
    this.team.set(`${m.orgId}#${m.id}`, clone(m));
  }
  async getTeamMember(orgId: string, id: string) {
    const m = this.team.get(`${orgId}#${id}`);
    return m ? clone(m) : null;
  }
  async listTeamMembers(orgId: string) {
    return [...this.team.values()].filter((m) => m.orgId === orgId).sort((a, b) => a.invitedAt.localeCompare(b.invitedAt)).map(clone);
  }
  async deleteTeamMember(orgId: string, id: string) {
    this.team.delete(`${orgId}#${id}`);
  }
  async listUserMemberships(userId: string) {
    return [...this.team.values()].filter((m) => m.userId === userId && m.status === 'active').map(clone);
  }

  private scans: ScanRecord[] = [];
  async putScan(r: ScanRecord) {
    this.scans.push(clone(r));
  }
  async listScans(eventId: string, limit: number) {
    return this.scans.filter((r) => r.eventId === eventId).reverse().sort((a, b) => b.scannedAt.localeCompare(a.scannedAt)).slice(0, limit).map(clone);
  }

  async deleteSupportTicket(id: string) {
    this.supportTickets.delete(id);
    this.supportMessages = this.supportMessages.filter((m) => m.ticketId !== id);
  }
  async changeEmail(id: string, email: string) {
    const u = this.users.get(id);
    if (!u) return;
    const owner = this.emails.get(email);
    if (owner && owner !== id) throw new ConflictError('Email already registered');
    this.emails.delete(u.email);
    this.emails.set(email, id);
    u.email = email;
  }
  async deleteNotifications(userId: string, list: AppNotification[]) {
    const ids = new Set(list.map((n) => n.id));
    this.notifications = this.notifications.filter((n) => !(n.userId === userId && ids.has(n.id)));
  }
  async deleteScans(list: ScanRecord[]) {
    const ids = new Set(list.map((r) => r.id));
    this.scans = this.scans.filter((r) => !ids.has(r.id));
  }

  async wipeAll(o: { keepUserId: string; keepSettings: boolean; deadline: number }) {
    const keep = this.users.get(o.keepUserId);
    const site = this.site;
    const meta = new Map(this.meta);
    let deleted = 0;
    const self = this as unknown as Record<string, unknown>;
    for (const k of Object.keys(self)) {
      const v = self[k];
      if (v instanceof Map || v instanceof Set) {
        deleted += v.size;
        v.clear();
      } else if (Array.isArray(v)) {
        deleted += v.length;
        v.length = 0;
      }
    }
    this.site = o.keepSettings ? site : null;
    if (o.keepSettings) for (const [k, v] of meta) this.meta.set(k, v);
    (this as unknown as { ads: MemoryAdsStore }).ads = new MemoryAdsStore();
    if (keep) {
      this.users.set(keep.id, keep);
      this.emails.set(keep.email, keep.id);
      deleted -= 2;
    }
    return { done: true, deleted: Math.max(0, deleted) };
  }

  async purgeAllOrders(o: { dryRun: boolean }) {
    const count = this.orders.size + this.tickets.size + this.scans.length;
    if (!o.dryRun) {
      this.orders.clear();
      this.tickets.clear();
      this.scans.length = 0;
    }
    return { done: true, count };
  }
  async purgeAllTransactions(o: { dryRun: boolean }) {
    const count = this.ledger.size + this.payouts.length + this.eventPayouts.size + this.audit.length + this.ads.ledger.length;
    if (!o.dryRun) {
      this.ledger.clear();
      this.payouts.length = 0;
      this.eventPayouts.clear();
      this.audit.length = 0;
      this.ads.ledger.length = 0;
      this.ads.ledgerKeys.clear();
    }
    return { done: true, count };
  }
}
