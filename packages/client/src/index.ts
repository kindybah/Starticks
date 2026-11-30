import type {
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
} from '@starticks/shared';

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

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(base + path, {
        method,
        headers: {
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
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
    signup: (b: { name: string; email: string; password: string; organizerName?: string }) =>
      request<AuthResult>('POST', '/auth/signup', b),
    login: (b: { email: string; password: string }) => request<AuthResult>('POST', '/auth/login', b),
    me: () => request<User>('GET', '/me'),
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
    /** Always resolves the same way (doesn't reveal whether the email has an account). */
    forgotPassword: (email: string) => request<{ sent: boolean }>('POST', '/auth/forgot', { email }),
    /** Resets the password with the emailed code and signs in on this device (other devices are signed out). */
    resetPassword: async (b: { email: string; code: string; password: string }) => {
      const r = await request<AuthResult>('POST', '/auth/reset', b);
      setToken(r.token);
      return r;
    },
    orders: () => request<OrderWithEvent[]>('GET', '/me/orders'),

    site: () => request<{ settings: SiteSettings; featured: PublicEvent[]; pricing: PublicPricing; payments: 'test' | 'live' | 'off' }>('GET', '/site'),
    ticketTemplate: (eventId: string) => request<TicketTemplate>('GET', `/events/${eventId}/ticket-template`),

    admin: {
      stats: () => request<AdminStats>('GET', '/admin/stats'),
      users: (q?: string) => request<AdminUser[]>('GET', `/admin/users${qs({ q })}`),
      updateUser: (id: string, patch: AdminUserPatch) => request<AdminUser>('PATCH', `/admin/users/${id}`, patch),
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
      createPayout: (b: { organizerId: string; amount: number; note?: string }) => request<Payout>('POST', '/admin/payouts', b),
      refundOrder: (id: string, reason?: string) => request<OrderWithEvent>('POST', `/admin/orders/${id}/refund`, { reason }),
      seedDemo: (force = false) => request<DemoSeedResult>('POST', '/admin/demo/seed', { force }),
      removeDemo: () => request<{ users: number; events: number; orders: number }>('DELETE', '/admin/demo'),
    },

    organizer: {
      payouts: () => request<OrganizerPayoutView>('GET', '/organizer/payouts'),
      /** Returns Stripe's hosted onboarding URL (bank details are entered on Stripe, never on Starticks). */
      connectPayouts: (returnUrl?: string) => request<{ url: string }>('POST', '/organizer/payouts/connect', { returnUrl }),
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
      /** Gets a presigned target and uploads the file straight to storage. Returns the public URL. */
      async uploadImage(file: File): Promise<string> {
        const target = await request<UploadTarget>('POST', '/organizer/uploads', { contentType: file.type });
        const form = new FormData();
        for (const [k, v] of Object.entries(target.fields)) form.append(k, v);
        form.append('file', file);
        const res = await fetch(target.url, { method: 'POST', body: form });
        if (!res.ok) throw new ApiError(res.status, 'Upload failed. Use a JPG, PNG or WebP under 5 MB.');
        // The API may return a site-relative path (/media/...); store an absolute URL on the event.
        const origin = typeof window !== 'undefined' && window.location ? window.location.origin : base.replace(/\/api$/, '');
        return new URL(target.publicUrl, origin).href;
      },
    },
  };
}

export type Client = ReturnType<typeof createClient>;
