import { createHmac, timingSafeEqual } from 'node:crypto';

export interface CheckoutLine {
  name: string;
  description?: string;
  unitAmount: number;
  quantity: number;
}

export interface Payments {
  readonly mode: 'test' | 'live';
  createCheckout(o: {
    orderId: string;
    currency: string;
    lines: CheckoutLine[];
    customerEmail: string;
    successUrl: string;
    cancelUrl: string;
    expiresAt: Date;
  }): Promise<{ id: string; url: string }>;
  expireCheckout(sessionId: string): Promise<void>;
  /** Current state of a Checkout session, used to avoid cancelling an order whose payment webhook hasn't arrived yet. */
  getCheckout(sessionId: string): Promise<{ paid: boolean; paymentIntentId?: string }>;
  refund(paymentIntentId: string, amount?: number): Promise<{ id: string }>;
  createConnectAccount(o: { email: string; businessName: string; organizerId: string }): Promise<{ id: string }>;
  onboardingLink(accountId: string, returnUrl: string, refreshUrl: string): Promise<{ url: string }>;
  accountStatus(accountId: string): Promise<{ detailsSubmitted: boolean; payoutsEnabled: boolean; transfersActive: boolean }>;
  transfer(o: { amount: number; currency: string; destination: string; payoutId: string }): Promise<{ id: string }>;
  /** Verifies the Stripe-Signature header and returns the parsed event (throws when invalid). */
  verifyWebhook(payload: string, signatureHeader: string | undefined): Promise<StripeEvent>;

  // ----- Marketplace (API 2026-11-18.endive) -----
  /** Stripe.js publishable key for the custom checkout and Connect.js (absent locally without Stripe). */
  readonly publishableKey?: string;
  /** Checkout Session with ui_mode 'elements' (custom checkout), Starticks liable for tax. */
  createElementsCheckout(o: ElementsCheckoutInput): Promise<{ id: string; clientSecret: string; expiresAt: number }>;
  retrieveCheckoutSession(sessionId: string): Promise<CheckoutSessionView>;
  /** PaymentIntent for the app's native Payment Sheet (Apple Pay / Google Pay / card). `amount` already includes `tax`. */
  createPaymentIntent(o: PaymentIntentInput): Promise<{ id: string; clientSecret: string }>;
  retrievePaymentIntent(id: string): Promise<PaymentIntentView>;
  /** Cancels an unpaid PaymentIntent (already canceled / succeeded is not an error). */
  cancelPaymentIntent(id: string): Promise<void>;
  /** The platform Stripe account behind the configured key (admin "Stripe connection" panel). Read-only. */
  platformAccount(): Promise<StripePlatformAccount>;
  /** Stripe Tax Location (type performance) for a venue. Idempotent per venue fingerprint. */
  createTaxLocation(o: { key: string; line1?: string; city?: string; state?: string; postalCode: string; country: string; description?: string }): Promise<{ id: string }>;
  /** A manual, tax-exclusive Stripe Tax Rate for the admin's flat sales-tax rate (used while Stripe Tax is off). */
  createTaxRate(o: { percentageBps: number; displayName: string }): Promise<{ id: string }>;
  /** Refund with an explicit idempotency key (e.g. refund-late-<orderId>). */
  refundPayment(o: { paymentIntentId: string; amount?: number; idempotencyKey: string; metadata?: Record<string, string> }): Promise<{ id: string }>;
  /** Charge + processing fee of a PaymentIntent (fee absent until Stripe settles the balance transaction). */
  paymentCharge(paymentIntentId: string): Promise<{ chargeId?: string; fee?: number; balanceTransactionId?: string; metadata: Record<string, string> }>;
  balanceTransactionFee(balanceTransactionId: string): Promise<{ fee: number }>;
  /** Connected account with controller properties (platform pays fees and owns losses, Express dashboard, Stripe collects requirements). */
  createRecipientAccount(o: { email: string; businessName: string; organizerId: string }): Promise<{ id: string }>;
  connectAccount(accountId: string): Promise<ConnectAccountView>;
  createAccountSession(accountId: string): Promise<{ clientSecret: string; expiresAt: number }>;
  createTransfer(o: { amount: number; currency: string; destination: string; transferGroup: string; idempotencyKey: string; metadata: Record<string, string> }): Promise<{ id: string; amount: number }>;
  listTransfersByGroup(transferGroup: string): Promise<{ id: string; amount: number; destination: string; metadata: Record<string, string>; reversed: boolean }[]>;
}

export interface ElementsCheckoutInput {
  orderId: string;
  eventId: string;
  organizerId: string;
  currency: string;
  /** taxRateId: a manual Stripe Tax Rate (admin flat rate) applied when Stripe Tax is off. */
  lines: (CheckoutLine & { taxCode?: string; performanceLocation?: string; taxRateId?: string })[];
  customerEmail: string;
  returnUrl: string;
  expiresAt: Date;
  automaticTax: boolean;
  transferGroup: string;
}

export interface PaymentIntentInput {
  orderId: string;
  eventId: string;
  organizerId: string;
  currency: string;
  /** Total to charge (subtotal + fees + flat tax), minor units. */
  amount: number;
  /** Tax included in `amount` (stored in metadata so fulfilment can check the pre-tax amount). */
  tax: number;
  customerEmail: string;
  description: string;
  transferGroup: string;
}

export interface PaymentIntentView {
  id: string;
  status: string;
  amount: number;
  currency: string;
  orderId?: string;
  tax: number;
}

export function paymentIntentView(obj: Record<string, any>): PaymentIntentView {
  return { id: obj.id, status: obj.status, amount: Number(obj.amount ?? 0), currency: String(obj.currency ?? '').toUpperCase(), orderId: obj.metadata?.orderId ?? undefined, tax: Number(obj.metadata?.tax ?? 0) };
}

/** The parts of a Checkout Session fulfilment needs (normalised from the API object or a webhook payload). */
export interface CheckoutSessionView {
  id: string;
  status: 'open' | 'complete' | 'expired';
  paymentStatus: 'paid' | 'unpaid' | 'no_payment_required';
  currency: string;
  amountTotal: number;
  amountTax: number;
  paymentIntentId?: string;
  orderId?: string;
}

export function sessionView(obj: Record<string, any>): CheckoutSessionView {
  return {
    id: obj.id,
    status: obj.status,
    paymentStatus: obj.payment_status,
    currency: String(obj.currency ?? '').toUpperCase(),
    amountTotal: Number(obj.amount_total ?? 0),
    amountTax: Number(obj.total_details?.amount_tax ?? 0),
    paymentIntentId: typeof obj.payment_intent === 'string' ? obj.payment_intent : (obj.payment_intent?.id ?? undefined),
    orderId: obj.metadata?.orderId ?? obj.client_reference_id ?? undefined,
  };
}

export interface ConnectAccountView {
  detailsSubmitted: boolean;
  transfersActive: boolean;
  payoutsEnabled: boolean;
  requirementsDue: string[];
  disabledReason?: string;
  controller: boolean;
}

export function accountView(a: Record<string, any>): ConnectAccountView {
  const req = a.requirements ?? {};
  return {
    detailsSubmitted: !!a.details_submitted,
    transfersActive: a.capabilities?.transfers === 'active',
    payoutsEnabled: !!a.payouts_enabled,
    requirementsDue: [...new Set<string>([...(req.past_due ?? []), ...(req.currently_due ?? [])])],
    disabledReason: req.disabled_reason ?? undefined,
    // Accounts created with controller properties report type 'none'; older ones keep their legacy type.
    controller: !['express', 'custom', 'standard'].includes(a.type),
  };
}

/** Pinned for all new (marketplace) requests. Legacy hosted Checkout calls stay on LEGACY_STRIPE_VERSION. */
export const STRIPE_VERSION = '2026-11-18.endive';
export const LEGACY_STRIPE_VERSION = '2025-03-31.basil';
/** Tags custom-checkout sessions in the Dashboard (Stripe asks for an 8-letter random suffix). */
export const INTEGRATION_IDENTIFIER = 'starticks_web_elements_qkzmwpta';

export interface StripeEvent {
  id: string;
  type: string;
  /** Connected account the event happened on (Connect endpoint events only). */
  account?: string;
  data: { object: Record<string, any> };
}

export interface StripePlatformAccount {
  id: string;
  name?: string;
  email?: string;
  country?: string;
  defaultCurrency?: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  currentlyDue: string[];
  pastDue: string[];
  disabledReason?: string;
  tax?: { status?: string; headOffice: boolean; registrations: string[]; error?: string };
}

export class PaymentsError extends Error {
  /** True when the outcome is unknown (network error, 5xx, 429): retry with the SAME idempotency key. */
  constructor(message: string, readonly retryable = false, readonly code?: string) {
    super(message);
  }
}

/** Flattens nested params into Stripe's form encoding: a[b][0][c]=v */
function form(params: Record<string, unknown>, prefix = '', out: string[] = []): string {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => (typeof item === 'object' ? form(item as Record<string, unknown>, `${key}[${i}]`, out) : out.push(`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(String(item))}`)));
    else if (typeof v === 'object') form(v as Record<string, unknown>, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.join('&');
}

/** Pure check of a Stripe-Signature header (t=…,v1=…) against the endpoint secret, with a 5-minute replay window. */
export function verifyStripeSignature(payload: string, header: string | undefined, secret: string, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]).filter((p) => p.length === 2));
  const t = Number(parts.t);
  if (!t || Math.abs(nowSec - t) > toleranceSec) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${payload}`).digest();
  return header
    .split(',')
    .filter((p) => p.startsWith('v1='))
    .some((p) => {
      const sig = Buffer.from(p.slice(3), 'hex');
      return sig.length === expected.length && timingSafeEqual(sig, expected);
    });
}

/** Minimal Stripe REST client (fetch + form encoding): no SDK, no extra bundle weight in the Lambda. */
export class StripePayments implements Payments {
  readonly mode: 'test' | 'live';
  readonly publishableKey?: string;
  /**
   * @param webhookSecrets platform endpoint secret first; the Connect endpoint's secret (connected-account events) second.
   */
  constructor(private key: () => Promise<string>, private webhookSecret: () => Promise<string>, mode: 'test' | 'live', opts: { publishableKey?: string; connectWebhookSecret?: () => Promise<string> } = {}) {
    this.mode = mode;
    this.publishableKey = opts.publishableKey;
    this.connectWebhookSecret = opts.connectWebhookSecret;
  }
  private connectWebhookSecret?: () => Promise<string>;

  private async call<T>(method: 'GET' | 'POST', path: string, params?: Record<string, unknown>, idempotencyKey?: string, version = LEGACY_STRIPE_VERSION): Promise<T> {
    const body = params ? form(params) : undefined;
    const url = `https://api.stripe.com/v1${path}${method === 'GET' && body ? `?${body}` : ''}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          authorization: `Bearer ${await this.key()}`,
          'content-type': 'application/x-www-form-urlencoded',
          'stripe-version': version,
          ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
        },
        body: method === 'POST' ? body : undefined,
      });
    } catch (err) {
      throw new PaymentsError(`Stripe unreachable: ${err instanceof Error ? err.message : 'network error'}`, true);
    }
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new PaymentsError(json?.error?.message ?? `Stripe ${res.status}`, res.status >= 500 || res.status === 429, json?.error?.code);
    return json as T;
  }
  /** New requests: pinned to STRIPE_VERSION per request. */
  private v2026<T>(method: 'GET' | 'POST', path: string, params?: Record<string, unknown>, idempotencyKey?: string) {
    return this.call<T>(method, path, params, idempotencyKey, STRIPE_VERSION);
  }

  async createCheckout(o: Parameters<Payments['createCheckout']>[0]) {
    const s = await this.call<{ id: string; url: string }>(
      'POST',
      '/checkout/sessions',
      {
        mode: 'payment',
        customer_email: o.customerEmail,
        client_reference_id: o.orderId,
        success_url: o.successUrl,
        cancel_url: o.cancelUrl,
        expires_at: Math.floor(o.expiresAt.getTime() / 1000),
        metadata: { orderId: o.orderId },
        payment_intent_data: { metadata: { orderId: o.orderId } },
        line_items: o.lines.map((l) => ({
          quantity: l.quantity,
          price_data: { currency: o.currency.toLowerCase(), unit_amount: l.unitAmount, product_data: { name: l.name, description: l.description } },
        })),
      },
      `checkout-${o.orderId}`,
    );
    return { id: s.id, url: s.url };
  }
  async expireCheckout(sessionId: string) {
    await this.call('POST', `/checkout/sessions/${sessionId}/expire`).catch(() => undefined); // already expired/complete is fine
  }
  async getCheckout(sessionId: string) {
    const sess = await this.call<any>('GET', `/checkout/sessions/${sessionId}`);
    return { paid: sess.payment_status === 'paid' || sess.payment_status === 'no_payment_required', paymentIntentId: (sess.payment_intent as string) ?? undefined };
  }
  async refund(paymentIntentId: string, amount?: number) {
    return this.call<{ id: string }>('POST', '/refunds', { payment_intent: paymentIntentId, amount }, `refund-${paymentIntentId}-${amount ?? 'full'}`);
  }
  /** Hosted-link fallback: same account shape as the embedded flow (controller properties, never the legacy `type`). */
  async createConnectAccount(o: { email: string; businessName: string; organizerId: string }) {
    return this.createRecipientAccount(o);
  }
  async onboardingLink(accountId: string, returnUrl: string, refreshUrl: string) {
    return this.call<{ url: string }>('POST', '/account_links', { account: accountId, type: 'account_onboarding', return_url: returnUrl, refresh_url: refreshUrl });
  }
  async accountStatus(accountId: string) {
    const a = await this.call<any>('GET', `/accounts/${accountId}`);
    return { detailsSubmitted: !!a.details_submitted, payoutsEnabled: !!a.payouts_enabled, transfersActive: a.capabilities?.transfers === 'active' };
  }
  async transfer(o: { amount: number; currency: string; destination: string; payoutId: string }) {
    return this.call<{ id: string }>(
      'POST',
      '/transfers',
      { amount: o.amount, currency: o.currency.toLowerCase(), destination: o.destination, metadata: { payoutId: o.payoutId } },
      `transfer-${o.payoutId}`,
    );
  }
  async verifyWebhook(payload: string, header: string | undefined) {
    const ok = verifyStripeSignature(payload, header, await this.webhookSecret()) || (!!this.connectWebhookSecret && verifyStripeSignature(payload, header, await this.connectWebhookSecret()));
    if (!ok) throw new PaymentsError('Invalid Stripe signature');
    return JSON.parse(payload) as StripeEvent;
  }

  // ----- Marketplace (2026-11-18.endive) -----
  async createElementsCheckout(o: ElementsCheckoutInput) {
    const s = await this.v2026<{ id: string; client_secret: string; expires_at: number }>(
      'POST',
      '/checkout/sessions',
      {
        ui_mode: 'elements',
        mode: 'payment',
        customer_email: o.customerEmail,
        client_reference_id: o.orderId,
        return_url: o.returnUrl,
        expires_at: Math.floor(o.expiresAt.getTime() / 1000),
        integration_identifier: INTEGRATION_IDENTIFIER,
        metadata: { orderId: o.orderId, eventId: o.eventId, organizerId: o.organizerId, flow: 'elements' },
        payment_intent_data: { transfer_group: o.transferGroup, metadata: { orderId: o.orderId, eventId: o.eventId, organizerId: o.organizerId } },
        automatic_tax: o.automaticTax ? { enabled: true, liability: { type: 'self' } } : undefined,
        line_items: o.lines.map((l) => ({
          quantity: l.quantity,
          tax_rates: !o.automaticTax && l.taxRateId ? [l.taxRateId] : undefined,
          price_data: {
            currency: o.currency.toLowerCase(),
            unit_amount: l.unitAmount,
            tax_behavior: o.automaticTax ? 'exclusive' : undefined,
            product_data: {
              name: l.name,
              description: l.description,
              tax_details: o.automaticTax && l.taxCode ? { tax_code: l.taxCode, performance_location: l.performanceLocation } : undefined,
            },
          },
        })),
      },
      `elements-checkout-${o.orderId}`,
    );
    return { id: s.id, clientSecret: s.client_secret, expiresAt: s.expires_at };
  }
  async platformAccount(): Promise<StripePlatformAccount> {
    const a = await this.v2026<any>('GET', '/account');
    const tax = await this.v2026<any>('GET', '/tax/settings').catch((e: Error) => ({ error: e.message }));
    const regs = await this.v2026<any>('GET', '/tax/registrations', { limit: 100, status: 'active' }).catch(() => ({ data: [] }));
    return {
      id: a.id,
      name: a.business_profile?.name ?? a.settings?.dashboard?.display_name ?? undefined,
      email: a.email ?? undefined,
      country: a.country,
      defaultCurrency: a.default_currency,
      chargesEnabled: !!a.charges_enabled,
      payoutsEnabled: !!a.payouts_enabled,
      detailsSubmitted: !!a.details_submitted,
      currentlyDue: a.requirements?.currently_due ?? [],
      pastDue: a.requirements?.past_due ?? [],
      disabledReason: a.requirements?.disabled_reason ?? undefined,
      tax: {
        status: (tax as any).status,
        headOffice: !!(tax as any).head_office,
        registrations: ((regs as any).data ?? []).map((r: any) => (r.country === 'US' ? `US-${r.country_options?.us?.state ?? ''}` : r.country)),
        error: (tax as any).error,
      },
    };
  }
  async createPaymentIntent(o: PaymentIntentInput) {
    const pi = await this.v2026<{ id: string; client_secret: string }>(
      'POST',
      '/payment_intents',
      {
        amount: o.amount,
        currency: o.currency.toLowerCase(),
        automatic_payment_methods: { enabled: true },
        receipt_email: o.customerEmail,
        description: o.description,
        transfer_group: o.transferGroup,
        metadata: { orderId: o.orderId, eventId: o.eventId, organizerId: o.organizerId, flow: 'payment_intent', tax: String(o.tax) },
      },
      `payment-sheet-${o.orderId}`,
    );
    return { id: pi.id, clientSecret: pi.client_secret };
  }
  async retrievePaymentIntent(id: string) {
    return paymentIntentView(await this.v2026<Record<string, any>>('GET', `/payment_intents/${encodeURIComponent(id)}`));
  }
  async cancelPaymentIntent(id: string) {
    await this.v2026('POST', `/payment_intents/${encodeURIComponent(id)}/cancel`).catch(() => undefined); // already canceled/succeeded is fine
  }
  async retrieveCheckoutSession(sessionId: string) {
    return sessionView(await this.v2026<Record<string, any>>('GET', `/checkout/sessions/${encodeURIComponent(sessionId)}`));
  }
  async createTaxRate(o: { percentageBps: number; displayName: string }) {
    return this.v2026<{ id: string }>(
      'POST',
      '/tax_rates',
      { display_name: o.displayName.slice(0, 50), percentage: (o.percentageBps / 100).toFixed(4), inclusive: false, description: 'Starticks admin flat sales tax' },
      `taxrate-${o.percentageBps}-${o.displayName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`,
    );
  }
  async createTaxLocation(o: { key: string; line1?: string; city?: string; state?: string; postalCode: string; country: string; description?: string }) {
    return this.v2026<{ id: string }>(
      'POST',
      '/tax/locations',
      { type: 'performance', description: o.description, address: { line1: o.line1 || undefined, city: o.city || undefined, state: o.state || undefined, postal_code: o.postalCode, country: o.country } },
      `taxloc-${o.key}`,
    );
  }
  async refundPayment(o: { paymentIntentId: string; amount?: number; idempotencyKey: string; metadata?: Record<string, string> }) {
    return this.v2026<{ id: string }>('POST', '/refunds', { payment_intent: o.paymentIntentId, amount: o.amount, metadata: o.metadata }, o.idempotencyKey);
  }
  async paymentCharge(paymentIntentId: string) {
    const pi = await this.v2026<any>('GET', `/payment_intents/${encodeURIComponent(paymentIntentId)}`, { expand: ['latest_charge.balance_transaction'] });
    const ch = pi.latest_charge && typeof pi.latest_charge === 'object' ? pi.latest_charge : undefined;
    const bt = ch?.balance_transaction && typeof ch.balance_transaction === 'object' ? ch.balance_transaction : undefined;
    return { chargeId: ch?.id ?? (typeof pi.latest_charge === 'string' ? pi.latest_charge : undefined), fee: bt?.fee, balanceTransactionId: bt?.id, metadata: pi.metadata ?? {} };
  }
  async balanceTransactionFee(balanceTransactionId: string) {
    const bt = await this.v2026<{ fee: number }>('GET', `/balance_transactions/${encodeURIComponent(balanceTransactionId)}`);
    return { fee: bt.fee };
  }
  async createRecipientAccount(o: { email: string; businessName: string; organizerId: string }) {
    return this.v2026<{ id: string }>(
      'POST',
      '/accounts',
      {
        country: 'US',
        email: o.email,
        controller: { fees: { payer: 'application' }, losses: { payments: 'application' }, requirement_collection: 'stripe', stripe_dashboard: { type: 'express' } },
        capabilities: { transfers: { requested: true } },
        business_profile: { name: o.businessName, product_description: 'Event tickets sold on Starticks' },
        metadata: { organizerId: o.organizerId },
      },
      `connect-recipient-${o.organizerId}`,
    );
  }
  async connectAccount(accountId: string) {
    return accountView(await this.v2026<Record<string, any>>('GET', `/accounts/${encodeURIComponent(accountId)}`));
  }
  async createAccountSession(accountId: string) {
    const s = await this.v2026<{ client_secret: string; expires_at: number }>('POST', '/account_sessions', {
      account: accountId,
      components: {
        account_onboarding: { enabled: true, features: { external_account_collection: true } },
        notification_banner: { enabled: true, features: { external_account_collection: true } },
        payouts: { enabled: true, features: { external_account_collection: true, edit_payout_schedule: false, instant_payouts: false, standard_payouts: false } },
        account_management: { enabled: true, features: { external_account_collection: true } },
      },
    });
    return { clientSecret: s.client_secret, expiresAt: s.expires_at };
  }
  async createTransfer(o: { amount: number; currency: string; destination: string; transferGroup: string; idempotencyKey: string; metadata: Record<string, string> }) {
    const t = await this.v2026<{ id: string; amount: number }>(
      'POST',
      '/transfers',
      { amount: o.amount, currency: o.currency.toLowerCase(), destination: o.destination, transfer_group: o.transferGroup, metadata: o.metadata },
      o.idempotencyKey,
    );
    return { id: t.id, amount: t.amount };
  }
  async listTransfersByGroup(transferGroup: string) {
    const r = await this.v2026<{ data: any[] }>('GET', '/transfers', { transfer_group: transferGroup, limit: 100 });
    return r.data.map((t) => ({ id: t.id, amount: t.amount, destination: typeof t.destination === 'string' ? t.destination : t.destination?.id, metadata: t.metadata ?? {}, reversed: !!t.reversed }));
  }
}

/** In-memory stand-in for tests and local development (no network). */
export class FakePayments implements Payments {
  readonly mode = 'test' as const;
  sessions = new Map<string, { orderId: string; amount: number; url: string; successUrl: string; cancelUrl: string }>();
  /** When set (local dev), checkout URLs point at the API's pretend checkout page instead of a dummy host. */
  constructor(private devCheckoutBase?: string) {}
  refunds: { paymentIntentId: string; amount?: number; key?: string; id?: string }[] = [];
  transfers: { amount: number; destination: string }[] = [];
  accounts = new Map<string, { active: boolean }>();
  failTransfers = false;
  private n = 0;
  async createCheckout(o: Parameters<Payments['createCheckout']>[0]) {
    const id = `cs_test_${++this.n}`;
    const url = this.devCheckoutBase ? `${this.devCheckoutBase}/dev-checkout/${id}` : `https://checkout.stripe.test/${id}`;
    this.sessions.set(id, { orderId: o.orderId, amount: o.lines.reduce((s, l) => s + l.unitAmount * l.quantity, 0), url, successUrl: o.successUrl, cancelUrl: o.cancelUrl });
    return { id, url };
  }
  /** Session ids marked as paid at Stripe whose webhook "hasn't arrived" (tests the cancel race). */
  paidSessions = new Set<string>();
  async expireCheckout() {}
  async getCheckout(sessionId: string) {
    return { paid: this.paidSessions.has(sessionId), paymentIntentId: this.paidSessions.has(sessionId) ? `pi_${sessionId}` : undefined };
  }
  async refund(paymentIntentId: string, amount?: number) {
    this.refunds.push({ paymentIntentId, amount });
    return { id: `re_${++this.n}` };
  }
  async createConnectAccount() {
    const id = `acct_test_${++this.n}`;
    this.accounts.set(id, { active: false });
    return { id };
  }
  async onboardingLink(accountId: string) {
    return { url: `https://connect.stripe.test/${accountId}` };
  }
  async accountStatus(accountId: string) {
    const a = this.accounts.get(accountId);
    return { detailsSubmitted: !!a?.active, payoutsEnabled: !!a?.active, transfersActive: !!a?.active };
  }
  async transfer(o: { amount: number; destination: string }) {
    if (this.failTransfers) throw new PaymentsError('Insufficient funds in Stripe balance');
    this.transfers.push(o);
    return { id: `tr_${++this.n}` };
  }
  async verifyWebhook(payload: string) {
    return JSON.parse(payload) as StripeEvent;
  }

  // ----- Marketplace fakes -----
  readonly publishableKey = undefined;
  elements = new Map<string, { input: ElementsCheckoutInput; status: 'open' | 'complete' | 'expired'; paymentStatus: 'paid' | 'unpaid'; amountTotal: number; amountTax: number; paymentIntentId?: string }>();
  taxLocations: { key: string; postalCode: string; id: string }[] = [];
  accountSessions: string[] = [];
  /** Transfers by idempotency key: replaying a key returns the original transfer, like Stripe. */
  transfersByKey = new Map<string, { id: string; amount: number; destination: string; transferGroup: string; metadata: Record<string, string> }>();
  /** Next transfer calls fail: 'network' = unknown outcome (retryable), 'declined' = Stripe error. Consumed per call. */
  transferFailures: ('network' | 'declined' | 'network_after_create')[] = [];
  /** Processing fee the fake balance transactions report (null = not settled yet). */
  fakeStripeFee: number | null = 59;
  paymentIntentMeta = new Map<string, Record<string, string>>();
  async createElementsCheckout(o: ElementsCheckoutInput) {
    const id = `cs_test_el_${++this.n}`;
    const amountTotal = o.lines.reduce((s, l) => s + l.unitAmount * l.quantity, 0);
    // Manual tax rates (admin flat rate): Stripe adds the tax on top of each line.
    const amountTax = o.automaticTax ? 0 : o.lines.reduce((s, l) => s + (l.taxRateId ? Math.round(l.unitAmount * l.quantity * (this.taxRates.get(l.taxRateId) ?? 0) / 10_000) : 0), 0);
    this.elements.set(id, { input: o, status: 'open', paymentStatus: 'unpaid', amountTotal: amountTotal + amountTax, amountTax });
    return { id, clientSecret: `${id}_secret_fake`, expiresAt: Math.floor(o.expiresAt.getTime() / 1000) };
  }
  /** Simulates the buyer paying: Stripe adds `tax` on top. Returns the session object a webhook would carry. */
  completeElements(sessionId: string, o: { tax?: number; amountTotal?: number; currency?: string } = {}) {
    const s = this.elements.get(sessionId);
    if (!s) throw new PaymentsError('No such checkout session');
    s.status = 'complete';
    s.paymentStatus = 'paid';
    if (o.tax !== undefined) {
      s.amountTotal = o.amountTotal ?? s.amountTotal - s.amountTax + o.tax;
      s.amountTax = o.tax;
    } else if (o.amountTotal !== undefined) s.amountTotal = o.amountTotal;
    s.paymentIntentId = `pi_${sessionId}`;
    this.paymentIntentMeta.set(s.paymentIntentId, { orderId: s.input.orderId, eventId: s.input.eventId, organizerId: s.input.organizerId });
    return {
      id: sessionId,
      object: 'checkout.session',
      status: s.status,
      payment_status: s.paymentStatus,
      currency: (o.currency ?? s.input.currency).toLowerCase(),
      amount_total: s.amountTotal,
      total_details: { amount_tax: s.amountTax },
      payment_intent: s.paymentIntentId,
      client_reference_id: s.input.orderId,
      metadata: { orderId: s.input.orderId, eventId: s.input.eventId, organizerId: s.input.organizerId, flow: 'elements' },
    };
  }
  async platformAccount(): Promise<StripePlatformAccount> {
    return { id: 'acct_fake_platform', name: 'Starticks (local test)', country: 'US', defaultCurrency: 'usd', chargesEnabled: true, payoutsEnabled: true, detailsSubmitted: true, currentlyDue: [], pastDue: [], tax: { status: 'active', headOffice: true, registrations: [] } };
  }
  intents = new Map<string, { input: PaymentIntentInput; status: string }>();
  /** Next createPaymentIntent call fails (e.g. a restricted key without PaymentIntents write). */
  failPaymentIntent = false;
  async createPaymentIntent(o: PaymentIntentInput) {
    if (this.failPaymentIntent) {
      this.failPaymentIntent = false;
      throw new PaymentsError('The provided key does not have the required permissions');
    }
    const id = `pi_test_sheet_${++this.n}`;
    this.intents.set(id, { input: o, status: 'requires_payment_method' });
    return { id, clientSecret: `${id}_secret_fake` };
  }
  async retrievePaymentIntent(id: string): Promise<PaymentIntentView> {
    const p = this.intents.get(id);
    if (!p) throw new PaymentsError('No such payment intent');
    return { id, status: p.status, amount: p.input.amount, currency: p.input.currency.toUpperCase(), orderId: p.input.orderId, tax: p.input.tax };
  }
  async cancelPaymentIntent(id: string) {
    const p = this.intents.get(id);
    if (p && p.status !== 'succeeded') p.status = 'canceled';
  }
  /** Simulates the buyer paying in the Payment Sheet. Returns the PaymentIntent object a webhook would carry. */
  completePaymentIntent(id: string, o: { amount?: number } = {}) {
    const p = this.intents.get(id);
    if (!p) throw new PaymentsError('No such payment intent');
    p.status = 'succeeded';
    if (o.amount !== undefined) p.input = { ...p.input, amount: o.amount };
    const meta = { orderId: p.input.orderId, eventId: p.input.eventId, organizerId: p.input.organizerId, flow: 'payment_intent', tax: String(p.input.tax) };
    this.paymentIntentMeta.set(id, meta);
    return { id, object: 'payment_intent', status: 'succeeded', amount: p.input.amount, currency: p.input.currency.toLowerCase(), metadata: meta };
  }
  async retrieveCheckoutSession(sessionId: string): Promise<CheckoutSessionView> {
    const s = this.elements.get(sessionId);
    if (!s) throw new PaymentsError('No such checkout session');
    return { id: sessionId, status: s.status, paymentStatus: s.paymentStatus, currency: s.input.currency.toUpperCase(), amountTotal: s.amountTotal, amountTax: s.amountTax, paymentIntentId: s.paymentIntentId, orderId: s.input.orderId };
  }
  taxRates = new Map<string, number>();
  async createTaxRate(o: { percentageBps: number }) {
    const id = `txr_test_${o.percentageBps}`;
    this.taxRates.set(id, o.percentageBps);
    return { id };
  }
  async createTaxLocation(o: { key: string; postalCode: string }) {
    const found = this.taxLocations.find((t) => t.key === o.key);
    if (found) return { id: found.id };
    const id = `taxloc_test_${++this.n}`;
    this.taxLocations.push({ key: o.key, postalCode: o.postalCode, id });
    return { id };
  }
  async refundPayment(o: { paymentIntentId: string; amount?: number; idempotencyKey: string }) {
    const prior = this.refunds.find((r) => r.key === o.idempotencyKey);
    if (prior?.id) return { id: prior.id };
    const id = `re_${++this.n}`;
    this.refunds.push({ paymentIntentId: o.paymentIntentId, amount: o.amount, key: o.idempotencyKey, id });
    return { id };
  }
  async paymentCharge(paymentIntentId: string) {
    return { chargeId: `ch_${paymentIntentId}`, fee: this.fakeStripeFee ?? undefined, balanceTransactionId: this.fakeStripeFee === null ? undefined : `txn_${paymentIntentId}`, metadata: this.paymentIntentMeta.get(paymentIntentId) ?? {} };
  }
  async balanceTransactionFee() {
    return { fee: this.fakeStripeFee ?? 0 };
  }
  async createRecipientAccount() {
    return this.createConnectAccount();
  }
  async connectAccount(accountId: string): Promise<ConnectAccountView> {
    const a = this.accounts.get(accountId);
    return { detailsSubmitted: !!a?.active, transfersActive: !!a?.active, payoutsEnabled: !!a?.active, requirementsDue: a?.active ? [] : ['external_account', 'individual.verification.document'], controller: true };
  }
  async createAccountSession(accountId: string) {
    this.accountSessions.push(accountId);
    return { clientSecret: `accs_secret_${accountId}_${++this.n}`, expiresAt: Math.floor(Date.now() / 1000) + 3600 };
  }
  async createTransfer(o: { amount: number; currency: string; destination: string; transferGroup: string; idempotencyKey: string; metadata: Record<string, string> }) {
    const replay = this.transfersByKey.get(o.idempotencyKey);
    const failure = this.transferFailures.shift();
    if (replay) return { id: replay.id, amount: replay.amount };
    if (failure === 'network') throw new PaymentsError('Stripe unreachable: socket hang up', true);
    if (failure === 'declined') throw new PaymentsError('Insufficient funds in Stripe balance', false, 'balance_insufficient');
    const t = { id: `tr_${++this.n}`, amount: o.amount, destination: o.destination, transferGroup: o.transferGroup, metadata: o.metadata };
    this.transfersByKey.set(o.idempotencyKey, t);
    this.transfers.push({ amount: o.amount, destination: o.destination });
    // Created at Stripe, but the response never reached us (crash/timeout after the call).
    if (failure === 'network_after_create') throw new PaymentsError('Stripe unreachable: response lost', true);
    return { id: t.id, amount: t.amount };
  }
  async listTransfersByGroup(transferGroup: string) {
    return [...this.transfersByKey.values()].filter((t) => t.transferGroup === transferGroup).map((t) => ({ id: t.id, amount: t.amount, destination: t.destination, metadata: t.metadata, reversed: false }));
  }
}
