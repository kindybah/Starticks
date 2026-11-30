import { z } from 'zod';

/* ------------------------------------------------------------------ Fees & tax (admin-configurable) */

export const FinanceSettingsInput = z.object({
  /** Platform fee as basis points of each paid ticket (350 = 3.5%). */
  feePercentBps: z.number().int().min(0).max(5000),
  /** Fixed platform fee per paid ticket, minor units (99 = $0.99). */
  feeFixed: z.number().int().min(0).max(10_000),
  /** Cap per ticket, minor units (0 = no cap). */
  feeMaxPerTicket: z.number().int().min(0).max(100_000).default(0),
  /** Who pays the platform fee: added on top for the buyer, or deducted from the organizer's payout. */
  feePaidBy: z.enum(['buyer', 'organizer']).default('buyer'),
  /** Sales tax as basis points (887 = 8.875% rounded to bps). 0 disables tax. */
  taxRateBps: z.number().int().min(0).max(3000),
  taxLabel: z.string().trim().min(1).max(40).default('Sales tax'),
  /** Whether tax also applies to the platform fee. */
  taxOnFees: z.boolean().default(false),
  /** Days after an event ends before its revenue becomes available to pay out (chargeback buffer). */
  payoutDelayDays: z.number().int().min(0).max(60).default(2),
  /** Minimum payout amount, minor units. */
  minPayout: z.number().int().min(0).max(1_000_000).default(1000),
  currency: z.literal('USD').default('USD'),
});
export type FinanceSettingsInput = z.infer<typeof FinanceSettingsInput>;
export type FinanceSettings = FinanceSettingsInput & { updatedAt: string; updatedBy?: string };

export const DEFAULT_FINANCE: FinanceSettings = {
  feePercentBps: 350,
  feeFixed: 99,
  feeMaxPerTicket: 0,
  feePaidBy: 'buyer',
  taxRateBps: 0,
  taxLabel: 'Sales tax',
  taxOnFees: false,
  payoutDelayDays: 2,
  minPayout: 1000,
  currency: 'USD',
  updatedAt: '1970-01-01T00:00:00.000Z',
};

/** Fee for one ticket at `price` (free tickets never carry a fee). */
export function ticketFee(price: number, f: Pick<FinanceSettings, 'feePercentBps' | 'feeFixed' | 'feeMaxPerTicket'>): number {
  if (price === 0) return 0;
  const fee = Math.round((price * f.feePercentBps) / 10_000) + f.feeFixed;
  return f.feeMaxPerTicket > 0 ? Math.min(fee, f.feeMaxPerTicket) : fee;
}

export interface OrderTotals {
  subtotal: number;
  /** Platform fee charged to the buyer (0 when the organizer absorbs it). */
  fees: number;
  /** Platform fee deducted from the organizer's share (when feePaidBy = organizer). */
  absorbedFees: number;
  tax: number;
  total: number;
  /** What the organizer earns from this order before any payout. */
  organizerShare: number;
  /** Starticks' revenue from this order (fees, excluding tax which is remitted). */
  platformRevenue: number;
}

/** Single source of truth for checkout maths, used by the API, the web checkout and the mobile app. */
export function computeTotals(ticketPrices: number[], f: FinanceSettings): OrderTotals {
  const subtotal = ticketPrices.reduce((s, p) => s + p, 0);
  const feeTotal = ticketPrices.reduce((s, p) => s + ticketFee(p, f), 0);
  const buyerFees = f.feePaidBy === 'buyer' ? feeTotal : 0;
  const taxable = subtotal + (f.taxOnFees ? buyerFees : 0);
  const tax = Math.round((taxable * f.taxRateBps) / 10_000);
  return {
    subtotal,
    fees: buyerFees,
    absorbedFees: f.feePaidBy === 'organizer' ? feeTotal : 0,
    tax,
    total: subtotal + buyerFees + tax,
    organizerShare: subtotal - (f.feePaidBy === 'organizer' ? feeTotal : 0),
    platformRevenue: feeTotal,
  };
}

/** Public, non-sensitive subset shown at checkout. */
export type PublicPricing = Pick<FinanceSettings, 'feePercentBps' | 'feeFixed' | 'feeMaxPerTicket' | 'feePaidBy' | 'taxRateBps' | 'taxLabel' | 'taxOnFees' | 'currency'>;

/* ------------------------------------------------------------------ Admin finance views */

export interface FinanceSummary {
  currency: string;
  grossSales: number;
  platformFees: number;
  taxCollected: number;
  refunded: number;
  /** Fees net of refunded fees. */
  netPlatformRevenue: number;
  paidOut: number;
  /** Owed to organizers and not yet paid out (available + pending). */
  organizerLiability: number;
  orders: { paid: number; pending: number; refunded: number; expired: number };
  series: { date: string; gross: number; fees: number; tax: number; refunds: number }[];
  stripe: { configured: boolean; mode: 'test' | 'live' | 'off' };
}

export interface OrganizerBalance {
  organizerId: string;
  organizerName: string;
  email: string;
  /** Earned on events past the payout delay. */
  available: number;
  /** Earned on upcoming/recent events. */
  pending: number;
  paidOut: number;
  refunded: number;
  connect: { accountId?: string; status: 'not_connected' | 'onboarding' | 'active' | 'restricted' };
}

export type PayoutStatus = 'paid' | 'failed';
export interface Payout {
  id: string;
  organizerId: string;
  organizerName: string;
  amount: number;
  currency: string;
  status: PayoutStatus;
  stripeTransferId?: string;
  failureReason?: string;
  note?: string;
  createdAt: string;
  createdBy: string;
}

export const CreatePayoutInput = z.object({
  organizerId: z.string().min(1).max(40),
  amount: z.number().int().min(1),
  note: z.string().trim().max(200).optional(),
});

export const RefundInput = z.object({ reason: z.string().trim().max(200).optional() });

/** What the organizer Payouts page shows. */
export interface OrganizerPayoutView {
  balance: OrganizerBalance;
  payouts: Payout[];
  settings: Pick<FinanceSettings, 'payoutDelayDays' | 'minPayout' | 'feePaidBy' | 'feePercentBps' | 'feeFixed' | 'feeMaxPerTicket' | 'currency'>;
}

/* ------------------------------------------------------------------ Checkout */

export const CheckoutReturnInput = z.object({
  /** Where Stripe sends the buyer after paying / cancelling (must be a Starticks origin or the app scheme). */
  successUrl: z.string().url().max(500),
  cancelUrl: z.string().url().max(500),
});

/* ------------------------------------------------------------------ Password reset */

export const ForgotPasswordInput = z.object({ email: z.string().trim().toLowerCase().email('Enter a valid email') });
export const ResetPasswordInput = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from your email'),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
});
