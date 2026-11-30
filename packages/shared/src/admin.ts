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
