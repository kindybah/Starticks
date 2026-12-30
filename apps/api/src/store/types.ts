import type {
  AppNotification,
  EventRecord,
  HelpArticle,
  Order,
  OrganizerProfile,
  OrganizerRating,
  OrganizerVerification,
  Payout,
  SiteSettings,
  SupportMessage,
  SupportTicket,
  Ticket,
  TeamMember,
  TicketTemplate,
  UserProfile,
  UserRole,
  VerificationStatus,
} from '@starticks/shared';
import type { ScanRecord } from '@starticks/shared';
import type { EventPayout, PaymentAuditEntry, PaymentLedgerEntry } from '@starticks/shared';

export interface StoredUser extends UserProfile {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  organizerName?: string;
  role?: UserRole;
  emailVerified?: boolean;
  suspended?: boolean;
  isDemo?: boolean;
  /** Stripe Connect account that receives payouts. */
  stripeAccountId?: string;
  /** Last known Connect status (synced on account.updated and on read). */
  stripeConnect?: import('@starticks/shared').ConnectSnapshot;
  /** Bumped on password reset; tokens carrying an older version are rejected (signs out other devices). */
  tokenVersion?: number;
  organizerProfile?: OrganizerProfile;
  /** Denormalised from the verification record so every request knows it without another read. */
  organizerVerification?: VerificationStatus;
  /** Admin permissions (finance / moderation / ops). Absent = all three. */
  adminPermissions?: ('finance' | 'moderation' | 'ops')[];
  theme?: import('@starticks/shared').ThemeId;
  language?: import('@starticks/shared').LanguageId;
  /** Organizers whose events this person has chosen not to see. */
  blockedOrganizerIds?: string[];
  createdAt: string;
}

export interface UserPatch {
  role?: UserRole;
  emailVerified?: boolean;
  stripeAccountId?: string;
  stripeConnect?: import('@starticks/shared').ConnectSnapshot;
  tokenVersion?: number;
  passwordHash?: string;
  suspended?: boolean;
  /** null removes the organizer profile. */
  organizerName?: string | null;
  name?: string;
  /** Replaces all personal profile fields (undefined values are removed). */
  profile?: UserProfile;
  organizerProfile?: OrganizerProfile;
  organizerVerification?: VerificationStatus;
  adminPermissions?: ('finance' | 'moderation' | 'ops')[];
  theme?: import('@starticks/shared').ThemeId;
  language?: import('@starticks/shared').LanguageId;
  /** Organizers whose events this person has chosen not to see. */
  blockedOrganizerIds?: string[];
}

/** A live WebSocket connection (API Gateway connection id) and who it belongs to. */
export interface SocketConnection {
  connectionId: string;
  userId: string;
  /** Admins receive support-queue updates. */
  agent: boolean;
  connectedAt: string;
  /** Epoch seconds; DynamoDB TTL removes stale connections. */
  ttl: number;
}

/** An event as stored: `version` gives optimistic locking between organizer edits and ticket sales. */
export type StoredEvent = EventRecord & { version: number };

export class ConflictError extends Error {}
export class SoldOutError extends Error {}

export interface Reservation {
  tierId: string;
  quantity: number;
}

import type { AdsStore } from './ads-types';

export interface Store {
  /** Starticks Ads records (campaigns, ledger, jobs…). */
  readonly ads: AdsStore;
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

  /**
   * Atomically reserves inventory and records the order (SoldOutError on oversell). Ticket records are written too
   * unless `writeTickets` is false (paid checkouts write them only once Stripe confirms payment).
   */
  createOrder(order: Order, event: StoredEvent, reservations: Reservation[], opts?: { writeTickets?: boolean; /** Also fails (SoldOutError) when the order id exists. */ onlyNew?: boolean }): Promise<void>;
  getOrder(id: string): Promise<Order | null>;
  /** Overwrites the stored order (status changes after payment, expiry or refund). */
  updateOrder(order: Order): Promise<void>;
  /** Saves the order only if its stored status is still `from`. False when someone else changed it first. */
  transitionOrder(order: Order, from: Order['status']): Promise<boolean>;
  putTickets(tickets: Ticket[]): Promise<void>;
  deleteTickets(codes: string[]): Promise<void>;
  /** Gives held/sold seats back (expired checkout or refund). Never drops a tier below zero. */
  releaseInventory(eventId: string, reservations: Reservation[]): Promise<void>;
  listUserOrders(userId: string): Promise<Order[]>;
  listEventOrders(eventId: string): Promise<Order[]>;
  listEventTickets(eventId: string): Promise<Ticket[]>;
  getTicket(code: string): Promise<Ticket | null>;
  /** Sets checkedInAt only if not already set (ConflictError if already checked in). */
  checkIn(code: string, at: string, by?: string): Promise<Ticket>;

  setLike(userId: string, eventId: string, liked: boolean): Promise<void>;
  listLikes(userId: string): Promise<string[]>;

  // ----- Admin / CMS (full-table reads are fine at MVP scale; see README "next steps") -----
  updateUser(id: string, patch: UserPatch): Promise<void>;
  deleteUser(id: string): Promise<void>;
  /** Changes the sign-in email. Throws ConflictError if another account uses it. */
  changeEmail(id: string, email: string): Promise<void>;
  /** Deletes specific notifications of a user (data purge). */
  deleteNotifications(userId: string, notifications: AppNotification[]): Promise<void>;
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

  putPayout(p: Payout): Promise<void>;
  listPayouts(organizerId?: string): Promise<Payout[]>;

  putNotification(n: AppNotification): Promise<void>;
  /** Newest first. */
  listNotifications(userId: string, limit: number): Promise<AppNotification[]>;
  markNotificationsRead(userId: string, ids: string[] | 'all', at: string): Promise<void>;

  // ----- Organizer verification -----
  getVerification(organizerId: string): Promise<OrganizerVerification | null>;
  putVerification(v: OrganizerVerification): Promise<void>;
  listVerifications(status?: VerificationStatus): Promise<OrganizerVerification[]>;

  // ----- Follows -----
  setFollow(userId: string, organizerId: string, following: boolean, at: string): Promise<void>;
  listFollowing(userId: string): Promise<string[]>;
  listFollowers(organizerId: string): Promise<string[]>;
  countFollowers(organizerId: string): Promise<number>;

  // ----- Ratings (one per user per organizer) -----
  putRating(r: OrganizerRating): Promise<void>;
  getRating(organizerId: string, userId: string): Promise<OrganizerRating | null>;
  deleteRating(organizerId: string, userId: string): Promise<void>;
  listRatings(organizerId: string): Promise<OrganizerRating[]>;
  listAllRatings(): Promise<OrganizerRating[]>;

  // ----- Support -----
  putSupportTicket(t: SupportTicket): Promise<void>;
  getSupportTicket(id: string): Promise<SupportTicket | null>;
  listUserSupportTickets(userId: string): Promise<SupportTicket[]>;
  listSupportTickets(status?: SupportTicket['status']): Promise<SupportTicket[]>;
  putSupportMessage(m: SupportMessage): Promise<void>;
  /** Removes a ticket and all its messages (data purge). */
  deleteSupportTicket(id: string): Promise<void>;
  /** Oldest first. */
  listSupportMessages(ticketId: string): Promise<SupportMessage[]>;

  // ----- Help centre -----
  listHelpArticles(): Promise<HelpArticle[]>;
  getHelpArticle(id: string): Promise<HelpArticle | null>;
  putHelpArticle(a: HelpArticle): Promise<void>;
  deleteHelpArticle(id: string): Promise<void>;

  // ----- Realtime connections -----
  putConnection(c: SocketConnection): Promise<void>;
  getConnection(connectionId: string): Promise<SocketConnection | null>;
  deleteConnection(connectionId: string): Promise<void>;
  listUserConnections(userId: string): Promise<SocketConnection[]>;
  listAgentConnections(): Promise<SocketConnection[]>;

  // ----- Team members (organizer accounts acting as organizations) -----
  putTeamMember(m: TeamMember): Promise<void>;
  getTeamMember(orgId: string, id: string): Promise<TeamMember | null>;
  listTeamMembers(orgId: string): Promise<TeamMember[]>;
  deleteTeamMember(orgId: string, id: string): Promise<void>;
  /** Active memberships of a user (orgs they can act for). */
  listUserMemberships(userId: string): Promise<TeamMember[]>;

  // ----- Door scan history -----
  putScan(r: ScanRecord): Promise<void>;
  /** Newest first. */
  listScans(eventId: string, limit: number): Promise<ScanRecord[]>;
  deleteScans(scans: ScanRecord[]): Promise<void>;
  /**
   * Full reset: deletes every record except the kept admin's sign-in (profile + email), and the settings when asked.
   * Works in slices until `deadline` (ms epoch); call again while `done` is false.
   */
  wipeAll(o: { keepUserId: string; keepSettings: boolean; deadline: number }): Promise<{ done: boolean; deleted: number }>;
  /** Purge: every order, ticket and door scan record (counts are returned; with dryRun nothing is deleted). */
  purgeAllOrders(o: { dryRun: boolean; deadline: number }): Promise<{ done: boolean; count: number }>;
  /** Purge: payment ledger, payouts, event payouts, payout audit and Starticks Ads ledger entries. */
  purgeAllTransactions(o: { dryRun: boolean; deadline: number }): Promise<{ done: boolean; count: number }>;

  // ----- Marketplace payments (ledger, per-event payouts, locks) -----
  /** Inserts the entry unless one with the same id exists. Returns false for a duplicate (idempotent). */
  putLedgerEntry(e: PaymentLedgerEntry): Promise<boolean>;
  /** Oldest first. Filters combine (and). */
  listLedger(f?: { organizerId?: string; eventId?: string; from?: string; to?: string }): Promise<PaymentLedgerEntry[]>;
  getEventPayout(eventId: string): Promise<EventPayout | null>;
  /** Writes `p` only if the stored version is `p.version - 1` (or absent when p.version is 1); ConflictError otherwise. */
  putEventPayout(p: EventPayout): Promise<void>;
  listEventPayouts(organizerId?: string): Promise<EventPayout[]>;
  putPaymentAudit(a: PaymentAuditEntry): Promise<void>;
  /** Newest first. */
  listPaymentAudit(eventId?: string): Promise<PaymentAuditEntry[]>;
  /**
   * Records `key` for `ttlSeconds` unless already recorded (and unexpired). Returns false if it was already there.
   * Used for webhook event dedupe and short-lived locks.
   */
  claim(key: string, ttlSeconds: number): Promise<boolean>;
  release(key: string): Promise<void>;
  /** Atomically re-reserves seats (late payment after a hold expired). SoldOutError when they're gone. */
  reserveInventory(eventId: string, reservations: Reservation[]): Promise<void>;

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
  /** Private verification documents: presigned POST into verification/<organizerId>/… (PDF/JPG/PNG, 10 MB). */
  createDocUpload(organizerId: string, contentType: string): Promise<UploadTarget & { key: string }>;
  /** True when the uploaded document exists (checked at submission). */
  docExists(key: string): Promise<boolean>;
  /** Short-lived (5 min) download link for an admin reviewer. */
  docUrl(key: string, filename: string): Promise<string>;
}

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
