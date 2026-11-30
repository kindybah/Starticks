import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  AD_CHANNELS,
  DEFAULT_PACKAGES,
  DEFAULT_PLACEMENTS,
  allocatePackage,
  deriveFunds,
  isMetaChannel,
  packagePrice,
  type AdActivity,
  type AdCampaign,
  type AdChannel,
  type AdPackage,
  type AdPayment,
  type AdsControls,
  type CampaignFunds,
  type ChannelState,
  type ChannelStatus,
  type LedgerEntry,
  type PackageSnapshot,
  type PlacementConfig,
  type ProviderHealth,
  type ReportSnapshot,
} from '@starticks/shared';
import { ApiError } from '../http';
import { newId } from '../ids';
import type { Payments } from '../payments';
import type { AdJob, AdJobType, AuditEntry } from '../store/ads-types';
import { ConflictError, type Store, type StoredEvent } from '../store/types';
import { MetaError, MetaProvider, type MetaObjects, type MetaSpec } from './meta';

/* ============================================================================ Config */

export interface AdsFlags {
  enabled: boolean;
  /** Package checkout in Stripe LIVE mode (test mode is always allowed). */
  liveCharges: boolean;
  /** Real Graph API calls (otherwise the in-memory fixture). */
  metaLive: boolean;
  /** Meta Pixel + Conversions API (also needs visitor consent). */
  pixel: boolean;
  /** Use Meta split tests for experiments when available. */
  metaSplitTests: boolean;
  /**
   * Allow the in-memory Meta fixture to stand in for Meta when metaLive is off (tests and local dev only). In production
   * this is false, so social channels are simply unavailable until ADS_META_LIVE is turned on.
   */
  metaFixture: boolean;
}
export const DEFAULT_FLAGS: AdsFlags = { enabled: true, liveCharges: false, metaLive: false, pixel: false, metaSplitTests: false, metaFixture: true };

export interface AdsDeps {
  store: Store;
  payments?: Payments;
  now: () => Date;
  secret: string;
  flags: AdsFlags;
  meta: MetaProvider;
  site: string;
  organizerSite: string;
  api: string;
  settlementDays: number;
  notify: (userId: string, kind: 'new_sale' | 'event_published', title: string, body: string, link?: string, app?: 'web' | 'organizer' | 'admin') => Promise<void>;
}

const CONTROLS_KEY = 'ads-controls';
const PLACEMENTS_KEY = 'ads-placements';
const HEALTH_KEY = 'ads-provider-health';
const SEEDED_KEY = 'ads-packages-seeded';
const META_LAG_HOURS = 6; // conservative planning value until verified (docs/META_RESEARCH.md)
const SYNC_EVERY_MS = 30 * 60_000;

export const microsFromCents = (c: number) => c * 10_000;

/* ============================================================================ Signing */

export class Signer {
  constructor(private key: string) {}
  sign(payload: Record<string, unknown>): string {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const mac = createHmac('sha256', this.key).update(body).digest('base64url').slice(0, 32);
    return `${body}.${mac}`;
  }
  verify<T>(token: string): T | null {
    const [body, mac] = token.split('.');
    if (!body || !mac) return null;
    const expected = createHmac('sha256', this.key).update(body).digest('base64url').slice(0, 32);
    const a = Buffer.from(mac);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try {
      return JSON.parse(Buffer.from(body, 'base64url').toString()) as T;
    } catch {
      return null;
    }
  }
}

/* ============================================================================ Engine */

export class AdsEngine {
  readonly signer: Signer;
  constructor(readonly d: AdsDeps) {
    this.signer = new Signer(d.secret);
  }
  get store() {
    return this.d.store.ads;
  }
  iso() {
    return this.d.now().toISOString();
  }

  /* ---------------------------------------------------------------- Settings */

  async controls(): Promise<AdsControls> {
    return (await this.d.store.getMeta<AdsControls>(CONTROLS_KEY)) ?? { killed: { starticks: false, facebook: false, instagram: false }, updatedAt: this.iso(), updatedBy: 'system' };
  }
  async placements(): Promise<PlacementConfig[]> {
    return (await this.d.store.getMeta<PlacementConfig[]>(PLACEMENTS_KEY)) ?? DEFAULT_PLACEMENTS;
  }
  async setPlacements(p: PlacementConfig[], actor: string, reason?: string) {
    const before = await this.placements();
    await this.d.store.putMeta(PLACEMENTS_KEY, p);
    await this.audit(actor, 'ops', 'placements.update', 'placements', before, p, reason);
  }

  /** Engaging a kill switch blocks activation and stops delivery on that channel. */
  async setControls(killed: AdsControls['killed'], actor: string, reason?: string) {
    const before = await this.controls();
    const next: AdsControls = { killed, updatedAt: this.iso(), updatedBy: actor };
    await this.d.store.putMeta(CONTROLS_KEY, next);
    await this.audit(actor, 'ops', 'kill_switch.update', 'controls', before.killed, killed, reason);
    for (const ch of AD_CHANNELS) {
      if (!killed[ch] || before.killed[ch]) continue;
      for (const c of await this.store.listAllCampaigns()) {
        const st = c.channels.find((x) => x.channel === ch);
        if (!st || !['active', 'ready', 'pending_review', 'provisioning'].includes(st.status)) continue;
        await this.mutate(c.id, (cur) => {
          this.setChannel(cur, ch, ch === 'starticks' ? { status: 'paused', reason: 'Paused by Starticks while we check delivery on this channel.' } : { status: 'pause_requested', reason: 'Paused by Starticks while we check delivery on this channel.' });
        });
        if (isMetaChannel(ch)) await this.enqueue('pause', c.id, ch);
        await this.activity(c, 'system', 'override', `${label(ch)} paused by Starticks (delivery switch)`);
      }
    }
    return next;
  }

  /* ---------------------------------------------------------------- Packages */

  async packages(): Promise<AdPackage[]> {
    let all = await this.store.listPackages();
    if (!all.length && !(await this.d.store.getMeta(SEEDED_KEY))) {
      for (const p of DEFAULT_PACKAGES) await this.store.putPackage(this.packageVersion(p, 1, 'system'));
      await this.d.store.putMeta(SEEDED_KEY, { at: this.iso() });
      all = await this.store.listPackages();
    }
    return all;
  }
  packageVersion(p: AdPackage | (typeof DEFAULT_PACKAGES)[number], version: number, by: string): AdPackage {
    return { ...p, id: `${p.key}@${version}`, version, priceCents: packagePrice(p), termsVersion: `${p.key}-v${version}`, createdAt: this.iso(), createdBy: by } as AdPackage;
  }
  /** Latest version of each package. */
  async latestPackages(includeInactive = false) {
    const byKey = new Map<string, AdPackage>();
    for (const p of await this.packages()) if ((byKey.get(p.key)?.version ?? 0) < p.version) byKey.set(p.key, p);
    return [...byKey.values()].filter((p) => includeInactive || p.active).sort((a, b) => a.position - b.position);
  }
  async snapshot(key: string, priceCents?: number): Promise<PackageSnapshot> {
    const p = (await this.latestPackages()).find((x) => x.key === key);
    if (!p) throw new ApiError(400, 'That package isn’t available');
    if (p.pricing === 'from' && priceCents !== undefined && (priceCents < p.priceCents || (p.maxPriceCents && priceCents > p.maxPriceCents)))
      throw new ApiError(400, `Choose a budget between ${dollars(p.priceCents)} and ${dollars(p.maxPriceCents ?? priceCents)}`);
    const a = allocatePackage(p, priceCents);
    return {
      packageId: p.id,
      key: p.key,
      version: p.version,
      name: p.name,
      priceCents: a.total,
      currency: p.currency,
      allocation: { starticks: a.starticks, meta: a.meta, facebook: 0, instagram: 0, fee: a.fee },
      features: [...p.features],
      channels: [...p.channels],
      unusedMedia: p.unusedMedia,
      termsVersion: p.termsVersion,
      termsText: p.termsText,
      purchasedAt: this.iso(),
    };
  }

  /* ---------------------------------------------------------------- Persistence helpers */

  /** Read-modify-write with optimistic locking and retries. */
  async mutate(id: string, fn: (c: AdCampaign) => void | Promise<void>): Promise<AdCampaign> {
    for (let attempt = 0; ; attempt++) {
      const cur = await this.store.getCampaign(id);
      if (!cur) throw new ApiError(404, 'Campaign not found');
      await fn(cur);
      cur.version += 1;
      cur.updatedAt = this.iso();
      try {
        await this.store.putCampaign(cur);
        return cur;
      } catch (e) {
        if (e instanceof ConflictError && attempt < 5) continue;
        throw e;
      }
    }
  }
  setChannel(c: AdCampaign, ch: AdChannel, patch: Partial<ChannelState>) {
    const st = c.channels.find((x) => x.channel === ch);
    if (!st) return;
    Object.assign(st, patch, { updatedAt: this.iso() });
    if (patch.status && !('reason' in patch) && !['rejected', 'error'].includes(patch.status)) delete st.reason;
    if (patch.status && !('action' in patch)) delete st.action;
    c.status = this.parentStatus(c);
  }
  /** Parent status follows channels once delivery is under way. */
  parentStatus(c: AdCampaign): AdCampaign['status'] {
    if (['draft', 'awaiting_payment', 'canceled'].includes(c.status)) return c.status;
    const on = c.channels.filter((x) => x.enabled);
    if (c.status === 'ended' || on.every((x) => ['ended'].includes(x.status))) return c.endedAt ? 'ended' : c.status;
    if (on.some((x) => x.status === 'active' || x.status === 'pause_requested')) return c.status === 'paused' ? 'paused' : 'active';
    if (c.status === 'paused') return 'paused';
    if (on.every((x) => x.status === 'rejected')) return 'rejected';
    if (on.some((x) => x.status === 'pending_review') && on.every((x) => ['pending_review', 'rejected', 'draft'].includes(x.status))) return 'in_review';
    if (on.some((x) => ['ready', 'provisioning'].includes(x.status))) return Date.parse(c.schedule.start) > this.d.now().getTime() ? 'scheduled' : 'active';
    return c.status;
  }

  async activity(c: Pick<AdCampaign, 'id' | 'orgId'>, actor: string, kind: AdActivity['kind'], summary: string, detail?: Record<string, unknown>) {
    await this.store.putActivity({ id: newId(), campaignId: c.id, orgId: c.orgId, at: this.iso(), actor, kind, summary, detail });
  }
  async audit(actor: string, permission: string | undefined, action: string, target: string, before?: unknown, after?: unknown, reason?: string) {
    const a: AuditEntry = { id: newId(), at: this.iso(), actor, permission, action, target, before, after, reason };
    await this.store.putAudit(a);
  }

  async ledger(c: AdCampaign, e: Omit<LedgerEntry, 'id' | 'campaignId' | 'orgId' | 'currency' | 'createdAt' | 'createdBy'> & { createdBy?: string }) {
    return this.store.addLedger({ id: newId(), campaignId: c.id, orgId: c.orgId, currency: 'USD', createdAt: this.iso(), ...e, createdBy: e.createdBy ?? 'system' });
  }

  /** Funds with an estimate of Meta spend not yet reported (spend rate × hours since the last report). */
  async funds(c: AdCampaign): Promise<CampaignFunds> {
    const entries = await this.store.listLedger(c.id);
    const est: Partial<Record<AdChannel, number>> = {};
    const snaps = await this.store.listSnapshots(c.id);
    for (const ch of c.channels) {
      if (!isMetaChannel(ch.channel) || ch.status !== 'active') continue;
      const latest = latestSnapshots(snaps.filter((s) => s.channel === ch.channel));
      const recent = latest.slice(-3);
      if (!recent.length) continue;
      const perHour = recent.reduce((n, s) => n + s.metrics.spendCents, 0) / (recent.length * 24);
      const lastDayEnd = Date.parse(`${recent[recent.length - 1]!.date}T23:59:59Z`);
      const hours = Math.max(0, (this.d.now().getTime() - lastDayEnd) / 3_600_000) + META_LAG_HOURS;
      est[ch.channel] = Math.round(perHour * Math.min(hours, 48));
    }
    if (c.funding.model === 'postpaid') {
      // Postpaid: the authorised cap acts as the reserve.
      const posted = entries.filter((e) => e.type === 'media_spend').reduce((n, e) => n + e.amountCents, 0);
      return { currency: 'USD', paid: 0, fees: 0, channels: [{ channel: 'starticks', approved: c.funding.capCents, posted, estimatedUnposted: 0, remaining: Math.max(0, c.funding.capCents - posted), released: 0, overage: 0 }], refunded: 0, credits: 0, pendingSettlement: 0, available: Math.max(0, c.funding.capCents - posted) };
    }
    return deriveFunds(entries, est);
  }

  /* ---------------------------------------------------------------- Jobs */

  async enqueue(type: AdJobType, campaignId: string, channel?: AdChannel, opts: { runAt?: Date; state?: Record<string, unknown> } = {}) {
    const id = `${type}:${campaignId}:${channel ?? 'all'}`;
    const existing = await this.store.getJob(id);
    if (existing && (existing.status === 'pending' || existing.status === 'running')) {
      const runAt = (opts.runAt ?? this.d.now()).toISOString();
      if (existing.status === 'pending' && runAt < existing.runAt) await this.store.putJob({ ...existing, runAt, updatedAt: this.iso() });
      return existing;
    }
    const job: AdJob = { id, type, campaignId, channel, status: 'pending', runAt: (opts.runAt ?? this.d.now()).toISOString(), attempts: 0, state: opts.state ?? existing?.state ?? {}, createdAt: this.iso(), updatedAt: this.iso() };
    await this.store.putJob(job);
    return job;
  }

  /** Runs due jobs (the worker calls this every minute; tests call it directly). */
  async runJobs(limit = 25): Promise<{ ran: number; failed: number }> {
    let ran = 0;
    let failed = 0;
    for (const job of await this.store.listDueJobs(this.iso(), limit)) {
      ran++;
      const running: AdJob = { ...job, status: 'running', attempts: job.attempts + 1, updatedAt: this.iso() };
      await this.store.putJob(running);
      try {
        const next = await this.handle(running);
        await this.store.putJob({ ...running, status: next?.reschedule ? 'pending' : 'done', runAt: next?.reschedule ? next.reschedule.toISOString() : running.runAt, state: next?.state ?? running.state, attempts: next?.reschedule && next.resetAttempts ? 0 : running.attempts, updatedAt: this.iso() });
      } catch (err) {
        const e = err instanceof MetaError ? err : new MetaError('unknown', err instanceof Error ? err.message : String(err));
        const transient = e.kind === 'rate_limit' || e.kind === 'timeout' || e.kind === 'transient' || (e.kind === 'unknown' && running.attempts < 5);
        await this.recordProviderError(e);
        if (transient) {
          const backoff = e.retryAfterMs ?? Math.min(3_600_000, 30_000 * 2 ** (running.attempts - 1)) * (0.8 + Math.random() * 0.4);
          await this.store.putJob({ ...running, status: 'pending', runAt: new Date(this.d.now().getTime() + backoff).toISOString(), lastError: { at: this.iso(), code: e.code, message: e.message, transient: true }, updatedAt: this.iso() });
          if (e.kind === 'rate_limit')
            await this.mutate(running.campaignId, (c) => {
              for (const st of c.channels.filter((x) => x.enabled && isMetaChannel(x.channel) && (!running.channel || x.channel === running.channel))) st.reason = 'Meta is limiting requests right now. We’ll retry automatically.';
            }).catch(() => undefined);
        } else {
          failed++;
          await this.store.putJob({ ...running, status: 'failed', lastError: { at: this.iso(), code: e.code, message: e.message, transient: false }, updatedAt: this.iso() });
          const affected = running.channel
            ? [running.channel]
            : ['provision', 'sync', 'activate', 'stop', 'update_budget'].includes(running.type)
              ? ((await this.store.getCampaign(running.campaignId))?.channels.filter((x) => x.enabled && isMetaChannel(x.channel) && !['ended', 'rejected', 'draft'].includes(x.status)).map((x) => x.channel) ?? [])
              : [];
          for (const channel of affected) {
            const reason =
              e.kind === 'auth'
                ? 'Starticks’ connection to Meta needs to be renewed. Our team has been alerted; you don’t need to do anything.'
                : e.kind === 'validation'
                  ? `Meta didn’t accept this ad: ${e.message}`
                  : 'Something went wrong delivering this ad. Our team has been alerted.';
            const c = await this.mutate(running.campaignId, (cc) => this.setChannel(cc, channel, { status: 'error', reason, action: e.kind === 'validation' ? 'Edit the ad and submit it again, or contact support.' : undefined })).catch(() => null);
            if (c) await this.activity(c, 'meta', 'provider_error', `${label(channel)}: ${reason}`, { code: e.code, job: running.type });
          }
        }
      }
    }
    return { ran, failed };
  }

  async recordProviderError(e: MetaError) {
    const h = await this.health();
    await this.d.store.putMeta<Partial<ProviderHealth>>(HEALTH_KEY, {
      ...h,
      lastError: { at: this.iso(), code: e.code, message: e.message },
      tokenValid: e.kind === 'auth' ? false : h.tokenValid,
      rateLimit: e.kind === 'rate_limit' ? { throttledUntil: new Date(this.d.now().getTime() + (e.retryAfterMs ?? 60_000)).toISOString() } : h.rateLimit,
    });
  }
  async recordProviderSuccess() {
    const h = await this.health();
    await this.d.store.putMeta<Partial<ProviderHealth>>(HEALTH_KEY, { ...h, lastSuccessAt: this.iso(), tokenValid: true, rateLimit: undefined });
  }
  async health(): Promise<ProviderHealth> {
    const stored = (await this.d.store.getMeta<Partial<ProviderHealth>>(HEALTH_KEY)) ?? {};
    const jobs = await this.store.listJobs();
    const cfg = this.d.meta.cfg;
    const configured = !!cfg.adAccountId && !!cfg.pageId;
    const tokenValid = stored.tokenValid ?? true;
    const throttled = stored.rateLimit?.throttledUntil && stored.rateLimit.throttledUntil > this.iso();
    return {
      provider: 'meta',
      mode: cfg.mode,
      status: !configured ? 'not_configured' : !tokenValid ? 'down' : throttled || jobs.some((j) => j.status === 'failed') ? 'degraded' : 'healthy',
      apiVersion: cfg.apiVersion,
      adAccountId: cfg.adAccountId,
      pageId: cfg.pageId,
      instagramUserId: cfg.instagramUserId,
      tokenValid,
      lastSuccessAt: stored.lastSuccessAt,
      lastError: stored.lastError,
      rateLimit: stored.rateLimit,
      pendingJobs: jobs.filter((j) => j.status === 'pending' || j.status === 'running').length,
      failedJobs: jobs.filter((j) => j.status === 'failed').length,
    };
  }

  private async handle(job: AdJob): Promise<{ reschedule?: Date; state?: Record<string, unknown>; resetAttempts?: boolean } | void> {
    const c = await this.store.getCampaign(job.campaignId);
    if (!c) return;
    switch (job.type) {
      case 'provision':
        return this.jobProvision(c);
      case 'activate':
        return this.jobActivate(c);
      case 'pause':
        return this.jobPause(c, job.channel!);
      case 'resume':
        return this.jobResume(c, job.channel!);
      case 'stop':
        return this.jobStop(c);
      case 'sync':
        return this.jobSync(c);
      case 'post_spend':
        return this.postStarticksSpend(c);
      case 'settle':
        return this.jobSettle(c);
      case 'update_budget':
        return this.jobUpdateBudget(c);
    }
  }

  /* ---------------------------------------------------------------- Eligibility */

  async event(c: AdCampaign) {
    return this.d.store.getEvent(c.eventId);
  }
  /** Why a channel can't deliver right now (null = eligible). Checked at serve time and before any activation. */
  async blocker(c: AdCampaign, ch: AdChannel, e?: StoredEvent | null, controls?: AdsControls): Promise<string | null> {
    const st = c.channels.find((x) => x.channel === ch);
    if (!st?.enabled) return 'Channel not enabled';
    if ((controls ?? (await this.controls())).killed[ch]) return 'Paused by Starticks (delivery switch)';
    if (isMetaChannel(ch) && !this.socialAvailable()) return 'Facebook and Instagram delivery is not enabled';
    if (['paused', 'ended', 'canceled', 'draft', 'awaiting_payment', 'rejected'].includes(c.status)) return `Campaign ${c.status}`;
    if (!this.funded(c)) return 'Payment not confirmed';
    if (!c.liveCreativeId) return 'Creative not approved';
    const org = await this.d.store.getUser(c.orgId);
    if (!org || !(org.isDemo || org.organizerVerification === 'approved')) return 'Organizer not verified';
    const ev = e === undefined ? await this.event(c) : e;
    if (!ev || ev.status !== 'published') return ev?.status === 'cancelled' ? 'Event cancelled' : 'Event not published';
    if (ev.tiers.every((t) => t.sold >= t.capacity)) return 'Event sold out';
    const now = this.d.now().getTime();
    if (Date.parse(ev.startsAt) <= now) return 'Event has started';
    if (now < Date.parse(c.schedule.start) || now > Date.parse(c.schedule.end)) return 'Outside schedule';
    return null;
  }
  /** Social delivery needs live Meta access, or the fixture in tests/dev. */
  socialAvailable() {
    return this.d.flags.metaLive || this.d.flags.metaFixture;
  }
  funded(c: AdCampaign) {
    return c.funding.model === 'postpaid' ? !!c.funding.authorizedAt : c.funding.payments.some((p) => p.kind === 'package' && p.status === 'paid');
  }

  /* ---------------------------------------------------------------- Payments (Stripe) */

  private paymentLines(a: AdPayment['amounts'], name: string) {
    const lines = [];
    if (a.starticks) lines.push({ name: `${name}: Starticks placements (media)`, unitAmount: a.starticks, quantity: 1 });
    if (a.meta) lines.push({ name: `${name}: Facebook & Instagram (media)`, unitAmount: a.meta, quantity: 1 });
    if (a.fee) lines.push({ name: `${name}: Starticks service fee`, unitAmount: a.fee, quantity: 1 });
    return lines;
  }

  /** Creates a Stripe Checkout session for a package purchase or top-up. */
  async startPayment(c: AdCampaign, kind: AdPayment['kind'], amounts: AdPayment['amounts'], email: string, consent?: AdPayment['consent']): Promise<AdPayment> {
    if (!this.d.payments) throw new ApiError(400, 'Card payments aren’t available yet.');
    if (this.d.payments.mode === 'live' && !this.d.flags.liveCharges) throw new ApiError(403, 'Live ad payments aren’t switched on yet. Please try again later.');
    const id = `adpay_${newId()}`;
    const total = amounts.starticks + amounts.meta + amounts.fee;
    const session = await this.d.payments.createCheckout({
      orderId: id,
      currency: 'USD',
      lines: this.paymentLines(amounts, c.funding.model === 'prepaid' ? c.funding.package.name : 'Ads'),
      customerEmail: email,
      successUrl: `${this.d.organizerSite}/marketing/campaigns/${c.id}?payment=success`,
      cancelUrl: `${this.d.organizerSite}/marketing/campaigns/${c.id}?payment=cancelled`,
      expiresAt: new Date(this.d.now().getTime() + 60 * 60_000),
    });
    const p: AdPayment = { id, kind, amounts, totalCents: total, status: 'pending', sessionId: session.id, checkoutUrl: session.url, refundedCents: 0, consent, createdAt: this.iso() };
    await this.mutate(c.id, (cur) => {
      if (cur.funding.model !== 'prepaid') throw new ApiError(400, 'This campaign isn’t prepaid');
      cur.funding.payments.push(p);
    });
    await this.activity(c, email, 'payment', `${kind === 'topup' ? 'Top-up' : 'Payment'} started: ${dollars(total)}`, { paymentId: id });
    return p;
  }

  /** Stripe webhook for ad payments (metadata.orderId starts with adpay_). Idempotent. */
  async handleStripe(type: string, obj: Record<string, any>) {
    const paymentId = (obj.metadata?.orderId ?? obj.client_reference_id) as string;
    const c = (await this.store.listAllCampaigns()).find((x) => x.funding.model === 'prepaid' && x.funding.payments.some((p) => p.id === paymentId));
    if (!c || c.funding.model !== 'prepaid') return;
    const p = c.funding.payments.find((x) => x.id === paymentId)!;
    if ((type === 'checkout.session.completed' && obj.payment_status === 'paid') || type === 'checkout.session.async_payment_succeeded') {
      if (p.status === 'paid') return;
      await this.confirmPayment(c, p, obj.payment_intent as string | undefined);
    } else if (type === 'checkout.session.expired' || type === 'checkout.session.async_payment_failed') {
      if (p.status !== 'pending') return;
      await this.mutate(c.id, (cur) => {
        const pp = cur.funding.model === 'prepaid' ? cur.funding.payments.find((x) => x.id === paymentId) : undefined;
        if (pp) pp.status = type === 'checkout.session.expired' ? 'expired' : 'failed';
      });
      await this.activity(c, 'stripe', 'payment', `Payment ${type === 'checkout.session.expired' ? 'expired' : 'failed'}. You can retry from Billing.`, { paymentId });
    }
  }

  async confirmPayment(c: AdCampaign, p: AdPayment, paymentIntentId?: string) {
    const meta = p.amounts.meta;
    const fbShare = c.metaBudgetMode === 'split' ? Math.round((meta * c.metaSplitFacebookBps) / 10_000) : Math.round(meta / 2);
    const metaOn = (ch: AdChannel) => c.channels.some((x) => x.channel === ch && x.enabled);
    const split: Partial<Record<AdChannel, number>> = { starticks: p.amounts.starticks };
    if (metaOn('facebook') && metaOn('instagram')) Object.assign(split, { facebook: fbShare, instagram: meta - fbShare });
    else if (metaOn('facebook')) split.facebook = meta;
    else if (metaOn('instagram')) split.instagram = meta;
    await this.ledger(c, { type: 'cash_received', amountCents: p.totalCents, source: 'stripe', reference: paymentIntentId, idempotencyKey: `${p.id}:cash` });
    if (p.amounts.fee) await this.ledger(c, { type: 'service_fee', amountCents: p.amounts.fee, source: 'stripe', reference: p.id, idempotencyKey: `${p.id}:fee` });
    for (const [ch, amt] of Object.entries(split) as [AdChannel, number][])
      if (amt > 0) await this.ledger(c, { type: 'media_reserve', channel: ch, amountCents: amt, source: 'stripe', reference: p.id, idempotencyKey: `${p.id}:reserve:${ch}` });
    const updated = await this.mutate(c.id, (cur) => {
      if (cur.funding.model !== 'prepaid') return;
      const pp = cur.funding.payments.find((x) => x.id === p.id)!;
      Object.assign(pp, { status: 'paid', paidAt: this.iso(), paymentIntentId, checkoutUrl: undefined });
      for (const [ch, amt] of Object.entries(split) as [AdChannel, number][]) {
        const st = cur.channels.find((x) => x.channel === ch);
        if (st && p.kind === 'topup') st.budgetCents += amt;
      }
      if (p.kind === 'package' && cur.status === 'awaiting_payment') {
        cur.status = 'in_review';
        for (const st of cur.channels) if (st.enabled) Object.assign(st, { status: 'pending_review', updatedAt: this.iso() });
      }
    });
    await this.activity(updated, 'stripe', 'payment', `${p.kind === 'topup' ? 'Top-up' : 'Payment'} confirmed: ${dollars(p.totalCents)}`, { paymentId: p.id, split });
    if (p.kind === 'topup') {
      await this.activity(updated, 'system', 'budget', `Budgets increased: ${Object.entries(split).filter(([, v]) => v).map(([k, v]) => `${label(k as AdChannel)} +${dollars(v!)}`).join(', ')}`);
      if (updated.metaObjects?.campaignId) await this.enqueue('update_budget', c.id);
    }
    // Package paid after approval (rare): move on. Top-ups never change review or provisioning state.
    if (p.kind === 'package' && updated.liveCreativeId) await this.afterApproval(updated);
  }

  /* ---------------------------------------------------------------- Review → provisioning → activation */

  /** Called once creative is approved and funding confirmed: Starticks channel becomes ready; Meta gets provisioned (paused). */
  async afterApproval(c: AdCampaign) {
    if (!this.funded(c) || !c.liveCreativeId) return;
    const controls = await this.controls();
    const next = await this.mutate(c.id, (cur) => {
      for (const st of cur.channels) {
        if (!st.enabled || !['pending_review', 'draft'].includes(st.status)) continue;
        if (st.reason === 'New version submitted for review') continue; // waiting on moderation of a newer creative
        if (st.channel === 'starticks') this.setChannel(cur, 'starticks', { status: 'ready' });
        else this.setChannel(cur, st.channel, { status: 'provisioning' });
      }
      if (cur.status === 'in_review') cur.status = this.parentStatus(cur);
    });
    if (next.channels.some((x) => x.enabled && isMetaChannel(x.channel) && x.status === 'provisioning') && !(controls.killed.facebook && controls.killed.instagram)) await this.enqueue('provision', c.id);
    await this.enqueue('activate', c.id, undefined, { runAt: new Date(Math.max(this.d.now().getTime(), Date.parse(c.schedule.start))) });
  }

  metaSpec(c: AdCampaign): MetaSpec {
    const creative = c.creatives.find((x) => x.id === c.liveCreativeId)!;
    const platforms = c.channels
      .filter((x) => x.enabled && isMetaChannel(x.channel))
      .map((x) => ({ channel: x.channel as 'facebook' | 'instagram', budgetCents: x.budgetCents, positions: x.positions }));
    return {
      campaignId: c.id,
      name: c.name,
      objective: c.objective,
      start: c.schedule.start,
      end: c.schedule.end,
      targeting: c.targeting,
      platforms,
      budgetMode: c.metaBudgetMode,
      sharedBudgetCents: platforms.reduce((n, p) => n + p.budgetCents, 0),
      creative,
      link: `${this.d.api}/ads/m/${this.signer.sign({ c: c.id })}`,
      urlTags: 'src={{site_source_name}}&pl={{placement}}',
      pixelEnabled: this.d.flags.pixel && !!this.d.meta.cfg.pixelId,
    };
  }

  private async jobProvision(c: AdCampaign) {
    if (c.status === 'ended' || c.status === 'canceled') return;
    const controls = await this.controls();
    const spec = this.metaSpec(c);
    let objs: MetaObjects = (c.metaObjects as MetaObjects | undefined) ?? { adSets: {}, ads: {} };
    for (let i = 0; i < 12; i++) {
      if (objs.creativeId && objs.retiredAds?.length) {
        // New creative is in place: retire the old ads before the new ones are activated.
        await this.d.meta.pauseAds(objs.retiredAds);
        objs = { ...objs, retiredAds: [] };
      }
      const r = await this.d.meta.provisionStep(spec, objs);
      objs = r.objs;
      // Persist after every step so a crash or timeout never loses an id.
      await this.mutate(c.id, (cur) => {
        cur.metaObjects = objs as AdCampaign['metaObjects'];
        for (const ch of ['facebook', 'instagram'] as const) {
          const st = cur.channels.find((x) => x.channel === ch);
          const key = objs.structure === 'combined' ? 'combined' : ch;
          if (st) st.provider = { campaignId: objs.campaignId, adSetId: objs.adSets[key], creativeId: objs.creativeId, adId: objs.ads[key], effectiveStatus: st.provider?.effectiveStatus ?? 'PAUSED' };
        }
      });
      if (r.step !== 'done') await this.activity(c, 'meta', 'provider_sync', `Created ${r.step.replace(':', ' ')} on Meta (paused)`);
      if (r.done) break;
    }
    await this.recordProviderSuccess();
    const updated = await this.mutate(c.id, (cur) => {
      for (const ch of ['facebook', 'instagram'] as const) {
        const st = cur.channels.find((x) => x.channel === ch);
        if (st?.enabled && st.status === 'provisioning') this.setChannel(cur, ch, { status: 'ready', reason: objs.structure === 'combined' ? 'Facebook and Instagram share one Meta ad set for this objective, so pausing or a rejection applies to both.' : undefined });
      }
    });
    if (controls.killed.facebook || controls.killed.instagram) await this.activity(updated, 'system', 'override', 'Activation is blocked while a Starticks delivery switch is engaged');
    await this.enqueue('activate', c.id, undefined, { runAt: new Date(Math.max(this.d.now().getTime(), Date.parse(c.schedule.start))) });
  }

  private async jobActivate(c: AdCampaign) {
    const now = this.d.now().getTime();
    if (now < Date.parse(c.schedule.start)) return { reschedule: new Date(Date.parse(c.schedule.start)) };
    if (['paused', 'ended', 'canceled'].includes(c.status)) return;
    const ev = await this.event(c);
    const controls = await this.controls();
    for (const st of c.channels.filter((x) => x.enabled && x.status === 'ready')) {
      const why = await this.blocker(c, st.channel, ev, controls);
      if (why) {
        await this.activity(c, 'system', 'status', `${label(st.channel)} not started: ${why}`);
        if (why.startsWith('Event') || why === 'Outside schedule') continue;
        continue;
      }
      if (st.channel === 'starticks') {
        await this.mutate(c.id, (cur) => this.setChannel(cur, 'starticks', { status: 'active' }));
        await this.activity(c, 'system', 'status', 'Starticks placements are live');
      } else {
        await this.d.meta.setStatus(c.metaObjects as MetaObjects, st.channel as 'facebook' | 'instagram', 'ACTIVE');
        await this.mutate(c.id, (cur) => this.setChannel(cur, st.channel, { status: 'pending_review', reason: 'Meta is reviewing this ad (usually within 24 hours).' }));
        await this.activity(c, 'meta', 'provider_sync', `${label(st.channel)} ad activated; waiting for Meta review`);
      }
    }
    const fresh = (await this.store.getCampaign(c.id))!;
    if (fresh.channels.some((x) => isMetaChannel(x.channel) && x.provider?.adId)) await this.enqueue('sync', c.id, undefined, { runAt: new Date(now + 60_000) });
    if (fresh.channels.some((x) => x.channel === 'starticks' && x.status === 'active')) await this.enqueue('post_spend', c.id, undefined, { runAt: new Date(now + 3_600_000) });
  }

  private async jobPause(c: AdCampaign, ch: AdChannel) {
    const st = c.channels.find((x) => x.channel === ch);
    if (!st || !isMetaChannel(ch) || !c.metaObjects) return;
    if (!['pause_requested'].includes(st.status)) return;
    await this.d.meta.setStatus(c.metaObjects as MetaObjects, ch as 'facebook' | 'instagram', 'PAUSED');
    const status = await this.d.meta.getStatus(c.metaObjects as MetaObjects, ch as 'facebook' | 'instagram');
    if (/PAUSED/.test(status.effectiveStatus) || status.configuredStatus === 'PAUSED') {
      await this.mutate(c.id, (cur) => this.setChannel(cur, ch, { status: 'paused', provider: { ...st.provider, effectiveStatus: status.effectiveStatus }, reason: st.reason?.startsWith('Paused by Starticks') ? st.reason : undefined }));
      await this.activity(c, 'meta', 'provider_sync', `${label(ch)} pause confirmed by Meta`);
      return;
    }
    return { reschedule: new Date(this.d.now().getTime() + 2 * 60_000) };
  }

  private async jobResume(c: AdCampaign, ch: AdChannel) {
    const why = await this.blocker(c, ch);
    if (why) {
      await this.mutate(c.id, (cur) => this.setChannel(cur, ch, { status: 'paused', reason: `Can’t resume yet: ${why}` }));
      return;
    }
    if (isMetaChannel(ch) && c.metaObjects) {
      await this.d.meta.setStatus(c.metaObjects as MetaObjects, ch as 'facebook' | 'instagram', 'ACTIVE');
      await this.mutate(c.id, (cur) => this.setChannel(cur, ch, { status: 'active' }));
      await this.enqueue('sync', c.id, undefined, { runAt: new Date(this.d.now().getTime() + 60_000) });
    }
  }

  private async jobStop(c: AdCampaign) {
    if (c.metaObjects?.campaignId) await this.d.meta.stop(c.metaObjects as MetaObjects);
    await this.mutate(c.id, (cur) => {
      for (const st of cur.channels) if (isMetaChannel(st.channel) && st.status === 'stop_requested') this.setChannel(cur, st.channel, { status: 'ended' });
    });
    await this.activity(c, 'meta', 'provider_sync', 'Meta delivery stopped');
    await this.enqueue('sync', c.id, undefined, { runAt: new Date(this.d.now().getTime() + 60_000) });
  }

  private async jobUpdateBudget(c: AdCampaign) {
    if (!c.metaObjects) return;
    const fb = c.channels.find((x) => x.channel === 'facebook')?.budgetCents ?? 0;
    const ig = c.channels.find((x) => x.channel === 'instagram')?.budgetCents ?? 0;
    await this.d.meta.updateBudget(c.metaObjects as MetaObjects, c.metaBudgetMode, { shared: fb + ig, facebook: fb, instagram: ig });
    await this.activity(c, 'meta', 'budget', 'Meta budget updated');
  }

  /* ---------------------------------------------------------------- Meta reconciliation */

  private async jobSync(c: AdCampaign) {
    if (!c.metaObjects) return;
    const now = this.d.now();
    const today = now.toISOString().slice(0, 10);
    const startDay = c.schedule.start.slice(0, 10);
    // Re-pull the last 7 days every time (restatements), the whole flight once delivery has ended.
    const since = c.endedAt ? startDay : maxStr(startDay, new Date(now.getTime() - 7 * 86_400_000).toISOString().slice(0, 10));
    const snaps = await this.store.listSnapshots(c.id);
    for (const st of c.channels.filter((x) => x.enabled && isMetaChannel(x.channel) && x.provider?.adId)) {
      const ch = st.channel as 'facebook' | 'instagram';
      const status = await this.d.meta.getStatus(c.metaObjects as MetaObjects, ch);
      const mapped = mapMetaStatus(status.effectiveStatus, st.status);
      if (mapped !== st.status || status.reason !== st.reason) {
        await this.mutate(c.id, (cur) => this.setChannel(cur, ch, { status: mapped, reason: status.reason ?? (mapped === 'pending_review' ? 'Meta is reviewing this ad (usually within 24 hours).' : undefined), action: mapped === 'rejected' ? 'Edit the creative and submit a new version for review.' : undefined, provider: { ...st.provider, effectiveStatus: status.effectiveStatus } }));
        await this.activity(c, 'meta', mapped === 'rejected' ? 'review' : 'provider_sync', `${label(ch)}: ${humanMeta(status.effectiveStatus)}${status.reason ? ` (${status.reason})` : ''}`);
      }
      const days = await this.d.meta.getInsights(c.metaObjects as MetaObjects, ch, since, today);
      for (const day of days) {
        const prev = latestSnapshots(snaps.filter((s) => s.channel === ch && s.date === day.date))[0];
        if (prev && JSON.stringify(prev.metrics) === JSON.stringify(day.metrics)) continue;
        const version = (prev?.version ?? 0) + 1;
        const delta = day.metrics.spendCents - (prev?.metrics.spendCents ?? 0);
        const snap: ReportSnapshot = { campaignId: c.id, channel: ch, date: day.date, version, fetchedAt: this.iso(), metrics: day.metrics, raw: day.raw, correction: prev ? { previousSpendCents: prev.metrics.spendCents, deltaCents: delta } : undefined };
        await this.store.putSnapshot(snap);
        if (delta !== 0)
          await this.ledger(c, {
            type: delta > 0 && !prev ? 'media_spend' : delta > 0 ? 'media_spend' : 'adjustment',
            channel: ch,
            amountCents: delta,
            source: 'meta_reconciliation',
            reference: `${day.date}:v${version}`,
            note: prev ? `Meta restated ${day.date}: ${dollars(prev.metrics.spendCents)} → ${dollars(day.metrics.spendCents)}` : undefined,
            idempotencyKey: `${c.id}:${ch}:${day.date}:v${version}`,
          });
        if (prev) await this.activity(c, 'meta', 'provider_sync', `${label(ch)} ${day.date} corrected by Meta: ${dollars(prev.metrics.spendCents)} → ${dollars(day.metrics.spendCents)}`);
      }
      await this.mutate(c.id, (cur) => this.setChannel(cur, ch, { lastSyncAt: this.iso(), reportingLagHours: META_LAG_HOURS }));
    }
    await this.recordProviderSuccess();
    const fresh = (await this.store.getCampaign(c.id))!;
    await this.checkOverage(fresh);
    await this.checkMetaBudget(fresh);
    // Keep syncing while delivering, and for a while after (late corrections).
    const stopSyncAt = Date.parse(fresh.endedAt ?? fresh.schedule.end) + (this.d.settlementDays + 7) * 86_400_000;
    if (now.getTime() < stopSyncAt) return { reschedule: new Date(now.getTime() + SYNC_EVERY_MS), resetAttempts: true };
  }

  /** Requests a Meta pause when posted + estimated unposted spend reaches 95% of the Meta reserve. */
  private async checkMetaBudget(c: AdCampaign) {
    if (c.funding.model !== 'prepaid') return;
    const funds = await this.funds(c);
    const meta = funds.channels.filter((x) => isMetaChannel(x.channel));
    const approved = meta.reduce((n, x) => n + x.approved, 0);
    const used = meta.reduce((n, x) => n + x.posted + x.estimatedUnposted, 0);
    if (!approved || used < approved * 0.95) return;
    for (const st of c.channels.filter((x) => isMetaChannel(x.channel) && x.status === 'active')) {
      await this.mutate(c.id, (cur) => this.setChannel(cur, st.channel, { status: 'pause_requested', reason: 'Budget nearly spent (including spend Meta hasn’t reported yet). Top up to keep running.' }));
      await this.enqueue('pause', c.id, st.channel);
    }
    await this.activity(c, 'system', 'budget', `Meta budget ${Math.round((used / approved) * 100)}% used (incl. estimated unreported spend): pause requested`);
  }

  /** Spend reported above the reserve is absorbed by Starticks and queued for review (never charged). */
  async checkOverage(c: AdCampaign) {
    if (c.funding.model !== 'prepaid') return;
    const entries = await this.store.listLedger(c.id);
    const funds = deriveFunds(entries);
    for (const pool of this.pools(c)) {
      const chans = funds.channels.filter((x) => pool.includes(x.channel));
      // Media already released (refunded or credited) after settlement is no longer available to cover late costs.
      const approved = chans.reduce((n, x) => n + x.approved - x.released, 0);
      const posted = chans.reduce((n, x) => n + x.posted, 0);
      const recorded = entries.filter((e) => e.type === 'overage_review' && e.channel && pool.includes(e.channel)).reduce((n, e) => n + e.amountCents, 0);
      const over = posted - approved - recorded;
      if (chans.some((x) => x.approved) && over > 0) {
        await this.ledger(c, { type: 'overage_review', channel: pool[0], amountCents: over, source: pool[0] === 'starticks' ? 'starticks_delivery' : 'meta_reconciliation', note: `Spend ${dollars(posted)} exceeded the ${dollars(approved)} available; absorbed by Starticks pending review`, idempotencyKey: `${c.id}:overage:${pool.join('+')}:${posted}` });
        await this.activity(c, 'system', 'finance', `Provider spend exceeded the approved budget by ${dollars(over)}. Starticks covers this; you won’t be charged.`);
      }
    }
  }
  /** Budget pools: Starticks alone; Meta shared (fb+ig) or each Meta platform when split. */
  pools(c: AdCampaign): AdChannel[][] {
    const on = c.channels.filter((x) => x.enabled).map((x) => x.channel);
    const meta = on.filter(isMetaChannel);
    return [...(on.includes('starticks') ? [['starticks' as AdChannel]] : []), ...(c.metaBudgetMode === 'shared' && meta.length ? [meta] : meta.map((m) => [m]))];
  }

  /* ---------------------------------------------------------------- Starticks spend posting */

  /** Posts accrued qualified-impression spend to the ledger (whole cents; fractions carry forward). */
  async postStarticksSpend(c: AdCampaign) {
    const ctr = (await this.store.getCounters(c.id)).find((x) => x.channel === 'starticks');
    if (!ctr) return;
    const totalCents = Math.floor(ctr.spentMicros / 10_000);
    const delta = totalCents - ctr.postedCents;
    if (delta > 0) {
      await this.ledger(c, { type: 'media_spend', channel: 'starticks', amountCents: delta, source: 'starticks_delivery', note: 'Qualified impressions', idempotencyKey: `${c.id}:starticks:posted:${totalCents}` });
      if (c.funding.model === 'postpaid')
        await this.ledger(c, { type: 'payout_deduction', channel: 'starticks', amountCents: delta, source: 'payout', note: 'Deducted from ticket-sales balance', idempotencyKey: `${c.id}:starticks:deduct:${totalCents}` });
      await this.store.setPosted(c.id, 'starticks', totalCents);
    }
    const live = c.channels.some((x) => x.channel === 'starticks' && ['active', 'paused'].includes(x.status));
    if (live) return { reschedule: new Date(this.d.now().getTime() + 3_600_000), resetAttempts: true };
  }

  /* ---------------------------------------------------------------- Organizer actions */

  async pause(c: AdCampaign, actor: string) {
    if (!['active', 'scheduled', 'in_review'].includes(c.status)) throw new ApiError(400, 'Only running or scheduled campaigns can be paused');
    const next = await this.mutate(c.id, (cur) => {
      cur.status = 'paused';
      for (const st of cur.channels) {
        if (!st.enabled) continue;
        if (st.channel === 'starticks' && ['active', 'ready'].includes(st.status)) this.setChannel(cur, 'starticks', { status: 'paused' }); // stops serving immediately
        else if (isMetaChannel(st.channel) && ['active', 'pending_review', 'ready'].includes(st.status)) this.setChannel(cur, st.channel, { status: st.provider?.adId ? 'pause_requested' : 'paused' });
      }
      cur.status = 'paused';
    });
    for (const st of next.channels.filter((x) => x.status === 'pause_requested')) await this.enqueue('pause', c.id, st.channel);
    await this.activity(c, actor, 'status', 'Campaign paused');
    return next;
  }

  /** Pause one channel (others keep delivering). Local delivery stops at once; Meta shows "Pause requested" until confirmed. */
  async pauseChannel(c: AdCampaign, ch: AdChannel, actor: string) {
    const st = c.channels.find((x) => x.channel === ch && x.enabled);
    if (!st || !['active', 'ready', 'pending_review'].includes(st.status)) throw new ApiError(400, `${label(ch)} isn’t running`);
    const next = await this.mutate(c.id, (cur) => this.setChannel(cur, ch, { status: ch === 'starticks' || !st.provider?.adId ? 'paused' : 'pause_requested' }));
    if (isMetaChannel(ch) && st.provider?.adId) await this.enqueue('pause', c.id, ch);
    await this.activity(c, actor, 'status', `${label(ch)} paused`);
    return next;
  }
  async resumeChannel(c: AdCampaign, ch: AdChannel, actor: string) {
    const st = c.channels.find((x) => x.channel === ch && x.enabled);
    if (!st || st.status !== 'paused') throw new ApiError(400, `${label(ch)} isn’t paused`);
    if ((await this.controls()).killed[ch]) throw new ApiError(409, `${label(ch)} is paused by Starticks right now. We’ll let you know when it’s back.`);
    if (ch === 'starticks') {
      const why = await this.blocker({ ...c, status: c.status === 'paused' ? 'active' : c.status }, ch);
      const next = await this.mutate(c.id, (cur) => this.setChannel(cur, ch, { status: why ? 'ready' : 'active' }));
      await this.activity(c, actor, 'status', `${label(ch)} resumed`);
      return next;
    }
    const next = await this.mutate(c.id, (cur) => this.setChannel(cur, ch, { status: 'paused', reason: 'Resume requested' }));
    await this.enqueue('resume', c.id, ch);
    await this.activity(c, actor, 'status', `${label(ch)} resume requested`);
    return next;
  }

  async resume(c: AdCampaign, actor: string) {
    // Also covers channels paused while the campaign stayed active (e.g. after a kill switch was released).
    if (c.status !== 'paused' && !c.channels.some((x) => x.enabled && x.status === 'paused')) throw new ApiError(400, 'Nothing is paused');
    const controls = await this.controls();
    const ev = await this.event(c);
    const next = await this.mutate(c.id, async (cur) => {
      cur.status = 'active';
      for (const st of cur.channels.filter((x) => x.enabled && ['paused', 'pause_requested'].includes(x.status))) {
        if (controls.killed[st.channel]) continue;
        if (st.channel === 'starticks') this.setChannel(cur, 'starticks', { status: (await this.blocker(cur, 'starticks', ev, controls)) ? 'ready' : 'active' });
        else this.setChannel(cur, st.channel, { status: 'paused', reason: 'Resume requested' });
      }
      cur.status = this.parentStatus(cur) === 'paused' ? 'active' : this.parentStatus(cur);
    });
    for (const st of next.channels.filter((x) => isMetaChannel(x.channel) && x.reason === 'Resume requested')) await this.enqueue('resume', c.id, st.channel);
    await this.enqueue('activate', c.id);
    await this.activity(c, actor, 'status', 'Campaign resumed');
    return next;
  }

  /** Ends delivery everywhere. Local delivery stops at once; Meta gets a stop request; settlement follows. */
  async end(c: AdCampaign, actor: string, reason?: string) {
    if (['ended', 'canceled'].includes(c.status)) return c;
    // "Delivered" means money was actually spent somewhere (not just that a channel was switched on).
    const delivered =
      (await this.store.listLedger(c.id)).some((e) => e.type === 'media_spend') ||
      (await this.store.getCounters(c.id)).some((x) => x.spentMicros > 0) ||
      (await this.store.listSnapshots(c.id)).some((s) => s.metrics.spendCents > 0) ||
      c.channels.some((x) => isMetaChannel(x.channel) && x.provider?.effectiveStatus === 'ACTIVE');
    const before = c.status;
    const next = await this.mutate(c.id, (cur) => {
      for (const st of cur.channels) {
        if (st.channel === 'starticks' || !st.provider?.adId) st.status = st.enabled && st.status !== 'draft' ? 'ended' : st.status;
        else if (!['ended', 'rejected'].includes(st.status)) st.status = 'stop_requested';
        st.updatedAt = this.iso();
      }
      cur.endedAt = this.iso();
      cur.endReason = reason;
      cur.status = ['draft', 'awaiting_payment'].includes(before) ? 'canceled' : 'ended';
    });
    if (next.channels.some((x) => x.status === 'stop_requested')) await this.enqueue('stop', c.id);
    await this.activity(c, actor, 'status', `Campaign ${next.status}${reason ? `: ${reason}` : ''}`);
    if (next.funding.model === 'prepaid' && next.funding.payments.some((p) => p.status === 'paid')) {
      // Never delivered → refund everything (fee included) right away. Otherwise wait for provider costs to settle.
      const settleAt = !delivered ? this.d.now() : new Date(this.d.now().getTime() + this.d.settlementDays * 86_400_000);
      await this.enqueue('settle', c.id, undefined, { runAt: settleAt, state: { refundFee: !delivered } });
    }
    await this.postStarticksSpend(next);
    return next;
  }

  /** Event cancelled or sold out: stop every campaign for it (unused media is refunded under the package terms). */
  async onEventChanged(eventId: string) {
    const e = await this.d.store.getEvent(eventId);
    if (!e) return;
    const soldOut = e.tiers.every((t) => t.sold >= t.capacity);
    if (e.status === 'published' && !soldOut) return;
    const reason = e.status === 'cancelled' ? 'Event cancelled' : soldOut ? 'Event sold out' : 'Event unpublished';
    for (const c of (await this.store.listAllCampaigns()).filter((x) => x.eventId === eventId && ['active', 'scheduled', 'in_review', 'paused'].includes(x.status))) {
      if (reason === 'Event unpublished') await this.pause(c, 'system').catch(() => undefined);
      else await this.end(c, 'system', reason);
    }
  }

  /* ---------------------------------------------------------------- Settlement */

  private async jobSettle(c: AdCampaign) {
    if (c.settledAt || c.funding.model !== 'prepaid') return;
    const pkg = c.funding.package;
    const job = await this.store.getJob(`settle:${c.id}:all`);
    const refundFee = !!job?.state.refundFee;
    await this.postStarticksSpend(c);
    // Final Meta pull for the whole flight before computing unused media.
    if (c.metaObjects?.campaignId && !refundFee) await this.jobSync({ ...c, endedAt: c.endedAt ?? this.iso() });
    const fresh = (await this.store.getCampaign(c.id))!;
    await this.checkOverage(fresh);
    const entries = await this.store.listLedger(c.id);
    const funds = deriveFunds(entries);
    let unused = 0;
    for (const pool of this.pools(fresh)) {
      const chans = funds.channels.filter((x) => pool.includes(x.channel));
      const left = chans.reduce((n, x) => n + x.approved - x.posted - x.released, 0);
      if (left <= 0) continue;
      // Spread the release across the pool's channels.
      let remaining = left;
      for (const ch of chans) {
        const part = Math.min(remaining, Math.max(0, ch.approved - ch.posted - ch.released));
        if (part > 0) await this.ledger(fresh, { type: 'release', channel: ch.channel, amountCents: part, source: 'settlement', note: 'Unused media after settlement', idempotencyKey: `${c.id}:release:${ch.channel}` });
        remaining -= part;
      }
      unused += left;
    }
    const fee = refundFee ? entries.filter((e) => e.type === 'service_fee').reduce((n, e) => n + e.amountCents, 0) : 0;
    const toReturn = unused + fee;
    if (toReturn > 0) {
      if (pkg.unusedMedia === 'credit' && !refundFee) {
        await this.ledger(fresh, { type: 'credit', amountCents: unused, source: 'settlement', note: 'Unused media kept as Starticks Ads credit', idempotencyKey: `${c.id}:credit` });
      } else {
        await this.refund(fresh, toReturn, 'settlement', refundFee ? 'Campaign ended before delivery: full refund' : 'Unused media refunded');
      }
    }
    await this.mutate(c.id, (cur) => {
      cur.settledAt = this.iso();
    });
    await this.activity(fresh, 'system', 'finance', toReturn > 0 ? `Settled: ${dollars(toReturn)} ${pkg.unusedMedia === 'credit' && !refundFee ? 'kept as credit' : 'refunded to your card'}` : 'Settled: budget fully used');
  }

  /** Refunds across paid payments, newest first. Each Stripe refund gets its own ledger entry. */
  async refund(c: AdCampaign, amountCents: number, source: 'settlement' | 'admin', note: string, actor = 'system') {
    if (c.funding.model !== 'prepaid' || amountCents <= 0) return 0;
    let left = amountCents;
    const paid = c.funding.payments.filter((p) => p.status === 'paid' && p.paymentIntentId).sort((a, b) => (b.paidAt ?? '').localeCompare(a.paidAt ?? ''));
    for (const p of paid) {
      const room = p.totalCents - p.refundedCents;
      const amt = Math.min(room, left);
      if (amt <= 0) continue;
      const r = this.d.payments ? await this.d.payments.refund(p.paymentIntentId!, amt) : { id: `local_${newId()}` };
      await this.ledger(c, { type: 'refund', amountCents: amt, source, reference: r.id, note, createdBy: actor, idempotencyKey: `${c.id}:refund:${p.id}:${p.refundedCents + amt}` });
      await this.mutate(c.id, (cur) => {
        const pp = cur.funding.model === 'prepaid' ? cur.funding.payments.find((x) => x.id === p.id) : undefined;
        if (pp) pp.refundedCents += amt;
      });
      left -= amt;
      if (!left) break;
    }
    return amountCents - left;
  }

  /** Postpaid spend deducted from an organizer's ticket-sales balance. */
  async payoutDeductions(orgId?: string): Promise<Map<string, number>> {
    const m = new Map<string, number>();
    for (const e of await this.store.listAllLedger()) if (e.type === 'payout_deduction' && (!orgId || e.orgId === orgId)) m.set(e.orgId, (m.get(e.orgId) ?? 0) + e.amountCents);
    return m;
  }

  /* ---------------------------------------------------------------- Scheduler tick */

  /** Called by the worker every minute: due jobs plus time-based transitions. */
  async tick() {
    const now = this.d.now().getTime();
    for (const c of await this.store.listAllCampaigns()) {
      if (['active', 'scheduled', 'paused'].includes(c.status) && now > Date.parse(c.schedule.end)) await this.end(c, 'system', 'Schedule finished');
      else if (c.status === 'scheduled' && now >= Date.parse(c.schedule.start)) await this.enqueue('activate', c.id);
    }
    return this.runJobs();
  }
}

/* ============================================================================ Helpers */

export function latestSnapshots(snaps: ReportSnapshot[]): ReportSnapshot[] {
  const m = new Map<string, ReportSnapshot>();
  for (const s of snaps) {
    const k = `${s.date}#${s.channel}`;
    if ((m.get(k)?.version ?? 0) < s.version) m.set(k, s);
  }
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function mapMetaStatus(eff: string, current: ChannelStatus): ChannelStatus {
  if (eff === 'DISAPPROVED') return 'rejected';
  if (eff === 'WITH_ISSUES') return 'error';
  if (eff === 'PENDING_REVIEW' || eff === 'IN_PROCESS' || eff === 'PREAPPROVED') return current === 'pause_requested' ? current : 'pending_review';
  if (eff === 'ACTIVE') return current === 'pause_requested' || current === 'stop_requested' ? current : 'active';
  if (/PAUSED|ARCHIVED|DELETED/.test(eff)) return current === 'stop_requested' || current === 'ended' ? 'ended' : current === 'pause_requested' || current === 'paused' ? 'paused' : current === 'ready' ? 'ready' : current;
  if (eff === 'PENDING_BILLING_INFO') return 'error';
  return current;
}
const humanMeta = (eff: string) =>
  ({ ACTIVE: 'running', PAUSED: 'paused', PENDING_REVIEW: 'in Meta review', IN_PROCESS: 'processing', DISAPPROVED: 'rejected by Meta', WITH_ISSUES: 'has an issue', CAMPAIGN_PAUSED: 'paused', ADSET_PAUSED: 'paused' })[eff] ?? eff.toLowerCase();

export const label = (c: AdChannel) => ({ starticks: 'Starticks', facebook: 'Facebook', instagram: 'Instagram' })[c];
export const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const maxStr = (a: string, b: string) => (a > b ? a : b);
export const uuid = () => randomUUID();
