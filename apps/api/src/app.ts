import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import { ApiError, body, parse } from './http';
import {
  AdminEventPatch,
  AdminUserPatch,
  AdminSetPasswordInput,
  FullResetInput,
  type FullResetResult,
  DEFAULT_FEATURES,
  FeatureFlagsPatch,
  PurgeInput,
  type FeatureFlags,
  type FeatureId,
  type PurgeResult,
  BUILTIN_TEMPLATES,
  DEFAULT_SITE_SETTINGS,
  DEFAULT_TEMPLATE_ID,
  SiteSettingsInput,
  TicketTemplateInput,
  findBuiltinTemplate,
  BecomeOrganizerInput,
  CreatePayoutInput,
  DEFAULT_FINANCE,
  FinanceSettingsInput,
  ForgotPasswordInput,
  RefundInput,
  ResetPasswordInput,
  type FinanceSummary,
  type OrganizerBalance,
  type CurrencyBalance,
  type OrganizerPayoutView,
  type Payout,
  computeTotals,
  formatDateRange,
  formatMoney,
  formatAmount,
  type FinanceSettings,
  type ResolvedFinanceSettings,
  type PublicPricing,
  MarkReadInput,
  VerifyEmailInput,
  type AppNotification,
  type NotificationKind,
  CATEGORIES,
  CheckInInput,
  EventInput,
  EventQuery,
  LoginInput,
  OrderInput,
  SignupInput,
  serviceFee,
  slugify,
  type AdminEventRow,
  type AdminOrder,
  type AdminStats,
  type AdminUser,
  type Attendee,
  type SiteSettings,
  type TicketTemplate,
  type EventRecord,
  type Order,
  type OrderWithEvent,
  type OrganizerStats,
  type PublicEvent,
  type Ticket,
  type ScanRecord,
  type TicketTier,
  type User,
  profileCompletion,
  ROLE_PERMISSIONS,
  roleLabel,
  normalizeTemplate,
  PrintBatchInput,
  VoidPrintedInput,
  type OrgPermission,
  type OrgRole,
  type PrintBatch,
  PreferencesInput,
  MAX_DOC_BYTES,
  CheckoutSessionInput,
  onboardingView,
  type CheckoutSessionResult,
  type CheckoutSummary,
} from '@starticks/shared';
import { createMarketplace, ELEMENTS_HOLD_MS, MARKETPLACE_CURRENCY } from './marketplace';
import { createHash, randomInt } from 'node:crypto';
import { FakePayments, type CheckoutLine, type Payments } from './payments';
import { createRealtime, type RealtimeSender } from './realtime';
import { registerCommunity } from './community';
import { registerTeam } from './team';
import { AdsEngine, DEFAULT_FLAGS, type AdsFlags } from './ads/engine';
import { MetaProvider, type MetaConfig } from './ads/meta';
import { MetaFixture } from './ads/meta-fixture';
import { ConversionsApi } from './ads/capi';
import { registerAds } from './ads/routes';
import { registerAdsDevTools } from './ads/dev-seed';
import type { GraphTransport } from './ads/meta';
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { hashPassword, verifyPassword, type Tokens } from './auth';
import {
  eventCancelledEmail,
  passwordResetEmail,
  payoutEmail,
  refundEmail,
  orderConfirmationEmail,
  verificationEmail,
  welcomeEmail,
  type EmailContext,
  type EmailMessage,
  type Mailer,
} from './email';
import { newId, newTicketCode } from './ids';
import { registerPartner, type PartnerKey } from './partner';
import { removeDemo, seedDemo } from './seed';
import { MemoryMedia } from './media';
import {
  ALLOWED_IMAGE_TYPES,
  ConflictError,
  MAX_UPLOAD_BYTES,
  SoldOutError,
  type Media,
  type Store,
  type StoredEvent,
  type StoredUser,
} from './store/types';

export { ApiError } from './http';

/** Guest buyers without an account share a stable id per email until they sign up (then their orders move over). */
export const guestUserId = (email: string) => `guest_${createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 24)}`;

/** Sales figures count confirmed orders only (old orders have no status nuance and are paid). */
/** Online sales only: printed (physical) ticket batches reserve seats but aren't sales Starticks collected. */
export const isPaid = (o: Order) => o.status === 'paid' && o.source !== 'print';

export function toUser(u: StoredUser): User {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    organizerName: u.organizerName,
    role: u.role ?? 'user',
    emailVerified: u.emailVerified !== false,
    suspended: u.suspended || undefined,
    isDemo: u.isDemo || undefined,
    avatarUrl: u.avatarUrl,
    phone: u.phone,
    bio: u.bio,
    city: u.city,
    country: u.country,
    birthday: u.birthday,
    interests: u.interests,
    profileCompletion: profileCompletion({ ...u, emailVerified: u.emailVerified !== false }),
    organizerVerification: u.organizerName ? (u.isDemo ? 'approved' : (u.organizerVerification ?? 'unverified')) : undefined,
    organizerProfile: u.organizerName ? (u.organizerProfile ?? {}) : undefined,
    adminPermissions: u.role === 'admin' ? (u.adminPermissions ?? ['finance', 'moderation', 'ops']) : undefined,
    theme: u.theme,
    language: u.language,
    createdAt: u.createdAt,
  };
}

export function toPublic(e: StoredEvent): PublicEvent {
  const { version: _v, ...rest } = e;
  const prices = e.tiers.map((t) => t.price);
  return {
    ...rest,
    minPrice: prices.length ? Math.min(...prices) : 0,
    maxPrice: prices.length ? Math.max(...prices) : 0,
    soldOut: e.tiers.every((t) => t.sold >= t.capacity),
  };
}

function overlaps(e: EventRecord, from: number, to: number) {
  return Date.parse(e.startsAt) < to && Date.parse(e.endsAt) >= from;
}

function windowFor(when: NonNullable<EventQuery['when']>, now: Date): [number, number] {
  const day = 86_400_000;
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  switch (when) {
    case 'today':
      return [now.getTime(), startOfToday + day];
    case 'tomorrow':
      return [startOfToday + day, startOfToday + 2 * day];
    case 'weekend': {
      const dow = now.getUTCDay(); // 0 Sun … 6 Sat
      const sat = dow === 0 ? startOfToday - day : startOfToday + ((6 - dow) % 7) * day;
      return [Math.max(sat, now.getTime()), sat + 2 * day];
    }
    case 'week':
      return [now.getTime(), now.getTime() + 7 * day];
    case 'month':
      return [now.getTime(), now.getTime() + 30 * day];
  }
}

export function filterEvents(events: StoredEvent[], q: EventQuery, now = new Date()): StoredEvent[] {
  const needle = q.q?.toLowerCase();
  const city = q.city?.toLowerCase();
  return events.filter((e) => {
    if (Date.parse(e.endsAt) < now.getTime()) return false;
    if (q.category && e.category !== q.category) return false;
    if (q.format && e.format !== q.format) return false;
    if (city && e.venue?.city.toLowerCase() !== city) return false;
    if (q.price === 'free' && e.tiers.some((t) => t.price > 0)) return false;
    if (q.price === 'paid' && e.tiers.every((t) => t.price === 0)) return false;
    if (q.when) {
      const [from, to] = windowFor(q.when, now);
      if (!overlaps(e, from, to)) return false;
    }
    if (needle) {
      const hay = [e.title, e.summary, e.organizerName, e.venue?.name, e.venue?.city, ...e.tags].join(' ').toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}

/** Merge edited tiers into stored ones: keeps `sold`, refuses to drop or shrink below what's already sold. */
export function mergeTiers(existing: TicketTier[], incoming: EventInput['tiers']): TicketTier[] {
  const byId = new Map(existing.map((t) => [t.id, t]));
  const kept = new Set<string>();
  const merged = incoming.map((t, position) => {
    const prev = t.id ? byId.get(t.id) : undefined;
    if (prev) {
      kept.add(prev.id);
      if (t.capacity < prev.sold)
        throw new ApiError(400, `"${t.name}" already sold ${prev.sold}; capacity can't go below that`);
      return { ...t, id: prev.id, sold: prev.sold, position };
    }
    return { ...t, id: newId(), sold: 0, position };
  });
  for (const t of existing) {
    if (!kept.has(t.id) && t.sold > 0)
      throw new ApiError(400, `"${t.name}" has sales and can't be removed. Set it to hidden by lowering capacity instead.`);
  }
  return merged;
}

export interface AppDeps {
  store: Store;
  tokens: Tokens;
  media: Media;
  now?: () => Date;
  /** Resolves the demo-account password (Secrets Manager in production). Demo seeding is disabled without it. */
  demoPassword?: () => Promise<string>;
  /** Transactional email (Resend in production, in-memory locally). Emails are skipped when absent. */
  mailer?: Mailer;
  emailContext?: EmailContext;
  /**
   * Require a 6-digit email code at sign-up (default true). Production keeps it off until the web and mobile
   * apps that show the code screen are deployed, so new sign-ups are never stuck.
   */
  emailVerification?: boolean;
  /** Stripe (test or live). Paid tickets are unavailable when absent; free events still work. */
  payments?: Payments;
  /** Organizers must be verified (ID + business documents, reviewed by an admin) before publishing. Default true. */
  organizerVerification?: boolean;
  /** Pushes support messages and notifications over WebSockets. Optional: everything also works by polling. */
  realtimeSender?: RealtimeSender;
  /** Services allowed to sell tickets for the organizers listed with them (docs/PARTNER_API.md). None = the partner API is off. */
  partners?: PartnerKey[];
  /** wss:// URL clients connect to (returned by GET /site). */
  realtimeUrl?: string;
  /** Starticks Ads. Defaults: flags off for live charges / Meta / Pixel, Meta served by the in-memory fixture. */
  ads?: {
    flags?: Partial<AdsFlags>;
    secret?: string;
    meta?: Partial<MetaConfig>;
    /** Graph transport (HTTP when ADS_META_LIVE is on; fixture otherwise). */
    graph?: GraphTransport;
    settlementDays?: number;
    capiTestEventCode?: string;
  };
}

/** The organization a request acts for (the organizer account), the person acting, and what their role allows. */
export interface OrgContext {
  org: StoredUser;
  actor: StoredUser;
  role: OrgRole;
  perms: OrgPermission[];
  /** Door staff limited to these events. */
  eventIds?: string[];
}
export type Env = { Variables: { user: StoredUser | null; org: OrgContext | null } };

/** Which permissions can reach an organizer route (any one is enough). */
export function routePermissions(path: string, method: string): OrgPermission[] {
  const p = path.replace(/^\/api/, '');
  const read = method === 'GET';
  if (p.startsWith('/organizer/checkin')) return ['checkin'];
  if (p.startsWith('/organizer/team')) return ['team'];
  if (/^\/organizer\/events\/[^/]+\/print-batches/.test(p)) return ['print'];
  if (/^\/organizer\/events(\/[^/]+(\/attendees)?)?$/.test(p) && read) return ['events.read', 'checkin', 'print'];
  if (p.startsWith('/organizer/events')) return read ? ['events.read'] : ['events.write'];
  if (p.startsWith('/organizer/templates')) return ['print', 'events.write'];
  if (p.startsWith('/organizer/uploads')) return ['events.write', 'print', 'marketing', 'settings'];
  if (p.startsWith('/organizer/stats')) return ['events.read', 'orders', 'finance'];
  if (p.startsWith('/organizer/payouts') || p.startsWith('/organizer/earnings')) return ['finance'];
  if (p.startsWith('/organizer/ads')) return /\/(billing|receipts|topups)/.test(p) ? ['marketing', 'finance'] : ['marketing'];
  return ['settings']; // profile, verification, reviews and anything new: owners and admins
}

export function createApp({
  store,
  tokens,
  media,
  now = () => new Date(),
  demoPassword,
  mailer,
  emailContext = { site: 'https://starticks.com', api: 'https://starticks.com/api' },
  emailVerification = true,
  payments,
  organizerVerification = true,
  realtimeSender,
  realtimeUrl,
  partners = [],
  ads: adsOpts = {},
}: AppDeps) {
  const realtime = createRealtime(store, realtimeSender);
  const app = new Hono<Env>().basePath('/api');

  app.use(secureHeaders());
  const jsonLimit = bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: 'Request too large' }, 413) });
  app.use((c, next) => (c.req.path.startsWith('/api/dev-uploads/') || c.req.path.startsWith('/api/dev-docs/') ? next() : jsonLimit(c, next)));
  app.use(async (c, next) => {
    const h = c.req.header('authorization');
    const claims = h?.startsWith('Bearer ') ? await tokens.verify(h.slice(7)) : null;
    const found = claims ? await store.getUser(claims.userId) : null;
    // Tokens issued before a password reset carry an older version and are rejected.
    const user = found && (found.tokenVersion ?? 0) === claims!.tokenVersion ? found : null;
    // Suspended accounts are treated as logged out everywhere, including existing sessions.
    c.set('user', user && !user.suspended ? user : null);
    c.set('org', null);
    await next();
  });

  // ---------- Feature switches (admin → Settings → Features) ----------
  let featureCache: { at: number; flags: FeatureFlags } | null = null;
  const features = async (): Promise<FeatureFlags> => {
    if (featureCache && now().getTime() - featureCache.at < 15_000) return featureCache.flags;
    const flags = { ...DEFAULT_FEATURES, ...((await store.getMeta<Partial<FeatureFlags>>('features')) ?? {}) };
    featureCache = { at: now().getTime(), flags };
    return flags;
  };
  const requireFeature = async (id: FeatureId, message: string) => {
    // featureId lets apps show their own translated message.
    if (!(await features())[id]) throw new ApiError(403, message, { feature: 'off', featureId: id });
  };

  /**
   * Maintenance mode: everyone except admins can browse but not change anything. Sign-in, payment webhooks,
   * scanning at the door and admin routes keep working.
   */
  const MAINTENANCE_OPEN = /^\/api\/(auth\/login|stripe\/webhook|admin\/|organizer\/checkin|ads\/(impressions|clicks)|reports)/;
  app.use(async (c, next) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD' || c.req.method === 'OPTIONS' || MAINTENANCE_OPEN.test(c.req.path)) return next();
    if (c.get('user')?.role === 'admin' || !(await features()).maintenance) return next();
    return c.json({ error: 'Starticks is undergoing maintenance. Please try again shortly.', issues: { feature: 'maintenance' } }, 503);
  });

  app.get('/features', async (c) => {
    // No HTTP caching: switches must take effect as soon as an admin flips them (the server caches 15 s).
    c.header('cache-control', 'no-store');
    return c.json(await features());
  });

  // Organization context for organizer routes: the user's own organizer account, or one they're a team member of.
  app.use('/organizer/*', async (c, next) => {
    const u = c.get('user');
    if (u) {
      const want = c.req.header('x-org-id');
      if (!want || want === u.id) {
        if (u.organizerName) c.set('org', { org: u, actor: u, role: 'owner', perms: ROLE_PERMISSIONS.owner });
      } else {
        const m = (await store.listUserMemberships(u.id)).find((x) => x.orgId === want);
        const org = m ? await store.getUser(want) : null;
        if (!m || !org?.organizerName || org.suspended) throw new ApiError(403, 'You’re not a member of that organizer account', { org: 'not_member' });
        c.set('org', { org, actor: u, role: m.role, perms: ROLE_PERMISSIONS[m.role], eventIds: m.eventIds.length ? m.eventIds : undefined });
      }
    }
    await next();
  });

  const requireUser = (c: Context<Env>) => {
    const u = c.get('user');
    if (!u) throw new ApiError(401, 'Log in to continue');
    return u;
  };
  /**
   * Returns the organization (organizer account) the request acts for. Team members act for an organization by sending
   * `x-org-id`; their role decides which organizer routes they can use.
   */
  const requireOrganizer = (c: Context<Env>) => {
    requireUser(c);
    const ctx = c.get('org');
    if (!ctx) throw new ApiError(403, 'Set up an organizer profile first');
    const need = routePermissions(c.req.path, c.req.method);
    if (!need.some((p) => ctx.perms.includes(p))) throw new ApiError(403, `Your role (${roleLabel(ctx.role)}) doesn’t include this. Ask the account owner if you need access.`, { role: ctx.role });
    return ctx.org;
  };
  const orgCtx = (c: Context<Env>) => c.get('org');
  /** Door staff limited to specific events can't see or scan others. */
  const assertEventScope = (c: Context<Env>, eventId: string) => {
    const scope = c.get('org')?.eventIds;
    if (scope && !scope.includes(eventId)) throw new ApiError(404, 'Event not found');
  };
  const requireAdmin = (c: Context<Env>) => {
    const u = requireUser(c);
    if (u.role !== 'admin') throw new ApiError(403, 'Admins only');
    return u;
  };
  const ownedEvent = async (c: Context<Env>, id: string) => {
    const u = requireOrganizer(c);
    assertEventScope(c, id);
    const e = await store.getEvent(id);
    if (!e || e.organizerId !== u.id) throw new ApiError(404, 'Event not found');
    return { u, e };
  };


  // ---------- Email + notifications helpers ----------
  /** Email is best-effort: a provider hiccup must never fail the purchase or sign-up that triggered it. */
  const sendEmail = async (to: string, msg: Omit<EmailMessage, 'to'>) => {
    if (!mailer) return;
    try {
      await mailer.send({ ...msg, to });
    } catch (err) {
      console.error('email failed', msg.tag, err instanceof Error ? err.message : err);
    }
  };
  const notify = async (userId: string, kind: NotificationKind, title: string, body: string, link?: string, appName: AppNotification['app'] = 'web') => {
    try {
      await store.putNotification({ id: newId(), userId, kind, title, body, link, app: appName, createdAt: now().toISOString() });
      if (realtimeSender) {
        const unread = (await store.listNotifications(userId, 100)).filter((n) => !n.readAt).length;
        await realtime.toUser(userId, { type: 'notification', unread, title, body, link, app: appName });
      }
    } catch (err) {
      console.error('notification failed', kind, err);
    }
  };

  // ---------- Starticks Ads ----------
  const adsFlags: AdsFlags = { ...DEFAULT_FLAGS, ...adsOpts.flags };
  const metaCfg: MetaConfig = { mode: adsFlags.metaLive ? 'live' : 'fixture', apiVersion: 'v27.0', adAccountId: '', pageId: '', ...adsOpts.meta };
  if (metaCfg.mode === 'fixture') Object.assign(metaCfg, { adAccountId: metaCfg.adAccountId || 'fixture_account', pageId: metaCfg.pageId || 'fixture_page', instagramUserId: metaCfg.instagramUserId || 'fixture_ig' });
  // Live Graph calls require both the flag and an injected HTTP transport; otherwise the fixture answers.
  const graph: GraphTransport = adsFlags.metaLive && adsOpts.graph ? adsOpts.graph : (adsOpts.graph ?? new MetaFixture());
  const organizerSite = emailContext.site.replace('://', '://organizer.');
  const adsEngine = new AdsEngine({
    store,
    payments,
    now,
    secret: adsOpts.secret ?? randomBytes(32).toString('hex'),
    flags: adsFlags,
    meta: new MetaProvider(graph, metaCfg),
    site: emailContext.site,
    organizerSite: emailContext.site.startsWith('http://localhost') ? 'http://localhost:5174' : organizerSite,
    api: emailContext.api,
    settlementDays: adsOpts.settlementDays ?? 3,
    notify: (u, k, t, b, l, a) => notify(u, k, t, b, l, a),
  });
  const capi = adsFlags.pixel && metaCfg.pixelId ? new ConversionsApi(graph, metaCfg.pixelId, adsOpts.capiTestEventCode) : undefined;
  /** Ad attribution + Conversions API on every completed order (best effort: never blocks the order). */
  const adsOnPaid = async (o: Order, ctx: { ip?: string; userAgent?: string; fbc?: string; fbp?: string } = {}) => {
    try {
      await adsServer.creditOrder(o);
      if (capi && o.marketingConsent) {
        const e = await store.getEvent(o.eventId);
        await capi.purchase(o, { ...ctx, eventUrl: e ? `${emailContext.site}/e/${e.slug}-${e.id}` : emailContext.site });
      }
      const e = await store.getEvent(o.eventId);
      if (e && e.tiers.every((t) => t.sold >= t.capacity)) await adsEngine.onEventChanged(e.id);
    } catch (err) {
      console.error('ads order hook failed', o.id, err);
    }
  };
  let adsServer: import('./ads/serving').AdServer;

  /** Moves orders placed as a guest with this (now verified) email into the account. */
  const claimGuestOrders = async (u: StoredUser) => {
    for (const o of await store.listUserOrders(guestUserId(u.email))) await store.updateOrder({ ...o, userId: u.id });
  };

  // ---------- Email verification (6-digit code) ----------
  interface OtpState { hash: string; expiresAt: number; attempts: number; sentAt: number; day: string; sentToday: number }
  const OTP_TTL = 10 * 60_000;
  const otpKey = (userId: string) => `otp#${userId}`;
  const otpHash = (userId: string, code: string) => createHash('sha256').update(`${userId}:${code}`).digest('hex');
  const issueCode = async (u: StoredUser, opts: { enforceLimits: boolean }) => {
    const t = now().getTime();
    const day = now().toISOString().slice(0, 10);
    const prev = await store.getMeta<OtpState>(otpKey(u.id));
    const sentToday = prev && prev.day === day ? prev.sentToday : 0;
    if (opts.enforceLimits && prev) {
      if (t - prev.sentAt < 60_000) throw new ApiError(429, 'Please wait a minute before requesting another code');
      if (sentToday >= 5) throw new ApiError(429, 'Too many codes today. Try again tomorrow or contact support@starticks.com');
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await store.putMeta<OtpState>(otpKey(u.id), { hash: otpHash(u.id, code), expiresAt: t + OTP_TTL, attempts: 0, sentAt: t, day, sentToday: sentToday + 1 });
    await sendEmail(u.email, verificationEmail(emailContext, u.name, code));
  };
  /** Buying tickets and publishing events need a confirmed email (accounts from before verification count as confirmed). */
  const requireVerified = (u: StoredUser) => {
    if (u.emailVerified === false)
      throw new ApiError(403, 'Confirm your email first: enter the 6-digit code we sent you.', { email: 'unverified' });
  };

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: err.message, issues: err.issues }, err.status);
    if (err instanceof ConflictError) return c.json({ error: err.message }, 409);
    if (err instanceof SoldOutError) return c.json({ error: err.message }, 409);
    console.error(err);
    return c.json({ error: 'Something went wrong. Please try again.' }, 500);
  });
  app.notFound((c) => c.json({ error: 'Not found' }, 404));

  app.get('/health', (c) => c.json({ ok: true }));
  app.get('/categories', (c) => c.json(CATEGORIES));

  // ---------- Auth ----------
  app.post('/auth/signup', async (c) => {
    const input = parse(SignupInput, await body(c));
    await requireFeature('signups', 'New sign-ups are paused right now. Please try again later.');
    if (input.organizerName) await requireFeature('organizerSignups', 'New organizer accounts are paused right now. Sign up without an organizer name, or try again later.');
    const user: StoredUser = {
      id: newId(),
      name: input.name,
      email: input.email,
      passwordHash: await hashPassword(input.password),
      organizerName: input.organizerName,
      emailVerified: emailVerification ? false : undefined,
      createdAt: now().toISOString(),
    };
    try {
      await store.createUser(user);
    } catch (e) {
      if (e instanceof ConflictError)
        throw new ApiError(409, 'An account with this email already exists. Log in instead.', { email: 'Already registered' });
      throw e;
    }
    if (emailVerification) await issueCode(user, { enforceLimits: false });
    else {
      await claimGuestOrders(user);
      await sendEmail(user.email, welcomeEmail(emailContext, user.name));
    }
    return c.json({ token: await tokens.sign(user.id, user.tokenVersion ?? 0), user: toUser(user) }, 201);
  });

  app.post('/auth/verify-email', async (c) => {
    const u = requireUser(c);
    if (u.emailVerified !== false) return c.json(toUser(u));
    const { code } = parse(VerifyEmailInput, await body(c));
    const st = await store.getMeta<OtpState>(otpKey(u.id));
    if (!st || now().getTime() > st.expiresAt) throw new ApiError(400, 'That code has expired. Request a new one.', { code: 'Expired' });
    if (st.attempts >= 5) throw new ApiError(429, 'Too many attempts. Request a new code.', { code: 'Too many attempts' });
    if (st.hash !== otpHash(u.id, code)) {
      await store.putMeta<OtpState>(otpKey(u.id), { ...st, attempts: st.attempts + 1 });
      throw new ApiError(400, 'That code isn’t right. Check the latest email and try again.', { code: 'Incorrect code' });
    }
    await store.updateUser(u.id, { emailVerified: true });
    await store.deleteMeta(otpKey(u.id));
    await claimGuestOrders(u);
    await notify(u.id, 'account_verified', 'Email confirmed', 'Your account is ready. Find your next night out.', '/search');
    await sendEmail(u.email, welcomeEmail(emailContext, u.name));
    return c.json(toUser({ ...u, emailVerified: true }));
  });

  app.post('/auth/resend-code', async (c) => {
    const u = requireUser(c);
    if (u.emailVerified !== false) throw new ApiError(400, 'Your email is already confirmed');
    await issueCode(u, { enforceLimits: true });
    return c.json({ sent: true });
  });

  // ---------- In-app notifications ----------
  app.get('/me/notifications', async (c) => {
    const u = requireUser(c);
    const limit = Math.min(Number(c.req.query('limit') ?? 30) || 30, 100);
    const items = await store.listNotifications(u.id, Math.max(limit, 100));
    return c.json({ items: items.slice(0, limit), unread: items.filter((n) => !n.readAt).length });
  });
  app.post('/me/notifications/read', async (c) => {
    const u = requireUser(c);
    const { ids } = parse(MarkReadInput, await c.req.json().catch(() => ({})));
    await store.markNotificationsRead(u.id, ids?.length ? ids : 'all', now().toISOString());
    return c.json({ ok: true });
  });

  /** QR image for ticket emails (mail clients can't run scripts). Encodes only the code it's given; no lookup. */
  app.get('/qr.png', async (c) => {
    const d = (c.req.query('d') ?? '').toUpperCase();
    if (!/^[A-Z0-9]{4,40}$/.test(d)) throw new ApiError(400, 'Invalid code');
    const png = await QRCode.toBuffer(d, { margin: 1, width: 240, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#FFFFFF' } });
    return c.body(new Uint8Array(png), 200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' });
  });

  app.post('/auth/login', async (c) => {
    const input = parse(LoginInput, await body(c));
    const user = await store.getUserByEmail(input.email);
    // Same message either way so the endpoint doesn't reveal which emails are registered.
    if (!user || !(await verifyPassword(input.password, user.passwordHash)))
      throw new ApiError(401, 'Email or password is incorrect');
    if (user.suspended) throw new ApiError(403, 'This account is suspended. Contact support@starticks.com.');
    return c.json({ token: await tokens.sign(user.id, user.tokenVersion ?? 0), user: toUser(user) });
  });

  app.get('/me', (c) => c.json(toUser(requireUser(c))));

  /** Personal preferences (theme) — shared by the customer site, organizer app and mobile app. */
  app.put('/me/preferences', async (c) => {
    const u = requireUser(c);
    const p = parse(PreferencesInput, await body(c));
    const patch = { ...(p.theme ? { theme: p.theme } : {}), ...(p.language ? { language: p.language } : {}) };
    await store.updateUser(u.id, patch);
    return c.json(toUser({ ...u, ...patch }));
  });

  /**
   * Account deletion (required by the App Store and Google Play). Removes the profile, likes and templates and
   * frees the email. Ticket orders stay with the organizer as sales records (disclosed in the privacy policy).
   */
  app.delete('/me', async (c) => {
    const u = requireUser(c);
    const { password } = parse(z.object({ password: z.string().min(1, 'Enter your password to confirm') }), await body(c));
    if (!(await verifyPassword(password, u.passwordHash))) throw new ApiError(401, 'Password is incorrect', { password: 'Password is incorrect' });
    if (u.role === 'admin' && (await store.listUsers()).filter((x) => x.role === 'admin' && !x.suspended).length <= 1)
      throw new ApiError(409, 'You are the only admin. Make someone else an admin before deleting your account.');
    await deleteAccount(u, 'You have');
    return c.json({ deleted: true });
  });

  /**
   * Deletes an account: unsold events, templates, reviews, likes, follows, notifications and the profile.
   * Orders stay with the organizer as sales records. Refuses while upcoming events with ticket sales exist.
   */
  const deleteAccount = async (u: StoredUser, who: string) => {
    const events = await store.listOrganizerEvents(u.id);
    const live = events.filter((e) => e.status === 'published' && Date.parse(e.endsAt) >= now().getTime() && e.tiers.some((t) => t.sold > 0));
    if (live.length)
      throw new ApiError(409, `${who} ${live.length} upcoming event(s) with ticket sales. Cancel them or wait until they end, then delete the account.`);
    for (const e of events) if (!e.tiers.some((t) => t.sold > 0)) await store.deleteEvent(e.id);
    for (const t of await store.listTemplates(u.id)) await store.deleteTemplate(t.id);
    for (const r of (await store.listAllRatings()).filter((r) => r.userId === u.id)) await store.deleteRating(r.organizerId, u.id);
    await store.deleteUser(u.id);
  };

  app.post('/me/organizer', async (c) => {
    const u = requireUser(c);
    await requireFeature('organizerSignups', 'New organizer accounts are paused right now. Please try again later.');
    const { organizerName } = parse(BecomeOrganizerInput, await body(c));
    await store.setOrganizerName(u.id, organizerName);
    return c.json(toUser({ ...u, organizerName }));
  });

  // ---------- Discovery ----------
  /** Drops events from organizers the signed-in viewer has blocked. */
  const visibleTo = <T extends { organizerId: string }>(c: Context<Env>, list: T[]): T[] => {
    const blocked = (c.get('user') as StoredUser | undefined)?.blockedOrganizerIds;
    return blocked?.length ? list.filter((e) => !blocked.includes(e.organizerId)) : list;
  };

  app.get('/events', async (c) => {
    const q = parse(EventQuery, c.req.query());
    const events = visibleTo(c, filterEvents(await store.listPublishedEvents(), q, now()));
    events.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const cities = [...new Set(events.map((e) => e.venue?.city).filter(Boolean))];
    return c.json({ events: events.slice(0, q.limit).map(toPublic), total: events.length, cities });
  });

  /**
   * Best sellers right now: upcoming events ranked by tickets sold, then by how close to selling out.
   * Powers the "Selling fast" popup and banners. Cached briefly (public, cheap).
   */
  let trendingCache: { at: number; events: PublicEvent[]; stats: Record<string, { sold: number; left: number | null }> } | null = null;
  app.get('/events/trending', async (c) => {
    if (!(await features()).sellingFast) return c.json({ events: [], stats: {} });
    const limit = Math.min(Math.max(Number(c.req.query('limit')) || 6, 1), 12);
    if (!trendingCache || now().getTime() - trendingCache.at > 5 * 60_000) {
      const upcoming = filterEvents(await store.listPublishedEvents(), { limit: 200 }, now());
      const scored = upcoming
        .map((e) => {
          const sold = e.tiers.reduce((n, t) => n + (t.sold ?? 0), 0);
          const cap = e.tiers.reduce((n, t) => n + (t.capacity ?? 0), 0);
          const left = cap ? Math.max(0, cap - sold) : null;
          return { e, sold, left, fill: cap ? sold / cap : 0 };
        })
        .filter((x) => x.left !== 0)
        .sort((a, b) => b.sold - a.sold || b.fill - a.fill || a.e.startsAt.localeCompare(b.e.startsAt))
        .slice(0, 12);
      trendingCache = { at: now().getTime(), events: scored.map((x) => toPublic(x.e)), stats: Object.fromEntries(scored.map((x) => [x.e.id, { sold: x.sold, left: x.left }])) };
    }
    c.header('cache-control', 'public, max-age=120');
    const events = visibleTo(c, trendingCache.events).slice(0, limit);
    return c.json({ events, stats: Object.fromEntries(events.map((e) => [e.id, trendingCache!.stats[e.id]])) });
  });

  app.get('/cities', async (c) => {
    const counts = new Map<string, number>();
    for (const e of filterEvents(await store.listPublishedEvents(), { limit: 60 }, now()))
      if (e.venue?.city) counts.set(e.venue.city, (counts.get(e.venue.city) ?? 0) + 1);
    return c.json([...counts].sort((a, b) => b[1] - a[1]).map(([city, count]) => ({ city, count })));
  });

  app.get('/events/:id', async (c) => {
    const e = await store.getEvent(c.req.param('id'));
    const u = c.get('user');
    // Drafts are visible only to their organizer (for previews).
    if (!e || (e.status !== 'published' && e.organizerId !== u?.id)) throw new ApiError(404, 'Event not found');
    const more = visibleTo(c, filterEvents(await store.listPublishedEvents(), { limit: 4 }, now()))
      .filter((x) => x.id !== e.id && (x.organizerId === e.organizerId || x.category === e.category))
      .slice(0, 4)
      .map(toPublic);
    return c.json({ event: toPublic(e), related: more });
  });

  // ---------- Likes ----------
  app.get('/me/likes', async (c) => {
    const u = requireUser(c);
    const ids = await store.listLikes(u.id);
    const events = (await Promise.all(ids.map((id) => store.getEvent(id)))).filter(
      (e): e is StoredEvent => !!e && e.status === 'published',
    );
    return c.json({ ids, events: events.map(toPublic) });
  });
  app.put('/me/likes/:id', async (c) => {
    const u = requireUser(c);
    const e = await store.getEvent(c.req.param('id'));
    if (!e || e.status !== 'published') throw new ApiError(404, 'Event not found');
    await store.setLike(u.id, e.id, true);
    return c.json({ liked: true });
  });
  app.delete('/me/likes/:id', async (c) => {
    const u = requireUser(c);
    await store.setLike(u.id, c.req.param('id'), false);
    return c.json({ liked: false });
  });

  // ---------- Orders ----------
  const withEvent = async (orders: Order[]): Promise<OrderWithEvent[]> => {
    const cache = new Map<string, StoredEvent | null>();
    const out: OrderWithEvent[] = [];
    for (const o of orders) {
      if (!cache.has(o.eventId)) cache.set(o.eventId, await store.getEvent(o.eventId));
      const e = cache.get(o.eventId);
      if (!e) continue;
      const { id, title, startsAt, endsAt, timezone, coverUrl, format, venue, onlineUrl, organizerName } = e;
      const { guestTokenHash: _gth, ...pub } = o; // never sent to clients
      out.push({ ...pub, event: { id, title, startsAt, endsAt, timezone, coverUrl, format, venue, onlineUrl, organizerName } });
    }
    return out;
  };

  // ---------- Checkout & payments ----------
  const financeSettings = async (): Promise<ResolvedFinanceSettings> => {
    const stored = (await store.getMeta<FinanceSettings>('finance-settings')) ?? {};
    // Undefined/null stored keys fall back to the defaults.
    return { ...DEFAULT_FINANCE, ...Object.fromEntries(Object.entries(stored).filter(([, v]) => v !== undefined && v !== null)) } as ResolvedFinanceSettings;
  };
  const reservationsOf = (o: Order) => {
    const m = new Map<string, number>();
    for (const t of o.tickets) m.set(t.tierId, (m.get(t.tierId) ?? 0) + 1);
    return [...m].map(([tierId, quantity]) => ({ tierId, quantity }));
  };
  const CHECKOUT_HOLD_MS = 30 * 60_000;
  /** Return URLs must stay on Starticks (or localhost in development) so checkout can't bounce buyers elsewhere. */
  const safeReturnUrl = (url: string | undefined, fallback: string) => {
    if (!url) return fallback;
    try {
      const h = new URL(url).hostname;
      return h === 'starticks.com' || h.endsWith('.starticks.com') || h === 'localhost' || h === '127.0.0.1' ? url : fallback;
    } catch {
      return fallback;
    }
  };

  /** Confirms a paid order exactly once: issues tickets, notifies buyer + organizer, emails the confirmation. */
  const confirmPaid = async (orderId: string, paymentIntentId?: string) => {
    const o = await store.getOrder(orderId);
    if (!o || o.status === 'paid' || o.status === 'refunded') return o;
    const e = await store.getEvent(o.eventId);
    if (o.status === 'expired') {
      // Paid after the hold lapsed (rare race): the seats were released and may be resold, so refund automatically.
      if (paymentIntentId && payments) await payments.refund(paymentIntentId).catch((err) => console.error('auto-refund failed', o.id, err));
      const refunded: Order = { ...o, status: 'refunded', paymentIntentId, refundedAt: now().toISOString(), refundedAmount: o.total };
      await store.updateOrder(refunded);
      if (e) await sendEmail(o.buyerEmail, refundEmail(emailContext, refunded, e));
      return refunded;
    }
    return markPaid(o, { paymentIntentId: paymentIntentId ?? o.paymentIntentId });
  };
  /** Issues the tickets of a confirmed order exactly once per caller (callers check the status first). */
  const markPaid = async (o: Order, patch: Partial<Order>) => {
    const e = await store.getEvent(o.eventId);
    const paid: Order = { ...o, ...patch, status: 'paid', paidAt: now().toISOString(), checkoutUrl: undefined };
    await store.putTickets(paid.tickets);
    await store.updateOrder(paid);
    if (e) {
      const n = paid.tickets.length;
      await notify(paid.userId, 'order_confirmed', 'Order confirmed', `${n} ticket${n > 1 ? 's' : ''} for ${e.title}. Your QR codes are ready.`, '/tickets');
      await notify(e.organizerId, 'new_sale', 'New sale 🎉', `${paid.buyerName} bought ${n} ticket${n > 1 ? 's' : ''} for ${e.title}.`, `/events/${e.id}/attendees`, 'organizer');
      await sendEmail(paid.buyerEmail, orderConfirmationEmail(emailContext, paid, e));
    }
    await adsOnPaid(paid);
    return paid;
  };

  const market = createMarketplace({
    store,
    payments,
    now,
    emailContext,
    financeSettings: () => financeSettings(),
    notify: (u, k, t, b, l, a) => notify(u, k, t, b, l, a),
    sendEmail: (to, m) => sendEmail(to, m),
    markPaid: (o, patch) => markPaid(o, patch),
    reservationsOf: (o) => reservationsOf(o),
    requireUser: (c) => requireUser(c),
    requireOrganizer: (c) => requireOrganizer(c),
    requireAdmin: (c) => requireAdmin(c),
    requireVerified: (u) => requireVerified(u),
  });
  market.register(app);

  const partner = registerPartner(app, {
    store,
    now,
    keys: partners,
    financeSettings: () => financeSettings(),
    reservationsOf: (o) => reservationsOf(o),
    notifyOrganizer: (organizerId, title, text, link) => notify(organizerId, 'new_sale', title, text, link, 'organizer'),
  });

  /** Releases the seats of an unpaid checkout. Safe to call repeatedly. */
  const expireOrder = async (o: Order): Promise<Order> => {
    if (o.status !== 'pending') return o;
    if (o.source === 'partner') return partner.expire(o);
    if (o.paymentFlow === 'elements' || o.paymentFlow === 'payment_intent') return market.expireOrder(o);
    if (o.stripeSessionId && payments) {
      // The buyer may have paid seconds ago with the webhook still in flight: confirm instead of cancelling.
      const sess = await payments.getCheckout(o.stripeSessionId).catch(() => null);
      if (sess?.paid) return (await confirmPaid(o.id, sess.paymentIntentId)) ?? o;
      await payments.expireCheckout(o.stripeSessionId);
    }
    const fresh = await store.getOrder(o.id);
    if (!fresh || fresh.status !== 'pending') return fresh ?? o; // the webhook confirmed it meanwhile
    await store.releaseInventory(o.eventId, reservationsOf(o));
    const expired: Order = { ...fresh, status: 'expired', checkoutUrl: undefined };
    await store.updateOrder(expired);
    return expired;
  };
  const expireIfStale = async (o: Order) => (o.status === 'pending' && o.expiresAt && Date.parse(o.expiresAt) < now().getTime() ? expireOrder(o) : o);

  app.get('/pricing', async (c) => {
    const f = await financeSettings();
    const pub: PublicPricing = { feePercentBps: f.feePercentBps, feeFixed: f.feeFixed, feeMaxPerTicket: f.feeMaxPerTicket, feePaidBy: f.feePaidBy, taxRateBps: f.taxRateBps, taxLabel: f.taxLabel, taxOnFees: f.taxOnFees, currency: f.currency, feeFixedByCurrency: f.feeFixedByCurrency ?? {}, automaticTax: !!f.automaticTax };
    return c.json({ ...pub, payments: payments ? payments.mode : 'off' });
  });

  const OrderBody = OrderInput.extend({ successUrl: z.string().url().max(500).optional(), cancelUrl: z.string().url().max(500).optional() });
  type PlaceInput = z.infer<typeof OrderBody> & { returnUrl?: string };
  /**
   * Places an order for a signed-in buyer or a guest. Guests get a one-time access token (only its hash is stored)
   * for the confirmation page; their tickets are also emailed.
   *
   * `flow`: 'hosted' = Stripe-hosted Checkout redirect (POST /orders, unchanged response); 'elements' = the custom
   * checkout (POST /checkout/sessions) for USD events, which falls back to hosted Checkout for other currencies or
   * when Stripe Tax can't locate an in-person venue.
   */
  const placeOrder = async (c: Context<Env>, buyerId: string, input: PlaceInput, guest = false, flow: 'hosted' | 'elements' | 'sheet' = 'hosted') => {
    const guestToken = guest ? randomBytes(24).toString('hex') : undefined;
    const qty = new Map<string, number>();
    for (const i of input.items) qty.set(i.tierId, (qty.get(i.tierId) ?? 0) + i.quantity);
    const totalQty = [...qty.values()].reduce((a, b) => a + b, 0);
    if (totalQty > 10) throw new ApiError(400, 'You can buy up to 10 tickets per order');
    const finance = await financeSettings();

    for (let attempt = 0; ; attempt++) {
      const e = await store.getEvent(input.eventId);
      if (!e || e.status !== 'published') throw new ApiError(404, 'Event not found');
      if (Date.parse(e.endsAt) < now().getTime()) throw new ApiError(400, 'This event has ended');

      const orderId = newId();
      const tickets: Ticket[] = [];
      for (const [tierId, n] of qty) {
        const tier = e.tiers.find((t) => t.id === tierId);
        if (!tier) throw new ApiError(400, 'That ticket type is no longer available');
        if (n > tier.maxPerOrder) throw new ApiError(400, `Limit ${tier.maxPerOrder} "${tier.name}" per order`);
        if (tier.sold + n > tier.capacity)
          throw new ApiError(409, tier.sold >= tier.capacity ? `"${tier.name}" is sold out` : `Only ${tier.capacity - tier.sold} "${tier.name}" left`);
        for (let k = 0; k < n; k++)
          tickets.push({ code: newTicketCode(), orderId, eventId: e.id, tierId, tierName: tier.name, holderName: input.buyer.name, holderEmail: input.buyer.email, price: tier.price });
      }
      // The custom checkout is for USD events; Stripe Tax computes tax there (no flat admin tax rate on top).
      // Real Stripe needs a publishable key for Stripe.js; without one, keep buyers on hosted Checkout (never a dev simulator).
      const elementsReady = payments instanceof FakePayments || !!payments?.publishableKey;
      const usd = e.currency.toUpperCase() === MARKETPLACE_CURRENCY;
      let elements = flow === 'elements' && usd && elementsReady;
      // App Payment Sheet: a PaymentIntent with the flat tax included. Stripe Tax needs the Checkout Session, so with
      // Stripe Tax switched on the app uses hosted Checkout instead.
      const sheet = flow === 'sheet' && usd && elementsReady && !finance.automaticTax;
      // Stripe Tax on: Stripe computes tax at payment. Off: the admin flat rate applies (charged as a manual Stripe Tax Rate).
      const totals = computeTotals(tickets.map((t) => t.price), elements && finance.automaticTax ? { ...finance, taxRateBps: 0 } : finance, e.currency);
      const paid = totals.total > 0;
      if (paid && !payments) throw new ApiError(400, 'Card payments aren’t available yet. Please try again later.');
      if (paid) await requireFeature('paidTickets', 'Card payments are paused right now. Free events can still be booked.');
      let fallback: 'currency' | 'venue_address_incomplete' | 'not_configured' | 'automatic_tax' =
        flow !== 'hosted' && usd && !elementsReady ? 'not_configured' : flow === 'sheet' && usd && finance.automaticTax ? 'automatic_tax' : 'currency';
      let tax: Awaited<ReturnType<typeof market.taxFor>> = null;
      if (paid && (elements || sheet) && finance.requireOnboardingToSell) {
        const org = await store.getUser(e.organizerId);
        const snap = org ? await market.syncConnect(org, { maxAgeMs: 5 * 60_000 }) : null;
        if (!snap?.transfersActive) throw new ApiError(403, 'This organizer can’t take card payments yet. Please try again later.', { code: 'organizer_onboarding_required' });
      }
      if (paid && elements) {
        tax = await market.taxFor(e, finance);
        if (!tax) {
          console.warn('custom checkout unavailable: venue address incomplete for Stripe Tax', e.id);
          elements = false;
          fallback = 'venue_address_incomplete';
        }
      }
      if (elements && paid && !tax) elements = false;
      const flowUsed = !paid ? 'free' : elements ? 'elements' : sheet ? 'payment_intent' : 'hosted';
      const holdMs = flowUsed === 'elements' || flowUsed === 'payment_intent' ? ELEMENTS_HOLD_MS : CHECKOUT_HOLD_MS;
      let order: Order = {
        id: orderId,
        eventId: e.id,
        userId: buyerId,
        guest: guest || undefined,
        guestTokenHash: guestToken ? createHash('sha256').update(guestToken).digest('hex') : undefined,
        buyerName: input.buyer.name,
        buyerEmail: input.buyer.email,
        currency: e.currency,
        subtotal: totals.subtotal,
        fees: totals.fees,
        tax: totals.tax,
        total: totals.total,
        organizerShare: totals.organizerShare,
        platformFee: totals.platformRevenue,
        // Free orders are confirmed now; paid ones hold their seats until Stripe confirms payment via the webhook.
        status: paid ? 'pending' : 'paid',
        expiresAt: paid ? new Date(now().getTime() + holdMs).toISOString() : undefined,
        paidAt: paid ? undefined : now().toISOString(),
        tickets,
        attributionClickId: input.attributionClickId,
        marketingConsent: input.marketingConsent || undefined,
        paymentFlow: flowUsed,
        organizerId: e.organizerId,
        feePolicy: { feePercentBps: finance.feePercentBps, feeFixed: finance.feeFixed, feeMaxPerTicket: finance.feeMaxPerTicket, feePaidBy: finance.feePaidBy },
        expectedAmount: flowUsed === 'elements' || flowUsed === 'payment_intent' ? totals.subtotal + totals.fees : undefined,
        createdAt: now().toISOString(),
      };
      try {
        await store.createOrder(order, e, [...qty].map(([tierId, quantity]) => ({ tierId, quantity })), { writeTickets: !paid });
      } catch (err) {
        // A concurrent sale or tier edit raced us: re-read once and re-check availability.
        if (err instanceof SoldOutError && attempt < 2) continue;
        throw err;
      }
      const summary = (): CheckoutSummary => ({
        currency: e.currency,
        subtotal: order.subtotal,
        fees: order.fees,
        expectedAmount: order.subtotal + order.fees,
        feePaidBy: finance.feePaidBy,
        lines: [...qty].map(([tierId, quantity]) => {
          const tier = e.tiers.find((t) => t.id === tierId)!;
          return { tierId, name: tier.name, unitAmount: tier.price, quantity };
        }),
        taxCalculatedBy: flowUsed === 'elements' && finance.automaticTax ? 'stripe' : 'none',
      });

      if (!paid) {
        const n = order.tickets.length;
        await notify(buyerId, 'order_confirmed', 'Order confirmed', `${n} ticket${n > 1 ? 's' : ''} for ${e.title}. Your QR codes are ready.`, '/tickets');
        await notify(e.organizerId, 'new_sale', 'New sale 🎉', `${input.buyer.name} registered ${n} ticket${n > 1 ? 's' : ''} for ${e.title}.`, `/events/${e.id}/attendees`, 'organizer');
        await sendEmail(input.buyer.email, orderConfirmationEmail(emailContext, order, e));
        await adsOnPaid(order, { ip: c.req.header('x-forwarded-for')?.split(',')[0]?.trim(), userAgent: c.req.header('user-agent'), fbc: input.fbc, fbp: input.fbp });
        if (flow !== 'hosted') return c.json({ paymentFlow: 'free', orderId, status: 'paid', guestToken } satisfies CheckoutSessionResult, 201);
        const [full] = await withEvent([order]);
        return c.json(guestToken ? { ...full, guestToken } : full, 201);
      }
      const fill = (url: string) => url.replaceAll('{ORDER_ID}', orderId).replaceAll('{GUEST_TOKEN}', guestToken ?? '');

      if (flowUsed === 'elements') {
        // Custom checkout: Stripe Checkout Session (ui_mode elements); the web app mounts the Payment Element with its client secret.
        const fallbackReturn = `${emailContext.site}/checkout/complete?order={ORDER_ID}&session_id={CHECKOUT_SESSION_ID}${guestToken ? '&token={GUEST_TOKEN}' : ''}`;
        try {
          const session = await market.startCheckout(order, e, finance, tax!, fill(safeReturnUrl(input.returnUrl, fallbackReturn)));
          await store.updateOrder({ ...order, stripeSessionId: session.id });
          const out: CheckoutSessionResult = {
            paymentFlow: 'elements',
            orderId,
            clientSecret: session.clientSecret,
            expiresAt: order.expiresAt!,
            publishableKey: payments!.publishableKey,
            simulated: payments instanceof FakePayments || undefined,
            summary: summary(),
            guestToken,
          };
          return c.json(out, 201);
        } catch (err) {
          await store.releaseInventory(e.id, reservationsOf(order));
          await store.updateOrder({ ...order, status: 'expired' });
          console.error('stripe elements checkout failed', err);
          throw new ApiError(400, 'We couldn’t start the payment. Please try again.');
        }
      }

      if (flowUsed === 'payment_intent') {
        // App Payment Sheet: the device confirms the PaymentIntent (Apple Pay / Google Pay / card).
        try {
          const pi = await market.startPaymentSheet(order, e);
          await store.updateOrder({ ...order, paymentIntentId: pi.id });
          const account = payments instanceof FakePayments ? null : await platformCountry();
          const out: CheckoutSessionResult = {
            paymentFlow: 'payment_intent',
            orderId,
            paymentIntentClientSecret: pi.clientSecret,
            publishableKey: payments!.publishableKey,
            expiresAt: order.expiresAt!,
            merchantCountry: account ?? 'US',
            total: order.total,
            tax: order.tax ?? 0,
            simulated: payments instanceof FakePayments || undefined,
            summary: summary(),
            guestToken,
          };
          return c.json(out, 201);
        } catch (err) {
          // E.g. a restricted key without PaymentIntents write: keep the sale going on hosted Checkout (same totals).
          console.error('stripe payment sheet failed; falling back to hosted Checkout', err);
          order = { ...order, paymentFlow: 'hosted', expectedAmount: undefined };
          await store.updateOrder(order);
          fallback = 'not_configured';
        }
      }

      // Stripe Checkout: one line per ticket type, then fees and tax as their own lines so the receipt is clear.
      const lines: CheckoutLine[] = [...qty].map(([tierId, quantity]) => {
        const tier = e.tiers.find((t) => t.id === tierId)!;
        return { name: `${e.title} — ${tier.name}`, description: formatDateRange(e.startsAt, e.endsAt, e.timezone), unitAmount: tier.price, quantity };
      });
      if (order.fees > 0) lines.push({ name: 'Service fee', unitAmount: order.fees, quantity: 1 });
      if ((order.tax ?? 0) > 0) lines.push({ name: finance.taxLabel, unitAmount: order.tax!, quantity: 1 });
      try {
        const session = await payments!.createCheckout({
          orderId,
          currency: e.currency,
          lines,
          customerEmail: input.buyer.email,
          // Apps pass return URLs containing {ORDER_ID}; it's filled in here because the id doesn't exist until now.
          successUrl: fill(safeReturnUrl(input.successUrl, `${emailContext.site}/checkout/complete?order={ORDER_ID}`)),
          cancelUrl: fill(safeReturnUrl(input.cancelUrl, `${emailContext.site}/checkout/cancelled?order={ORDER_ID}`)),
          expiresAt: new Date(Date.parse(order.expiresAt!)),
        });
        const pending: Order = { ...order, stripeSessionId: session.id, checkoutUrl: session.url };
        await store.updateOrder(pending);
        if (flow !== 'hosted')
          return c.json({ paymentFlow: 'hosted', orderId, checkoutUrl: session.url, expiresAt: order.expiresAt!, reason: fallback, summary: summary(), guestToken } satisfies CheckoutSessionResult, 201);
        const [full] = await withEvent([pending]);
        return c.json(guestToken ? { ...full, guestToken } : full, 201);
      } catch (err) {
        await store.releaseInventory(e.id, reservationsOf(order));
        await store.updateOrder({ ...order, status: 'expired' });
        console.error('stripe checkout failed', err);
        throw new ApiError(400, 'We couldn’t start the payment. Please try again.');
      }
    }
  };

  /**
   * Custom checkout (USD): creates the order + seat hold and a Checkout Session (ui_mode elements). Signed-in buyers send
   * their token; guests don't (guest checkout must be switched on). Returns the client secret for Stripe.js.
   */
  const checkoutFor = (flow: 'elements' | 'sheet') => async (c: Context<Env>) => {
    const input = parse(CheckoutSessionInput, await body(c));
    const u = c.get('user');
    if (u) {
      requireVerified(u);
      return placeOrder(c, u.id, input, false, flow);
    }
    await requireFeature('guestCheckout', 'Guest checkout is unavailable right now. Sign in or create an account to get tickets.');
    const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (!(await store.ads.bump(`guestorder:${ip}:${now().toISOString().slice(0, 13)}`, 20, 7200)))
      throw new ApiError(429, 'Too many orders from this network. Try again in an hour, or sign in.');
    const existing = await store.getUserByEmail(input.buyer.email);
    return placeOrder(c, existing && !existing.suspended ? existing.id : guestUserId(input.buyer.email), input, true, flow);
  };
  app.post('/checkout/sessions', checkoutFor('elements'));
  /** App checkout: same order + seat hold, paid with Stripe's native Payment Sheet (Apple Pay / Google Pay / card). */
  app.post('/checkout/payment-sheet', checkoutFor('sheet'));

  /** Country of the platform Stripe account (Apple Pay merchant country), cached for a day. */
  let platformCountryCache: { country: string; at: number } | null = null;
  const platformCountry = async () => {
    if (platformCountryCache && Date.now() - platformCountryCache.at < 86_400_000) return platformCountryCache.country;
    const a = await payments!.platformAccount().catch(() => null);
    if (a?.country) platformCountryCache = { country: a.country, at: Date.now() };
    return a?.country ?? null;
  };

  /** Order payment status for the return page (owner's token, or ?token= for guests). Asks Stripe if the webhook is late. */
  app.get('/orders/:id/status', async (c) => {
    const o = await store.getOrder(c.req.param('id'));
    const u = c.get('user');
    const token = c.req.query('token') ?? '';
    const guestOk = !!o?.guestTokenHash && token.length >= 20 && createHash('sha256').update(token).digest('hex') === o.guestTokenHash;
    if (!o || !(guestOk || (u && o.userId === u.id))) throw new ApiError(404, 'Order not found');
    c.header('cache-control', 'no-store');
    if (o.paymentFlow !== 'elements') await expireIfStale(o);
    return c.json(await market.orderStatus((await store.getOrder(o.id)) ?? o));
  });

  // Local development only: simulate the buyer paying a custom-checkout session (no Stripe.js without a real key).
  if (payments instanceof FakePayments) {
    const fake = payments;
    app.post('/dev/checkout/:orderId/simulate', async (c) => {
      const o = await store.getOrder(c.req.param('orderId'));
      if (o?.paymentFlow === 'payment_intent' && o.paymentIntentId) {
        const pi = fake.completePaymentIntent(o.paymentIntentId);
        const r = await market.handleEvent({ id: `evt_dev_${o.id}`, type: 'payment_intent.succeeded', data: { object: pi } });
        return c.json({ result: r.result, status: await market.orderStatus((await store.getOrder(o.id))!) });
      }
      if (!o?.stripeSessionId || o.paymentFlow !== 'elements') throw new ApiError(404, 'No custom checkout for that order');
      const { tax } = parse(z.object({ tax: z.number().int().min(0).max(1_000_000).default(0) }), await c.req.json().catch(() => ({})));
      const sess = fake.completeElements(o.stripeSessionId, { tax });
      // Same path as Stripe's checkout.session.completed webhook.
      const r = await market.handleEvent({ id: `evt_dev_${o.id}`, type: 'checkout.session.completed', data: { object: sess } });
      return c.json({ result: r.result, status: await market.orderStatus((await store.getOrder(o.id))!) });
    });
  }

  app.post('/orders', async (c) => {
    const u = requireUser(c);
    requireVerified(u);
    return placeOrder(c, u.id, parse(OrderBody, await body(c)));
  });

  /** Guest checkout: no account needed. Orders attach to an existing account with that email, or wait for one. */
  app.post('/orders/guest', async (c) => {
    await requireFeature('guestCheckout', 'Guest checkout is unavailable right now. Sign in or create an account to get tickets.');
    const input = parse(OrderBody, await body(c));
    const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (!(await store.ads.bump(`guestorder:${ip}:${now().toISOString().slice(0, 13)}`, 20, 7200)))
      throw new ApiError(429, 'Too many orders from this network. Try again in an hour, or sign in.');
    const existing = await store.getUserByEmail(input.buyer.email);
    const buyerId = existing && !existing.suspended ? existing.id : guestUserId(input.buyer.email);
    return placeOrder(c, buyerId, input, true);
  });

  const guestOrder = async (c: Context<Env>) => {
    const o = await store.getOrder(c.req.param('id')!);
    const token = c.req.query('token') ?? '';
    const ok = o?.guestTokenHash && token.length >= 20 && createHash('sha256').update(token).digest('hex') === o.guestTokenHash;
    if (!o || !ok) throw new ApiError(404, 'Order not found');
    return o;
  };
  /** Guest confirmation page polls this until payment is confirmed. */
  app.get('/guest/orders/:id', async (c) => {
    const [full] = await withEvent([await expireIfStale(await guestOrder(c))]);
    if (!full) throw new ApiError(404, 'Order not found');
    return c.json(full);
  });
  app.post('/guest/orders/:id/cancel', async (c) => {
    const r = await expireOrder(await guestOrder(c));
    return c.json({ status: r.status });
  });

  app.get('/me/orders', async (c) => {
    const u = requireUser(c);
    const orders = await Promise.all((await store.listUserOrders(u.id)).map(expireIfStale));
    return c.json(await withEvent(orders.filter((o) => o.status !== 'expired' && o.source !== 'print')));
  });

  /** Single order (the checkout return page polls this until the webhook marks it paid). */
  app.get('/me/orders/:id', async (c) => {
    const u = requireUser(c);
    const o = await store.getOrder(c.req.param('id'));
    if (!o || o.userId !== u.id) throw new ApiError(404, 'Order not found');
    const [full] = await withEvent([await expireIfStale(o)]);
    if (!full) throw new ApiError(404, 'Order not found');
    return c.json(full);
  });

  /** Buyer abandons checkout: release the seats now instead of waiting for the hold to lapse. */
  app.post('/me/orders/:id/cancel', async (c) => {
    const u = requireUser(c);
    const o = await store.getOrder(c.req.param('id'));
    if (!o || o.userId !== u.id) throw new ApiError(404, 'Order not found');
    const r = await expireOrder(o);
    return c.json({ status: r.status });
  });

  /** Stripe → Starticks. Signature-verified; idempotent so Stripe's retries are harmless. */
  app.post('/stripe/webhook', async (c) => {
    if (!payments) return c.json({ error: 'Payments not configured' }, 404);
    const payload = await c.req.text();
    let event;
    try {
      event = await payments.verifyWebhook(payload, c.req.header('stripe-signature'));
    } catch {
      return c.json({ error: 'Invalid signature' }, 400);
    }
    // Stripe retries and can deliver an event more than once: process each event id once (claim kept 7 days).
    const dedupeKey = `stripe-evt#${event.id}`;
    if (event.id && !(await store.claim(dedupeKey, 7 * 86_400))) return c.json({ received: true, duplicate: true });
    try {
      return c.json(await handleStripeEvent(event));
    } catch (err) {
      // Let Stripe retry: forget the event id so the retry isn't treated as a duplicate.
      if (event.id) await store.release(dedupeKey).catch(() => undefined);
      console.error('stripe webhook failed', event.type, event.id, err);
      return c.json({ error: 'Webhook processing failed; Stripe will retry' }, 500);
    }
  });

  const handleStripeEvent = async (event: import('./payments').StripeEvent): Promise<Record<string, unknown>> => {
    const obj = event.data.object;
    const orderId = (obj.metadata?.orderId ?? obj.client_reference_id) as string | undefined;
    // Starticks Ads package and top-up payments.
    if (orderId?.startsWith('adpay_')) {
      await adsEngine.handleStripe(event.type, obj);
      return { received: true };
    }
    // Marketplace (custom checkout, ledger, disputes, transfers, Connect accounts).
    const m = await market.handleEvent(event);
    if (m.handled) return { received: true, result: m.result };
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        if (orderId && (obj.payment_status === 'paid' || event.type === 'checkout.session.async_payment_succeeded'))
          await confirmPaid(orderId, obj.payment_intent as string | undefined);
        break;
      case 'checkout.session.expired':
      case 'checkout.session.async_payment_failed':
        if (orderId) {
          const o = await store.getOrder(orderId);
          if (o) await expireOrder(o);
        }
        break;
      case 'charge.refunded': {
        // Refunds issued from the Stripe dashboard: mirror them so tickets are voided.
        const pi = obj.payment_intent as string | undefined;
        const oid = (obj.metadata?.orderId as string | undefined) ?? undefined;
        const o = oid ? await store.getOrder(oid) : null;
        if (o && o.status === 'paid' && (!pi || o.paymentIntentId === pi) && obj.refunded) await finalizeRefund(o, (obj.amount_refunded as number) ?? o.total, 'refunded_in_stripe');
        break;
      }
    }
    return { received: true };
  };

  /** Voids tickets, frees seats, records the refund and tells the buyer. */
  const finalizeRefund = async (o: Order, amount: number, reason: NonNullable<Order['refundReason']> = 'requested_by_admin', by = 'stripe:webhook') => {
    await store.deleteTickets(o.tickets.map((t) => t.code));
    await store.releaseInventory(o.eventId, reservationsOf(o));
    const refunded: Order = { ...o, status: 'refunded', refundedAt: now().toISOString(), refundedAmount: amount, refundReason: reason };
    await store.updateOrder(refunded);
    await market.recordRefund(o, amount, by);
    await adsServer.refundOrder(o, amount).catch((err) => console.error('ads refund hook failed', err));
    if (o.source === 'partner') return refunded; // the partner sees it, returns the money and tells the buyer
    const e = await store.getEvent(o.eventId);
    if (e) {
      await notify(o.userId, 'order_refunded', 'Refund issued', `${formatAmount(amount, o.currency)} for ${e.title} is on its way back to you.`, '/tickets');
      await sendEmail(o.buyerEmail, refundEmail(emailContext, refunded, e));
    }
    return refunded;
  };

  // ---------- Organizer ----------
  app.get('/organizer/events', async (c) => {
    const u = requireOrganizer(c);
    const scope = orgCtx(c)?.eventIds;
    return c.json((await store.listOrganizerEvents(u.id)).filter((e) => !scope || scope.includes(e.id)).map(toPublic));
  });

  app.post('/organizer/events', async (c) => {
    const u = requireOrganizer(c);
    const input = parse(EventInput, await body(c));
    await assertTemplateUsable(input.ticketTemplateId, u.id);
    const ts = now().toISOString();
    const id = newId();
    const e: StoredEvent = {
      ...input,
      id,
      slug: slugify(input.title),
      organizerId: u.id,
      organizerName: u.organizerName!,
      status: 'draft',
      tiers: mergeTiers([], input.tiers.map(({ id: _drop, ...t }) => t)),
      createdAt: ts,
      updatedAt: ts,
      version: 1,
    };
    await store.createEvent(e);
    return c.json(toPublic(e), 201);
  });

  app.get('/organizer/events/:id', async (c) => {
    const { e } = await ownedEvent(c, c.req.param('id'));
    return c.json(toPublic(e));
  });

  const mutate = async (c: Context<Env>, change: (e: StoredEvent) => StoredEvent) => {
    for (let attempt = 0; ; attempt++) {
      const { e } = await ownedEvent(c, c.req.param('id')!);
      const next = { ...change(e), version: e.version + 1, updatedAt: now().toISOString() };
      try {
        await store.replaceEvent(next);
        return next;
      } catch (err) {
        if (err instanceof ConflictError && attempt < 3) continue;
        throw err;
      }
    }
  };

  app.put('/organizer/events/:id', async (c) => {
    const input = parse(EventInput, await body(c));
    await assertTemplateUsable(input.ticketTemplateId, requireOrganizer(c).id);
    const e = await mutate(c, (cur) => {
      const sold = cur.tiers.some((t) => t.sold > 0);
      if (sold && input.currency !== cur.currency) throw new ApiError(400, "Currency can't change after tickets are sold");
      return { ...cur, ...input, slug: slugify(input.title), tiers: mergeTiers(cur.tiers, input.tiers) };
    });
    return c.json(toPublic(e));
  });

  app.post('/organizer/events/:id/publish', async (c) => {
    const org = requireOrganizer(c);
    requireVerified(org);
    const status = org.isDemo ? 'approved' : (org.organizerVerification ?? 'unverified');
    if (organizerVerification && status !== 'approved')
      throw new ApiError(
        403,
        status === 'pending'
          ? 'Your organizer verification is being reviewed (usually 1–2 business days). You can publish as soon as it’s approved.'
          : 'Verify your organizer account before your event can go live. It takes about 5 minutes.',
        { verification: status },
      );
    const fin = await financeSettings();
    if (fin.requireOnboardingToSell && payments) {
      const cur = await store.getEvent(c.req.param('id')!);
      if (cur && cur.currency.toUpperCase() === MARKETPLACE_CURRENCY && cur.tiers.some((t) => t.price > 0) && !(await market.syncConnect(org))?.transfersActive)
        throw new ApiError(403, 'Finish setting up payouts with Stripe before publishing paid tickets.', { code: 'organizer_onboarding_required' });
    }
    const e = await mutate(c, (cur) => {
      if (!cur.coverUrl) throw new ApiError(400, 'Add a cover image before publishing — events with images sell far better');
      return { ...cur, status: 'published' };
    });
    await notify(e.organizerId, 'event_published', 'Your event is live', `${e.title} is now on sale on Starticks.`, `/events/${e.id}/edit`, 'organizer');
    // Followers hear about it (only the first time it goes live, not on re-publish after edits).
    if (!e.announcedAt) {
      await store.replaceEvent({ ...e, announcedAt: now().toISOString(), version: e.version + 1 }).catch(() => undefined);
      const followers = await store.listFollowers(e.organizerId);
      for (const f of followers) await notify(f, 'new_event_followed', `New from ${e.organizerName}`, `${e.title} · ${formatDateRange(e.startsAt, e.endsAt, e.timezone)}`, `/e/${e.slug}-${e.id}`);
    }
    return c.json(toPublic(e));
  });

  app.post('/organizer/events/:id/unpublish', async (c) => {
    const e = await mutate(c, (cur) => ({ ...cur, status: 'draft' }));
    return c.json(toPublic(e));
  });

  app.delete('/organizer/events/:id', async (c) => {
    const { e } = await ownedEvent(c, c.req.param('id'));
    if (e.tiers.some((t) => t.sold > 0)) throw new ApiError(409, "Events with sales can't be deleted. Unpublish it instead.");
    await store.deleteEvent(e.id);
    return c.json({ deleted: true });
  });

  app.get('/organizer/events/:id/attendees', async (c) => {
    const { e } = await ownedEvent(c, c.req.param('id'));
    const [tickets, orders] = await Promise.all([store.listEventTickets(e.id), store.listEventOrders(e.id)]);
    const created = new Map(orders.map((o) => [o.id, o.createdAt]));
    const attendees: Attendee[] = tickets
      .map((t) => ({ ...t, orderCreatedAt: created.get(t.orderId) ?? '' }))
      .sort((a, b) => b.orderCreatedAt.localeCompare(a.orderCreatedAt));
    return c.json(attendees);
  });

  app.get('/organizer/stats', async (c) => {
    const u = requireOrganizer(c);
    const events = await store.listOrganizerEvents(u.id);
    const day = 86_400_000;
    const today = Date.UTC(now().getUTCFullYear(), now().getUTCMonth(), now().getUTCDate());
    const days = new Map<string, { amount: number; tickets: number }>();
    for (let i = 29; i >= 0; i--) days.set(new Date(today - i * day).toISOString().slice(0, 10), { amount: 0, tickets: 0 });

    let grossSales = 0;
    let ticketsSold = 0;
    let ordersCount = 0;
    let checkedIn = 0;
    const topEvents: OrganizerStats['topEvents'] = [];
    // Money totals are in the organizer's main currency (the one most of their events use); sales in other
    // currencies are reported separately instead of being added up as if they were the same money.
    // Main currency: the one with the most tickets sold, then the most events, then the newest event.
    const loaded = await Promise.all(events.map(async (e) => ({ e, orders: (await store.listEventOrders(e.id)).filter(isPaid), tickets: await store.listEventTickets(e.id) })));
    const counts = new Map<string, { sold: number; n: number; latest: string }>();
    for (const { e, tickets } of loaded) {
      const c = counts.get(e.currency) ?? { sold: 0, n: 0, latest: '' };
      counts.set(e.currency, { sold: c.sold + tickets.length, n: c.n + 1, latest: e.createdAt > c.latest ? e.createdAt : c.latest });
    }
    const mainCurrency = [...counts].sort((x, y) => y[1].sold - x[1].sold || y[1].n - x[1].n || y[1].latest.localeCompare(x[1].latest))[0]?.[0] ?? u.organizerProfile?.currency ?? 'USD';
    const otherGross: Record<string, number> = {};
    for (const { e, orders, tickets } of loaded) {
      const gross = orders.reduce((s, o) => s + o.subtotal, 0);
      if (e.currency !== mainCurrency) {
        otherGross[e.currency] = (otherGross[e.currency] ?? 0) + gross;
        ordersCount += orders.length;
        ticketsSold += tickets.length;
        checkedIn += tickets.filter((t) => t.checkedInAt).length;
        topEvents.push({ id: e.id, title: e.title, startsAt: e.startsAt, sold: e.tiers.reduce((n, t) => n + t.sold, 0), capacity: e.tiers.reduce((n, t) => n + t.capacity, 0), gross, currency: e.currency, status: e.status });
        continue;
      }
      grossSales += gross;
      ordersCount += orders.length;
      ticketsSold += tickets.length;
      checkedIn += tickets.filter((t) => t.checkedInAt).length;
      for (const o of orders) {
        const d = days.get(o.createdAt.slice(0, 10));
        if (d) {
          d.amount += o.subtotal;
          d.tickets += o.tickets.length;
        }
      }
      topEvents.push({
        id: e.id,
        title: e.title,
        startsAt: e.startsAt,
        status: e.status,
        gross,
        currency: e.currency,
        sold: e.tiers.reduce((s, t) => s + t.sold, 0),
        capacity: e.tiers.reduce((s, t) => s + t.capacity, 0),
      });
    }
    const stats: OrganizerStats = {
      grossSales,
      ticketsSold,
      ordersCount,
      liveEvents: events.filter((e) => e.status === 'published' && Date.parse(e.endsAt) >= now().getTime()).length,
      draftEvents: events.filter((e) => e.status === 'draft').length,
      checkInRate: ticketsSold ? checkedIn / ticketsSold : 0,
      currency: mainCurrency,
      otherCurrencyGross: otherGross,
      salesByDay: [...days].map(([date, v]) => ({ date, ...v })),
      topEvents: topEvents.sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    };
    return c.json(stats);
  });

  /**
   * A clearer reason for a failed scan: the code belongs to a checkout that was never paid, to another organizer
   * account's event, or doesn't exist at all.
   */
  const explainMissingTicket = async (code: string, orgId: string, otherEvent: StoredEvent | null) => {
    if (otherEvent && otherEvent.organizerId !== orgId)
      return new ApiError(404, 'This ticket is for an event on a different organizer account. Check you’re signed in to the right account.', { code: 'other_organizer' });
    for (const ev of await store.listOrganizerEvents(orgId)) {
      const o = (await store.listEventOrders(ev.id)).find((x) => x.tickets.some((tk) => tk.code === code));
      if (!o) continue;
      if (o.status === 'pending') return new ApiError(404, `Not paid yet: this checkout for ${ev.title} hasn’t been completed, so the ticket isn’t valid.`, { code: 'unpaid' });
      if (o.status === 'expired') return new ApiError(404, `Not valid: this checkout for ${ev.title} was never paid and the seats were released.`, { code: 'unpaid' });
      if (o.status === 'refunded') return new ApiError(404, `Refunded: this ticket for ${ev.title} was refunded and is no longer valid.`, { code: 'refunded' });
      return new ApiError(404, `Voided: this ticket for ${ev.title} was cancelled.`, { code: 'voided' });
    }
    return new ApiError(404, 'No ticket with that code. Check the code, or that the ticket is for one of your events.', { code: 'not_found' });
  };

  /** Releases seats held by checkouts that were never paid (the worker runs this; reads also expire lazily). */
  const sweepExpiredHolds = async () => {
    let released = 0;
    for (const o of await store.listAllOrders()) {
      if (o.status !== 'pending' || !o.expiresAt || Date.parse(o.expiresAt) >= now().getTime()) continue;
      const r = await expireOrder(o).catch((err) => (console.error('hold sweep failed', o.id, err), o));
      if (r.status === 'expired') released++;
    }
    return { released };
  };

  app.post('/organizer/checkin', async (c) => {
    const u = requireOrganizer(c);
    const input = parse(CheckInInput, await body(c));
    const code = input.code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const actor = orgCtx(c)?.actor;
    const scope = orgCtx(c)?.eventIds;
    const at = now().toISOString();
    const by = actor?.email ?? u.email;
    /** Every attempt goes into the event's scan history (best effort: never blocks the door). */
    const log = (eventId: string | undefined, r: Omit<ScanRecord, 'id' | 'eventId' | 'code' | 'scannedAt' | 'scannedBy'>, t?: Ticket | null) => {
      if (!eventId) return Promise.resolve();
      const rec: ScanRecord = {
        id: newId(),
        eventId,
        code,
        scannedAt: at,
        scannedBy: by,
        ...(t ? { holderName: t.holderName, tierName: t.tierName, orderId: t.orderId, physical: t.physical, serial: t.serial } : {}),
        ...r,
      };
      return store.putScan(rec).catch((err) => console.error('scan log failed', err));
    };
    // Only log against an event this account (and this team member) may scan.
    const scannable = async (eventId?: string) => {
      if (!eventId || (scope && !scope.includes(eventId))) return undefined;
      const ev = await store.getEvent(eventId);
      return ev && ev.organizerId === u.id ? ev.id : undefined;
    };
    const t = await store.getTicket(code);
    const e = t ? await store.getEvent(t.eventId) : null;
    if (!t || !e || e.organizerId !== u.id) {
      const err = await explainMissingTicket(code, u.id, t ? e : null);
      await log(await scannable(input.eventId), { result: 'invalid', reason: err.issues?.code ?? 'not_found', message: err.message });
      throw err;
    }
    if (scope && !scope.includes(e.id)) throw new ApiError(403, 'This ticket is for an event you’re not scanning', { event: 'other_event' });
    if (input.eventId && input.eventId !== e.id) {
      await log(await scannable(input.eventId), { result: 'wrong_event', reason: 'other_event', message: `This ticket is for "${e.title}"` }, t);
      throw new ApiError(400, `This ticket is for "${e.title}"`, { event: 'other_event' });
    }
    const duplicate = async (ticket: Ticket | null) => {
      await log(e.id, { result: 'duplicate', message: 'Already checked in', firstCheckedInAt: ticket?.checkedInAt }, ticket);
      return c.json({ error: 'Already checked in', ticket, event: { id: e.id, title: e.title } }, 409);
    };
    if (t.checkedInAt) return duplicate(t);
    try {
      const ticket = await store.checkIn(code, at, by);
      await log(e.id, { result: 'valid' }, ticket);
      const order = (await store.listEventOrders(e.id)).find((o) => o.id === ticket.orderId);
      // Physical tickets belong to the organizer's own print order: nobody to notify.
      if (order && !ticket.physical) await notify(order.userId, 'ticket_checked_in', 'Checked in ✓', `Enjoy ${e.title}! ${ticket.holderName}'s ${ticket.tierName} ticket was scanned.`, '/tickets');
      return c.json({ ticket, event: { id: e.id, title: e.title } });
    } catch (err) {
      if (err instanceof ConflictError) return duplicate(await store.getTicket(code));
      throw err;
    }
  });

  /** Scan history for an event, newest first, with running totals. */
  app.get('/organizer/checkin/history', async (c) => {
    const u = requireOrganizer(c);
    const eventId = c.req.query('eventId') ?? '';
    const scope = orgCtx(c)?.eventIds;
    const e = await store.getEvent(eventId);
    if (!e || e.organizerId !== u.id || (scope && !scope.includes(e.id))) throw new ApiError(404, 'Event not found');
    const limit = Math.min(Math.max(Number(c.req.query('limit')) || 100, 1), 500);
    const scans = await store.listScans(e.id, limit);
    const tickets = (await store.listEventTickets(e.id));
    const admitted = tickets.filter((t) => t.checkedInAt).length;
    return c.json({ event: { id: e.id, title: e.title }, scans, totals: { admitted, total: tickets.length, physicalAdmitted: tickets.filter((t) => t.checkedInAt && t.physical).length } });
  });

  app.post('/organizer/uploads', async (c) => {
    requireOrganizer(c);
    const { contentType } = parse(z.object({ contentType: z.string() }), await body(c));
    if (!ALLOWED_IMAGE_TYPES[contentType]) throw new ApiError(400, 'Use a JPG, PNG or WebP image');
    return c.json(await media.createUpload(contentType));
  });

  // Local development only: emulate the S3 presigned POST and serve the file back.
  if (media instanceof MemoryMedia) {
    app.post('/dev-uploads/:key', bodyLimit({ maxSize: MAX_UPLOAD_BYTES + 10_000 }), async (c) => {
      const form = await c.req.formData();
      const file = form.get('file');
      if (!(file instanceof File)) throw new ApiError(400, 'Missing file');
      media.files.set(c.req.param('key'), { type: file.type, body: new Uint8Array(await file.arrayBuffer()) });
      return c.body(null, 204);
    });
    app.get('/dev-uploads/:key', (c) => {
      const f = media.files.get(c.req.param('key'));
      if (!f) return c.json({ error: 'Not found' }, 404);
      return c.body(f.body as Uint8Array<ArrayBuffer>, 200, { 'content-type': f.type, 'cache-control': 'public, max-age=3600' });
    });
  }

  // ---------- CMS: public site content ----------
  const siteSettings = async (): Promise<SiteSettings> => (await store.getSiteSettings()) ?? DEFAULT_SITE_SETTINGS;

  app.get('/site', async (c) => {
    const settings = await siteSettings();
    const upcoming = visibleTo(c, filterEvents(await store.listPublishedEvents(), { limit: 60 }, now()));
    const byId = new Map(upcoming.map((e) => [e.id, e]));
    // Pinned order from the CMS first, then any events admins flagged as featured.
    const pinned = settings.featuredEventIds.map((id) => byId.get(id)).filter((e): e is StoredEvent => !!e);
    const flagged = upcoming.filter((e) => e.featured && !settings.featuredEventIds.includes(e.id));
    const f = await financeSettings();
    const pricing: PublicPricing = { feePercentBps: f.feePercentBps, feeFixed: f.feeFixed, feeMaxPerTicket: f.feeMaxPerTicket, feePaidBy: f.feePaidBy, taxRateBps: f.taxRateBps, taxLabel: f.taxLabel, taxOnFees: f.taxOnFees, currency: f.currency, feeFixedByCurrency: f.feeFixedByCurrency ?? {}, automaticTax: !!f.automaticTax };
    return c.json({ settings, featured: [...pinned, ...flagged].slice(0, 8).map(toPublic), pricing, payments: payments ? payments.mode : 'off', realtimeUrl: realtimeUrl ?? null });
  });

  // ---------- Ticket templates (print studio) ----------
  const resolveTemplate = async (id: string | undefined, organizerId: string): Promise<TicketTemplate> => {
    const builtin = findBuiltinTemplate(id ?? DEFAULT_TEMPLATE_ID);
    if (builtin) return builtin;
    const custom = id ? await store.getTemplate(id) : null;
    return custom && custom.organizerId === organizerId ? custom : findBuiltinTemplate(DEFAULT_TEMPLATE_ID)!;
  };
  const assertTemplateUsable = async (id: string | undefined, organizerId: string) => {
    if (!id || findBuiltinTemplate(id)) return;
    const t = await store.getTemplate(id);
    if (!t || t.organizerId !== organizerId) throw new ApiError(400, 'Choose a ticket template from your studio', { ticketTemplateId: 'Unknown template' });
  };

  /** The template a ticket holder's printable ticket uses (public: templates hold no private data). */
  app.get('/events/:id/ticket-template', async (c) => {
    const e = await store.getEvent(c.req.param('id'));
    if (!e) throw new ApiError(404, 'Event not found');
    return c.json(await resolveTemplate(e.ticketTemplateId, e.organizerId));
  });

  // ---------- Printed (physical) tickets ----------
  /** A print batch is a $0 order with source 'print': it reserves seats like a sale, and its tickets are marked physical. */
  const toBatch = async (o: Order): Promise<PrintBatch> => {
    const live = await Promise.all(o.tickets.map((t) => store.getTicket(t.code)));
    return {
      id: o.id,
      eventId: o.eventId,
      tierId: o.tickets[0]?.tierId ?? '',
      tierName: o.tickets[0]?.tierName ?? '',
      label: o.print?.label ?? o.buyerName,
      note: o.print?.note,
      templateId: o.print?.templateId,
      quantity: o.tickets.length,
      codes: o.tickets.map((t) => t.code),
      voided: o.print?.voided ?? 0,
      scanned: live.filter((t) => t?.checkedInAt).length,
      createdAt: o.createdAt,
      createdBy: o.print?.createdBy ?? '',
    };
  };

  app.post('/organizer/events/:id/print-batches', async (c) => {
    await requireFeature('printedTickets', 'Printing tickets is unavailable right now.');
    const { u, e } = await ownedEvent(c, c.req.param('id'));
    const input = parse(PrintBatchInput, await body(c));
    if (e.status !== 'published') throw new ApiError(400, 'Publish the event before printing tickets');
    if (Date.parse(e.endsAt) < now().getTime()) throw new ApiError(400, 'This event has ended');
    const tier = e.tiers.find((t) => t.id === input.tierId);
    if (!tier) throw new ApiError(400, 'Pick a ticket type', { tierId: 'Unknown ticket type' });
    const left = tier.capacity - tier.sold;
    if (input.quantity > left) throw new ApiError(409, left ? `Only ${left} “${tier.name}” tickets are left` : `“${tier.name}” is sold out`, { quantity: `Max ${left}` });
    if (input.templateId) await assertTemplateUsable(input.templateId, u.id);
    const actor = orgCtx(c)?.actor ?? u;
    const id = newId();
    const tickets: Ticket[] = Array.from({ length: input.quantity }, (_, i) => ({
      code: newTicketCode(),
      orderId: id,
      eventId: e.id,
      tierId: tier.id,
      tierName: tier.name,
      holderName: input.label,
      holderEmail: u.email,
      price: tier.price,
      physical: true,
      batchId: id,
      serial: i + 1,
    }));
    const order: Order = {
      id,
      eventId: e.id,
      userId: u.id,
      buyerName: input.label,
      buyerEmail: u.email,
      currency: e.currency,
      subtotal: 0,
      fees: 0,
      tax: 0,
      total: 0,
      organizerShare: 0,
      platformFee: 0,
      status: 'paid',
      paidAt: now().toISOString(),
      source: 'print',
      print: { label: input.label, note: input.note, templateId: input.templateId, createdBy: actor.email },
      tickets,
      createdAt: now().toISOString(),
    };
    try {
      // Seats are reserved atomically with the order; ticket records are written in batches afterwards.
      await store.createOrder(order, e, [{ tierId: tier.id, quantity: input.quantity }], { writeTickets: false });
    } catch (err) {
      if (err instanceof SoldOutError) throw new ApiError(409, `Not enough “${tier.name}” tickets left. Refresh and try again.`);
      throw err;
    }
    try {
      await store.putTickets(tickets);
    } catch (err) {
      await store.releaseInventory(e.id, [{ tierId: tier.id, quantity: input.quantity }]);
      await store.updateOrder({ ...order, status: 'expired' });
      throw err;
    }
    const fresh = await store.getEvent(e.id);
    if (fresh && fresh.tiers.every((t) => t.sold >= t.capacity)) await adsEngine.onEventChanged(e.id);
    return c.json(await toBatch(order), 201);
  });

  app.get('/organizer/events/:id/print-batches', async (c) => {
    const { e } = await ownedEvent(c, c.req.param('id'));
    const batches = (await store.listEventOrders(e.id)).filter((o) => o.source === 'print' && o.status === 'paid' && o.tickets.length);
    return c.json(await Promise.all(batches.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(toBatch)));
  });

  /** Voids unscanned printed tickets (all of a batch's, or the listed codes) and puts the seats back on sale. */
  app.post('/organizer/events/:id/print-batches/:batchId/void', async (c) => {
    const { e } = await ownedEvent(c, c.req.param('id'));
    const { codes } = parse(VoidPrintedInput, await c.req.json().catch(() => ({})));
    const o = await store.getOrder(c.req.param('batchId'));
    if (!o || o.eventId !== e.id || o.source !== 'print') throw new ApiError(404, 'Print batch not found');
    const live = await Promise.all(o.tickets.map((t) => store.getTicket(t.code)));
    const unscanned = o.tickets.filter((t, i) => live[i] && !live[i]!.checkedInAt).map((t) => t.code);
    const target = codes ? codes.map((x) => x.toUpperCase()) : unscanned;
    const bad = target.filter((x) => !unscanned.includes(x));
    if (bad.length) throw new ApiError(400, `${bad.length} ticket${bad.length > 1 ? 's are' : ' is'} already scanned or not in this batch`, { codes: bad.join(', ') });
    if (!target.length) return c.json(await toBatch(o));
    await store.deleteTickets(target);
    const byTier = new Map<string, number>();
    for (const t of o.tickets) if (target.includes(t.code)) byTier.set(t.tierId, (byTier.get(t.tierId) ?? 0) + 1);
    await store.releaseInventory(e.id, [...byTier].map(([tierId, quantity]) => ({ tierId, quantity })));
    const remaining = o.tickets.filter((t) => !target.includes(t.code));
    const next: Order = { ...o, tickets: remaining, status: remaining.length ? 'paid' : 'expired', print: { ...o.print!, voided: (o.print?.voided ?? 0) + target.length } };
    await store.updateOrder(next);
    return c.json({ ...(await toBatch(next)), voidedNow: target.length });
  });

  app.get('/organizer/templates', async (c) => {
    const u = requireOrganizer(c);
    return c.json({ builtin: BUILTIN_TEMPLATES, custom: await store.listTemplates(u.id) });
  });
  app.post('/organizer/templates', async (c) => {
    const u = requireOrganizer(c);
    const input = parse(TicketTemplateInput, await body(c));
    if ((await store.listTemplates(u.id)).length >= 50) throw new ApiError(400, 'You can keep up to 50 templates');
    const ts = now().toISOString();
    const t: TicketTemplate = { ...input, id: newId(), organizerId: u.id, createdAt: ts, updatedAt: ts };
    await store.putTemplate(t);
    return c.json(t, 201);
  });
  const ownedTemplate = async (c: Context<Env>, id: string) => {
    const u = requireOrganizer(c);
    const t = await store.getTemplate(id);
    if (!t || t.organizerId !== u.id) throw new ApiError(404, 'Template not found');
    return { u, t };
  };
  app.put('/organizer/templates/:id', async (c) => {
    const { t } = await ownedTemplate(c, c.req.param('id'));
    const input = parse(TicketTemplateInput, await body(c));
    const next: TicketTemplate = { ...t, ...input, updatedAt: now().toISOString() };
    await store.putTemplate(next);
    return c.json(next);
  });
  app.delete('/organizer/templates/:id', async (c) => {
    const { u, t } = await ownedTemplate(c, c.req.param('id'));
    const inUse = (await store.listOrganizerEvents(u.id)).filter((e) => e.ticketTemplateId === t.id);
    if (inUse.length) throw new ApiError(409, `Used by ${inUse.length} event(s): ${inUse.map((e) => e.title).slice(0, 3).join(', ')}. Pick another template for them first.`);
    await store.deleteTemplate(t.id);
    return c.json({ deleted: true });
  });

  // ---------- Admin ----------
  app.get('/admin/stats', async (c) => {
    requireAdmin(c);
    const [users, events, allOrders] = await Promise.all([store.listUsers(), store.listAllEvents(), store.listAllOrders()]);
    const paid = allOrders.filter(isPaid);
    // Money figures are in USD; sales in other currencies are listed per currency, never added in.
    const isUsd = (o: { currency?: string }) => (o.currency || 'USD').toUpperCase() === 'USD';
    const orders = paid.filter(isUsd);
    const otherCurrencyGross: Record<string, number> = {};
    for (const o of paid) if (!isUsd(o)) otherCurrencyGross[o.currency.toUpperCase()] = (otherCurrencyGross[o.currency.toUpperCase()] ?? 0) + o.subtotal;
    const day = 86_400_000;
    const today = Date.UTC(now().getUTCFullYear(), now().getUTCMonth(), now().getUTCDate());
    const series = new Map<string, { sales: number; orders: number; signups: number }>();
    for (let i = 29; i >= 0; i--) series.set(new Date(today - i * day).toISOString().slice(0, 10), { sales: 0, orders: 0, signups: 0 });
    for (const o of orders) {
      const d = series.get(o.createdAt.slice(0, 10));
      if (d) {
        d.sales += o.subtotal;
        d.orders++;
      }
    }
    for (const u of users) {
      const d = series.get(u.createdAt.slice(0, 10));
      if (d) d.signups++;
    }
    const grossByOrg = new Map<string, number>();
    const eventOrg = new Map(events.map((e) => [e.id, e.organizerId]));
    for (const o of orders) {
      const org = eventOrg.get(o.eventId);
      if (org) grossByOrg.set(org, (grossByOrg.get(org) ?? 0) + o.subtotal);
    }
    const nowMs = now().getTime();
    const stats: AdminStats = {
      users: users.length,
      organizers: users.filter((u) => u.organizerName).length,
      admins: users.filter((u) => u.role === 'admin').length,
      suspended: users.filter((u) => u.suspended).length,
      events: {
        total: events.length,
        published: events.filter((e) => e.status === 'published').length,
        draft: events.filter((e) => e.status === 'draft').length,
        cancelled: events.filter((e) => e.status === 'cancelled').length,
        upcoming: events.filter((e) => e.status === 'published' && Date.parse(e.endsAt) >= nowMs).length,
      },
      orders: paid.length,
      ticketsSold: paid.reduce((n, o) => n + o.tickets.length, 0),
      grossSales: orders.reduce((n, o) => n + o.subtotal, 0),
      feeRevenue: orders.reduce((n, o) => n + o.fees, 0),
      currency: 'USD',
      otherCurrencyGross,
      demo: { users: users.filter((u) => u.isDemo).length, events: events.filter((e) => e.isDemo).length },
      series: [...series].map(([date, v]) => ({ date, ...v })),
      topOrganizers: users
        .filter((u) => u.organizerName)
        .map((u) => ({ id: u.id, name: u.organizerName!, events: events.filter((e) => e.organizerId === u.id).length, gross: grossByOrg.get(u.id) ?? 0 }))
        .sort((a, b) => b.gross - a.gross)
        .slice(0, 5),
    };
    return c.json(stats);
  });

  app.get('/admin/users', async (c) => {
    requireAdmin(c);
    const q = c.req.query('q')?.trim().toLowerCase();
    const [users, events] = await Promise.all([store.listUsers(), store.listAllEvents()]);
    const counts = new Map<string, number>();
    for (const e of events) counts.set(e.organizerId, (counts.get(e.organizerId) ?? 0) + 1);
    const rows: AdminUser[] = users
      .filter((u) => !q || [u.name, u.email, u.organizerName].join(' ').toLowerCase().includes(q))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((u) => ({ ...toUser(u), eventsCount: counts.get(u.id) ?? 0 }));
    return c.json(rows);
  });

  app.patch('/admin/users/:id', async (c) => {
    const me = requireAdmin(c);
    const id = c.req.param('id');
    const patch = parse(AdminUserPatch, await body(c));
    if (id === me.id && (patch.role === 'user' || patch.suspended)) throw new ApiError(400, "You can't remove your own admin access or suspend yourself");
    const target = await store.getUser(id);
    if (!target) throw new ApiError(404, 'User not found');
    const { email, ...rest } = patch;
    if (email && email !== target.email) {
      try {
        await store.changeEmail(id, email);
      } catch (err) {
        if (err instanceof ConflictError) throw new ApiError(409, 'Another account already uses that email', { email: 'Already in use' });
        throw err;
      }
    }
    if (Object.keys(rest).length) await store.updateUser(id, rest);
    if (patch.role === 'admin' && target.role !== 'admin')
      await notify(id, 'admin_granted', 'You’re now an admin', 'You can manage Starticks at admin.starticks.com.', 'https://admin.starticks.com', 'admin');
    return c.json(toUser((await store.getUser(id))!));
  });

  /** Admin: delete someone's account (same rules as self-service deletion). */
  app.delete('/admin/users/:id', async (c) => {
    const me = requireAdmin(c);
    const target = await store.getUser(c.req.param('id'));
    if (!target) throw new ApiError(404, 'User not found');
    if (target.id === me.id) throw new ApiError(400, 'Use Account → Delete account to delete your own account');
    if (target.role === 'admin') throw new ApiError(400, 'Remove their admin access first');
    await deleteAccount(target, 'This account has');
    console.info('admin deleted account', target.id, 'by', me.email);
    return c.json({ deleted: true });
  });

  /** Admin: set a new password (signs the person out everywhere by default) or email them a reset code. */
  app.post('/admin/users/:id/password', async (c) => {
    const me = requireAdmin(c);
    const target = await store.getUser(c.req.param('id'));
    if (!target) throw new ApiError(404, 'User not found');
    const input = parse(AdminSetPasswordInput, await body(c));
    if ('sendResetEmail' in input) {
      const t = now().getTime();
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      await store.putMeta<ResetState>(resetKey(target.id), { hash: otpHash(target.id, code), expiresAt: t + 15 * 60_000, attempts: 0, sentAt: t, day: now().toISOString().slice(0, 10), sentToday: 1 });
      await sendEmail(target.email, passwordResetEmail(emailContext, target.name, code));
      return c.json({ sent: true });
    }
    const tokenVersion = input.signOutEverywhere ? (target.tokenVersion ?? 0) + 1 : (target.tokenVersion ?? 0);
    await store.updateUser(target.id, { passwordHash: await hashPassword(input.password), tokenVersion });
    console.info('admin set password', target.id, 'by', me.email);
    return c.json({ updated: true, signedOut: input.signOutEverywhere });
  });

  /** Admin: feature switches. */
  app.get('/admin/features', async (c) => {
    requireAdmin(c);
    return c.json(await features());
  });
  app.put('/admin/features', async (c) => {
    const me = requireAdmin(c);
    const patch = parse(FeatureFlagsPatch, await body(c));
    const next = { ...(await features()), ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as FeatureFlags;
    await store.putMeta('features', next);
    featureCache = { at: now().getTime(), flags: next };
    console.info('features updated by', me.email, patch);
    return c.json(next);
  });

  /**
   * Admin: data purge. Previews counts unless `confirm` is true. Never touches paid orders, tickets, payouts
   * or anything needed for accounting.
   */
  app.post('/admin/purge', async (c) => {
    const me = requireAdmin(c);
    const input = parse(PurgeInput, await body(c));
    const run = input.confirm;
    if (run && input.targets.includes('demo') && me.isDemo) throw new ApiError(400, 'Sign in with a real admin account to remove demo data.');
    const cutoff = now().getTime() - input.olderThanDays * 86_400_000;
    const older = (iso?: string) => !!iso && Date.parse(iso) < cutoff;
    const counts: PurgeResult['counts'] = {};
    const want = new Set(input.targets);
    const users = await store.listUsers();

    if (want.has('demo')) {
      const events = await store.listAllEvents();
      counts.demo = users.filter((u) => u.isDemo).length + events.filter((e) => e.isDemo).length;
      if (run) await removeDemo(store);
    }
    if (want.has('abandonedCheckouts')) {
      const stale = (await store.listAllOrders()).filter((o) => o.status === 'expired' && older(o.createdAt));
      counts.abandonedCheckouts = stale.length;
      if (run) for (const o of stale) await store.deleteOrder(o);
    }
    if (want.has('readNotifications')) {
      let n = 0;
      for (const u of users) {
        const old = (await store.listNotifications(u.id, 1000)).filter((x) => x.readAt && older(x.createdAt));
        n += old.length;
        if (run && old.length) await store.deleteNotifications(u.id, old);
      }
      counts.readNotifications = n;
    }
    if (want.has('resolvedSupport')) {
      const done = (await store.listSupportTickets('resolved')).filter((t) => older(t.updatedAt));
      counts.resolvedSupport = done.length;
      if (run) for (const t of done) await store.deleteSupportTicket(t.id);
    }
    if (want.has('scanHistory')) {
      let n = 0;
      for (const e of (await store.listAllEvents()).filter((e) => older(e.endsAt))) {
        const scans = await store.listScans(e.id, 100_000);
        n += scans.length;
        if (run && scans.length) await store.deleteScans(scans);
      }
      counts.scanHistory = n;
    }
    // "No exception" purges: may need several calls on a big table (each works for a few seconds).
    let more = false;
    const deadline = Date.now() + 6000;
    if (want.has('allOrders')) {
      const r = await store.purgeAllOrders({ dryRun: !run, deadline });
      counts.allOrders = r.count;
      more ||= !r.done;
      // Nothing is sold or held any more: every ticket type goes back to zero sold.
      if (run && r.done)
        for (const e of await store.listAllEvents())
          if (e.tiers.some((t) => t.sold !== 0))
            await store.replaceEvent({ ...e, tiers: e.tiers.map((t) => ({ ...t, sold: 0 })), version: e.version + 1, updatedAt: now().toISOString() }).catch((err) => console.error('reset sold', e.id, err));
    }
    if (want.has('allTransactions')) {
      const r = await store.purgeAllTransactions({ dryRun: !run, deadline });
      counts.allTransactions = r.count;
      more ||= !r.done;
    }
    if (want.has('unverifiedAccounts')) {
      const orders = await store.listAllOrders();
      const buyers = new Set(orders.map((o) => o.userId));
      const organizers = new Set((await store.listAllEvents()).map((e) => e.organizerId));
      const stale = [];
      for (const u of users) {
        if (u.emailVerified || u.role === 'admin' || u.isDemo || !older(u.createdAt) || buyers.has(u.id) || organizers.has(u.id)) continue;
        if ((await store.listUserMemberships(u.id)).length) continue;
        stale.push(u);
      }
      counts.unverifiedAccounts = stale.length;
      if (run) for (const u of stale) await store.deleteUser(u.id);
    }
    if (run) console.info('data purge by', me.email, input.targets, input.olderThanDays, counts);
    const result: PurgeResult = { dryRun: !run, olderThanDays: input.olderThanDays, counts, ...(more ? { more: true } : {}) };
    return c.json(result);
  });

  const adminRow = async (e: StoredEvent): Promise<AdminEventRow> => {
    const orders = (await store.listEventOrders(e.id)).filter(isPaid);
    return {
      id: e.id,
      slug: e.slug,
      title: e.title,
      organizerId: e.organizerId,
      organizerName: e.organizerName,
      status: e.status,
      featured: !!e.featured,
      isDemo: !!e.isDemo,
      startsAt: e.startsAt,
      city: e.venue?.city,
      coverUrl: e.coverUrl,
      sold: e.tiers.reduce((n, t) => n + t.sold, 0),
      capacity: e.tiers.reduce((n, t) => n + t.capacity, 0),
      gross: orders.reduce((n, o) => n + o.subtotal, 0),
      currency: e.currency,
    };
  };

  app.get('/admin/events', async (c) => {
    requireAdmin(c);
    const status = c.req.query('status');
    const q = c.req.query('q')?.trim().toLowerCase();
    const events = (await store.listAllEvents())
      .filter((e) => !status || e.status === status)
      .filter((e) => !q || [e.title, e.organizerName, e.venue?.city].join(' ').toLowerCase().includes(q))
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
    return c.json(await Promise.all(events.map(adminRow)));
  });

  app.patch('/admin/events/:id', async (c) => {
    requireAdmin(c);
    const patch = parse(AdminEventPatch, await body(c));
    for (let attempt = 0; ; attempt++) {
      const e = await store.getEvent(c.req.param('id'));
      if (!e) throw new ApiError(404, 'Event not found');
      const next: StoredEvent = { ...e, ...patch, version: e.version + 1, updatedAt: now().toISOString() };
      try {
        await store.replaceEvent(next);
        if (patch.status && patch.status !== e.status) await adsEngine.onEventChanged(e.id);
        if (patch.status === 'cancelled' && e.status !== 'cancelled') {
          // Tell every ticket holder once (one notification + email per buyer).
          const buyers = new Map<string, { email: string; name: string }>();
          for (const o of await store.listEventOrders(e.id)) if (o.source !== 'print' && o.source !== 'partner') buyers.set(o.userId, { email: o.buyerEmail, name: o.buyerName });
          for (const [userId, b] of buyers) {
            await notify(userId, 'event_cancelled', 'Event cancelled', `${e.title} has been cancelled. The organizer will contact you about refunds.`, '/tickets');
            await sendEmail(b.email, eventCancelledEmail(emailContext, b.name, e));
          }
        }
        return c.json(await adminRow(next));
      } catch (err) {
        if (err instanceof ConflictError && attempt < 3) continue;
        throw err;
      }
    }
  });

  app.delete('/admin/events/:id', async (c) => {
    requireAdmin(c);
    const e = await store.getEvent(c.req.param('id'));
    if (!e) throw new ApiError(404, 'Event not found');
    if (e.tiers.some((t) => t.sold > 0)) throw new ApiError(409, 'This event has sales. Cancel it instead so ticket holders keep their records.');
    await store.deleteEvent(e.id);
    return c.json({ deleted: true });
  });

  app.get('/admin/orders', async (c) => {
    requireAdmin(c);
    const limit = Math.min(Number(c.req.query('limit') ?? 100) || 100, 500);
    const [orders, events] = await Promise.all([store.listAllOrders(), store.listAllEvents()]);
    const byId = new Map(events.map((e) => [e.id, e]));
    const rows: AdminOrder[] = orders
      .filter((o) => o.source !== 'print')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((o) => ({ ...o, eventTitle: byId.get(o.eventId)?.title ?? '(deleted event)', organizerName: byId.get(o.eventId)?.organizerName ?? '' }));
    return c.json(rows);
  });

  app.get('/admin/site', async (c) => {
    requireAdmin(c);
    return c.json(await siteSettings());
  });
  app.put('/admin/site', async (c) => {
    const me = requireAdmin(c);
    const input = parse(SiteSettingsInput, await body(c));
    const settings: SiteSettings = { ...input, updatedAt: now().toISOString(), updatedBy: me.email };
    await store.putSiteSettings(settings);
    return c.json(settings);
  });

  app.post('/admin/demo/seed', async (c) => {
    requireAdmin(c);
    if (!demoPassword) throw new ApiError(400, 'Demo seeding is not configured on this server');
    const force = (await c.req.json().catch(() => ({})))?.force === true;
    return c.json(await seedDemo(store, { password: await demoPassword(), now: now(), force }));
  });
  app.delete('/admin/demo', async (c) => {
    const me = requireAdmin(c);
    if (me.isDemo) throw new ApiError(400, 'Sign in with a real admin account to remove demo data (this would delete the account you are using).');
    return c.json(await removeDemo(store));
  });

  // Local development only: a pretend Stripe Checkout page so web and mobile flows can be exercised end to end.
  if (payments instanceof FakePayments) {
    const fake = payments;
    app.get('/dev-checkout/:sid', (c) => {
      const sess = fake.sessions.get(c.req.param('sid'));
      if (!sess) return c.text('Unknown checkout session', 404);
      const amount = (sess.amount / 100).toFixed(2);
      return c.html(
        '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test checkout</title>' +
          '<body style="font:16px system-ui;max-width:420px;margin:60px auto;padding:0 20px"><h2>Starticks test checkout</h2>' +
          `<p>Amount: <b>USD ${amount}</b> · order ${sess.orderId}</p><p style="color:#666">Local development stand-in for Stripe Checkout.</p>` +
          `<form method="post" action="${c.req.param('sid')}/pay"><button style="font:inherit;padding:12px 20px;background:#000;color:#fff;border:0;border-radius:8px">Pay (test)</button></form>` +
          `<p><a href="${sess.cancelUrl}">Cancel</a></p></body>`,
      );
    });
    app.post('/dev-checkout/:sid/pay', async (c) => {
      const sess = fake.sessions.get(c.req.param('sid'));
      if (!sess) return c.text('Unknown checkout session', 404);
      if (sess.orderId.startsWith('adpay_')) await adsEngine.handleStripe('checkout.session.completed', { metadata: { orderId: sess.orderId }, payment_status: 'paid', payment_intent: `pi_dev_${c.req.param('sid')}` });
      else await confirmPaid(sess.orderId, `pi_dev_${c.req.param('sid')}`);
      return c.redirect(sess.successUrl, 303);
    });
  }

  // ---------- Finance: balances, payouts, refunds ----------
  /** Organizer earnings from paid orders, split into available (event ended + delay) and pending, minus payouts. */
  const computeBalances = async (onlyOrganizerId?: string): Promise<OrganizerBalance[]> => {
    const f = await financeSettings();
    const [users, events, orders, payouts] = await Promise.all([store.listUsers(), store.listAllEvents(), store.listAllOrders(), store.listPayouts(onlyOrganizerId)]);
    const eventById = new Map(events.map((e) => [e.id, e]));
    const cutoff = now().getTime() - f.payoutDelayDays * 86_400_000;
    const rows = new Map<string, OrganizerBalance>();
    for (const u of users) {
      if (!u.organizerName || (onlyOrganizerId && u.id !== onlyOrganizerId)) continue;
      rows.set(u.id, {
        organizerId: u.id,
        organizerName: u.organizerName,
        email: u.email,
        available: 0,
        pending: 0,
        paidOut: 0,
        refunded: 0,
        connect: { accountId: u.stripeAccountId, status: u.stripeAccountId ? 'onboarding' : 'not_connected' },
      });
    }
    /** Non-USD earnings, kept per currency (never mixed into the USD balance). */
    const other = new Map<string, Map<string, CurrencyBalance>>();
    const bucket = (organizerId: string, currency: string) => {
      let m = other.get(organizerId);
      if (!m) other.set(organizerId, (m = new Map()));
      let b = m.get(currency);
      if (!b) m.set(currency, (b = { currency, available: 0, pending: 0, paidOut: 0, refunded: 0 }));
      return b;
    };
    for (const o of orders) {
      // Custom-checkout (marketplace) orders are paid out per event by the transfer worker (GET /organizer/earnings).
      if (o.paymentFlow === 'elements' || o.paymentFlow === 'payment_intent') continue;
      const e = eventById.get(o.eventId);
      const base = e && rows.get(e.organizerId);
      if (!base) continue;
      const cur = (o.currency || 'USD').toUpperCase();
      const row = cur === f.currency ? base : bucket(e!.organizerId, cur);
      const share = o.organizerShare ?? o.subtotal;
      if (o.status === 'refunded') row.refunded += share;
      if (o.status !== 'paid') continue;
      if (Date.parse(e!.endsAt) <= cutoff) row.available += share;
      else row.pending += share;
    }
    for (const p of payouts) {
      if (p.status !== 'paid' || !rows.has(p.organizerId)) continue;
      const cur = (p.currency || 'USD').toUpperCase();
      (cur === f.currency ? rows.get(p.organizerId)! : bucket(p.organizerId, cur)).paidOut += p.amount;
    }
    // Postpaid ad spend ("pay from ticket sales") is deducted from the organizer's balance.
    const deductions = await adsEngine.payoutDeductions(onlyOrganizerId);
    for (const row of rows.values()) {
      row.available = Math.max(0, row.available - row.paidOut - (deductions.get(row.organizerId) ?? 0));
      const m = other.get(row.organizerId);
      if (m) row.otherCurrencies = [...m.values()].map((b) => ({ ...b, available: Math.max(0, b.available - b.paidOut) })).sort((a, b) => a.currency.localeCompare(b.currency));
    }
    return [...rows.values()].sort((a, b) => b.available + b.pending - (a.available + a.pending));
  };
  const connectStatus = async (accountId?: string): Promise<OrganizerBalance['connect']['status']> => {
    if (!accountId) return 'not_connected';
    if (!payments) return 'onboarding';
    try {
      const st = await payments.accountStatus(accountId);
      return st.transfersActive && st.payoutsEnabled ? 'active' : st.detailsSubmitted ? 'restricted' : 'onboarding';
    } catch {
      return 'onboarding';
    }
  };

  app.get('/organizer/payouts', async (c) => {
    const u = requireOrganizer(c);
    const f = await financeSettings();
    const [balance] = await computeBalances(u.id);
    const b = balance ?? { organizerId: u.id, organizerName: u.organizerName!, email: u.email, available: 0, pending: 0, paidOut: 0, refunded: 0, connect: { status: 'not_connected' as const } };
    b.connect = { accountId: u.stripeAccountId, status: await connectStatus(u.stripeAccountId) };
    const view: OrganizerPayoutView = {
      balance: b,
      payouts: await store.listPayouts(u.id),
      onboarding: onboardingView(await market.syncConnect(u, { maxAgeMs: 30_000 })),
      settings: { payoutDelayDays: f.payoutDelayDays, minPayout: f.minPayout, feePaidBy: f.feePaidBy, feePercentBps: f.feePercentBps, feeFixed: f.feeFixed, feeMaxPerTicket: f.feeMaxPerTicket, currency: f.currency },
    };
    return c.json(view);
  });

  /** Starts (or resumes) Stripe Connect Express onboarding and returns Stripe's hosted onboarding URL. */
  app.post('/organizer/payouts/connect', async (c) => {
    const u = requireOrganizer(c);
    requireVerified(u);
    if (!payments) throw new ApiError(400, 'Payouts aren’t available yet.');
    const { returnUrl } = parse(z.object({ returnUrl: z.string().url().max(500).optional() }), await c.req.json().catch(() => ({})));
    const back = safeReturnUrl(returnUrl, `${emailContext.site.replace('://', '://organizer.')}/payouts`);
    let accountId = u.stripeAccountId;
    if (!accountId) {
      accountId = (await payments.createConnectAccount({ email: u.email, businessName: u.organizerName!, organizerId: u.id })).id;
      await store.updateUser(u.id, { stripeAccountId: accountId });
    }
    const link = await payments.onboardingLink(accountId, `${back}${back.includes('?') ? '&' : '?'}connected=1`, `${back}${back.includes('?') ? '&' : '?'}refresh=1`);
    return c.json({ url: link.url });
  });

  /**
   * Full reset: deletes ALL app data (users, events, orders, tickets, payouts, ledger, ads, support, notifications,
   * help articles…) except the admin doing it, so they can still sign in. Settings too unless `keepSettings`.
   * Never touches Stripe. Works in ~7 s slices: the admin UI calls again while `done` is false.
   */
  app.post('/admin/reset', async (c) => {
    const me = requireAdmin(c);
    if (me.isDemo) throw new ApiError(400, 'Sign in with your own admin account to reset the app.');
    const input = parse(FullResetInput, await body(c));
    console.warn('FULL RESET started by', me.email, 'keepSettings:', input.keepSettings);
    const r = await store.wipeAll({ keepUserId: me.id, keepSettings: input.keepSettings, deadline: Date.now() + 7000 });
    featureCache = null;
    console.warn('FULL RESET slice', r);
    const result: FullResetResult = r;
    return c.json(result);
  });

  /** Which Stripe account the site is connected to, and whether it can take live payments (read-only). */
  app.get('/admin/stripe/status', async (c) => {
    requireAdmin(c);
    const f = await financeSettings();
    if (!payments) return c.json({ configured: false });
    try {
      const account = await payments.platformAccount();
      return c.json({ configured: true, mode: payments.mode, account, customCheckout: !!payments.publishableKey || payments instanceof FakePayments, automaticTax: !!f.automaticTax, flatTaxRateBps: f.taxRateBps });
    } catch (err) {
      return c.json({ configured: true, mode: payments.mode, error: err instanceof Error ? err.message : 'Stripe unreachable' });
    }
  });

  app.get('/admin/finance/settings', async (c) => {
    requireAdmin(c);
    return c.json(await financeSettings());
  });
  app.put('/admin/finance/settings', async (c) => {
    const me = requireAdmin(c);
    const input = parse(FinanceSettingsInput, await body(c));
    // Keys the client didn't send (e.g. marketplace settings from an older admin form) keep their stored value.
    const cur = await financeSettings();
    const defined = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
    const settings: FinanceSettings = { ...cur, ...defined, serviceFeeTaxCode: input.serviceFeeTaxCode === null ? undefined : (input.serviceFeeTaxCode ?? cur.serviceFeeTaxCode ?? undefined), updatedAt: now().toISOString(), updatedBy: me.email };
    await store.putMeta('finance-settings', settings);
    return c.json(settings);
  });

  app.get('/admin/finance/summary', async (c) => {
    requireAdmin(c);
    const [orders, payouts] = await Promise.all([store.listAllOrders(), store.listPayouts()]);
    const day = 86_400_000;
    const today = Date.UTC(now().getUTCFullYear(), now().getUTCMonth(), now().getUTCDate());
    const series = new Map<string, { gross: number; fees: number; tax: number; refunds: number }>();
    for (let i = 29; i >= 0; i--) series.set(new Date(today - i * day).toISOString().slice(0, 10), { gross: 0, fees: 0, tax: 0, refunds: 0 });
    const sum: FinanceSummary = {
      currency: 'USD',
      grossSales: 0,
      platformFees: 0,
      taxCollected: 0,
      refunded: 0,
      netPlatformRevenue: 0,
      paidOut: 0,
      organizerLiability: 0,
      orders: { paid: 0, pending: 0, refunded: 0, expired: 0 },
      series: [],
      stripe: { configured: !!payments, mode: payments?.mode ?? 'off' },
    };
    let refundedFees = 0;
    const other: Record<string, { gross: number; fees: number }> = {};
    for (const o of orders) {
      sum.orders[o.status] = (sum.orders[o.status] ?? 0) + 1;
      if (o.status !== 'paid' && o.status !== 'refunded') continue;
      const fee = o.platformFee ?? o.fees;
      const cur = (o.currency || 'USD').toUpperCase();
      if (cur !== sum.currency) {
        const b = (other[cur] ??= { gross: 0, fees: 0 });
        if (o.status === 'paid') {
          b.gross += o.total;
          b.fees += fee;
        }
        continue;
      }
      sum.grossSales += o.total;
      sum.platformFees += fee;
      sum.taxCollected += o.tax ?? 0;
      const d = series.get((o.paidAt ?? o.createdAt).slice(0, 10));
      if (d) {
        d.gross += o.total;
        d.fees += fee;
        d.tax += o.tax ?? 0;
      }
      if (o.status === 'refunded') {
        sum.refunded += o.refundedAmount ?? o.total;
        refundedFees += fee;
        const r = o.refundedAt && series.get(o.refundedAt.slice(0, 10));
        if (r) r.refunds += o.refundedAmount ?? o.total;
      }
    }
    sum.netPlatformRevenue = sum.platformFees - refundedFees;
    sum.paidOut = payouts.filter((p) => p.status === 'paid' && (p.currency || 'USD').toUpperCase() === sum.currency).reduce((n, p) => n + p.amount, 0);
    sum.otherCurrencies = other;
    sum.organizerLiability = (await computeBalances()).reduce((n, b) => n + b.available + b.pending, 0) + (await market.liability());
    sum.series = [...series].map(([date, v]) => ({ date, ...v }));
    return c.json(sum);
  });

  app.get('/admin/payouts/balances', async (c) => {
    requireAdmin(c);
    const rows = await computeBalances();
    // Only look up Stripe status for organizers who started onboarding.
    for (const r of rows) if (r.connect.accountId) r.connect.status = await connectStatus(r.connect.accountId);
    return c.json(rows);
  });
  app.get('/admin/payouts', async (c) => {
    requireAdmin(c);
    return c.json(await store.listPayouts());
  });

  /** Admin-approved payout: a Stripe transfer from the platform balance to the organizer's Connect account. */
  app.post('/admin/payouts', async (c) => {
    const me = requireAdmin(c);
    const input = parse(CreatePayoutInput, await body(c));
    const f = await financeSettings();
    const manual = input.currency !== f.currency;
    if (!manual && !payments) throw new ApiError(400, 'Stripe isn’t configured');
    const organizer = await store.getUser(input.organizerId);
    if (!organizer?.organizerName) throw new ApiError(404, 'Organizer not found');
    const [bal] = await computeBalances(organizer.id);
    const available = manual ? (bal?.otherCurrencies?.find((b) => b.currency === input.currency)?.available ?? 0) : (bal?.available ?? 0);
    if (input.amount > available) throw new ApiError(400, `Only ${formatAmount(available, input.currency)} is available to pay out`);
    if (!manual && input.amount < f.minPayout) throw new ApiError(400, `The minimum payout is ${formatAmount(f.minPayout, f.currency)}`);
    if (!manual && (await connectStatus(organizer.stripeAccountId)) !== 'active') throw new ApiError(400, 'This organizer hasn’t finished connecting their bank account with Stripe');
    const payout: Payout = {
      id: newId(),
      organizerId: organizer.id,
      organizerName: organizer.organizerName,
      amount: input.amount,
      currency: input.currency,
      status: 'paid',
      method: manual ? 'manual' : 'stripe',
      note: input.note,
      createdAt: now().toISOString(),
      createdBy: me.email,
    };
    // Card sales in other currencies settle to the platform in USD, so those balances are paid outside Stripe
    // (bank or mobile money) and only recorded here.
    if (!manual)
    try {
      payout.stripeTransferId = (await payments!.transfer({ amount: input.amount, currency: f.currency, destination: organizer.stripeAccountId!, payoutId: payout.id })).id;
    } catch (err) {
      payout.status = 'failed';
      payout.failureReason = err instanceof Error ? err.message : 'Transfer failed';
      await store.putPayout(payout);
      throw new ApiError(400, `Stripe declined the transfer: ${payout.failureReason}`);
    }
    await store.putPayout(payout);
    await notify(organizer.id, 'payout_sent', 'Payout sent 💸', `${formatAmount(payout.amount, payout.currency)} is on its way to your bank account.`, '/payouts', 'organizer');
    await sendEmail(organizer.email, payoutEmail(emailContext, organizer.name, payout.amount, payout.currency));
    return c.json(payout, 201);
  });

  /** Full refund of a paid order (Stripe refund for card payments; free orders are simply cancelled). */
  app.post('/admin/orders/:id/refund', async (c) => {
    const me = requireAdmin(c);
    parse(RefundInput, await c.req.json().catch(() => ({})));
    const o = await store.getOrder(c.req.param('id'));
    if (!o) throw new ApiError(404, 'Order not found');
    if (o.status !== 'paid') throw new ApiError(409, o.status === 'refunded' ? 'This order was already refunded' : 'Only paid orders can be refunded');
    if (o.total > 0) {
      if (!payments || !o.paymentIntentId) throw new ApiError(400, 'This order has no Stripe payment to refund');
      try {
        await payments.refund(o.paymentIntentId);
      } catch (err) {
        throw new ApiError(400, `Stripe refused the refund: ${err instanceof Error ? err.message : 'unknown error'}`);
      }
    }
    return c.json(await finalizeRefund(o, o.total, 'requested_by_admin', me.email));
  });

  // ---------- Forgot / reset password ----------
  interface ResetState { hash: string; expiresAt: number; attempts: number; sentAt: number; day: string; sentToday: number }
  const resetKey = (userId: string) => `reset#${userId}`;

  /** Always answers the same way so it can't be used to discover which emails have accounts. */
  app.post('/auth/forgot', async (c) => {
    const { email } = parse(ForgotPasswordInput, await body(c));
    const u = await store.getUserByEmail(email);
    if (u && !u.suspended) {
      const t = now().getTime();
      const day = now().toISOString().slice(0, 10);
      const prev = await store.getMeta<ResetState>(resetKey(u.id));
      const sentToday = prev && prev.day === day ? prev.sentToday : 0;
      const throttled = prev && (t - prev.sentAt < 60_000 || sentToday >= 5);
      if (!throttled) {
        const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
        await store.putMeta<ResetState>(resetKey(u.id), { hash: otpHash(u.id, code), expiresAt: t + 15 * 60_000, attempts: 0, sentAt: t, day, sentToday: sentToday + 1 });
        await sendEmail(u.email, passwordResetEmail(emailContext, u.name, code));
      }
    }
    return c.json({ sent: true });
  });

  app.post('/auth/reset', async (c) => {
    const input = parse(ResetPasswordInput, await body(c));
    const u = await store.getUserByEmail(input.email);
    const st = u ? await store.getMeta<ResetState>(resetKey(u.id)) : null;
    if (!u || !st || now().getTime() > st.expiresAt) throw new ApiError(400, 'That code has expired. Request a new one.', { code: 'Expired' });
    if (st.attempts >= 5) throw new ApiError(429, 'Too many attempts. Request a new code.', { code: 'Too many attempts' });
    if (st.hash !== otpHash(u.id, input.code)) {
      await store.putMeta<ResetState>(resetKey(u.id), { ...st, attempts: st.attempts + 1 });
      throw new ApiError(400, 'That code isn’t right. Check the latest email and try again.', { code: 'Incorrect code' });
    }
    if (u.suspended) throw new ApiError(403, 'This account is suspended. Contact support@starticks.com.');
    const tokenVersion = (u.tokenVersion ?? 0) + 1;
    // A valid code proves the user controls the inbox, so the email also counts as confirmed.
    await store.updateUser(u.id, { passwordHash: await hashPassword(input.password), tokenVersion, emailVerified: true });
    await store.deleteMeta(resetKey(u.id));
    const fresh = (await store.getUser(u.id))!;
    return c.json({ token: await tokens.sign(u.id, tokenVersion), user: toUser(fresh) });
  });

  registerTeam(app, { store, now, emailContext, requireUser, requireOrganizer, orgCtx, notify, sendEmail });
  app.use('/ads/serve', async (c, next) => {
    const f = await features();
    return f.ads && f.sponsoredListings ? next() : c.json([], 200, { 'cache-control': 'no-store' });
  });
  // Starticks Ads switched off: no new campaigns, payments or relaunches; organizers can still view, pause or end.
  app.use('/organizer/ads/*', async (c, next) => {
    if (c.req.method === 'GET' || /\/(pause|end)$/.test(c.req.path)) return next();
    await requireFeature('ads', 'Starticks Ads is turned off right now. You can still pause or end running campaigns.');
    return next();
  });
  ({ server: adsServer } = registerAds(app, { ads: adsEngine, requireUser, requireOrganizer, requireAdmin }));
  // Local development only: demo ads data + Meta simulation hooks (never registered with live Meta).
  if (graph instanceof MetaFixture && media instanceof MemoryMedia) registerAdsDevTools(app, adsEngine, graph);
  registerCommunity(app, { store, media, now, realtime, realtimeUrl, emailContext, requireUser, requireOrganizer, requireAdmin, notify, sendEmail, toUser, toPublic, requireFeature });

  // Local development only: private verification documents (S3 in production).
  if (media instanceof MemoryMedia) {
    app.post('/dev-docs/:org/:file', bodyLimit({ maxSize: MAX_DOC_BYTES + 10_000 }), async (c) => {
      const form = await c.req.formData();
      const file = form.get('file');
      if (!(file instanceof File)) throw new ApiError(400, 'Missing file');
      media.files.set(`verification/${c.req.param('org')}/${c.req.param('file')}`, { type: file.type, body: new Uint8Array(await file.arrayBuffer()) });
      return c.body(null, 204);
    });
    app.get('/dev-docs/:org/:file', (c) => {
      const f = media.files.get(`verification/${c.req.param('org')}/${c.req.param('file')}`);
      if (!f) return c.json({ error: 'Not found' }, 404);
      return c.body(f.body as Uint8Array<ArrayBuffer>, 200, { 'content-type': f.type });
    });
  }

  return Object.assign(app, { ads: adsEngine, sweepExpiredHolds, runPayouts: market.runPayouts, market });
}
