import { z } from 'zod';
import type { EventStatus, Order, User } from './schemas';

/* ------------------------------------------------------------------ CMS: site content */

export const SiteSettingsInput = z.object({
  hero: z.object({
    title: z.string().trim().min(3).max(80),
    /** Part of the title shown in the accent colour; must appear in `title` to be highlighted. */
    accent: z.string().trim().max(40).default(''),
    subtitle: z.string().trim().max(200).default(''),
  }),
  announcement: z
    .object({
      enabled: z.boolean(),
      text: z.string().trim().max(140),
      linkLabel: z.string().trim().max(30).default(''),
      linkUrl: z.string().url().or(z.literal('')).default(''),
      tone: z.enum(['info', 'promo', 'warning']).default('info'),
    })
    .default({ enabled: false, text: '', linkLabel: '', linkUrl: '', tone: 'info' }),
  /** Up to 8 event ids pinned in the "Featured" row, in order. */
  featuredEventIds: z.array(z.string().max(40)).max(8).default([]),
  /** Categories hidden from the home page category row. */
  hiddenCategories: z.array(z.string().max(40)).max(20).default([]),
  /**
   * Rotating hero background. Each slide is an image (optionally linked to an event). When empty, the site
   * rotates through the featured events' cover images.
   */
  heroSlides: z
    .array(
      z.object({
        imageUrl: z.string().url().max(500),
        eventId: z.string().max(40).optional(),
        caption: z.string().trim().max(80).default(''),
      }),
    )
    .max(8)
    .default([]),
  /** Seconds each hero slide stays on screen. */
  heroInterval: z.number().int().min(3).max(20).default(6),
});
export type SiteSettingsInput = z.infer<typeof SiteSettingsInput>;
export type SiteSettings = SiteSettingsInput & { updatedAt: string; updatedBy?: string };

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  hero: {
    title: 'Find the nights you’ll talk about for years.',
    accent: 'talk about',
    subtitle: 'Concerts, comedy, food, workshops and more. Discover what’s on near you and get your tickets in seconds.',
  },
  announcement: { enabled: false, text: '', linkLabel: '', linkUrl: '', tone: 'info' },
  featuredEventIds: [],
  hiddenCategories: [],
  heroSlides: [],
  heroInterval: 6,
  updatedAt: '1970-01-01T00:00:00.000Z',
};

/* ------------------------------------------------------------------ Admin API shapes */

export interface AdminStats {
  users: number;
  organizers: number;
  admins: number;
  suspended: number;
  events: { total: number; published: number; draft: number; cancelled: number; upcoming: number };
  orders: number;
  ticketsSold: number;
  /** Ticket revenue across all organizers (minor units, before fees). */
  grossSales: number;
  /** Starticks service-fee revenue (minor units). */
  feeRevenue: number;
  currency: string;
  /** Paid sales in other currencies (not included in grossSales/feeRevenue). */
  otherCurrencyGross?: Record<string, number>;
  demo: { users: number; events: number };
  series: { date: string; sales: number; orders: number; signups: number }[];
  topOrganizers: { id: string; name: string; events: number; gross: number }[];
}

export interface AdminUser extends User {
  eventsCount: number;
}

export const AdminUserPatch = z
  .object({
    role: z.enum(['user', 'admin']).optional(),
    suspended: z.boolean().optional(),
    organizerName: z.string().trim().min(2).max(80).nullable().optional(),
    name: z.string().trim().min(2, 'Enter a name').max(80).optional(),
    email: z.string().trim().toLowerCase().email('Enter a valid email').optional(),
    emailVerified: z.boolean().optional(),
  })
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type AdminUserPatch = z.infer<typeof AdminUserPatch>;

export const AdminEventPatch = z
  .object({
    featured: z.boolean().optional(),
    status: z.enum(['published', 'draft', 'cancelled']).optional(),
  })
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type AdminEventPatch = z.infer<typeof AdminEventPatch>;

export interface AdminOrder extends Order {
  eventTitle: string;
  organizerName: string;
}

export interface AdminEventRow {
  id: string;
  slug: string;
  title: string;
  organizerId: string;
  organizerName: string;
  status: EventStatus;
  featured: boolean;
  isDemo: boolean;
  startsAt: string;
  city?: string;
  coverUrl: string;
  sold: number;
  capacity: number;
  gross: number;
  currency: string;
}

export interface DemoSeedResult {
  seeded: boolean;
  users: number;
  events: number;
  orders: number;
  /** Emails of the demo accounts (passwords live in AWS Secrets Manager, never in the API). */
  accounts: { role: string; email: string }[];
}

/* ============================================================ Feature switches (admin → Settings → Features) */

export const FEATURES = [
  { id: 'signups', label: 'New sign-ups', description: 'People can create new accounts.', default: true },
  { id: 'organizerSignups', label: 'New organizers', description: 'People can become organizers and create events.', default: true },
  { id: 'guestCheckout', label: 'Guest checkout', description: 'Buy tickets without an account.', default: true },
  { id: 'paidTickets', label: 'Paid tickets', description: 'Card payments at checkout. When off, only free events can be booked.', default: true },
  { id: 'sellingFast', label: '“Selling fast” popup and section', description: 'Best sellers popup and home section on the website and app.', default: true },
  { id: 'ads', label: 'Starticks Ads', description: 'Organizers can create and pay for ad campaigns, and ads show on the website and app. Off: no ads anywhere and no new campaigns (running ones can still be paused or ended).', default: true },
  { id: 'sponsoredListings', label: 'Sponsored listings', description: 'Starticks Ads placements in search and discovery.', default: true },
  { id: 'reviews', label: 'Ratings and reviews', description: 'People can rate organizers and post reviews.', default: true },
  { id: 'supportChat', label: 'Support requests', description: 'New in-app support requests (existing ones stay open).', default: true },
  { id: 'printedTickets', label: 'Printed tickets', description: 'Organizers can print physical tickets.', default: true },
  { id: 'onboarding', label: 'Welcome screens', description: 'First-visit splash, language choice and onboarding.', default: true },
  { id: 'maintenance', label: 'Maintenance mode', description: 'Shows a maintenance notice and pauses purchases, sign-ups and event edits for everyone except admins.', default: false },
] as const;
export type FeatureId = (typeof FEATURES)[number]['id'];
export type FeatureFlags = Record<FeatureId, boolean>;
export const DEFAULT_FEATURES = Object.fromEntries(FEATURES.map((f) => [f.id, f.default])) as FeatureFlags;
export const FeatureFlagsPatch = z
  .object(Object.fromEntries(FEATURES.map((f) => [f.id, z.boolean().optional()])) as Record<FeatureId, z.ZodOptional<z.ZodBoolean>>)
  .refine((p) => Object.values(p).some((v) => v !== undefined), 'Nothing to update');

/* ============================================================ Admin account management */

export const AdminSetPasswordInput = z.union([
  z.object({ password: z.string().min(8, 'Use at least 8 characters').max(200), signOutEverywhere: z.boolean().default(true) }),
  z.object({ sendResetEmail: z.literal(true) }),
]);

/* ============================================================ Data purge */

export const PURGE_TARGETS = [
  { id: 'demo', label: 'Demo data', description: 'Demo accounts, events, orders and templates created by “Seed demo data”.', usesDays: false },
  { id: 'abandonedCheckouts', label: 'Abandoned checkouts', description: 'Unpaid checkouts that expired (no tickets were issued).', usesDays: true },
  { id: 'readNotifications', label: 'Old read notifications', description: 'Notifications people have already read.', usesDays: true },
  { id: 'resolvedSupport', label: 'Resolved support requests', description: 'Resolved requests and their messages.', usesDays: true },
  { id: 'scanHistory', label: 'Door scan history', description: 'Scan logs of events that ended (tickets stay checked in).', usesDays: true },
  { id: 'allOrders', label: 'All orders and tickets', description: 'Every order and ticket, paid or not (including real payments), plus door scan history. Ticket counts on events go back to zero. Stripe isn’t touched.', usesDays: false },
  { id: 'allTransactions', label: 'All transactions', description: 'Every money record in the admin dashboard: payment ledger, organizer payouts and event payouts, payout audit log and Starticks Ads billing entries. Stripe isn’t touched.', usesDays: false },
  { id: 'unverifiedAccounts', label: 'Unverified accounts', description: 'Accounts that never confirmed their email and have no orders, events or team roles.', usesDays: true },
] as const;
export type PurgeTarget = (typeof PURGE_TARGETS)[number]['id'];
export const PurgeInput = z.object({
  targets: z.array(z.enum(PURGE_TARGETS.map((t) => t.id) as [PurgeTarget, ...PurgeTarget[]])).min(1, 'Choose what to purge'),
  /** Only items older than this many days (ignored for demo data). */
  olderThanDays: z.number().int().min(1).max(3650).default(90),
  /** false = preview counts only. */
  confirm: z.boolean().default(false),
});
export type PurgeInput = z.infer<typeof PurgeInput>;
export interface PurgeResult {
  dryRun: boolean;
  olderThanDays: number;
  counts: Partial<Record<PurgeTarget, number>>;
  /** Not finished yet (big table): run the same purge again to continue. */
  more?: boolean;
}

/* ============================================================ Full reset (delete everything) */

/** Typed by the admin to confirm a full reset. */
export const FULL_RESET_PHRASE = 'DELETE EVERYTHING';
export const FullResetInput = z.object({
  confirm: z.literal(FULL_RESET_PHRASE, { message: `Type ${FULL_RESET_PHRASE} to confirm` }),
  /** Keep site content, fees & tax, feature switches and ad packages (everything else is deleted). */
  keepSettings: z.boolean().default(false),
});
export interface FullResetResult {
  /** false: more to delete; call again (each call works for a few seconds). */
  done: boolean;
  deleted: number;
}
