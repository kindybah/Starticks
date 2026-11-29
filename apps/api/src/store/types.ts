import type { AppNotification, EventRecord, Order, SiteSettings, Ticket, TicketTemplate, UserRole } from '@starticks/shared';

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  organizerName?: string;
  role?: UserRole;
  emailVerified?: boolean;
  suspended?: boolean;
  isDemo?: boolean;
  createdAt: string;
}

export interface UserPatch {
  role?: UserRole;
  emailVerified?: boolean;
  suspended?: boolean;
  /** null removes the organizer profile. */
  organizerName?: string | null;
}

/** An event as stored: `version` gives optimistic locking between organizer edits and ticket sales. */
export type StoredEvent = EventRecord & { version: number };

export class ConflictError extends Error {}
export class SoldOutError extends Error {}

export interface Reservation {
  tierId: string;
  quantity: number;
}

export interface Store {
  createUser(u: StoredUser): Promise<void>; // ConflictError if email taken
  getUser(id: string): Promise<StoredUser | null>;
  getUserByEmail(email: string): Promise<StoredUser | null>;
  setOrganizerName(id: string, organizerName: string): Promise<void>;

  createEvent(e: StoredEvent): Promise<void>;
  /** Writes `e` only if the stored version still equals `e.version - 1` (ConflictError otherwise). */
  replaceEvent(e: StoredEvent): Promise<void>;
  getEvent(id: string): Promise<StoredEvent | null>;
  deleteEvent(id: string): Promise<void>;
  listPublishedEvents(): Promise<StoredEvent[]>;
  listOrganizerEvents(organizerId: string): Promise<StoredEvent[]>;

  /** Atomically reserves inventory and records the order and its tickets (SoldOutError on oversell). */
  createOrder(order: Order, event: StoredEvent, reservations: Reservation[]): Promise<void>;
  listUserOrders(userId: string): Promise<Order[]>;
  listEventOrders(eventId: string): Promise<Order[]>;
  listEventTickets(eventId: string): Promise<Ticket[]>;
  getTicket(code: string): Promise<Ticket | null>;
  /** Sets checkedInAt only if not already set (ConflictError if already checked in). */
  checkIn(code: string, at: string): Promise<Ticket>;

  setLike(userId: string, eventId: string, liked: boolean): Promise<void>;
  listLikes(userId: string): Promise<string[]>;

  // ----- Admin / CMS (full-table reads are fine at MVP scale; see README "next steps") -----
  updateUser(id: string, patch: UserPatch): Promise<void>;
  deleteUser(id: string): Promise<void>;
  listUsers(): Promise<StoredUser[]>;
  listAllEvents(): Promise<StoredEvent[]>;
  listAllOrders(): Promise<Order[]>;
  deleteOrder(order: Order): Promise<void>; // removes the order and its tickets

  getSiteSettings(): Promise<SiteSettings | null>;
  putSiteSettings(s: SiteSettings): Promise<void>;

  listTemplates(organizerId: string): Promise<TicketTemplate[]>;
  getTemplate(id: string): Promise<TicketTemplate | null>;
  putTemplate(t: TicketTemplate): Promise<void>;
  deleteTemplate(id: string): Promise<void>;

  putNotification(n: AppNotification): Promise<void>;
  /** Newest first. */
  listNotifications(userId: string, limit: number): Promise<AppNotification[]>;
  markNotificationsRead(userId: string, ids: string[] | 'all', at: string): Promise<void>;

  /** Small key/value records (e.g. the demo-seed marker). */
  getMeta<T>(key: string): Promise<T | null>;
  putMeta<T>(key: string, value: T): Promise<void>;
  deleteMeta(key: string): Promise<void>;
}

export interface UploadTarget {
  url: string;
  fields: Record<string, string>;
  publicUrl: string;
}

export interface Media {
  createUpload(contentType: string): Promise<UploadTarget>;
}

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
