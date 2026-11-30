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
}

export interface StripeEvent {
  id: string;
  type: string;
  data: { object: Record<string, any> };
}

export class PaymentsError extends Error {}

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
  constructor(private key: () => Promise<string>, private webhookSecret: () => Promise<string>, mode: 'test' | 'live') {
    this.mode = mode;
  }

  private async call<T>(method: 'GET' | 'POST', path: string, params?: Record<string, unknown>, idempotencyKey?: string): Promise<T> {
    const body = params ? form(params) : undefined;
    const url = `https://api.stripe.com/v1${path}${method === 'GET' && body ? `?${body}` : ''}`;
    const res = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${await this.key()}`,
        'content-type': 'application/x-www-form-urlencoded',
        'stripe-version': '2025-03-31.basil',
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
      },
      body: method === 'POST' ? body : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new PaymentsError(json?.error?.message ?? `Stripe ${res.status}`);
    return json as T;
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
  async createConnectAccount(o: { email: string; businessName: string; organizerId: string }) {
    return this.call<{ id: string }>(
      'POST',
      '/accounts',
      {
        type: 'express',
        country: 'US',
        email: o.email,
        business_profile: { name: o.businessName, product_description: 'Event tickets sold on Starticks' },
        capabilities: { transfers: { requested: true } },
        metadata: { organizerId: o.organizerId },
      },
      `connect-${o.organizerId}`,
    );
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
    if (!verifyStripeSignature(payload, header, await this.webhookSecret())) throw new PaymentsError('Invalid Stripe signature');
    return JSON.parse(payload) as StripeEvent;
  }
}

/** In-memory stand-in for tests and local development (no network). */
export class FakePayments implements Payments {
  readonly mode = 'test' as const;
  sessions = new Map<string, { orderId: string; amount: number; url: string; successUrl: string; cancelUrl: string }>();
  /** When set (local dev), checkout URLs point at the API's pretend checkout page instead of a dummy host. */
  constructor(private devCheckoutBase?: string) {}
  refunds: { paymentIntentId: string; amount?: number }[] = [];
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
}
