import type {
  AdminEventPatch,
  AdminEventRow,
  AdminOrder,
  AdminStats,
  AdminUser,
  AdminUserPatch,
  DemoSeedResult,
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

    createOrder: (b: OrderInput) => request<OrderWithEvent>('POST', '/orders', b),
    orders: () => request<OrderWithEvent[]>('GET', '/me/orders'),

    site: () => request<{ settings: SiteSettings; featured: PublicEvent[] }>('GET', '/site'),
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
      seedDemo: (force = false) => request<DemoSeedResult>('POST', '/admin/demo/seed', { force }),
      removeDemo: () => request<{ users: number; events: number; orders: number }>('DELETE', '/admin/demo'),
    },

    organizer: {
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
