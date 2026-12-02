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
  /**
   * Fixed fee per paid ticket for events priced in other currencies, in that currency's minor units
   * (e.g. { GNF: 5000, EUR: 99 }). Currencies not listed pay the percentage fee only.
   */
  feeFixedByCurrency: z.record(z.string().length(3), z.number().int().min(0).max(100_000_000)).default({}),
  // Marketplace (USD) settings. Optional in the input: omitted keys keep their stored value (older admin
  // clients PUT the full form without them).
  /** USD marketplace payouts: an event's net is transferable this many US business days after it ends (default 3). */
  payoutDelayBusinessDays: z.number().int().min(0).max(30).optional(),
  /** The payout worker transfers eligible events automatically (default off: admins release each event manually). */
  autoPayouts: z.boolean().optional(),
  /** Block new paid USD orders (and publishing paid USD events) until the organizer finishes Stripe onboarding (default off). */
  requireOnboardingToSell: z.boolean().optional(),
  /**
   * Stripe Tax on the custom (Elements) checkout, Starticks liable (default on). Needs the Stripe Tax head office +
   * registrations configured on the platform account; Stripe rejects the session otherwise.
   */
  automaticTax: z.boolean().optional(),
  /** Stripe tax code for the Starticks service-fee line (null/absent = the account's preset tax code). Ask a tax advisor. */
  serviceFeeTaxCode: z.string().regex(/^txcd_\d{8}$/).nullable().optional(),
});
export type FinanceSettingsInput = z.infer<typeof FinanceSettingsInput>;
export type FinanceSettings = FinanceSettingsInput & { updatedAt: string; updatedBy?: string };
/** Settings with every marketplace key filled in (stored values over DEFAULT_FINANCE): what the API works with. */
export type ResolvedFinanceSettings = FinanceSettings & Required<Pick<FinanceSettingsInput, 'payoutDelayBusinessDays' | 'autoPayouts' | 'requireOnboardingToSell' | 'automaticTax'>>;

export const DEFAULT_FINANCE: ResolvedFinanceSettings = {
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
  feeFixedByCurrency: {},
  payoutDelayBusinessDays: 3,
  autoPayouts: false,
  requireOnboardingToSell: false,
  // Off until Starticks holds state sales-tax registrations (the admin flat rate applies meanwhile).
  automaticTax: false,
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
/**
 * The fee rules for an event's currency. The fixed fee and per-ticket cap are set in the platform currency (USD);
 * other currencies use their own fixed fee from feeFixedByCurrency (none if unset) and no cap.
 */
export function feesFor(f: Pick<FinanceSettings, 'feePercentBps' | 'feeFixed' | 'feeMaxPerTicket' | 'currency'> & { feeFixedByCurrency?: Record<string, number> }, currency?: string) {
  if (!currency || currency.toUpperCase() === f.currency) return { feePercentBps: f.feePercentBps, feeFixed: f.feeFixed, feeMaxPerTicket: f.feeMaxPerTicket };
  return { feePercentBps: f.feePercentBps, feeFixed: f.feeFixedByCurrency?.[currency.toUpperCase()] ?? 0, feeMaxPerTicket: 0 };
}

export function computeTotals(ticketPrices: number[], f: FinanceSettings | PublicPricing, currency?: string): OrderTotals {
  const subtotal = ticketPrices.reduce((s, p) => s + p, 0);
  const rules = feesFor(f, currency);
  const feeTotal = ticketPrices.reduce((s, p) => s + ticketFee(p, rules), 0);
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
export type PublicPricing = Pick<FinanceSettings, 'feePercentBps' | 'feeFixed' | 'feeMaxPerTicket' | 'feePaidBy' | 'taxRateBps' | 'taxLabel' | 'taxOnFees' | 'currency'> & { feeFixedByCurrency?: Record<string, number> } & { /** True when Stripe Tax calculates tax at payment (otherwise only the flat taxRateBps applies). */ automaticTax?: boolean };

/* ------------------------------------------------------------------ Admin finance views */

export interface FinanceSummary {
  currency: string;
  /** Paid sales and fees in other currencies (not included in the USD figures). */
  otherCurrencies?: Record<string, { gross: number; fees: number }>;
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
  /** Earnings from events priced in other currencies (kept separate; never added to the amounts above). */
  otherCurrencies?: CurrencyBalance[];
}

export interface CurrencyBalance {
  currency: string;
  available: number;
  pending: number;
  paidOut: number;
  refunded: number;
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
  /** stripe = Connect transfer; manual = paid outside Stripe (bank or mobile money), recorded by an admin. */
  method?: 'stripe' | 'manual';
  failureReason?: string;
  note?: string;
  createdAt: string;
  createdBy: string;
}

export const CreatePayoutInput = z.object({
  organizerId: z.string().min(1).max(40),
  amount: z.number().int().min(1),
  /** Balance to pay from. Non-USD balances are paid manually (bank / mobile money) and recorded here. */
  currency: z.string().length(3).toUpperCase().default('USD'),
  note: z.string().trim().max(200).optional(),
});

export const RefundInput = z.object({ reason: z.string().trim().max(200).optional() });

/** What the organizer Payouts page shows. */
export interface OrganizerPayoutView {
  balance: OrganizerBalance;
  payouts: Payout[];
  /** Stripe Connect onboarding for per-event payouts (USD marketplace flow). */
  onboarding: import('./marketplace').OnboardingView;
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
