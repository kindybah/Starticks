import type {
  ScanRecord,
  AdminEventPatch,
  AdminEventRow,
  AdminOrder,
  AdminStats,
  AdminUser,
  AdminUserPatch,
  DemoSeedResult,
  FinanceSettings,
  FinanceSettingsInput,
  FinanceSummary,
  OrganizerBalance,
  OrganizerPayoutView,
  Payout,
  PublicPricing,
  NotificationList,
  SiteSettings,
  SiteSettingsInput,
  TicketTemplate,
  TicketTemplateInput,
  Attendee,
  EventInput,
  OrderInput,
  OrderWithEvent,
  OrganizerStats,
  PublicEvent,
  Ticket,
  User,
  AdminVerificationDetail,
  CreateSupportTicketInput,
  HelpArticle,
  HelpArticleInput,
  OrganizerCard,
  OrganizerProfileInput,
  OrganizerRating,
  OrganizerVerificationView,
  ProfileInput,
  PublicOrganizer,
  RatingInput,
  RatingList,
  RatingSummary,
  SavedReply,
  SavedReplyInput,
  SupportMessage,
  SupportThread,
  SupportTicket,
  VerificationInput,
  VerificationStatus,
  AdActivity,
  AdCampaign,
  AdPackage,
  AdPackageInput,
  AdSuggestion,
  AdsControls,
  AdChannel,
  AspectRatioId,
  Attribution,
  CampaignFunds,
  CampaignInput,
  CampaignPerformance,
  CreativeInput,
  Experiment,
  LedgerEntry,
  PlacementConfig,
  ProviderHealth,
  ReportSnapshot,
  SponsoredUnit,
  StarticksPlacement,
  OrgMembership,
  OrgRole,
  OrgPermission,
  PrintBatch,
  TeamMember,
  InvitableRole,
  AccountSessionResult,
  AdminPayoutEventRow,
  CheckoutSessionInput,
  CheckoutSessionResult,
  EventPayoutStatus,
  OrderPaymentStatus,
  OrganizerEarnings,
  PaymentAuditEntry,
  PaymentLedgerEntry,
} from '@starticks/shared';

export interface CampaignRow {
  id: string;
  name: string;
  eventId: string;
  eventTitle: string;
  status: AdCampaign['status'];
  objective: AdCampaign['objective'];
  tier: string;
  schedule: { start: string; end: string };
  channels: { channel: AdChannel; status: string; reason?: string }[];
  approvedBudgetCents: number;
  spendCents: number;
  impressions: number;
  clicks: number;
  attributedOrders: number;
  costPerOrderCents: number | null;
  previous?: CampaignPerformance['totals'];
}
export interface CampaignView {
  campaign: AdCampaign;
  funds: CampaignFunds;
  experimentResult?: Experiment['result'];
  jobs: { type: string; status: string; channel?: AdChannel; runAt: string; lastError?: string }[];
  actions: string[];
}
export interface CampaignBilling {
  funding: 'prepaid' | 'postpaid';
  package?: AdCampaign['funding'] extends infer F ? (F extends { package: infer P } ? P : never) : never;
  payments: import('@starticks/shared').AdPayment[];
  funds: CampaignFunds;
  ledger: Omit<LedgerEntry, 'idempotencyKey'>[];
  absorbedByStarticksCents: number;
  settledAt?: string;
}
export interface AdsCatalogue {
  packages: AdPackage[];
  aspectRatios: { id: AspectRatioId; label: string; ratio: number; minWidth: number; use: string }[];
  placements: StarticksPlacement[];
  controls: Record<AdChannel, boolean>;
  socialAvailable: boolean;
  mode: { payments: 'test' | 'live' | 'off'; meta: 'live' | 'test' | 'off' };
}
export { connectRealtime, type RealtimeConnection, type RealtimeOptions } from './realtime';

export interface VerificationQueueRow {
  organizerId: string;
  organizerName: string;
  status: VerificationStatus;
  legalName?: string;
  entityType?: string;
  state?: string;
  contactName?: string;
  documents: number;
  submittedAt?: string;
  reviewedAt?: string;
  updatedAt: string;
}
export interface AdminSupportThread extends SupportThread {
  customer:
    | (User & {
        orders: { id: string; eventId: string; eventTitle: string; total: number; currency: string; status: string; createdAt: string }[];
        openTickets: number;
      })
    | null;
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public issues: Record<string, string> = {}, public data?: any) {
    super(message);
  }
}

export interface AuthResult {
  token: string;
  user: User;
}
export interface EventList {
  events: PublicEvent[];
  total: number;
  cities: string[];
}
export interface UploadTarget {
  url: string;
  fields: Record<string, string>;
  publicUrl: string;
}
export interface CheckInResult {
  ticket: Ticket;
  event: { id: string; title: string };
}

/** Typed client for the Starticks API. All requests go to same-origin /api (proxied by Vite in dev, CloudFront in prod). */
export function createClient(opts: {
  tokenKey: string;
  /** API root. Same-origin "/api" on the web; an absolute URL (https://starticks.com/api) in the mobile app. */
  base?: string;
  onUnauthorized?: () => void;
  /** Called whenever the session token changes, so non-browser hosts (React Native) can persist it securely. */
  onTokenChange?: (token: string | null) => void;
  /** Storage key for the organization being acted for (team members). Defaults to `${tokenKey}.org`. */
  orgKey?: string;
}) {
  const base = opts.base ?? '/api';
  const read = () => {
    try {
      return localStorage.getItem(opts.tokenKey);
    } catch {
      return null;
    }
  };
  let token: string | null = read();
  const orgKey = opts.orgKey ?? `${opts.tokenKey}.org`;
  let orgId: string | null = (() => {
    try {
      return localStorage.getItem(orgKey);
    } catch {
      return null;
    }
  })();

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    return requestWith<T>(method, path, body);
  }
  /** GET returning text (CSV exports). */
  async function requestText(path: string): Promise<string> {
    let res: Response;
    try {
      res = await fetch(base + path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    } catch {
      throw new ApiError(0, 'Can’t reach Starticks. Check your connection and try again.');
    }
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.issues ?? {}, data);
    }
    return res.text();
  }
  async function requestWith<T>(method: string, path: string, body?: unknown, viewerId?: string): Promise<T> {
    let res: Response;
    try {
      res = await fetch(base + path, {
        method,
        headers: {
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(viewerId ? { 'x-viewer-id': viewerId } : {}),
          // Team members act for an organizer account; only organizer routes read it.
          ...(orgId && path.startsWith('/organizer') ? { 'x-org-id': orgId } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, 'Can’t reach Starticks. Check your connection and try again.');
    }
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) {
      if (res.status === 401 && token) {
        setToken(null);
        opts.onUnauthorized?.();
      }
      throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.issues ?? {}, data);
    }
    return data as T;
  }

  function setToken(t: string | null) {
    token = t;
    opts.onTokenChange?.(t);
    try {
      if (t) localStorage.setItem(opts.tokenKey, t);
      else localStorage.removeItem(opts.tokenKey);
    } catch {
      /* private mode: keep in memory only */
    }
  }

  /** Presigned POST straight to storage. Returns the absolute public URL (site-relative paths resolved). */
  async function postToStorage(target: UploadTarget, file: Blob, failMessage = 'Upload failed. Use a JPG, PNG or WebP under 5 MB.') {
    const form = new FormData();
    for (const [k, v] of Object.entries(target.fields)) form.append(k, v);
    form.append('file', file as Blob);
    const url = target.url.startsWith('/') ? base.replace(/\/api$/, '') + target.url : target.url;
    let res: Response;
    try {
      res = await fetch(url, { method: 'POST', body: form });
    } catch {
      throw new ApiError(0, failMessage);
    }
    if (!res.ok) throw new ApiError(res.status, failMessage);
    if (!target.publicUrl) return '';
    const origin = typeof window !== 'undefined' && window.location?.origin?.startsWith('http') ? window.location.origin : base.replace(/\/api$/, '');
    return new URL(target.publicUrl, origin).href;
  }

  const qs = (q: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') p.set(k, String(v));
    const s = p.toString();
    return s ? `?${s}` : '';
  };

  return {
    get token() {
      return token;
    },
    setToken,
    /** The organization (organizer account) organizer calls act for. null = the user's own account. */
    get orgId() {
      return orgId;
    },
    setOrg(id: string | null) {
      orgId = id;
      try {
        if (id) localStorage.setItem(orgKey, id);
        else localStorage.removeItem(orgKey);
      } catch {
        /* memory only */
      }
    },
    /** Organizations this user can act for (own account first, then team memberships). */
    myOrgs: () => request<OrgMembership[]>('GET', '/me/orgs'),
    leaveOrg: (id: string) => request<{ left: boolean }>('POST', `/me/orgs/${id}/leave`),
    invitePreview: (token: string) => request<{ orgName: string; orgLogoUrl?: string; role: OrgRole; roleLabel: string; email: string; expired: boolean; invitedBy: string }>('GET', `/team/invites/${token}`),
    acceptInvite: (token: string) => request<OrgMembership>('POST', '/team/accept', { token }),
    signup: (b: { name: string; email: string; password: string; organizerName?: string }) =>
      request<AuthResult>('POST', '/auth/signup', b),
    login: (b: { email: string; password: string }) => request<AuthResult>('POST', '/auth/login', b),
    me: () => request<User>('GET', '/me'),
    /** Saves the colour theme to the account (follows the user across devices). */
    setPreferences: (b: { theme?: import('@starticks/shared').ThemeId; language?: import('@starticks/shared').LanguageId }) => request<User>('PUT', '/me/preferences', b),
    /** Report an event, organizer or review to the Starticks team (opens a high-priority support request). */
    report: (b: import('@starticks/shared').ReportInput) => request<{ ok: true; ref: string }>('POST', '/reports', b),
    /** Organizers the signed-in person has blocked. */
    blocks: () => request<{ id: string; name: string; logoUrl?: string }[]>('GET', '/me/blocks'),
    block: (organizerId: string) => request<{ blocked: string[] }>('PUT', `/me/blocks/${encodeURIComponent(organizerId)}`),
    unblock: (organizerId: string) => request<{ blocked: string[] }>('DELETE', `/me/blocks/${encodeURIComponent(organizerId)}`),
    /** Which features the admins have switched on (public; cached ~30 s). */
    features: () => request<import('@starticks/shared').FeatureFlags>('GET', '/features'),
    /** Best-selling upcoming events right now (for the "Selling fast" popup). */
    trending: (limit = 6) => request<{ events: PublicEvent[]; stats: Record<string, { sold: number; left: number | null }> }>('GET', `/events/trending?limit=${limit}`),
    /** Guest checkout: no account. The response carries `guestToken` (keep it to view the order). */
    createGuestOrder: (b: OrderInput & { successUrl?: string; cancelUrl?: string }) => request<OrderWithEvent & { guestToken: string }>('POST', '/orders/guest', b),
    guestOrder: (id: string, token: string) => request<OrderWithEvent>('GET', `/guest/orders/${id}${qs({ token })}`),
    cancelGuestOrder: (id: string, token: string) => request<{ status: string }>('POST', `/guest/orders/${id}/cancel${qs({ token })}`),
    /** Confirms the 6-digit code emailed at sign-up; returns the updated user. */
    verifyEmail: (code: string) => request<User>('POST', '/auth/verify-email', { code }),
    resendCode: () => request<{ sent: boolean }>('POST', '/auth/resend-code'),
    notifications: (limit = 30) => request<NotificationList>('GET', `/me/notifications${qs({ limit })}`),
    /** Marks the given notifications read, or all of them when `ids` is omitted. */
    markNotificationsRead: (ids?: string[]) => request<{ ok: boolean }>('POST', '/me/notifications/read', ids ? { ids } : {}),
    becomeOrganizer: (organizerName: string) => request<User>('POST', '/me/organizer', { organizerName }),
    /** Permanently deletes the signed-in account (password confirmation required). */
    deleteAccount: async (password: string) => {
      const r = await request<{ deleted: boolean }>('DELETE', '/me', { password });
      setToken(null);
      return r;
    },

    events: (q: Record<string, string | number | undefined> = {}) => request<EventList>('GET', `/events${qs(q)}`),
    event: (id: string) => request<{ event: PublicEvent; related: PublicEvent[] }>('GET', `/events/${id}`),
    cities: () => request<{ city: string; count: number }[]>('GET', '/cities'),

    likes: () => request<{ ids: string[]; events: PublicEvent[] }>('GET', '/me/likes'),
    like: (id: string) => request<{ liked: boolean }>('PUT', `/me/likes/${id}`),
    unlike: (id: string) => request<{ liked: boolean }>('DELETE', `/me/likes/${id}`),

    /**
     * Places an order. Free orders come back `paid`; paid ones come back `pending` with `checkoutUrl`
     * (Stripe Checkout): send the buyer there, then poll `order(id)` on the return page.
     */
    createOrder: (b: OrderInput & { successUrl?: string; cancelUrl?: string }) => request<OrderWithEvent>('POST', '/orders', b),
    order: (id: string) => request<OrderWithEvent>('GET', `/me/orders/${id}`),
    /** Abandon a pending checkout and release the held seats. */
    cancelOrder: (id: string) => request<{ status: string }>('POST', `/me/orders/${id}/cancel`),
    pricing: () => request<PublicPricing & { payments: 'test' | 'live' | 'off' }>('GET', '/pricing'),
    /**
     * Custom checkout (USD events): creates the order + seat hold and a Stripe Checkout Session (ui_mode elements).
     * `paymentFlow: 'elements'` → initialise Stripe.js Checkout with `clientSecret`; `'hosted'` → redirect to `checkoutUrl`;
     * `'free'` → done. Works signed in or as a guest (keep `guestToken`). See docs/STRIPE_API_CONTRACT.md.
     */
    createCheckoutSession: (b: CheckoutSessionInput) => request<CheckoutSessionResult>('POST', '/checkout/sessions', b),
    /**
     * App checkout with Stripe's native Payment Sheet (Apple Pay / Google Pay / card): same order + seat hold.
     * `paymentFlow: 'payment_intent'` → `initPaymentSheet({ paymentIntentClientSecret })`; `'hosted'` → open `checkoutUrl`
     * (non-USD events, or Stripe Tax switched on); `'free'` → done.
     */
    createPaymentSheet: (b: CheckoutSessionInput) => request<CheckoutSessionResult>('POST', '/checkout/payment-sheet', b),
    /** Return page: poll until `status` is paid / expired / refunded. Guests pass their guestToken. */
    orderStatus: (id: string, guestToken?: string) => request<OrderPaymentStatus>('GET', `/orders/${encodeURIComponent(id)}/status${qs({ token: guestToken })}`),
    /** Local development only (no Stripe key): pretend the buyer paid; Stripe Tax is simulated as `tax`. */
    devSimulatePayment: (orderId: string, tax = 0) => request<{ result: string; status: OrderPaymentStatus }>('POST', `/dev/checkout/${encodeURIComponent(orderId)}/simulate`, { tax }),
    /** Always resolves the same way (doesn't reveal whether the email has an account). */
    forgotPassword: (email: string) => request<{ sent: boolean }>('POST', '/auth/forgot', { email }),
    /** Resets the password with the emailed code and signs in on this device (other devices are signed out). */
    resetPassword: async (b: { email: string; code: string; password: string }) => {
      const r = await request<AuthResult>('POST', '/auth/reset', b);
      setToken(r.token);
      return r;
    },
    orders: () => request<OrderWithEvent[]>('GET', '/me/orders'),

    site: () =>
      request<{ settings: SiteSettings; featured: PublicEvent[]; pricing: PublicPricing; payments: 'test' | 'live' | 'off'; realtimeUrl: string | null }>('GET', '/site'),

    // ----- Profile -----
    updateProfile: (b: ProfileInput) => request<User>('PATCH', '/me/profile', b),
    /** Uploads an avatar (JPG/PNG/WebP, 5 MB) straight to storage and returns its public URL. */
    async uploadAvatar(file: Blob & { type: string; name?: string }): Promise<string> {
      const target = await request<UploadTarget>('POST', '/me/uploads', { contentType: file.type });
      return postToStorage(target, file);
    },

    // ----- Organizers, follows, ratings -----
    organizers: (q?: string) => request<OrganizerCard[]>('GET', `/organizers${qs({ q })}`),
    organizerPage: (id: string) => request<{ organizer: PublicOrganizer; upcoming: PublicEvent[]; past: PublicEvent[] }>('GET', `/organizers/${id}`),
    following: () => request<OrganizerCard[]>('GET', '/me/following'),
    follow: (id: string) => request<{ following: boolean; followers: number }>('PUT', `/me/following/${id}`),
    unfollow: (id: string) => request<{ following: boolean; followers: number }>('DELETE', `/me/following/${id}`),
    ratings: (organizerId: string) => request<RatingList>('GET', `/organizers/${organizerId}/ratings`),
    rate: (organizerId: string, b: RatingInput) => request<{ rating: OrganizerRating; summary: RatingSummary }>('PUT', `/organizers/${organizerId}/rating`, b),
    deleteRating: (organizerId: string) => request<{ deleted: boolean; summary: RatingSummary }>('DELETE', `/organizers/${organizerId}/rating`),

    // ----- Support -----
    supportTickets: () => request<SupportTicket[]>('GET', '/support/tickets'),
    supportTicket: (id: string) => request<SupportThread>('GET', `/support/tickets/${id}`),
    createSupportTicket: (b: CreateSupportTicketInput) => request<SupportThread>('POST', '/support/tickets', b),
    sendSupportMessage: (id: string, body: string) => request<{ ticket: SupportTicket; message: SupportMessage }>('POST', `/support/tickets/${id}/messages`, { body }),
    markSupportRead: (id: string) => request<{ ok: boolean }>('POST', `/support/tickets/${id}/read`),
    rateSupport: (id: string, rating: 'good' | 'bad') => request<SupportTicket>('POST', `/support/tickets/${id}/satisfaction`, { rating }),
    /** Help centre articles; `audience` = attendees | organizers (articles for everyone are always included). */
    help: (q: { audience?: 'attendees' | 'organizers'; q?: string } = {}) => request<HelpArticle[]>('GET', `/help${qs(q)}`),
    helpArticle: (slug: string) => request<HelpArticle>('GET', `/help/${slug}`),
    helpFeedback: (id: string, helpful: boolean) => request<{ ok: boolean }>('POST', `/help/${id}/feedback`, { helpful }),
    /** Single-use ticket for the realtime WebSocket (url is null when realtime is off; poll instead). */
    realtimeTicket: (agent = false) => request<{ url: string | null; ticket: string | null }>('POST', '/realtime/ticket', { agent }),
    ticketTemplate: (eventId: string) => request<TicketTemplate>('GET', `/events/${eventId}/ticket-template`),

    /** Starticks Ads: public serving + tracking (viewerId = stable anonymous id kept by the client). */
    ads: {
      serve: (q: { placement: StarticksPlacement; q?: string; city?: string; category?: string; eventId?: string }, viewerId?: string) =>
        requestWith<SponsoredUnit[]>('GET', `/ads/serve${qs(q)}`, undefined, viewerId),
      /** Report units that were ≥50% visible for ≥1 s. */
      impressions: (tokens: string[], viewerId?: string) => requestWith<{ accepted: number; billed: number }>('POST', '/ads/impressions', { tokens }, viewerId),
      config: () => request<{ pixelId: string | null; sponsoredLabel: string }>('GET', '/ads/config'),
    },

    admin: {
      stats: () => request<AdminStats>('GET', '/admin/stats'),
      users: (q?: string) => request<AdminUser[]>('GET', `/admin/users${qs({ q })}`),
      updateUser: (id: string, patch: AdminUserPatch) => request<AdminUser>('PATCH', `/admin/users/${id}`, patch),
      deleteUser: (id: string) => request<{ deleted: true }>('DELETE', `/admin/users/${id}`),
      /** Set a new password (signs them out everywhere by default) or email them a reset code. */
      setUserPassword: (id: string, b: { password: string; signOutEverywhere?: boolean } | { sendResetEmail: true }) => request<{ updated?: true; signedOut?: boolean; sent?: true }>('POST', `/admin/users/${id}/password`, b),
      features: () => request<import('@starticks/shared').FeatureFlags>('GET', '/admin/features'),
      /** Stripe account the site uses and its activation status (read-only). */
      stripeStatus: () => request<AdminStripeStatus>('GET', '/admin/stripe/status'),
      /** Full reset slice (call again while `done` is false). */
      resetEverything: (b: { confirm: string; keepSettings?: boolean }) => request<import('@starticks/shared').FullResetResult>('POST', '/admin/reset', b),
      setFeatures: (patch: Partial<import('@starticks/shared').FeatureFlags>) => request<import('@starticks/shared').FeatureFlags>('PUT', '/admin/features', patch),
      /** Preview (confirm: false) or run a data purge. */
      purge: (b: { targets: import('@starticks/shared').PurgeTarget[]; olderThanDays?: number; confirm?: boolean }) => request<import('@starticks/shared').PurgeResult>('POST', '/admin/purge', b),
      events: (q: { status?: string; q?: string } = {}) => request<AdminEventRow[]>('GET', `/admin/events${qs(q)}`),
      updateEvent: (id: string, patch: AdminEventPatch) => request<AdminEventRow>('PATCH', `/admin/events/${id}`, patch),
      deleteEvent: (id: string) => request<{ deleted: boolean }>('DELETE', `/admin/events/${id}`),
      orders: (limit = 100) => request<AdminOrder[]>('GET', `/admin/orders${qs({ limit })}`),
      site: () => request<SiteSettings>('GET', '/admin/site'),
      saveSite: (s: SiteSettingsInput) => request<SiteSettings>('PUT', '/admin/site', s),
      financeSettings: () => request<FinanceSettings>('GET', '/admin/finance/settings'),
      saveFinanceSettings: (b: FinanceSettingsInput) => request<FinanceSettings>('PUT', '/admin/finance/settings', b),
      financeSummary: () => request<FinanceSummary>('GET', '/admin/finance/summary'),
      balances: () => request<OrganizerBalance[]>('GET', '/admin/payouts/balances'),
      payouts: () => request<Payout[]>('GET', '/admin/payouts'),
      createPayout: (b: { organizerId: string; amount: number; currency?: string; note?: string }) => request<Payout>('POST', '/admin/payouts', b),
      refundOrder: (id: string, reason?: string) => request<OrderWithEvent>('POST', `/admin/orders/${id}/refund`, { reason }),
      /** Marketplace (USD) per-event payouts. */
      payoutEvents: (q: { status?: EventPayoutStatus; organizerId?: string; eventId?: string } = {}) => request<AdminPayoutEventRow[]>('GET', `/admin/payouts/events${qs(q)}`),
      holdEventPayout: (eventId: string, reason: string) => request<AdminPayoutEventRow>('POST', `/admin/payouts/events/${encodeURIComponent(eventId)}/hold`, { reason }),
      /** Removes a hold and transfers now if the event is eligible (the manual release when autoPayouts is off). */
      releaseEventPayout: (eventId: string, reason: string) => request<AdminPayoutEventRow>('POST', `/admin/payouts/events/${encodeURIComponent(eventId)}/release`, { reason }),
      retryEventPayout: (eventId: string, reason: string) => request<AdminPayoutEventRow>('POST', `/admin/payouts/events/${encodeURIComponent(eventId)}/retry`, { reason }),
      payoutAudit: (eventId?: string) => request<PaymentAuditEntry[]>('GET', `/admin/payouts/audit${qs({ eventId })}`),
      ledgerAdjustment: (b: { eventId: string; amount: number; reason: string }) => request<PaymentLedgerEntry>('POST', '/admin/ledger/adjustments', b),
      /** CSV text; `from`/`to` are ISO dates (from inclusive, to exclusive). */
      ledgerExport: (from?: string, to?: string) => requestText(`/admin/ledger/export${qs({ from, to })}`),
      verifications: (status?: VerificationStatus) => request<VerificationQueueRow[]>('GET', `/admin/verifications${qs({ status })}`),
      verification: (organizerId: string) => request<AdminVerificationDetail>('GET', `/admin/verifications/${organizerId}`),
      decideVerification: (organizerId: string, b: { decision: 'approve'; internalNote?: string } | { decision: 'reject'; reason: string; internalNote?: string }) =>
        request<OrganizerVerificationView>('POST', `/admin/verifications/${organizerId}/decision`, b),
      ratings: () => request<(OrganizerRating & { organizerName: string })[]>('GET', '/admin/ratings'),
      hideRating: (organizerId: string, userId: string, hidden: boolean) => request<OrganizerRating>('PATCH', `/admin/ratings/${organizerId}/${userId}`, { hidden }),
      deleteRating: (organizerId: string, userId: string) => request<{ deleted: boolean }>('DELETE', `/admin/ratings/${organizerId}/${userId}`),
      supportTickets: (status?: SupportTicket['status']) => request<SupportTicket[]>('GET', `/admin/support/tickets${qs({ status })}`),
      supportTicket: (id: string) => request<AdminSupportThread>('GET', `/admin/support/tickets/${id}`),
      replySupport: (id: string, body: string, internal = false) => request<{ ticket: SupportTicket; message: SupportMessage }>('POST', `/admin/support/tickets/${id}/messages`, { body, internal }),
      updateSupportTicket: (id: string, patch: { status?: SupportTicket['status']; priority?: SupportTicket['priority']; assigneeId?: string | null }) =>
        request<SupportTicket>('PATCH', `/admin/support/tickets/${id}`, patch),
      markSupportRead: (id: string) => request<{ ok: boolean }>('POST', `/admin/support/tickets/${id}/read`),
      savedReplies: () => request<SavedReply[]>('GET', '/admin/support/replies'),
      createSavedReply: (b: SavedReplyInput) => request<SavedReply>('POST', '/admin/support/replies', b),
      updateSavedReply: (id: string, b: SavedReplyInput) => request<SavedReply>('PUT', `/admin/support/replies/${id}`, b),
      deleteSavedReply: (id: string) => request<{ deleted: boolean }>('DELETE', `/admin/support/replies/${id}`),
      helpArticles: () => request<HelpArticle[]>('GET', '/admin/help'),
      createHelpArticle: (b: HelpArticleInput) => request<HelpArticle>('POST', '/admin/help', b),
      updateHelpArticle: (id: string, b: HelpArticleInput) => request<HelpArticle>('PUT', `/admin/help/${id}`, b),
      deleteHelpArticle: (id: string) => request<{ deleted: boolean }>('DELETE', `/admin/help/${id}`),
      ads: {
        overview: () => request<{ campaigns: Record<string, number>; money: Record<string, number>; pendingSettlement: number; health: ProviderHealth; controls: AdsControls; flags: Record<string, boolean> }>('GET', '/admin/ads/overview'),
        packages: () => request<{ latest: AdPackage[]; versions: AdPackage[] }>('GET', '/admin/ads/packages'),
        savePackage: (b: AdPackageInput & { reason?: string }) => request<AdPackage>('POST', '/admin/ads/packages', b),
        placements: () => request<PlacementConfig[]>('GET', '/admin/ads/placements'),
        savePlacements: (b: PlacementConfig[]) => request<PlacementConfig[]>('PUT', '/admin/ads/placements', b),
        controls: () => request<AdsControls>('GET', '/admin/ads/controls'),
        saveControls: (killed: AdsControls['killed'], reason: string) => request<AdsControls>('PUT', '/admin/ads/controls', { killed, reason }),
        provider: () => request<ProviderHealth>('GET', '/admin/ads/provider'),
        checkProvider: () => request<{ ok: boolean; message?: string; health: ProviderHealth }>('POST', '/admin/ads/provider/check'),
        moderation: () => request<{ campaign: AdCampaign; pending: AdCampaign['creatives']; live?: AdCampaign['creatives'][number] }[]>('GET', '/admin/ads/moderation'),
        review: (id: string, b: { decision: 'approve'; creativeId: string } | { decision: 'reject'; creativeId: string; reason: string }) => request<AdCampaign>('POST', `/admin/ads/campaigns/${id}/review`, b),
        campaigns: () => request<(AdCampaign & { funds: CampaignFunds })[]>('GET', '/admin/ads/campaigns'),
        campaign: (id: string) => request<{ campaign: AdCampaign; funds: CampaignFunds; ledger: LedgerEntry[]; activity: AdActivity[]; jobs: unknown[]; snapshots: ReportSnapshot[] }>('GET', `/admin/ads/campaigns/${id}`),
        override: (id: string, action: 'pause' | 'resume' | 'end', reason: string) => request<AdCampaign>('POST', `/admin/ads/campaigns/${id}/override`, { action, reason }),
        spend: () => request<{ campaignId: string; campaign: string; orgId: string; channel: AdChannel; rawProviderCents: number; postedLedgerCents: number; differenceCents: number; snapshotVersions: number; lastSyncAt?: string }[]>('GET', '/admin/ads/spend'),
        settlements: () => request<{ campaignId: string; campaign: string; endedAt?: string; settledAt?: string; settleAt?: string; funds: CampaignFunds; overage: number }[]>('GET', '/admin/ads/settlements'),
        settle: (id: string) => request<CampaignFunds>('POST', `/admin/ads/campaigns/${id}/settle`),
        adjust: (id: string, b: { channel: AdChannel; direction: 'credit_organizer' | 'debit_spend'; amountCents: number; reason: string }) => request<CampaignFunds>('POST', `/admin/ads/campaigns/${id}/adjustments`, b),
        refund: (id: string, amountCents: number, reason: string) => request<CampaignFunds>('POST', `/admin/ads/campaigns/${id}/refund`, { amountCents, reason }),
        audit: (limit = 200) => request<{ id: string; at: string; actor: string; permission?: string; action: string; target: string; reason?: string; before?: unknown; after?: unknown }[]>('GET', `/admin/ads/audit${qs({ limit })}`),
        jobs: () => request<{ id: string; type: string; campaignId: string; channel?: AdChannel; status: string; runAt: string; attempts: number; lastError?: { at: string; code?: number; message: string; transient: boolean }; updatedAt: string }[]>('GET', '/admin/ads/jobs'),
        retryJob: (id: string) => request<{ ran: number; failed: number }>('POST', `/admin/ads/jobs/${encodeURIComponent(id)}/retry`),
        runWorker: () => request<{ ran: number; failed: number }>('POST', '/admin/ads/worker/run'),
        setPermissions: (userId: string, permissions: ('finance' | 'moderation' | 'ops')[]) => request<{ id: string; permissions: string[] }>('PUT', `/admin/ads/users/${userId}/permissions`, { permissions }),
      },
      seedDemo: (force = false) => request<DemoSeedResult>('POST', '/admin/demo/seed', { force }),
      removeDemo: () => request<{ users: number; events: number; orders: number }>('DELETE', '/admin/demo'),
    },

    organizer: {
      team: {
        list: () =>
          request<{
            owner: { id: string; name: string; email: string; avatarUrl?: string };
            members: (TeamMember & { expired: boolean })[];
            roles: { id: OrgRole; label: string; description: string }[];
            permissions: Record<OrgRole, OrgPermission[]>;
            you: { role: OrgRole; userId: string };
          }>('GET', '/organizer/team'),
        invite: (b: { email: string; role: InvitableRole; eventIds?: string[] }) => request<TeamMember>('POST', '/organizer/team/invites', b),
        resend: (id: string) => request<TeamMember>('POST', `/organizer/team/${id}/resend`),
        update: (id: string, b: { role?: InvitableRole; eventIds?: string[] }) => request<TeamMember>('PATCH', `/organizer/team/${id}`, b),
        remove: (id: string) => request<{ deleted: boolean }>('DELETE', `/organizer/team/${id}`),
      },
      /** Physical (printed) tickets: each batch reserves seats from the tier, like a sale. */
      printBatches: (eventId: string) => request<PrintBatch[]>('GET', `/organizer/events/${eventId}/print-batches`),
      createPrintBatch: (eventId: string, b: { tierId: string; quantity: number; templateId?: string; label?: string; note?: string }) => request<PrintBatch>('POST', `/organizer/events/${eventId}/print-batches`, b),
      voidPrinted: (eventId: string, batchId: string, codes?: string[]) => request<PrintBatch & { voidedNow: number }>('POST', `/organizer/events/${eventId}/print-batches/${batchId}/void`, codes ? { codes } : {}),
      ads: {
        catalogue: () => request<AdsCatalogue>('GET', '/organizer/ads/packages'),
        validate: (b: CampaignInput) => request<{ ok: boolean; issues: string[]; minDailyCents?: number; days?: number }>('POST', '/organizer/ads/validate', b),
        audience: (cities: string[], categories: string[]) => request<{ dailyImpressions: { low: number; high: number }; basis: string; matchingEvents: number }>('GET', `/organizer/ads/audience${qs({ cities: cities.join(','), categories: categories.join(',') })}`),
        importEvent: (eventId: string) => request<{ headline: string; primaryText: string; cta: string; imageUrl?: string; city?: string; category: string; startsAt: string }>('GET', `/organizer/ads/import/${eventId}`),
        campaigns: (q: { eventId?: string; channel?: AdChannel; status?: string; objective?: string; from?: string; to?: string; compare?: '1' } = {}) => request<CampaignRow[]>('GET', `/organizer/ads/campaigns${qs(q)}`),
        create: (b: CampaignInput) => request<AdCampaign>('POST', '/organizer/ads/campaigns', b),
        get: (id: string) => request<CampaignView>('GET', `/organizer/ads/campaigns/${id}`),
        update: (id: string, b: CampaignInput) => request<AdCampaign>('PUT', `/organizer/ads/campaigns/${id}`, b),
        addCreative: (id: string, b: CreativeInput) => request<AdCampaign>('POST', `/organizer/ads/campaigns/${id}/creatives`, b),
        /** Prepaid → returns Stripe checkoutUrl. Postpaid → pass consent: true. */
        submit: (id: string, consent?: boolean) => request<{ campaign: AdCampaign; checkoutUrl?: string }>('POST', `/organizer/ads/campaigns/${id}/submit`, consent ? { consent: true } : {}),
        retryPayment: (id: string) => request<{ checkoutUrl: string }>('POST', `/organizer/ads/campaigns/${id}/retry-payment`),
        topUp: (id: string, amounts: { starticks: number; meta: number }) => request<{ checkoutUrl: string }>('POST', `/organizer/ads/campaigns/${id}/topups`, { amounts, consent: true }),
        pause: (id: string) => request<AdCampaign>('POST', `/organizer/ads/campaigns/${id}/pause`),
        resume: (id: string) => request<AdCampaign>('POST', `/organizer/ads/campaigns/${id}/resume`),
        end: (id: string) => request<AdCampaign>('POST', `/organizer/ads/campaigns/${id}/end`),
        duplicate: (id: string) => request<AdCampaign>('POST', `/organizer/ads/campaigns/${id}/duplicate`),
        channel: (id: string, channel: AdChannel, action: 'pause' | 'resume') => request<AdCampaign>('POST', `/organizer/ads/campaigns/${id}/channels/${channel}/${action}`),
        performance: (id: string, q: { from?: string; to?: string; compare?: '1' } = {}) => request<CampaignPerformance>('GET', `/organizer/ads/campaigns/${id}/performance${qs(q)}`),
        billing: (id: string) => request<CampaignBilling>('GET', `/organizer/ads/campaigns/${id}/billing`),
        /** Downloads the printable HTML receipt (fetched with the session token). */
        receipt: async (id: string, paymentId: string) => {
          const res = await fetch(`${base}/organizer/ads/campaigns/${id}/receipts/${paymentId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
          if (!res.ok) throw new ApiError(res.status, 'Receipt not available');
          return res.text();
        },
        activity: (id: string) => request<AdActivity[]>('GET', `/organizer/ads/campaigns/${id}/activity`),
        setExperiment: (id: string, b: { variantA: string; variantB: string; primaryMetric: string; allocationBps: number; start: string; end: string }) => request<AdCampaign>('PUT', `/organizer/ads/campaigns/${id}/experiment`, b),
        endExperiment: (id: string) => request<AdCampaign>('DELETE', `/organizer/ads/campaigns/${id}/experiment`),
        suggestions: (id: string) => request<{ enabled: boolean; reason?: string; items: AdSuggestion[] }>('GET', `/organizer/ads/campaigns/${id}/suggestions`),
        applySuggestion: (id: string, sid: string, consent?: boolean) => request<{ ok: boolean }>('POST', `/organizer/ads/campaigns/${id}/suggestions/${encodeURIComponent(sid)}/apply`, { consent }),
        dismissSuggestion: (id: string, sid: string) => request<{ ok: boolean }>('POST', `/organizer/ads/campaigns/${id}/suggestions/${encodeURIComponent(sid)}/dismiss`),
        setAutoRule: (id: string, rule: { allowMetaReallocationBps: number } | null) => request<AdCampaign>('PUT', `/organizer/ads/campaigns/${id}/auto-rule`, rule),
      },
      /** The organizer account being acted for (the org, not the signed-in team member). */
      account: () => request<User>('GET', '/organizer/account'),
      updateProfile: (b: OrganizerProfileInput) => request<User>('PUT', '/organizer/profile', b),
      verification: () => request<OrganizerVerificationView>('GET', '/organizer/verification'),
      saveVerificationDraft: (b: { business?: Record<string, unknown>; contact?: Record<string, unknown>; documents?: Record<string, unknown> }) =>
        request<OrganizerVerificationView>('PUT', '/organizer/verification/draft', b),
      submitVerification: (b: VerificationInput) => request<OrganizerVerificationView>('POST', '/organizer/verification/submit', b),
      /** Uploads a private verification document (PDF/JPG/PNG, 10 MB). Returns the reference to put in the form. */
      async uploadVerificationDoc(file: Blob & { type: string; name?: string; size: number }) {
        const target = await request<UploadTarget & { key: string }>('POST', '/organizer/verification/uploads', { contentType: file.type });
        await postToStorage(target, file, 'Upload failed. Use a PDF, JPG or PNG under 10 MB.');
        return { key: target.key, name: file.name ?? 'document', contentType: file.type, size: file.size };
      },
      ratings: () => request<RatingList>('GET', '/organizer/ratings'),
      replyToRating: (userId: string, body: string) => request<OrganizerRating>('POST', `/organizer/ratings/${userId}/reply`, { body }),
      payouts: () => request<OrganizerPayoutView>('GET', '/organizer/payouts'),
      /** Returns Stripe's hosted onboarding URL (bank details are entered on Stripe, never on Starticks). */
      connectPayouts: (returnUrl?: string) => request<{ url: string }>('POST', '/organizer/payouts/connect', { returnUrl }),
      /** Embedded onboarding: a fresh Account Session client secret for Connect.js (`fetchClientSecret`). */
      payoutsAccountSession: () => request<AccountSessionResult>('POST', '/organizer/payouts/account-session'),
      /** Per-event earnings and payout status (USD marketplace flow). */
      earnings: () => request<OrganizerEarnings>('GET', '/organizer/earnings'),
      templates: () => request<{ builtin: TicketTemplate[]; custom: TicketTemplate[] }>('GET', '/organizer/templates'),
      createTemplate: (b: TicketTemplateInput) => request<TicketTemplate>('POST', '/organizer/templates', b),
      updateTemplate: (id: string, b: TicketTemplateInput) => request<TicketTemplate>('PUT', `/organizer/templates/${id}`, b),
      deleteTemplate: (id: string) => request<{ deleted: boolean }>('DELETE', `/organizer/templates/${id}`),
      events: () => request<PublicEvent[]>('GET', '/organizer/events'),
      event: (id: string) => request<PublicEvent>('GET', `/organizer/events/${id}`),
      create: (b: EventInput) => request<PublicEvent>('POST', '/organizer/events', b),
      update: (id: string, b: EventInput) => request<PublicEvent>('PUT', `/organizer/events/${id}`, b),
      publish: (id: string) => request<PublicEvent>('POST', `/organizer/events/${id}/publish`),
      unpublish: (id: string) => request<PublicEvent>('POST', `/organizer/events/${id}/unpublish`),
      remove: (id: string) => request<{ deleted: boolean }>('DELETE', `/organizer/events/${id}`),
      attendees: (id: string) => request<Attendee[]>('GET', `/organizer/events/${id}/attendees`),
      stats: () => request<OrganizerStats>('GET', '/organizer/stats'),
      checkIn: (code: string, eventId?: string) => request<CheckInResult>('POST', '/organizer/checkin', { code, eventId }),
      /** Door scan history for an event (newest first) with admitted totals. */
      scanHistory: (eventId: string, limit = 200) =>
        request<{ event: { id: string; title: string }; scans: ScanRecord[]; totals: { admitted: number; total: number; physicalAdmitted: number } }>('GET', `/organizer/checkin/history?eventId=${encodeURIComponent(eventId)}&limit=${limit}`),
      /** Gets a presigned target and uploads the file straight to storage. Returns the public URL. */
      async uploadImage(file: File): Promise<string> {
        const target = await request<UploadTarget>('POST', '/organizer/uploads', { contentType: file.type });
        return postToStorage(target, file);
      },
    },
  };
}

export type Client = ReturnType<typeof createClient>;

export interface AdminStripeStatus {
  configured: boolean;
  mode?: 'test' | 'live';
  error?: string;
  customCheckout?: boolean;
  automaticTax?: boolean;
  flatTaxRateBps?: number;
  account?: {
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
  };
}
