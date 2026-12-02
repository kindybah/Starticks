import { useEffect, useMemo, useState } from 'react';
import { fromMinor, type OrderWithEvent, type PublicEvent, type SponsoredUnit, type StarticksPlacement } from '@starticks/shared';
import { api } from './api';
import { useFeatures, useFeaturesSettled } from './features';

/*
 * Starticks Ads on the customer web app (docs/ADS.md §1, §4–5):
 * - a stable anonymous viewer id (impression tokens are bound to it),
 * - serving + merging sponsored units into result lists (no duplicates, ≤25% of visible results),
 * - qualified impressions (≥50% visible for 1 continuous second, visible tab only), batched,
 * - signed click ids (?sc=) kept per event for 7 days and sent with the order,
 * - Meta Pixel + consent (only when the server returns a pixelId).
 */

const VIEWER_KEY = 'starticks.viewer';
const SC_PREFIX = 'starticks.sc.';
const CONSENT_KEY = 'starticks.marketingConsent';
const PURCHASE_KEY = 'starticks.px.purchases';
export const ATTRIBUTION_MS = 7 * 86_400_000;

const store = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode: memory only */
    }
  },
  del(k: string) {
    try {
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  },
};

/* ------------------------------------------------------------------ Viewer id */

function uuid(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const VIEWER_RE = /^[a-zA-Z0-9-]{8,64}$/;
let viewer: string | null = null;

/** Anonymous id (UUID, 8–64 chars of [a-zA-Z0-9-]) created once and kept in localStorage. */
export function viewerId(): string {
  if (viewer) return viewer;
  const saved = store.get(VIEWER_KEY);
  viewer = saved && VIEWER_RE.test(saved) ? saved : uuid();
  if (viewer !== saved) store.set(VIEWER_KEY, viewer);
  return viewer;
}

/* ------------------------------------------------------------------ Attribution (?sc=) */

interface StoredClick {
  sc: string;
  eventId: string;
  at: number;
}

/** Keeps the most recent sponsored click id for this event (7 days). */
export function saveAttribution(eventId: string, sc: string) {
  if (!eventId || !sc || sc.length > 400) return;
  store.set(SC_PREFIX + eventId, JSON.stringify({ sc, eventId, at: Date.now() } satisfies StoredClick));
  pruneAttribution();
}

function readClick(eventId: string): StoredClick | null {
  const raw = store.get(SC_PREFIX + eventId);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as StoredClick;
    if (v.eventId === eventId && typeof v.sc === 'string' && Date.now() - v.at < ATTRIBUTION_MS) return v;
  } catch {
    /* corrupt */
  }
  store.del(SC_PREFIX + eventId);
  return null;
}

/** The click id to send with an order for this event, if it's younger than 7 days. */
export function attributionFor(eventId: string): string | undefined {
  return readClick(eventId)?.sc;
}

function pruneAttribution() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(SC_PREFIX)) readClick(k.slice(SC_PREFIX.length));
    }
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ Serving + merging */

export type ServeQuery = { placement: StarticksPlacement; q?: string; city?: string; category?: string; eventId?: string };
export interface FeedItem {
  event: PublicEvent;
  unit?: SponsoredUnit;
}

/** Sponsored units never exceed 25% of the visible results (docs/ADS.md §1.2). */
export const MAX_SPONSORED_SHARE = 0.25;

const eventCache = new Map<string, Promise<PublicEvent | null>>();
function eventById(id: string) {
  let p = eventCache.get(id);
  if (!p) {
    p = api.event(id).then(
      (r) => r.event,
      () => {
        eventCache.delete(id);
        return null;
      },
    );
    eventCache.set(id, p);
  }
  return p;
}

/**
 * Inserts sponsored units at their 1-based positions. The organic copy of a sponsored event is dropped, and units that
 * would push sponsored content above 25% of the visible results are left out (they're never rendered or reported).
 */
export function mergeSponsored(organic: PublicEvent[], sponsored: { unit: SponsoredUnit; event: PublicEvent }[]): FeedItem[] {
  const seen = new Set<string>();
  const units = [...sponsored].sort((a, b) => a.unit.position - b.unit.position).filter((s) => !seen.has(s.event.id) && seen.add(s.event.id));
  const distinct = new Set([...organic.map((e) => e.id), ...units.map((s) => s.event.id)]).size;
  const allowed = units.slice(0, Math.floor(distinct * MAX_SPONSORED_SHARE));
  const ids = new Set(allowed.map((s) => s.event.id));
  const items: FeedItem[] = organic.filter((e) => !ids.has(e.id)).map((event) => ({ event }));
  for (const s of allowed) items.splice(Math.min(Math.max(0, s.unit.position - 1), items.length), 0, { event: s.event, unit: s.unit });
  return items;
}

/**
 * Sponsored units for one list. `query` null disables serving. `accept` can reject a sponsored event that the viewer's
 * own filters exclude (e.g. a paid event under "Free"). Returns undefined while the organic list is loading.
 */
export function useSponsored(query: ServeQuery | null, organic: PublicEvent[] | undefined, accept?: (e: PublicEvent) => boolean): FeedItem[] | undefined {
  // Admins can switch sponsored listings off: then nothing is fetched or merged in.
  const { sponsoredListings: listings, ads } = useFeatures();
  const sponsoredListings = listings && ads;
  const settled = useFeaturesSettled();
  const key = query && sponsoredListings && settled ? JSON.stringify(query) : '';
  const [served, setServed] = useState<{ key: string; units: { unit: SponsoredUnit; event: PublicEvent }[] }>({ key: '', units: [] });
  const ready = organic !== undefined;

  useEffect(() => {
    if (!key || !ready) return;
    let live = true;
    const q = JSON.parse(key) as ServeQuery;
    (async () => {
      const units = await api.ads.serve(q, viewerId()).catch(() => [] as SponsoredUnit[]);
      const known = new Map((organic ?? []).map((e) => [e.id, e]));
      const resolved = await Promise.all(units.map(async (unit) => ({ unit, event: known.get(unit.eventId) ?? (await eventById(unit.eventId)) })));
      if (live) setServed({ key, units: resolved.filter((r): r is { unit: SponsoredUnit; event: PublicEvent } => !!r.event) });
    })();
    return () => {
      live = false;
    };
    // Serve once per query; reloading the organic list (e.g. after a purchase) keeps the same units.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);

  return useMemo(() => {
    if (!organic) return undefined;
    const units = served.key === key ? served.units.filter((s) => !accept || accept(s.event)) : [];
    return mergeSponsored(organic, units);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organic, served, key]);
}

/* ------------------------------------------------------------------ Qualified impressions */

const VISIBLE_RATIO = 0.5;
const DWELL_MS = 1000;
const DEBOUNCE_MS = 2000;
const MAX_WAIT_MS = 6000;
const BATCH = 20;

interface Watched {
  token: string;
  visible: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * Reports each impression token once, after the unit has been ≥50% visible for 1 continuous second while the tab is
 * visible. Tokens are batched (≈2 s debounce, ≤20 per request); pending ones are flushed with keepalive when the tab
 * is hidden or the page unloads (e.g. on a sponsored click).
 */
class ImpressionTracker {
  private io: IntersectionObserver | null = null;
  private watched = new Map<Element, Watched>();
  private reported = new Set<string>();
  private queue: string[] = [];
  private flushTimer?: ReturnType<typeof setTimeout>;
  private firstQueuedAt = 0;
  private retries = new Map<string, number>();
  private started = false;

  private start() {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;
    if ('IntersectionObserver' in window) {
      this.io = new IntersectionObserver((entries) => {
        for (const en of entries) {
          const w = this.watched.get(en.target);
          if (!w) continue;
          w.visible = en.isIntersecting && en.intersectionRatio >= VISIBLE_RATIO;
          this.update(w);
        }
      }, { threshold: [0, 0.25, VISIBLE_RATIO, 0.75, 1] });
    }
    document.addEventListener('visibilitychange', () => {
      for (const w of this.watched.values()) this.update(w);
      if (document.visibilityState === 'hidden') this.flush(true);
    });
    window.addEventListener('pagehide', () => this.flush(true));
  }

  observe(el: Element, token: string) {
    this.start();
    if (!this.io || this.reported.has(token)) return;
    this.watched.set(el, { token, visible: false });
    this.io.observe(el);
  }

  unobserve(el: Element) {
    const w = this.watched.get(el);
    if (w?.timer) clearTimeout(w.timer);
    this.watched.delete(el);
    this.io?.unobserve(el);
  }

  private update(w: Watched) {
    const eligible = w.visible && document.visibilityState === 'visible' && !this.reported.has(w.token);
    if (eligible && !w.timer) w.timer = setTimeout(() => this.qualify(w), DWELL_MS);
    if (!eligible && w.timer) {
      clearTimeout(w.timer);
      w.timer = undefined;
    }
  }

  private qualify(w: Watched) {
    w.timer = undefined;
    if (!w.visible || document.visibilityState !== 'visible' || this.reported.has(w.token)) return;
    this.reported.add(w.token);
    for (const [el, x] of this.watched) if (x.token === w.token) this.unobserve(el);
    this.enqueue([w.token]);
  }

  private enqueue(tokens: string[]) {
    if (!this.queue.length) this.firstQueuedAt = Date.now();
    this.queue.push(...tokens);
    if (this.flushTimer) clearTimeout(this.flushTimer);
    if (this.queue.length >= BATCH) return this.flush();
    const wait = Math.max(0, Math.min(DEBOUNCE_MS, this.firstQueuedAt + MAX_WAIT_MS - Date.now()));
    this.flushTimer = setTimeout(() => this.flush(), wait);
  }

  flush(beacon = false) {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    while (this.queue.length) {
      const batch = this.queue.splice(0, BATCH);
      if (beacon) this.sendKeepalive(batch);
      else
        api.ads.impressions(batch, viewerId()).catch(() => {
          // One retry for network errors; tokens expire server-side after 30 minutes anyway.
          const again = batch.filter((t) => (this.retries.get(t) ?? 0) < 1);
          for (const t of again) this.retries.set(t, 1);
          if (again.length) this.enqueue(again);
        });
    }
  }

  /** Survives navigation away (sponsored click, tab close). */
  private sendKeepalive(tokens: string[]) {
    try {
      void fetch('/api/ads/impressions', {
        method: 'POST',
        keepalive: true,
        headers: { 'content-type': 'application/json', 'x-viewer-id': viewerId(), ...(api.token ? { authorization: `Bearer ${api.token}` } : {}) },
        body: JSON.stringify({ tokens }),
      }).catch(() => {});
    } catch {
      /* ignore */
    }
  }
}

export const impressions = new ImpressionTracker();

/* ------------------------------------------------------------------ Consent + Meta Pixel (flagged off by default) */

type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown };
declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

export type Consent = 'granted' | 'denied' | null;
let config: Promise<{ pixelId: string | null }> | null = null;
let pixelId: string | null = null;
let pixelLoaded = false;

/** GET /ads/config once per page load. pixelId is null unless the server's ADS_META_PIXEL flag is on. */
export function loadAdsConfig() {
  if (!config)
    config = api.ads.config().then(
      (c) => {
        pixelId = c.pixelId || null;
        return { pixelId };
      },
      () => ({ pixelId: null }),
    );
  return config;
}

export function getConsent(): Consent {
  const v = store.get(CONSENT_KEY);
  return v === 'granted' || v === 'denied' ? v : null;
}

export function setConsent(v: Exclude<Consent, null>) {
  store.set(CONSENT_KEY, v);
  if (v === 'granted' && pixelId) loadPixel(pixelId);
  if (v === 'denied' && pixelLoaded) window.fbq?.('consent', 'revoke');
}

/** Standard Meta Pixel bootstrap. Only ever called after the visitor accepted. */
export function loadPixel(id: string) {
  if (typeof window === 'undefined') return;
  if (pixelLoaded) {
    window.fbq?.('consent', 'grant');
    return;
  }
  pixelLoaded = true;
  if (!window.fbq) {
    const n = function (...args: unknown[]) {
      if (n.callMethod) n.callMethod(...args);
      else n.queue!.push(args);
    } as Fbq;
    n.push = n;
    n.loaded = true;
    n.version = '2.0';
    n.queue = [];
    window.fbq = n;
    window._fbq = n;
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://connect.facebook.net/en_US/fbevents.js';
    s.dataset.starticksPixel = '1';
    document.head.appendChild(s);
  }
  window.fbq!('consent', 'grant');
  window.fbq!('init', id);
  window.fbq!('track', 'PageView');
}

function pixelActive() {
  return !!pixelId && pixelLoaded && getConsent() === 'granted';
}

export function trackPageView() {
  if (pixelActive()) window.fbq?.('track', 'PageView');
}

function cookie(name: string): string | undefined {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]!).slice(0, 200) : undefined;
}

/** Order fields for Meta measurement; empty unless the Pixel is on and the visitor accepted. */
export function marketingFields(): { marketingConsent?: true; fbc?: string; fbp?: string } {
  if (!pixelId || getConsent() !== 'granted') return {};
  const fbc = cookie('_fbc');
  const fbp = cookie('_fbp');
  return { marketingConsent: true, ...(fbc ? { fbc } : {}), ...(fbp ? { fbp } : {}) };
}

/**
 * Browser Purchase event. eventID matches the Conversions API event_id (`order_{id}`), so Meta deduplicates the two.
 * value = ticket subtotal, the same as the server sends. Fired once per order per browser.
 */
export function trackPurchase(o: Pick<OrderWithEvent, 'id' | 'subtotal' | 'currency' | 'status'>) {
  if (o.status !== 'paid' || !pixelActive()) return;
  let done: string[] = [];
  try {
    done = JSON.parse(store.get(PURCHASE_KEY) ?? '[]') as string[];
  } catch {
    done = [];
  }
  if (done.includes(o.id)) return;
  window.fbq?.('track', 'Purchase', { value: fromMinor(o.subtotal, o.currency), currency: o.currency }, { eventID: `order_${o.id}` });
  store.set(PURCHASE_KEY, JSON.stringify([...done, o.id].slice(-50)));
}

/* ------------------------------------------------------------------ Misc */

/** Phones and tablets (where the native app could be installed). */
export function isMobileWeb(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
}

export function appDeepLink(eventId: string, sc?: string) {
  return `starticks://event/${encodeURIComponent(eventId)}${sc ? `?sc=${encodeURIComponent(sc)}` : ''}`;
}

/** Keeps a sponsored event out of a list whose price/format filters exclude it (relevance is server-side). */
export function filterAccept(f: { price?: string; format?: string }) {
  return (e: PublicEvent) =>
    (!f.price || (f.price === 'free' ? e.maxPrice === 0 : e.maxPrice > 0)) && (!f.format || e.format === f.format);
}
