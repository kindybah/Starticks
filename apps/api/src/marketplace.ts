import type { Context, Hono } from 'hono';
import { createHash } from 'node:crypto';
import {
  AdminPayoutEventsQuery,
  LedgerAdjustmentEntryInput,
  PayoutActionInput,
  PERFORMANCE_LOCATION_REQUIRED,
  addUsBusinessDays,
  eventLedgerBalance,
  formatAmount,
  formatDateRange,
  onboardingView,
  ticketTaxCode,
  type AccountSessionResult,
  type AdminPayoutEventRow,
  type AppNotification,
  type ConnectSnapshot,
  type EventEarningsRow,
  type EventPayout,
  type EventPayoutStatus,
  type ResolvedFinanceSettings as FinanceSettings,
  type NotificationKind,
  type Order,
  type OrderPaymentStatus,
  type OrganizerEarnings,
  type PaymentAuditEntry,
  type PaymentLedgerEntry,
} from '@starticks/shared';
import { ApiError, body, parse } from './http';
import { payoutEmail, refundEmail, type EmailContext, type EmailMessage } from './email';
import { newId } from './ids';
import { PaymentsError, accountView, paymentIntentView, type CheckoutSessionView, type PaymentIntentView, type Payments, type StripeEvent } from './payments';
import { ConflictError, SoldOutError, type Reservation, type Store, type StoredEvent, type StoredUser } from './store/types';
import type { Env } from './app';

/**
 * Marketplace payments for USD events (docs/STRIPE_PLAN.md, phase 1):
 * - custom checkout: Checkout Sessions with ui_mode 'elements', Stripe Tax (Starticks liable), transfer_group per event;
 * - one idempotent fulfilment path shared by webhooks and the return-page poll (amount / currency / identity checks,
 *   late payments after a hold lapsed);
 * - a per organizer × event ledger;
 * - Connect onboarding with controller properties + Account Sessions (embedded onboarding);
 * - per-event transfers (separate charges and transfers: Starticks keeps its fee by transferring less).
 */

export const MARKETPLACE_CURRENCY = 'USD';
/** Seats held while the buyer pays. Stripe needs expires_at ≥ 30 minutes after session creation, so allow a minute of slack. */
export const ELEMENTS_HOLD_MS = 31 * 60_000;
const WEBHOOK_DEDUPE_TTL = 7 * 86_400;
const PENDING_RECOVERY_MS = 5 * 60_000;
const FAILED_AUTO_RETRY_MS = 6 * 3_600_000;
const MAX_AUTO_ATTEMPTS = 5;

export type FulfilResult = 'fulfilled' | 'already_paid' | 'already_refunded' | 'late_fulfilled' | 'late_refunded' | 'not_paid' | 'amount_mismatch' | 'currency_mismatch' | 'session_mismatch' | 'unknown_order' | 'in_progress';

export interface MarketplaceDeps {
  store: Store;
  payments?: Payments;
  now: () => Date;
  emailContext: EmailContext;
  financeSettings: () => Promise<FinanceSettings>;
  notify: (userId: string, kind: NotificationKind, title: string, body: string, link?: string, app?: AppNotification['app']) => Promise<void>;
  sendEmail: (to: string, msg: Omit<EmailMessage, 'to'>) => Promise<void>;
  /** Issues tickets, notifies buyer and organizer, emails the confirmation (shared with the hosted flow). */
  markPaid: (o: Order, patch: Partial<Order>) => Promise<Order>;
  reservationsOf: (o: Order) => Reservation[];
  requireUser: (c: Context<Env>) => StoredUser;
  requireOrganizer: (c: Context<Env>) => StoredUser;
  requireAdmin: (c: Context<Env>) => StoredUser;
  requireVerified: (u: StoredUser) => void;
}

const isMarketplaceOrder = (o: Order) => o.paymentFlow === 'elements' || o.paymentFlow === 'payment_intent';
const transferGroup = (eventId: string) => `event:${eventId}`;

/** US venue fingerprint: a new Stripe Tax Location is created when the address changes. */
function venueKey(e: StoredEvent) {
  const v = e.venue!;
  return createHash('sha256').update(JSON.stringify([e.id, v.address, v.city, v.region ?? '', v.postalCode ?? '', 'US'])).digest('hex').slice(0, 32);
}
const isUsVenue = (e: StoredEvent) => (e.country ?? '').toUpperCase() === 'US' || /^(us|usa|united states( of america)?)$/i.test(e.venue?.country?.trim() ?? '');

function csvCell(v: unknown): string {
  if (v === undefined || v === null) return '';
  let s = String(v);
  // Spreadsheet formula injection guard for free-text cells (numbers are written as numbers).
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function createMarketplace(d: MarketplaceDeps) {
  const { store, payments, now } = d;

  // ------------------------------------------------------------------ ledger helpers
  const ledger = async (e: Omit<PaymentLedgerEntry, 'createdAt'> & { createdAt?: string }) => {
    const entry: PaymentLedgerEntry = { ...e, createdAt: e.createdAt ?? now().toISOString() };
    return store.putLedgerEntry(entry);
  };
  const audit = async (a: Omit<PaymentAuditEntry, 'id' | 'at'>) => {
    const entry: PaymentAuditEntry = { ...a, id: newId(), at: now().toISOString() };
    console.info('payments.audit', JSON.stringify(entry));
    await store.putPaymentAudit(entry);
  };

  /** Revenue, Starticks fee and tax for a paid marketplace order (each recorded once, by deterministic id). */
  const recordSale = async (o: Order, by: string) => {
    const base = { organizerId: o.organizerId!, eventId: o.eventId, orderId: o.id, currency: o.currency.toUpperCase(), createdBy: by, stripe: { checkoutSessionId: o.stripeSessionId, paymentIntentId: o.paymentIntentId } };
    await ledger({ ...base, id: `sale:${o.id}:ticket_revenue`, kind: 'ticket_revenue', amount: o.organizerShare ?? o.subtotal, grossAmount: o.subtotal });
    if ((o.platformFee ?? 0) > 0) await ledger({ ...base, id: `sale:${o.id}:platform_fee`, kind: 'platform_fee', amount: o.platformFee! });
    if ((o.tax ?? 0) > 0) await ledger({ ...base, id: `sale:${o.id}:tax_collected`, kind: 'tax_collected', amount: o.tax! });
    await recordStripeFee(o, by);
  };
  /** Stripe's processing fee (platform cost). The balance transaction can settle later: charge.updated records it then. */
  const recordStripeFee = async (o: Order, by: string, known?: { chargeId: string; fee: number; balanceTransactionId?: string }) => {
    if (!payments || !o.paymentIntentId || !o.organizerId) return;
    try {
      const ch = known ?? (await payments.paymentCharge(o.paymentIntentId));
      if (!ch.chargeId || ch.fee === undefined) return;
      await ledger({ id: `fee:${ch.chargeId}`, kind: 'stripe_fee', organizerId: o.organizerId, eventId: o.eventId, orderId: o.id, amount: -ch.fee, currency: o.currency.toUpperCase(), createdBy: by, stripe: { paymentIntentId: o.paymentIntentId, chargeId: ch.chargeId, balanceTransactionId: ch.balanceTransactionId } });
    } catch (err) {
      console.warn('stripe fee lookup failed', o.id, err instanceof Error ? err.message : err);
    }
  };
  /** Full refund of a marketplace order: organizer share, Starticks fee and tax are reversed in the ledger. */
  const recordRefund = async (o: Order, amount: number, by: string, refundId?: string) => {
    if (!isMarketplaceOrder(o) || !o.organizerId) return;
    const base = { organizerId: o.organizerId, eventId: o.eventId, orderId: o.id, currency: o.currency.toUpperCase(), createdBy: by, stripe: { paymentIntentId: o.paymentIntentId, refundId } };
    await ledger({ ...base, id: `refund:${o.id}:organizer`, kind: 'refund', amount: -(o.organizerShare ?? o.subtotal), grossAmount: amount });
    if ((o.platformFee ?? 0) > 0) await ledger({ ...base, id: `refund:${o.id}:platform_fee`, kind: 'platform_fee', amount: -o.platformFee! });
    if ((o.tax ?? 0) > 0) await ledger({ ...base, id: `refund:${o.id}:tax`, kind: 'tax_collected', amount: -o.tax! });
  };

  // ------------------------------------------------------------------ checkout
  /** Tax code + Stripe Tax Location for the event. `null` = in-person venue can't be located for tax (fallback to hosted). */
  const taxFor = async (e: StoredEvent, f: FinanceSettings): Promise<{ taxCode?: string; performanceLocation?: string } | null> => {
    if (!f.automaticTax) return {};
    const taxCode = ticketTaxCode(e.category, e.format);
    if (!PERFORMANCE_LOCATION_REQUIRED.has(taxCode)) return { taxCode };
    const v = e.venue;
    if (!v || !isUsVenue(e) || !v.postalCode) return null;
    const key = venueKey(e);
    if (e.taxLocation?.key === key) return { taxCode, performanceLocation: e.taxLocation.id };
    const loc = await payments!.createTaxLocation({ key, line1: v.address, city: v.city, state: v.region, postalCode: v.postalCode, country: 'US', description: `${v.name} (Starticks event ${e.id})`.slice(0, 200) });
    // Cache on the event; a concurrent edit just means we look it up again next time (creation is idempotent per key).
    await store.replaceEvent({ ...e, taxLocation: { id: loc.id, key }, version: e.version + 1 }).catch((err) => (err instanceof ConflictError ? undefined : Promise.reject(err)));
    return { taxCode, performanceLocation: loc.id };
  };

  /** Cached id of the manual Stripe Tax Rate for a flat percentage (Tax Rates are immutable; one per rate + label). */
  const flatTaxRate = async (bps: number, label: string) => {
    const key = `stripe-taxrate:${bps}:${label}`;
    const cached = await store.getMeta<{ id: string }>(key);
    if (cached?.id) return cached.id;
    const r = await payments!.createTaxRate({ percentageBps: bps, displayName: label });
    await store.putMeta(key, { id: r.id });
    return r.id;
  };

  const startCheckout = async (o: Order, e: StoredEvent, f: FinanceSettings, tax: { taxCode?: string; performanceLocation?: string }, returnUrl: string) => {
    const qty = d.reservationsOf(o);
    const lines = qty.map(({ tierId, quantity }) => {
      const tier = e.tiers.find((t) => t.id === tierId)!;
      return { name: `${e.title} — ${tier.name}`, description: formatDateRange(e.startsAt, e.endsAt, e.timezone), unitAmount: tier.price, quantity, ...tax };
    });
    if (o.fees > 0) lines.push({ name: 'Starticks service fee', description: '', unitAmount: o.fees, quantity: 1, taxCode: f.serviceFeeTaxCode ?? undefined, performanceLocation: undefined });
    // Stripe Tax off: the admin's flat rate (Admin → Finance → Fees & tax) is charged as a manual Stripe Tax Rate.
    if (!f.automaticTax && f.taxRateBps > 0) {
      const taxRateId = await flatTaxRate(f.taxRateBps, f.taxLabel || 'Sales tax');
      lines.forEach((l, i) => Object.assign(l, i < qty.length || f.taxOnFees ? { taxRateId } : {}));
    }
    return payments!.createElementsCheckout({
      orderId: o.id,
      eventId: e.id,
      organizerId: e.organizerId,
      currency: o.currency,
      lines: lines.map((l) => ({ ...l, description: l.description || undefined })),
      customerEmail: o.buyerEmail,
      returnUrl,
      expiresAt: new Date(Date.parse(o.expiresAt!)),
      automaticTax: f.automaticTax,
      transferGroup: transferGroup(e.id),
    });
  };

  /** App Payment Sheet: one PaymentIntent for the whole order (flat tax included; Stripe Tax orders use hosted Checkout). */
  const startPaymentSheet = async (o: Order, e: StoredEvent) => {
    const n = o.tickets.length;
    return payments!.createPaymentIntent({
      orderId: o.id,
      eventId: e.id,
      organizerId: e.organizerId,
      currency: o.currency,
      amount: o.total,
      tax: o.tax ?? 0,
      customerEmail: o.buyerEmail,
      description: `${e.title}: ${n} ticket${n > 1 ? 's' : ''}`.slice(0, 300),
      transferGroup: transferGroup(e.id),
    });
  };

  /** A PaymentIntent seen through the same fields fulfilment checks for Checkout Sessions. */
  const intentAsView = (pi: PaymentIntentView): CheckoutSessionView => ({
    id: pi.id,
    status: pi.status === 'succeeded' ? 'complete' : pi.status === 'canceled' ? 'expired' : 'open',
    paymentStatus: pi.status === 'succeeded' ? 'paid' : 'unpaid',
    currency: pi.currency,
    amountTotal: pi.amount,
    amountTax: pi.tax,
    paymentIntentId: pi.id,
    orderId: pi.orderId,
  });
  /** The Stripe object that confirms payment for this order: its PaymentIntent (app) or Checkout Session (web). */
  const paymentRef = (o: Order) => (o.paymentFlow === 'payment_intent' ? o.paymentIntentId : o.stripeSessionId);
  const stripeView = async (o: Order): Promise<CheckoutSessionView | null> => {
    if (!payments) return null;
    if (o.paymentFlow === 'payment_intent') return o.paymentIntentId ? payments.retrievePaymentIntent(o.paymentIntentId).then(intentAsView).catch(() => null) : null;
    return o.stripeSessionId ? payments.retrieveCheckoutSession(o.stripeSessionId).catch(() => null) : null;
  };

  // ------------------------------------------------------------------ fulfilment
  /**
   * The single fulfilment path for marketplace orders (webhook, return-page poll, hold sweep). Idempotent: a paid order
   * stays paid, tickets are issued once, ledger entries have deterministic ids.
   */
  const fulfil = async (view: CheckoutSessionView, source: string): Promise<FulfilResult> => {
    if (!view.orderId) return 'unknown_order';
    const lockKey = `fulfil#${view.orderId}`;
    if (!(await store.claim(lockKey, 60))) return 'in_progress';
    try {
      const o = await store.getOrder(view.orderId);
      if (!o || !isMarketplaceOrder(o)) return 'unknown_order';
      if (paymentRef(o) !== view.id) {
        await flagIssue(o, 'session_mismatch', `session ${view.id} ≠ ${paymentRef(o)}`);
        return 'session_mismatch';
      }
      if (view.paymentStatus !== 'paid') return 'not_paid';
      if (o.status === 'refunded') return 'already_refunded';
      if (o.status === 'paid') {
        await recordSale(o, source); // completes the ledger if a previous run stopped half-way
        return 'already_paid';
      }
      if (view.currency !== o.currency.toUpperCase()) {
        await flagIssue(o, 'currency_mismatch', `${view.currency} ≠ ${o.currency}`);
        return 'currency_mismatch';
      }
      const preTax = view.amountTotal - view.amountTax;
      if (preTax !== o.expectedAmount || view.amountTax < 0) {
        await flagIssue(o, 'amount_mismatch', `charged ${view.amountTotal} incl. tax ${view.amountTax}; expected ${o.expectedAmount} before tax`);
        return 'amount_mismatch';
      }
      const patch: Partial<Order> = { paymentIntentId: view.paymentIntentId, tax: view.amountTax, total: view.amountTotal, paymentIssue: undefined };
      if (o.status === 'expired') {
        // Paid after the hold lapsed: keep the sale if the seats are still there, otherwise refund automatically.
        try {
          await store.reserveInventory(o.eventId, d.reservationsOf(o));
        } catch (err) {
          if (!(err instanceof SoldOutError)) throw err;
          return lateRefund({ ...o, ...patch }, source);
        }
        const paid = await d.markPaid(o, patch);
        await recordSale(paid, source);
        return 'late_fulfilled';
      }
      const paid = await d.markPaid(o, patch);
      await recordSale(paid, source);
      return 'fulfilled';
    } finally {
      await store.release(lockKey);
    }
  };

  const flagIssue = async (o: Order, reason: NonNullable<Order['paymentIssue']>['reason'], detail: string) => {
    console.error('payment rejected', reason, o.id, detail);
    if (o.paymentIssue?.reason === reason) return;
    await store.updateOrder({ ...o, paymentIssue: { reason, detail, at: now().toISOString() } });
  };

  const lateRefund = async (o: Order, source: string): Promise<FulfilResult> => {
    if (!o.paymentIntentId) throw new Error(`late payment without a PaymentIntent: ${o.id}`);
    // Throws on failure so the webhook is retried; the idempotency key makes retries safe.
    const r = await payments!.refundPayment({ paymentIntentId: o.paymentIntentId, idempotencyKey: `refund-late-${o.id}`, metadata: { orderId: o.id, reason: 'sold_out_after_expiry' } });
    const refunded: Order = { ...o, status: 'refunded', refundReason: 'sold_out_after_expiry', refundedAt: now().toISOString(), refundedAmount: o.total, checkoutUrl: undefined };
    await store.updateOrder(refunded);
    // Never earned by the organizer: recorded for audit only (the Stripe fee is a platform cost).
    await ledger({ id: `refund:${o.id}:late`, kind: 'refund', organizerId: o.organizerId!, eventId: o.eventId, orderId: o.id, amount: 0, grossAmount: o.total, currency: o.currency.toUpperCase(), createdBy: source, note: 'sold_out_after_expiry', stripe: { paymentIntentId: o.paymentIntentId, refundId: r.id } });
    await recordStripeFee(o, source);
    const e = await store.getEvent(o.eventId);
    if (e) {
      await d.notify(o.userId, 'order_refunded', 'Payment refunded', `Your checkout for ${e.title} expired and the tickets sold out, so we refunded ${formatAmount(o.total, o.currency)}.`, '/tickets');
      await d.sendEmail(o.buyerEmail, refundEmail(d.emailContext, refunded, e));
    }
    return 'late_refunded';
  };

  /** Hold lapsed / buyer cancelled: confirm if Stripe says paid, else expire the session and release the seats. */
  const expireOrder = async (o: Order): Promise<Order> => {
    if (o.status !== 'pending' || !payments) return o;
    if (o.paymentIssue) return o; // paid with a mismatch: left for an admin, seats stay held
    if (paymentRef(o)) {
      const sess = await stripeView(o);
      if (sess?.paymentStatus === 'paid') {
        await fulfil(sess, 'sweep');
        return (await store.getOrder(o.id)) ?? o;
      }
      if (sess?.status === 'open') {
        if (o.paymentFlow === 'payment_intent') await payments.cancelPaymentIntent(sess.id);
        else await payments.expireCheckout(sess.id);
      }
    }
    const fresh = await store.getOrder(o.id);
    if (!fresh || fresh.status !== 'pending') return fresh ?? o;
    await store.releaseInventory(o.eventId, d.reservationsOf(o));
    const expired: Order = { ...fresh, status: 'expired', checkoutUrl: undefined };
    await store.updateOrder(expired);
    return expired;
  };

  /** Return-page poll fallback: asks Stripe when the webhook hasn't confirmed yet. */
  const orderStatus = async (o: Order): Promise<OrderPaymentStatus> => {
    let cur = o;
    let checkout: OrderPaymentStatus['checkout'];
    if (cur.status === 'pending' && isMarketplaceOrder(cur) && paymentRef(cur) && payments) {
      const sess = await stripeView(cur);
      checkout = sess?.status;
      if (sess?.paymentStatus === 'paid') await fulfil(sess, 'stripe:poll');
      else if (sess?.status === 'expired' || (cur.expiresAt && Date.parse(cur.expiresAt) < now().getTime())) await expireOrder(cur);
      cur = (await store.getOrder(cur.id)) ?? cur;
    }
    return {
      orderId: cur.id,
      status: cur.status,
      paymentFlow: cur.paymentFlow ?? (cur.total > 0 ? 'hosted' : 'free'),
      checkout,
      currency: cur.currency,
      subtotal: cur.subtotal,
      fees: cur.fees,
      tax: cur.tax ?? 0,
      total: cur.total,
      ticketCount: cur.tickets.length,
      expiresAt: cur.status === 'pending' ? cur.expiresAt : undefined,
      refundReason: cur.refundReason,
    };
  };

  // ------------------------------------------------------------------ Connect
  const syncConnect = async (u: StoredUser, opts: { maxAgeMs?: number } = {}): Promise<ConnectSnapshot | null> => {
    if (!u.stripeAccountId || !payments) return u.stripeConnect ?? null;
    if (u.stripeConnect && opts.maxAgeMs && now().getTime() - Date.parse(u.stripeConnect.syncedAt) < opts.maxAgeMs) return u.stripeConnect;
    try {
      const a = await payments.connectAccount(u.stripeAccountId);
      return saveConnect(u.id, u.stripeAccountId, a);
    } catch (err) {
      console.warn('connect sync failed', u.id, err instanceof Error ? err.message : err);
      return u.stripeConnect ?? null;
    }
  };
  const saveConnect = async (userId: string, accountId: string, a: Awaited<ReturnType<Payments['connectAccount']>>) => {
    const snap: ConnectSnapshot = { accountId, kind: a.controller ? 'controller' : 'legacy', detailsSubmitted: a.detailsSubmitted, transfersActive: a.transfersActive, payoutsEnabled: a.payoutsEnabled, requirementsDue: a.requirementsDue, disabledReason: a.disabledReason, syncedAt: now().toISOString() };
    await store.updateUser(userId, { stripeConnect: snap });
    return snap;
  };

  // ------------------------------------------------------------------ payouts
  interface EventView {
    event: StoredEvent;
    entries: PaymentLedgerEntry[];
    row: EventPayout | null;
    organizer: StoredUser | null;
    row_: EventEarningsRow;
  }
  const payoutStatus = (e: StoredEvent, entries: PaymentLedgerEntry[], row: EventPayout | null, transfersActive: boolean, f: FinanceSettings): EventEarningsRow => {
    const b = eventLedgerBalance(entries);
    const eligibleAt = addUsBusinessDays(new Date(e.endsAt), f.payoutDelayBusinessDays);
    const t = now().getTime();
    let status: EventPayoutStatus;
    let holdReason: string | undefined;
    const held = !!row?.hold || e.status === 'cancelled' || b.held > 0;
    if (row?.state === 'transfer_pending') status = 'transfer_pending';
    else if (b.net < 0) status = 'owed';
    else if (held && (b.eligible > 0 || b.held > 0)) {
      status = 'on_hold';
      holdReason = row?.hold?.reason ?? (e.status === 'cancelled' ? 'Event cancelled' : 'Open dispute');
    } else if (b.eligible === 0) status = b.transferred > 0 ? 'transferred' : t < eligibleAt.getTime() ? 'pending' : 'nothing_due';
    else if (t < eligibleAt.getTime()) status = 'pending';
    else if (row?.state === 'failed') status = 'failed';
    else if (!transfersActive) status = 'onboarding_required';
    else status = 'eligible';
    const lastTransfer = [...entries].reverse().find((x) => x.kind === 'transfer');
    return {
      eventId: e.id,
      title: e.title,
      endsAt: e.endsAt,
      currency: MARKETPLACE_CURRENCY,
      gross: b.gross,
      refunds: b.refunded,
      fees: b.gross - b.earned,
      tax: b.taxCollected,
      held: b.held,
      net: b.earned - b.refunded - b.held - b.lost + b.adjustments,
      transferred: b.transferred,
      dueNow: b.eligible,
      status,
      eligibleOn: eligibleAt.toISOString(),
      holdReason,
      transferId: row?.transferId ?? lastTransfer?.stripe?.transferId,
      transferredAt: row?.transferredAt ?? lastTransfer?.createdAt,
      failureReason: row?.state === 'failed' ? row.failureReason : undefined,
    };
  };

  /** Every event with marketplace ledger activity (optionally one organizer's / one event). */
  const eventViews = async (f: FinanceSettings, filter: { organizerId?: string; eventId?: string } = {}): Promise<EventView[]> => {
    const entries = await store.listLedger(filter);
    const byEvent = new Map<string, PaymentLedgerEntry[]>();
    for (const x of entries) (byEvent.get(x.eventId) ?? byEvent.set(x.eventId, []).get(x.eventId)!).push(x);
    const rows = new Map((await store.listEventPayouts(filter.organizerId)).map((r) => [r.eventId, r]));
    // Events with a payout row (e.g. a hold placed before any sale) show up too.
    for (const r of rows.values()) if ((!filter.eventId || r.eventId === filter.eventId) && !byEvent.has(r.eventId)) byEvent.set(r.eventId, []);
    const users = new Map<string, StoredUser | null>();
    const out: EventView[] = [];
    for (const [eventId, list] of byEvent) {
      const event = await store.getEvent(eventId);
      if (!event) continue;
      if (!users.has(event.organizerId)) users.set(event.organizerId, await store.getUser(event.organizerId));
      const organizer = users.get(event.organizerId)!;
      const row = rows.get(eventId) ?? null;
      out.push({ event, entries: list, row, organizer, row_: payoutStatus(event, list, row, !!organizer?.stripeConnect?.transfersActive, f) });
    }
    return out.sort((a, b) => b.event.endsAt.localeCompare(a.event.endsAt));
  };

  const savePayout = async (cur: EventPayout | null, base: { eventId: string; organizerId: string }, patch: Partial<EventPayout>): Promise<EventPayout> => {
    const next: EventPayout = { eventId: base.eventId, organizerId: base.organizerId, currency: MARKETPLACE_CURRENCY, attempt: 0, ...(cur ?? {}), ...patch, updatedAt: now().toISOString(), version: (cur?.version ?? 0) + 1 };
    await store.putEventPayout(next);
    return next;
  };

  const completeTransfer = async (row: EventPayout, transfer: { id: string; amount: number }, actor: string) => {
    const done = await savePayout(row, row, { state: 'transferred', transferId: transfer.id, transferredAt: now().toISOString(), failureReason: undefined, pendingSince: undefined });
    await ledger({ id: `transfer:${transfer.id}`, kind: 'transfer', organizerId: row.organizerId, eventId: row.eventId, amount: -transfer.amount, currency: MARKETPLACE_CURRENCY, createdBy: actor, stripe: { transferId: transfer.id } });
    await audit({ actor, action: 'transfer', eventId: row.eventId, organizerId: row.organizerId, detail: { transferId: transfer.id, amount: transfer.amount, attempt: row.attempt } });
    const [org, e] = await Promise.all([store.getUser(row.organizerId), store.getEvent(row.eventId)]);
    if (org) {
      await d.notify(org.id, 'payout_sent', 'Payout sent 💸', `${formatAmount(transfer.amount, MARKETPLACE_CURRENCY)} for ${e?.title ?? 'your event'} is on its way to your Stripe account.`, '/payouts', 'organizer');
      await d.sendEmail(org.email, payoutEmail(d.emailContext, org.name, transfer.amount, MARKETPLACE_CURRENCY));
    }
    return done;
  };

  /** Resolves a transfer_pending row: find the transfer by transfer_group, else replay the same idempotency key. */
  const recoverPending = async (row: EventPayout, destination: string, actor: string): Promise<EventPayout> => {
    const found = (await payments!.listTransfersByGroup(transferGroup(row.eventId))).find((t) => t.metadata.eventId === row.eventId && t.metadata.attempt === String(row.attempt));
    if (found) return completeTransfer(row, found, actor);
    return sendTransfer(row, destination, actor);
  };

  const sendTransfer = async (row: EventPayout, destination: string, actor: string): Promise<EventPayout> => {
    try {
      const t = await payments!.createTransfer({
        amount: row.amount!,
        currency: MARKETPLACE_CURRENCY,
        destination,
        transferGroup: transferGroup(row.eventId),
        idempotencyKey: row.idempotencyKey!,
        metadata: { eventId: row.eventId, organizerId: row.organizerId, attempt: String(row.attempt), kind: 'event_payout' },
      });
      return await completeTransfer(row, t, actor);
    } catch (err) {
      if (err instanceof PaymentsError && !err.retryable) {
        const failed = await savePayout(row, row, { state: 'failed', failureReason: err.message, failedAt: now().toISOString(), pendingSince: undefined });
        await audit({ actor, action: 'transfer_failed', eventId: row.eventId, organizerId: row.organizerId, reason: err.message, detail: { attempt: row.attempt, amount: row.amount } });
        console.error('event payout failed', row.eventId, err.message);
        return failed;
      }
      // Unknown outcome: stay transfer_pending; recovery replays the SAME idempotency key.
      console.warn('event payout outcome unknown, will recover', row.eventId, err instanceof Error ? err.message : err);
      return row;
    }
  };

  /**
   * Pays one event (serialized per organizer). `mode`: auto (worker), release/retry (admin). Returns the row and status.
   */
  const payEvent = async (eventId: string, actor: string, mode: 'auto' | 'release' | 'retry' | 'recover'): Promise<{ result: 'transferred' | 'pending' | 'failed' | 'skipped' | 'busy'; status: EventPayoutStatus; row: EventPayout | null }> => {
    if (!payments) throw new ApiError(400, 'Stripe isn’t configured');
    const event = await store.getEvent(eventId);
    if (!event) throw new ApiError(404, 'Event not found');
    const lockKey = `payout-org#${event.organizerId}`;
    if (!(await store.claim(lockKey, 120))) return { result: 'busy', status: 'transfer_pending', row: await store.getEventPayout(eventId) };
    try {
      const f = await d.financeSettings();
      const organizer = await store.getUser(event.organizerId);
      const snap = organizer ? await syncConnect(organizer, { maxAgeMs: 60_000 }) : null;
      let row = await store.getEventPayout(eventId);
      const destination = organizer?.stripeAccountId;
      if (row?.state === 'transfer_pending') {
        if (!destination) return { result: 'skipped', status: 'transfer_pending', row };
        if (mode === 'auto' || (mode === 'recover' && now().getTime() - Date.parse(row.pendingSince ?? row.updatedAt) < PENDING_RECOVERY_MS)) return { result: 'pending', status: 'transfer_pending', row };
        row = await recoverPending(row, destination, actor);
        return { result: row.state === 'transferred' ? 'transferred' : row.state === 'failed' ? 'failed' : 'pending', status: row.state === 'transferred' ? 'transferred' : row.state === 'failed' ? 'failed' : 'transfer_pending', row };
      }
      const entries = await store.listLedger({ eventId });
      const view = payoutStatus(event, entries, row, !!snap?.transfersActive, f);
      const payable = view.status === 'eligible' || (view.status === 'failed' && mode !== 'recover');
      if (!payable || !destination || view.dueNow <= 0) return { result: 'skipped', status: view.status, row };
      if (mode === 'auto' && view.status === 'failed' && (row!.attempt >= MAX_AUTO_ATTEMPTS || now().getTime() - Date.parse(row!.failedAt ?? row!.updatedAt) < FAILED_AUTO_RETRY_MS)) return { result: 'skipped', status: view.status, row };
      const attempt = (row?.attempt ?? 0) + 1;
      // Record the attempt BEFORE calling Stripe so a crash in between is recoverable.
      row = await savePayout(row, { eventId, organizerId: event.organizerId }, { state: 'transfer_pending', attempt, amount: view.dueNow, idempotencyKey: `event-payout-${eventId}-${attempt}`, pendingSince: now().toISOString(), failureReason: undefined, transferId: undefined });
      row = await sendTransfer(row, destination, actor);
      return { result: row.state === 'transferred' ? 'transferred' : row.state === 'failed' ? 'failed' : 'pending', status: row.state === 'transferred' ? 'transferred' : row.state === 'failed' ? 'failed' : 'transfer_pending', row };
    } finally {
      await store.release(lockKey);
    }
  };

  /** Worker entry point (every minute; does real work at most every ~5 minutes unless forced). */
  const runPayouts = async (opts: { force?: boolean } = {}) => {
    const out = { ran: false, transferred: 0, failed: 0, pending: 0, recovered: 0 };
    if (!payments) return out;
    if (!opts.force && !(await store.claim('payouts-runner', 290))) return out;
    out.ran = true;
    const f = await d.financeSettings();
    // 1. Recover transfer attempts whose outcome is unknown (crash / timeout between our record and Stripe's answer).
    for (const r of await store.listEventPayouts()) {
      if (r.state !== 'transfer_pending' || now().getTime() - Date.parse(r.pendingSince ?? r.updatedAt) < PENDING_RECOVERY_MS) continue;
      const res = await payEvent(r.eventId, 'worker:payouts', 'recover').catch((err) => (console.error('payout recovery failed', r.eventId, err), null));
      if (res?.result === 'transferred') out.recovered++;
    }
    // 2. Automatic transfers (off by default: admins release events manually).
    if (f.autoPayouts) {
      for (const v of await eventViews(f)) {
        if (v.row_.status !== 'eligible' && v.row_.status !== 'failed') continue;
        const res = await payEvent(v.event.id, 'worker:payouts', 'auto').catch((err) => (console.error('auto payout failed', v.event.id, err), null));
        if (res?.result === 'transferred') out.transferred++;
        else if (res?.result === 'failed') out.failed++;
        else if (res?.result === 'pending') out.pending++;
      }
    }
    return out;
  };

  // ------------------------------------------------------------------ webhooks
  const orderForPaymentIntent = async (pi?: string) => {
    if (!pi || !payments) return null;
    const ch = await payments.paymentCharge(pi).catch(() => null);
    const o = ch?.metadata.orderId ? await store.getOrder(ch.metadata.orderId) : null;
    return o && isMarketplaceOrder(o) && o.paymentIntentId === pi ? o : null;
  };

  /** Handles marketplace events. Returns false for events that belong to the legacy flows (hosted Checkout, ads). */
  const handleEvent = async (ev: StripeEvent): Promise<{ handled: boolean; result?: string }> => {
    const obj = ev.data.object;
    switch (ev.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
      case 'checkout.session.async_payment_failed':
      case 'checkout.session.expired': {
        const orderId = (obj.metadata?.orderId ?? obj.client_reference_id) as string | undefined;
        const o = orderId ? await store.getOrder(orderId) : null;
        if (!o || !isMarketplaceOrder(o)) return { handled: false };
        if (ev.type === 'checkout.session.async_payment_failed' || ev.type === 'checkout.session.expired') {
          if (o.stripeSessionId === obj.id) await expireOrder(o);
          return { handled: true, result: 'expired' };
        }
        // Fulfil only once the money is in (payment_status paid), per Stripe's fulfilment guidance.
        const result = await fulfil({ id: obj.id, status: obj.status, paymentStatus: obj.payment_status, currency: String(obj.currency ?? '').toUpperCase(), amountTotal: Number(obj.amount_total ?? 0), amountTax: Number(obj.total_details?.amount_tax ?? 0), paymentIntentId: typeof obj.payment_intent === 'string' ? obj.payment_intent : obj.payment_intent?.id, orderId }, 'stripe:webhook');
        if (result === 'in_progress') throw new Error('fulfilment in progress; retry');
        return { handled: true, result };
      }
      case 'payment_intent.succeeded': {
        // App Payment Sheet orders are fulfilled here; web (elements) orders are fulfilled from their Checkout Session.
        const o = obj.metadata?.orderId ? await store.getOrder(obj.metadata.orderId as string) : null;
        if (!o || o.paymentFlow !== 'payment_intent') return { handled: !!o && isMarketplaceOrder(o) };
        const result = await fulfil(intentAsView(paymentIntentView(obj)), 'stripe:webhook');
        if (result === 'in_progress') throw new Error('fulfilment in progress; retry');
        return { handled: true, result };
      }
      case 'payment_intent.canceled': {
        const o = obj.metadata?.orderId ? await store.getOrder(obj.metadata.orderId as string) : null;
        if (!o || o.paymentFlow !== 'payment_intent') return { handled: !!o && isMarketplaceOrder(o) };
        if (o.paymentIntentId === obj.id) await expireOrder(o);
        return { handled: true, result: 'expired' };
      }
      case 'charge.updated': {
        const o = obj.metadata?.orderId ? await store.getOrder(obj.metadata.orderId as string) : null;
        if (!o || !isMarketplaceOrder(o)) return { handled: false };
        if (typeof obj.balance_transaction === 'string' && payments) {
          const { fee } = await payments.balanceTransactionFee(obj.balance_transaction);
          await recordStripeFee(o, 'stripe:webhook', { chargeId: obj.id, fee, balanceTransactionId: obj.balance_transaction });
        }
        return { handled: true };
      }
      case 'charge.dispute.created':
      case 'charge.dispute.closed': {
        const o = await orderForPaymentIntent(obj.payment_intent as string | undefined);
        if (!o) return { handled: false };
        const holdId = `dispute:${obj.id}:hold`;
        const base = { organizerId: o.organizerId!, eventId: o.eventId, orderId: o.id, currency: o.currency.toUpperCase(), createdBy: 'stripe:webhook', stripe: { disputeId: obj.id as string, chargeId: obj.charge as string, paymentIntentId: o.paymentIntentId, eventId: ev.id } };
        const share = o.organizerShare ?? o.subtotal;
        const held = Math.min(share, Math.round((share * Number(obj.amount ?? o.total)) / Math.max(1, o.total)));
        if (ev.type === 'charge.dispute.created') {
          await ledger({ ...base, id: holdId, kind: 'dispute_hold', amount: -held, grossAmount: Number(obj.amount ?? 0) });
          console.warn('dispute opened: event payout on hold', o.eventId, obj.id);
          return { handled: true, result: 'held' };
        }
        const hold = (await store.listLedger({ eventId: o.eventId })).find((x) => x.id === holdId);
        const amount = hold ? -hold.amount : held;
        await ledger({ ...base, id: `dispute:${obj.id}:released`, kind: 'dispute_released', amount });
        if (obj.status === 'lost') await ledger({ ...base, id: `dispute:${obj.id}:lost`, kind: 'dispute_lost', amount: -amount, grossAmount: Number(obj.amount ?? 0) });
        return { handled: true, result: String(obj.status) };
      }
      case 'transfer.reversed': {
        const eventId = obj.metadata?.eventId as string | undefined;
        const organizerId = obj.metadata?.organizerId as string | undefined;
        if (!eventId || !organizerId) return { handled: false };
        const prior = (await store.listLedger({ eventId })).filter((x) => x.kind === 'transfer_reversal' && x.stripe?.transferId === obj.id).reduce((n, x) => n + x.amount, 0);
        const delta = Number(obj.amount_reversed ?? 0) - prior;
        if (delta > 0) await ledger({ id: `trrev:${obj.id}:${obj.amount_reversed}`, kind: 'transfer_reversal', organizerId, eventId, amount: delta, currency: MARKETPLACE_CURRENCY, createdBy: 'stripe:webhook', stripe: { transferId: obj.id, eventId: ev.id } });
        return { handled: true };
      }
      case 'transfer.created':
      case 'transfer.updated': {
        // Confirms a transfer_pending row whose API response was lost.
        const eventId = obj.metadata?.eventId as string | undefined;
        if (!eventId || obj.metadata?.kind !== 'event_payout') return { handled: false };
        const row = await store.getEventPayout(eventId);
        if (row?.state === 'transfer_pending' && String(row.attempt) === obj.metadata.attempt) await completeTransfer(row, { id: obj.id, amount: obj.amount }, 'stripe:webhook').catch((err) => (err instanceof ConflictError ? undefined : Promise.reject(err)));
        return { handled: true };
      }
      case 'account.updated': {
        const organizerId = obj.metadata?.organizerId as string | undefined;
        const u = organizerId ? await store.getUser(organizerId) : null;
        if (!u || u.stripeAccountId !== obj.id) return { handled: false };
        await saveConnect(u.id, obj.id, accountView(obj));
        return { handled: true };
      }
      case 'payout.failed': {
        // Connected account's bank payout failed (Connect endpoint): tell the organizer to fix their bank details.
        const acct = ev.account;
        if (!acct) return { handled: false };
        const u = (await store.listUsers()).find((x) => x.stripeAccountId === acct);
        if (u) await d.notify(u.id, 'payout_sent', 'Bank payout failed', 'Stripe couldn’t pay out to your bank account. Open Payouts to update your bank details.', '/payouts', 'organizer');
        return { handled: true };
      }
    }
    return { handled: false };
  };

  // ------------------------------------------------------------------ routes
  const register = (app: Hono<Env>) => {
    /** Organizer: per-event earnings and payout status for the marketplace (USD) flow. */
    app.get('/organizer/earnings', async (c) => {
      const u = d.requireOrganizer(c);
      const f = await d.financeSettings();
      const snap = await syncConnect(u, { maxAgeMs: 60_000 });
      const views = await eventViews(f, { organizerId: u.id });
      const events = views.map((v) => payoutStatus(v.event, v.entries, v.row, !!snap?.transfersActive, f));
      const totals = { gross: 0, refunds: 0, fees: 0, tax: 0, held: 0, net: 0, transferred: 0, dueNow: 0 };
      for (const r of events) for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += r[k];
      const out: OrganizerEarnings = { currency: MARKETPLACE_CURRENCY, events, totals, onboarding: onboardingView(snap), settings: { payoutDelayBusinessDays: f.payoutDelayBusinessDays, autoPayouts: f.autoPayouts } };
      return c.json(out);
    });

    /** Organizer: embedded onboarding (Connect.js). Creates the connected account on first use. */
    app.post('/organizer/payouts/account-session', async (c) => {
      const u = d.requireOrganizer(c);
      d.requireVerified(u);
      if (!payments) throw new ApiError(400, 'Payouts aren’t available yet.');
      let accountId = u.stripeAccountId;
      if (!accountId) {
        accountId = (await payments.createRecipientAccount({ email: u.email, businessName: u.organizerName!, organizerId: u.id })).id;
        await store.updateUser(u.id, { stripeAccountId: accountId });
      }
      const s = await payments.createAccountSession(accountId).catch((err) => {
        throw new ApiError(400, `Stripe couldn’t start onboarding: ${err instanceof Error ? err.message : 'unknown error'}`);
      });
      const snap = await syncConnect({ ...u, stripeAccountId: accountId });
      const out: AccountSessionResult = { clientSecret: s.clientSecret, expiresAt: s.expiresAt, accountId, publishableKey: payments.publishableKey, components: ['account_onboarding', 'notification_banner', 'payouts', 'account_management'], onboarding: onboardingView(snap) };
      return c.json(out);
    });

    const adminRows = async (q: { status?: EventPayoutStatus; organizerId?: string; eventId?: string }) => {
      const f = await d.financeSettings();
      const rows: AdminPayoutEventRow[] = (await eventViews(f, { organizerId: q.organizerId, eventId: q.eventId })).map((v) => ({
        ...v.row_,
        organizerId: v.event.organizerId,
        organizerName: v.organizer?.organizerName ?? v.event.organizerName,
        attempt: v.row?.attempt ?? 0,
        pendingSince: v.row?.state === 'transfer_pending' ? v.row.pendingSince : undefined,
        destination: v.organizer?.stripeAccountId,
        transfersActive: !!v.organizer?.stripeConnect?.transfersActive,
      }));
      return q.status ? rows.filter((r) => r.status === q.status) : rows;
    };

    app.get('/admin/payouts/events', async (c) => {
      d.requireAdmin(c);
      return c.json(await adminRows(parse(AdminPayoutEventsQuery, c.req.query())));
    });
    app.get('/admin/payouts/audit', async (c) => {
      d.requireAdmin(c);
      return c.json(await store.listPaymentAudit(c.req.query('eventId') || undefined));
    });

    const adminAction = (action: 'hold' | 'release' | 'retry') =>
      app.post(`/admin/payouts/events/:eventId/${action}`, async (c) => {
        const me = d.requireAdmin(c);
        const { reason } = parse(PayoutActionInput, await body(c));
        const eventId = c.req.param('eventId')!;
        const e = await store.getEvent(eventId);
        if (!e) throw new ApiError(404, 'Event not found');
        const row = await store.getEventPayout(eventId);
        await audit({ actor: me.email, action, eventId, organizerId: e.organizerId, reason });
        if (action === 'hold') {
          if (row?.state === 'transfer_pending') throw new ApiError(409, 'A transfer for this event is in progress. Try again in a few minutes.');
          await savePayout(row, { eventId, organizerId: e.organizerId }, { hold: { reason, by: me.email, at: now().toISOString() } });
        } else if (action === 'release') {
          if (row?.hold) await savePayout(row, row, { hold: undefined });
          // Release = approve: transfer now if the event is otherwise eligible.
          await payEvent(eventId, me.email, 'release');
        } else {
          if (row?.state !== 'failed' && row?.state !== 'transfer_pending') throw new ApiError(409, 'Only failed or stuck transfers can be retried');
          await payEvent(eventId, me.email, 'retry');
        }
        const [out] = await adminRows({ eventId });
        return c.json(out ?? null);
      });
    adminAction('hold');
    adminAction('release');
    adminAction('retry');

    /** Admin: manual ledger adjustment (credit or debit an organizer for an event), audited. */
    app.post('/admin/ledger/adjustments', async (c) => {
      const me = d.requireAdmin(c);
      const input = parse(LedgerAdjustmentEntryInput, await body(c));
      const e = await store.getEvent(input.eventId);
      if (!e) throw new ApiError(404, 'Event not found');
      const entry: PaymentLedgerEntry = { id: `adj:${newId()}`, kind: 'adjustment', organizerId: e.organizerId, eventId: e.id, amount: input.amount, currency: MARKETPLACE_CURRENCY, note: input.reason, createdAt: now().toISOString(), createdBy: me.email };
      await store.putLedgerEntry(entry);
      await audit({ actor: me.email, action: 'adjustment', eventId: e.id, organizerId: e.organizerId, reason: input.reason, detail: { amount: input.amount, entryId: entry.id } });
      return c.json(entry, 201);
    });

    /** Admin: ledger CSV export, from ≤ createdAt < to (ISO dates or timestamps). */
    app.get('/admin/ledger/export', async (c) => {
      d.requireAdmin(c);
      const iso = (s: string | undefined) => {
        if (!s) return undefined;
        const t = Date.parse(s);
        if (Number.isNaN(t)) throw new ApiError(400, 'Use ISO dates for from/to (e.g. 2026-12-01)');
        return new Date(t).toISOString();
      };
      const entries = await store.listLedger({ from: iso(c.req.query('from')), to: iso(c.req.query('to')) });
      const cols = ['id', 'createdAt', 'kind', 'organizerId', 'eventId', 'orderId', 'amount', 'currency', 'grossAmount', 'checkoutSessionId', 'paymentIntentId', 'chargeId', 'refundId', 'disputeId', 'transferId', 'balanceTransactionId', 'createdBy', 'note'] as const;
      const lines = [cols.join(',')];
      for (const x of entries) {
        const r: Record<(typeof cols)[number], unknown> = { ...x, ...(x.stripe ?? {}), amount: x.amount, grossAmount: x.grossAmount } as never;
        lines.push(cols.map((k) => csvCell(r[k])).join(','));
      }
      c.header('content-type', 'text/csv; charset=utf-8');
      c.header('content-disposition', `attachment; filename="starticks-ledger-${(c.req.query('from') ?? 'all').slice(0, 10)}.csv"`);
      return c.body(lines.join('\n') + '\n');
    });
  };

  /** What Starticks owes organizers on marketplace events (positive nets not yet transferred). */
  const liability = async () => {
    const byEvent = new Map<string, PaymentLedgerEntry[]>();
    for (const x of await store.listLedger()) (byEvent.get(x.eventId) ?? byEvent.set(x.eventId, []).get(x.eventId)!).push(x);
    let owed = 0;
    for (const list of byEvent.values()) owed += eventLedgerBalance(list).eligible;
    return owed;
  };

  return { register, liability, fulfil, expireOrder, orderStatus, handleEvent, runPayouts, payEvent, syncConnect, recordRefund, taxFor, startCheckout, startPaymentSheet };
}

export type Marketplace = ReturnType<typeof createMarketplace>;
