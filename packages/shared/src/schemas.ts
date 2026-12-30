import { z } from 'zod';
import { COUNTRY_CODES, CURRENCY_CODES, currencyDecimals, isStripeCurrency } from './money';
import { CATEGORY_IDS } from './categories';
import type { OrganizerProfile, UserProfile, VerificationStatus } from './community';

/** Money is always integer minor units (cents) to avoid floating point errors. */
export const Money = z.number().int().min(0).max(10_000_000);

export const SignupInput = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
  organizerName: z.string().trim().min(2).max(80).optional(),
});
export type SignupInput = z.infer<typeof SignupInput>;

export const LoginInput = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
});
export type LoginInput = z.infer<typeof LoginInput>;

export const BecomeOrganizerInput = z.object({ organizerName: z.string().trim().min(2).max(80) });

export type UserRole = 'user' | 'admin';

export interface User extends UserProfile {
  id: string;
  name: string;
  email: string;
  organizerName?: string;
  role: UserRole;
  /** false only for new sign-ups that haven't entered their email code yet (older accounts count as verified). */
  emailVerified?: boolean;
  suspended?: boolean;
  /** Created by the demo seed; removable from the admin CMS. */
  isDemo?: boolean;
  /** 0–100, see profileCompletion(). */
  profileCompletion: number;
  /** Organizers only. Events can be published only when 'approved'. */
  organizerVerification?: VerificationStatus;
  organizerProfile?: OrganizerProfile;
  /** Colour theme chosen in Settings → Appearance (absent = auto). */
  theme?: import('./themes').ThemeId;
  /** Interface language (absent = follow the device). */
  language?: import('./themes').LanguageId;
  /** Admins only: finance / moderation / ops (absent = all, for existing admins). */
  adminPermissions?: ('finance' | 'moderation' | 'ops')[];
  createdAt: string;
}

export const Venue = z.object({
  name: z.string().trim().min(1).max(120),
  address: z.string().trim().max(200).default(''),
  city: z.string().trim().min(1).max(80),
  country: z.string().trim().max(80).default(''),
  /** State / region (US: two-letter state code). Used for sales tax on tickets. */
  region: z.string().trim().max(80).optional(),
  /** Postal code. Required by Stripe Tax for US venues (tickets are taxed where the event happens). */
  postalCode: z.string().trim().max(20).optional(),
});
export type Venue = z.infer<typeof Venue>;

export const TicketTierInput = z.object({
  id: z.string().max(40).optional(),
  name: z.string().trim().min(1, 'Name the ticket').max(60),
  description: z.string().trim().max(240).default(''),
  price: Money,
  capacity: z.number().int().min(1, 'At least 1 ticket').max(100_000),
  maxPerOrder: z.number().int().min(1).max(10).default(10),
});
export type TicketTierInput = z.infer<typeof TicketTierInput>;

export interface TicketTier extends TicketTierInput {
  id: string;
  sold: number;
  position: number;
}

const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date');

export const EventInput = z
  .object({
    title: z.string().trim().min(3, 'Give your event a title').max(120),
    summary: z.string().trim().max(240).default(''),
    description: z.string().trim().max(10_000).default(''),
    category: z.enum(CATEGORY_IDS),
    tags: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
    coverUrl: z.string().url().or(z.literal('')).default(''),
    startsAt: isoDate,
    endsAt: isoDate,
    timezone: z.string().max(60).default('UTC'),
    format: z.enum(['in_person', 'online']),
    venue: Venue.optional(),
    onlineUrl: z.string().url().or(z.literal('')).optional(),
    /** ISO 3166-1 alpha-2 country the event takes place in (or is aimed at, for online events). */
    country: z
      .string()
      .trim()
      .toUpperCase()
      .refine((c) => COUNTRY_CODES.includes(c), 'Choose a country')
      .optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .refine((c) => CURRENCY_CODES.includes(c), 'Choose a currency')
      .default('USD'),
    refundPolicy: z.enum(['none', '1_day', '7_days', '30_days']).default('7_days'),
    /** Ticket print template: a built-in id ("builtin:classic") or one of the organizer's custom template ids. */
    ticketTemplateId: z.string().max(60).optional(),
    tiers: z.array(TicketTierInput).min(1, 'Add at least one ticket type').max(10),
  })
  .refine((e) => Date.parse(e.endsAt) > Date.parse(e.startsAt), {
    message: 'End must be after start',
    path: ['endsAt'],
  })
  .refine((e) => e.format === 'online' || !!e.venue, {
    message: 'Add a venue for in-person events',
    path: ['venue'],
  })
  .refine((e) => isStripeCurrency(e.currency) || e.tiers.every((t) => t.price === 0), {
    message: 'Card payments aren’t available in this currency yet. Use free tickets or choose another currency.',
    path: ['currency'],
  })
  .refine((e) => currencyDecimals(e.currency) !== 3 || e.tiers.every((t) => t.price % 10 === 0), {
    message: 'Prices in this currency can have at most 2 decimals',
    path: ['tiers'],
  });
export type EventInput = z.infer<typeof EventInput>;

export type EventStatus = 'draft' | 'published' | 'cancelled';

export interface EventRecord extends Omit<EventInput, 'tiers'> {
  id: string;
  slug: string;
  organizerId: string;
  organizerName: string;
  status: EventStatus;
  tiers: TicketTier[];
  /** Highlighted on the home page; set by admins. */
  featured?: boolean;
  isDemo?: boolean;
  /** When followers were notified (first publish only). */
  announcedAt?: string;
  /** Server-only: Stripe Tax Location (performance) for the venue, and the venue fingerprint it was created for. */
  taxLocation?: { id: string; key: string };
  createdAt: string;
  updatedAt: string;
}

/** Public projection: never exposes internal fields beyond what attendees need. */
export type PublicEvent = EventRecord & { minPrice: number; maxPrice: number; soldOut: boolean };

export const EventQuery = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.enum(CATEGORY_IDS).optional(),
  city: z.string().trim().max(80).optional(),
  when: z.enum(['today', 'tomorrow', 'weekend', 'week', 'month']).optional(),
  price: z.enum(['free', 'paid']).optional(),
  format: z.enum(['in_person', 'online']).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});
export type EventQuery = z.infer<typeof EventQuery>;

export const OrderInput = z.object({
  eventId: z.string().min(1),
  items: z
    .array(z.object({ tierId: z.string().min(1), quantity: z.number().int().min(1).max(10) }))
    .min(1)
    .max(10),
  buyer: z.object({
    name: z.string().trim().min(2, 'Enter the attendee name').max(80),
    email: z.string().trim().toLowerCase().email('Enter a valid email'),
  }),
  /** Signed sponsored-click id (?sc=…) kept for 7 days by the web/app, for ad attribution. */
  attributionClickId: z.string().max(400).optional(),
  /** Buyer agreed to marketing measurement (Meta Pixel / Conversions API). Only used when that feature is on. */
  marketingConsent: z.boolean().optional(),
  /** Meta browser ids (_fbc/_fbp cookies), sent only with consent. */
  fbc: z.string().max(200).optional(),
  fbp: z.string().max(200).optional(),
});
export type OrderInput = z.infer<typeof OrderInput>;

export interface Ticket {
  code: string;
  orderId: string;
  eventId: string;
  tierId: string;
  tierName: string;
  holderName: string;
  holderEmail: string;
  price: number;
  checkedInAt?: string;
  /** Printed by the organizer (box office / physical ticket) rather than bought online. */
  physical?: boolean;
  /** Print batch (order) the physical ticket came from, and its number in that batch (1-based). */
  batchId?: string;
  serial?: number;
  /** Who scanned it in (team member email), when checked in by a team member. */
  checkedInBy?: string;
}

export interface Order {
  id: string;
  eventId: string;
  userId: string;
  buyerName: string;
  buyerEmail: string;
  currency: string;
  subtotal: number;
  /** Platform fee paid by the buyer. */
  fees: number;
  /** Sales tax (0/absent on orders from before tax support). */
  tax?: number;
  total: number;
  /** Organizer's earnings from this order (subtotal minus any organizer-absorbed fees). Absent on old orders = subtotal. */
  organizerShare?: number;
  /** Starticks fee revenue from this order (buyer-paid or organizer-absorbed). Absent on old orders = fees. */
  platformFee?: number;
  /**
   * pending: seats held while the buyer pays on Stripe Checkout (tickets not valid yet)
   * paid: confirmed (Stripe webhook, or free order) · expired: checkout abandoned, seats released
   * refunded: money returned, tickets void
   */
  status: 'pending' | 'paid' | 'expired' | 'refunded';
  tickets: Ticket[];
  /** Stripe Checkout page to finish paying (pending orders only). */
  checkoutUrl?: string;
  stripeSessionId?: string;
  paymentIntentId?: string;
  /** Pending orders release their seats at this time if unpaid. */
  expiresAt?: string;
  paidAt?: string;
  refundedAt?: string;
  refundedAmount?: number;
  attributionClickId?: string;
  marketingConsent?: boolean;
  /** 'print' = physical tickets issued by the organizer (no online payment; $0 order, inventory reserved). */
  source?: 'online' | 'print' | 'partner';
  /** Sold by a partner (docs/PARTNER_API.md): the partner holds this money, so the Stripe amounts above are zero. */
  partner?: { id: string; name: string; ref: string; subtotal: number; fees: number; tax: number; total: number };
  print?: { label: string; note?: string; templateId?: string; createdBy: string; voided?: number };
  /** Placed via guest checkout (no account at the time). */
  guest?: boolean;
  /** Server-only: hash of the guest's order access token. */
  guestTokenHash?: string;
  /** How the order is paid (absent on orders from before the custom checkout = hosted, or free). */
  paymentFlow?: import('./marketplace').PaymentFlow;
  /** Organizer at the time of purchase (marketplace ledger key). */
  organizerId?: string;
  /** Fee rules applied to this order. */
  feePolicy?: import('./marketplace').FeePolicySnapshot;
  /** What Stripe must charge before tax (subtotal + buyer fees), verified at fulfilment. */
  expectedAmount?: number;
  /** Why the order was refunded. */
  refundReason?: import('./marketplace').RefundReason;
  /** A payment arrived that didn't match the order (amount/currency/session): needs admin review, not fulfilled. */
  paymentIssue?: { reason: 'amount_mismatch' | 'currency_mismatch' | 'session_mismatch'; detail: string; at: string };
  createdAt: string;
}

export interface OrderWithEvent extends Order {
  event: Pick<EventRecord, 'id' | 'title' | 'startsAt' | 'endsAt' | 'timezone' | 'coverUrl' | 'format' | 'venue' | 'onlineUrl' | 'organizerName'>;
}

export interface OrganizerStats {
  grossSales: number;
  ticketsSold: number;
  ordersCount: number;
  liveEvents: number;
  draftEvents: number;
  checkInRate: number;
  /** Currency of grossSales and salesByDay: the one most of the organizer's events use. */
  currency: string;
  /** Gross sales of events priced in other currencies, by currency (not included in grossSales). */
  otherCurrencyGross?: Record<string, number>;
  salesByDay: { date: string; amount: number; tickets: number }[];
  topEvents: { id: string; title: string; startsAt: string; sold: number; capacity: number; gross: number; currency?: string; status: EventStatus }[];
}

export interface Attendee extends Ticket {
  orderCreatedAt: string;
}

export const CheckInInput = z.object({ code: z.string().trim().min(4).max(40), eventId: z.string().optional() });

/** @deprecated Default fee only (3.5% + $0.99). Use computeTotals() with the admin's FinanceSettings. */
export function serviceFee(price: number): number {
  return price === 0 ? 0 : Math.round(price * 0.035) + 99;
}
