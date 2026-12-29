import { z } from 'zod';

/**
 * Marketplace payments (phase 1, USD events): Checkout Sessions with Elements, Stripe Tax, a per-organizer × event
 * ledger and per-event transfers to organizers' Stripe Connect accounts (separate charges and transfers).
 * Types here are shared by the API, the web/organizer/admin apps and the client package.
 */

/* ------------------------------------------------------------------ Payment flows */

/**
 * How an order is paid.
 * - hosted: Stripe-hosted Checkout redirect (non-USD events, and the legacy `/orders` endpoint).
 * - elements: Checkout Sessions with `ui_mode: 'elements'` inside Starticks' own checkout (USD events).
 * - payment_intent: reserved for the mobile PaymentSheet flow (phase 3).
 * - free: no payment.
 */
export type PaymentFlow = 'hosted' | 'elements' | 'payment_intent' | 'free';

/** The fee rules in force when the order was placed (snapshotted so later admin changes don't rewrite history). */
export interface FeePolicySnapshot {
  feePercentBps: number;
  feeFixed: number;
  feeMaxPerTicket: number;
  feePaidBy: 'buyer' | 'organizer';
}

/* ------------------------------------------------------------------ Stripe Tax: ticket tax codes */

/**
 * Proposed Stripe product tax codes per Starticks category (docs/STRIPE_PLAN.md; confirm with a tax advisor).
 * In-person admission codes require a performance location (a Stripe Tax Location for the venue) on API 2026-03-25+:
 * Stripe then taxes the ticket where the event happens, not where the buyer lives.
 */
export const TICKET_TAX_CODES = {
  spectator: 'txcd_50010003', // Admission to Amusement, Entertainment & Recreation Venues – Spectator (In-Person)
  participant: 'txcd_50010001', // … – Participant
  sportsSpectator: 'txcd_50012001', // Admission to Sporting Events – Spectator (In-Person)
  professional: 'txcd_50013001', // Admission to Professional Events (In-Person)
  virtualEntertainment: 'txcd_50010005', // Admission to … – Spectator (Virtual)
  virtualProfessional: 'txcd_50013002', // Admission to Professional Events (Virtual)
} as const;

/** In-person codes need `performance_location`; virtual ones are taxed at the buyer's address. */
export const PERFORMANCE_LOCATION_REQUIRED = new Set<string>([TICKET_TAX_CODES.spectator, TICKET_TAX_CODES.participant, TICKET_TAX_CODES.sportsSpectator, TICKET_TAX_CODES.professional]);

export function ticketTaxCode(category: string, format: 'in_person' | 'online'): string {
  const professional = category === 'business' || category === 'tech';
  if (format === 'online') return professional ? TICKET_TAX_CODES.virtualProfessional : TICKET_TAX_CODES.virtualEntertainment;
  if (professional) return TICKET_TAX_CODES.professional;
  if (category === 'sports-fitness') return TICKET_TAX_CODES.sportsSpectator;
  if (category === 'hobbies') return TICKET_TAX_CODES.participant;
  return TICKET_TAX_CODES.spectator;
}

/* ------------------------------------------------------------------ Checkout (custom UI) */

export const CheckoutSessionInput = z.object({
  eventId: z.string().min(1),
  items: z
    .array(z.object({ tierId: z.string().min(1), quantity: z.number().int().min(1).max(10) }))
    .min(1)
    .max(10),
  buyer: z.object({
    name: z.string().trim().min(2, 'Enter the attendee name').max(80),
    email: z.string().trim().toLowerCase().email('Enter a valid email'),
  }),
  /**
   * Starticks confirmation page Stripe returns to after a redirect-based payment method. May contain {ORDER_ID},
   * {GUEST_TOKEN} and Stripe's {CHECKOUT_SESSION_ID}. Must be a Starticks origin (or localhost in development).
   */
  returnUrl: z.string().url().max(500).optional(),
  /** Only used if the event can't use the custom checkout and falls back to hosted Checkout. */
  successUrl: z.string().url().max(500).optional(),
  cancelUrl: z.string().url().max(500).optional(),
  attributionClickId: z.string().max(400).optional(),
  marketingConsent: z.boolean().optional(),
  fbc: z.string().max(200).optional(),
  fbp: z.string().max(200).optional(),
});
export type CheckoutSessionInput = z.infer<typeof CheckoutSessionInput>;

/** What the server computed for the order summary. Stripe adds tax on top of `expectedAmount` (see `CheckoutSessionResult`). */
export interface CheckoutSummary {
  currency: string;
  /** Ticket face value. */
  subtotal: number;
  /** Starticks service fee paid by the buyer (0 when the organizer absorbs it). */
  fees: number;
  /** subtotal + fees: what Stripe must charge before tax. */
  expectedAmount: number;
  feePaidBy: 'buyer' | 'organizer';
  lines: { tierId: string; name: string; unitAmount: number; quantity: number }[];
  /** Tax is calculated by Stripe Tax once the buyer's address is known (0 here). */
  taxCalculatedBy: 'stripe' | 'none';
}

export type CheckoutSessionResult =
  | {
      paymentFlow: 'elements';
      orderId: string;
      /** Pass to `stripe.initCheckoutElementsSdk({ clientSecret })` / `<CheckoutElementsProvider>`. */
      clientSecret: string;
      /** The seats are held (and the Stripe session stays open) until this time. */
      expiresAt: string;
      /** Stripe.js publishable key (absent when no real Stripe key is configured: use the dev simulation). */
      publishableKey?: string;
      /** true when payments are simulated locally (no Stripe): call POST /dev/checkout/:orderId/simulate. */
      simulated?: boolean;
      summary: CheckoutSummary;
      /** Guests only: keep it to read the order and its status. */
      guestToken?: string;
    }
  | {
      paymentFlow: 'hosted';
      orderId: string;
      /** Redirect the buyer to Stripe-hosted Checkout. */
      checkoutUrl: string;
      expiresAt: string;
      /** Why the custom checkout wasn't used (e.g. non-USD event, venue address incomplete for tax). */
      reason: 'currency' | 'venue_address_incomplete' | 'not_configured' | 'automatic_tax';
      summary: CheckoutSummary;
      guestToken?: string;
    }
  | {
      /** Native Stripe Payment Sheet (iOS/Android app): Apple Pay / Google Pay / card, confirmed on the device. */
      paymentFlow: 'payment_intent';
      orderId: string;
      /** Pass to `initPaymentSheet({ paymentIntentClientSecret })`. */
      paymentIntentClientSecret: string;
      /** Stripe publishable key for `initStripe` (absent when payments are simulated locally). */
      publishableKey?: string;
      /** Seats are held until this time. */
      expiresAt: string;
      /** Country of the Starticks Stripe account, for Apple Pay / Google Pay (`merchantCountryCode`). */
      merchantCountry: string;
      /** The exact amount the sheet charges (subtotal + fees + flat tax), in minor units. */
      total: number;
      tax: number;
      /** true when payments are simulated locally (no Stripe): call POST /dev/checkout/:orderId/simulate. */
      simulated?: boolean;
      summary: CheckoutSummary;
      guestToken?: string;
    }
  | { paymentFlow: 'free'; orderId: string; status: 'paid'; guestToken?: string };

/** GET /orders/:id/status: the return page polls this until `status` is final. */
export interface OrderPaymentStatus {
  orderId: string;
  status: 'pending' | 'paid' | 'expired' | 'refunded';
  paymentFlow: PaymentFlow;
  /** Stripe's view for pending orders: open (buyer still paying), complete (paid, being confirmed) or expired. */
  checkout?: 'open' | 'complete' | 'expired';
  currency: string;
  subtotal: number;
  fees: number;
  tax: number;
  total: number;
  ticketCount: number;
  expiresAt?: string;
  refundReason?: RefundReason;
}

export type RefundReason = 'sold_out_after_expiry' | 'requested_by_admin' | 'refunded_in_stripe' | 'event_cancelled';

/* ------------------------------------------------------------------ Ledger */

export const PAYMENT_LEDGER_KINDS = [
  'ticket_revenue',
  'platform_fee',
  'tax_collected',
  'stripe_fee',
  'refund',
  'dispute_hold',
  'dispute_released',
  'dispute_lost',
  'transfer',
  'transfer_reversal',
  'adjustment',
] as const;
export type PaymentLedgerKind = (typeof PAYMENT_LEDGER_KINDS)[number];

/**
 * One financial fact for an organizer × event. `amount` is signed integer cents:
 * - organizer side (affects what can be transferred): ticket_revenue (+share), refund (−share), dispute_hold (−),
 *   dispute_released (+), dispute_lost (−), transfer (−), transfer_reversal (+), adjustment (±);
 * - platform side (informational, never transferable): platform_fee (± Starticks fee), tax_collected (± tax, platform
 *   liability), stripe_fee (− processing cost).
 * `id` is deterministic per Stripe object and kind, so recording the same fact twice is a no-op.
 */
export interface PaymentLedgerEntry {
  id: string;
  kind: PaymentLedgerKind;
  organizerId: string;
  eventId: string;
  orderId?: string;
  amount: number;
  currency: string;
  /** Buyer-facing amount behind the entry (ticket face value, refunded total, disputed amount…). */
  grossAmount?: number;
  stripe?: { checkoutSessionId?: string; paymentIntentId?: string; chargeId?: string; refundId?: string; disputeId?: string; transferId?: string; balanceTransactionId?: string; eventId?: string };
  note?: string;
  createdAt: string;
  /** 'stripe:webhook', 'stripe:poll', 'worker:payouts' or an admin email. */
  createdBy: string;
}

/** Organizer-side kinds (everything else is platform-side information). */
export const ORGANIZER_LEDGER_KINDS = new Set<PaymentLedgerKind>(['ticket_revenue', 'refund', 'dispute_hold', 'dispute_released', 'dispute_lost', 'transfer', 'transfer_reversal', 'adjustment']);

export interface EventLedgerBalance {
  /** Organizer share of ticket revenue. */
  earned: number;
  /** Ticket face value behind `earned`. */
  gross: number;
  refunded: number;
  /** Currently held for open disputes. */
  held: number;
  lost: number;
  adjustments: number;
  /** Net transferred (transfers minus reversals). */
  transferred: number;
  platformFees: number;
  taxCollected: number;
  stripeFees: number;
  /** earned − refunded − held − lost + adjustments − transferred. Negative = the organizer owes Starticks. */
  net: number;
  /** What a transfer may move now: max(0, net). */
  eligible: number;
}

export function eventLedgerBalance(entries: PaymentLedgerEntry[]): EventLedgerBalance {
  const b: EventLedgerBalance = { earned: 0, gross: 0, refunded: 0, held: 0, lost: 0, adjustments: 0, transferred: 0, platformFees: 0, taxCollected: 0, stripeFees: 0, net: 0, eligible: 0 };
  for (const e of entries) {
    switch (e.kind) {
      case 'ticket_revenue':
        b.earned += e.amount;
        b.gross += e.grossAmount ?? e.amount;
        break;
      case 'refund':
        b.refunded -= e.amount;
        break;
      case 'dispute_hold':
      case 'dispute_released':
        b.held -= e.amount;
        break;
      case 'dispute_lost':
        b.lost -= e.amount;
        break;
      case 'transfer':
      case 'transfer_reversal':
        b.transferred -= e.amount;
        break;
      case 'adjustment':
        b.adjustments += e.amount;
        break;
      case 'platform_fee':
        b.platformFees += e.amount;
        break;
      case 'tax_collected':
        b.taxCollected += e.amount;
        break;
      case 'stripe_fee':
        b.stripeFees -= e.amount;
        break;
    }
  }
  b.net = b.earned - b.refunded - b.held - b.lost + b.adjustments - b.transferred;
  b.eligible = Math.max(0, b.net);
  return b;
}

/* ------------------------------------------------------------------ US business days */

/** US federal holidays (observed dates) 2026–2028, YYYY-MM-DD. Extend yearly. */
export const US_FEDERAL_HOLIDAYS: ReadonlySet<string> = new Set([
  // 2026
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-10-12', '2026-11-11', '2026-11-26', '2026-12-25',
  // 2027 (Jan 1 2028 falls on a Saturday: observed Fri Dec 31 2027)
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-10-11', '2027-11-11', '2027-11-25', '2027-12-24', '2027-12-31',
  // 2028
  '2028-01-17', '2028-02-21', '2028-05-29', '2028-06-19', '2028-07-04', '2028-09-04', '2028-10-09', '2028-11-10', '2028-11-23', '2028-12-25',
]);

/** Weekday that isn't a US federal holiday (dates are evaluated in UTC). */
export function isUsBusinessDay(d: Date): boolean {
  const dow = d.getUTCDay();
  return dow !== 0 && dow !== 6 && !US_FEDERAL_HOLIDAYS.has(d.toISOString().slice(0, 10));
}

/** `from` moved forward by `n` US business days, keeping the time of day (n = 0 returns `from`). */
export function addUsBusinessDays(from: Date, n: number): Date {
  const d = new Date(from.getTime());
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (isUsBusinessDay(d)) left--;
  }
  return d;
}

/* ------------------------------------------------------------------ Connect onboarding */

export interface ConnectSnapshot {
  accountId: string;
  /** controller = created with controller properties (recipient, Express dashboard); legacy = older `type: express`. */
  kind?: 'controller' | 'legacy';
  detailsSubmitted: boolean;
  /** The `transfers` capability is active: Starticks can send this organizer money. */
  transfersActive: boolean;
  payoutsEnabled: boolean;
  /** Stripe requirement ids currently or past due (e.g. "external_account", "individual.verification.document"). */
  requirementsDue: string[];
  disabledReason?: string;
  syncedAt: string;
}

export type OnboardingStatus = 'not_started' | 'in_progress' | 'action_required' | 'complete';

export interface OnboardingView {
  status: OnboardingStatus;
  accountId?: string;
  requirementsDue: string[];
  transfersActive: boolean;
  payoutsEnabled: boolean;
  disabledReason?: string;
}

export function onboardingView(s?: ConnectSnapshot | null): OnboardingView {
  if (!s) return { status: 'not_started', requirementsDue: [], transfersActive: false, payoutsEnabled: false };
  const status: OnboardingStatus = s.transfersActive && s.requirementsDue.length === 0 ? 'complete' : s.detailsSubmitted || s.disabledReason ? 'action_required' : 'in_progress';
  return { status, accountId: s.accountId, requirementsDue: s.requirementsDue, transfersActive: s.transfersActive, payoutsEnabled: s.payoutsEnabled, disabledReason: s.disabledReason };
}

export interface AccountSessionResult {
  clientSecret: string;
  /** Epoch seconds. */
  expiresAt: number;
  accountId: string;
  /** For `loadConnectAndInitialize({ publishableKey, fetchClientSecret })`. */
  publishableKey?: string;
  /** Embedded components enabled on this session. */
  components: ('account_onboarding' | 'notification_banner' | 'payouts' | 'account_management')[];
  onboarding: OnboardingView;
}

/* ------------------------------------------------------------------ Per-event payouts */

export type EventPayoutState = 'eligible' | 'transfer_pending' | 'transferred' | 'failed' | 'canceled';

/** Stored per event: the current transfer attempt and any admin hold. */
export interface EventPayout {
  eventId: string;
  organizerId: string;
  currency: string;
  /** Absent until the first transfer attempt. */
  state?: EventPayoutState;
  /** Increments per transfer attempt; part of the idempotency key event-payout-<eventId>-<attempt>. */
  attempt: number;
  /** Amount of the current/last attempt. */
  amount?: number;
  idempotencyKey?: string;
  transferId?: string;
  transferredAt?: string;
  pendingSince?: string;
  failureReason?: string;
  failedAt?: string;
  hold?: { reason: string; by: string; at: string };
  updatedAt: string;
  /** Optimistic locking. */
  version: number;
}

/** What the organizer and admin see for an event's payout. */
export type EventPayoutStatus =
  | 'pending' // event not over / still inside the business-day delay
  | 'eligible' // ready; waits for the worker (autoPayouts) or an admin release
  | 'on_hold' // admin hold, open dispute or cancelled event
  | 'onboarding_required' // organizer hasn't finished Stripe onboarding
  | 'transfer_pending'
  | 'transferred'
  | 'failed'
  | 'nothing_due'
  | 'owed'; // refunds after a transfer exceed what's left: recovered from future events

export interface EventEarningsRow {
  eventId: string;
  title: string;
  endsAt: string;
  currency: string;
  /** Ticket face value sold through the marketplace flow. */
  gross: number;
  refunds: number;
  /** Starticks fees deducted from the organizer (0 when buyers pay the fee). */
  fees: number;
  /** Sales tax collected by Starticks (information only; never paid to organizers). */
  tax: number;
  held: number;
  /** Net owed for the event (before transfers). */
  net: number;
  transferred: number;
  /** What the next transfer would move. */
  dueNow: number;
  status: EventPayoutStatus;
  /** When the event becomes eligible (endsAt + N US business days). */
  eligibleOn: string;
  holdReason?: string;
  transferId?: string;
  transferredAt?: string;
  failureReason?: string;
}

export interface OrganizerEarnings {
  currency: string;
  events: EventEarningsRow[];
  totals: { gross: number; refunds: number; fees: number; tax: number; held: number; net: number; transferred: number; dueNow: number };
  onboarding: OnboardingView;
  settings: { payoutDelayBusinessDays: number; autoPayouts: boolean };
}

export interface AdminPayoutEventRow extends EventEarningsRow {
  organizerId: string;
  organizerName: string;
  attempt: number;
  pendingSince?: string;
  destination?: string;
  transfersActive: boolean;
}

export const PayoutActionInput = z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) });

export const AdminPayoutEventsQuery = z.object({
  status: z.enum(['pending', 'eligible', 'on_hold', 'onboarding_required', 'transfer_pending', 'transferred', 'failed', 'nothing_due', 'owed']).optional(),
  organizerId: z.string().max(60).optional(),
  eventId: z.string().max(60).optional(),
});

export const LedgerAdjustmentEntryInput = z.object({
  eventId: z.string().min(1).max(60),
  /** Signed cents: positive credits the organizer, negative debits. */
  amount: z.number().int().min(-10_000_000).max(10_000_000).refine((n) => n !== 0, 'Amount can’t be zero'),
  reason: z.string().trim().min(3).max(300),
});

export interface PaymentAuditEntry {
  id: string;
  at: string;
  actor: string;
  action: 'hold' | 'release' | 'retry' | 'adjustment' | 'transfer' | 'transfer_failed';
  eventId: string;
  organizerId: string;
  reason?: string;
  detail?: Record<string, string | number | boolean | undefined>;
}
