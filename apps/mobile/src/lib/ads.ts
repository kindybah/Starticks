import * as SecureStore from 'expo-secure-store';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

/** The parts of FlatList's ViewToken we use. */
type Viewable = { item: FeedItem; isViewable: boolean };
import { idFromEventParam, type PublicEvent, type SponsoredUnit, type StarticksPlacement } from '@starticks/shared';
import { api } from './api';
import { useFeatures } from './features';
import { useBlockedIds } from './blocks';

/*
 * Starticks Ads in the app (docs/ADS.md §1, §4–5). OTA-safe: only modules the app already ships (expo-secure-store,
 * expo-router, react-native). The anonymous viewer id and the per-event click ids live in SecureStore on iOS/Android
 * (the store the app already uses for its session) and in localStorage on the web preview.
 */

const VIEWER_KEY = 'starticks.viewer';
const SC_PREFIX = 'starticks.sc.';
export const ATTRIBUTION_MS = 7 * 86_400_000;

const kv = {
  async get(k: string): Promise<string | null> {
    try {
      return Platform.OS === 'web' ? globalThis.localStorage?.getItem(k) ?? null : await SecureStore.getItemAsync(k);
    } catch {
      return null;
    }
  },
  async set(k: string, v: string) {
    try {
      if (Platform.OS === 'web') globalThis.localStorage?.setItem(k, v);
      else await SecureStore.setItemAsync(k, v);
    } catch {
      /* keep going without persistence */
    }
  },
  async del(k: string) {
    try {
      if (Platform.OS === 'web') globalThis.localStorage?.removeItem(k);
      else await SecureStore.deleteItemAsync(k);
    } catch {
      /* ignore */
    }
  },
};

/* ------------------------------------------------------------------ Viewer id */

function uuid(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (b: Uint8Array) => Uint8Array } }).crypto;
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
let viewerPromise: Promise<string> | null = null;

/** Anonymous id bound into impression tokens: a UUID generated once and persisted. */
export function viewerId(): Promise<string> {
  if (!viewerPromise)
    viewerPromise = (async () => {
      const saved = await kv.get(VIEWER_KEY);
      if (saved && VIEWER_RE.test(saved)) return saved;
      const id = uuid();
      await kv.set(VIEWER_KEY, id);
      return id;
    })();
  return viewerPromise;
}

/* ------------------------------------------------------------------ Attribution */

/** SecureStore keys allow only [A-Za-z0-9._-]. */
const scKey = (eventId: string) => SC_PREFIX + eventId.replace(/[^A-Za-z0-9._-]/g, '_');

/** Keeps the latest sponsored click id (?sc=) for this event for 7 days. */
export async function saveAttribution(eventId: string, sc: string) {
  if (!eventId || !sc || sc.length > 400) return;
  await kv.set(scKey(eventId), JSON.stringify({ sc, eventId, at: Date.now() }));
}

/** The click id to send with an order for this event, if it's younger than 7 days. */
export async function attributionFor(eventId: string): Promise<string | undefined> {
  const raw = await kv.get(scKey(eventId));
  if (!raw) return undefined;
  try {
    const v = JSON.parse(raw) as { sc: string; eventId: string; at: number };
    if (v.eventId === eventId && typeof v.sc === 'string' && Date.now() - v.at < ATTRIBUTION_MS) return v.sc;
  } catch {
    /* corrupt */
  }
  await kv.del(scKey(eventId));
  return undefined;
}

/* ------------------------------------------------------------------ Clicks */

/** Pulls `{eventId, sc}` out of the landing URL `/e/{slug}-{id}?sc=…`. */
export function parseLanding(url: string): { eventId?: string; sc?: string } {
  const m = url.match(/\/e\/([^/?#]+)/);
  const sc = url.match(/[?&]sc=([^&#]+)/)?.[1];
  return { eventId: m ? idFromEventParam(decodeURIComponent(m[1]!)) : undefined, sc: sc ? decodeURIComponent(sc) : undefined };
}

/**
 * Sponsored tap. React Native's fetch can't stop at a redirect (`redirect: 'manual'` is ignored on iOS/Android), so we
 * let it follow the API redirect and read the final URL (`Response.url`): the server records the click on
 * GET /ads/c/{token} and lands on /e/{slug}-{id}?sc={signed click id}. We keep the click id for the event and navigate
 * in-app. If the request fails or the final URL can't be read, we still open the event screen (no click id kept).
 */
export async function openSponsored(unit: SponsoredUnit) {
  let eventId = unit.eventId;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(unit.clickUrl, { headers: { 'x-viewer-id': await viewerId(), accept: 'text/html' }, signal: ctrl.signal });
    clearTimeout(timer);
    const landing = parseLanding(res.url || '');
    if (landing.eventId) eventId = landing.eventId;
    if (landing.sc) await saveAttribution(eventId, landing.sc);
  } catch {
    /* offline or blocked: open the event anyway */
  }
  router.push(`/event/${eventId}`);
}

/* ------------------------------------------------------------------ Serving + merging */

export type ServeQuery = { placement: StarticksPlacement; q?: string; city?: string; category?: string; eventId?: string };
export interface FeedItem {
  event: PublicEvent;
  unit?: SponsoredUnit;
}
export const feedKey = (it: FeedItem) => (it.unit ? `ad-${it.unit.campaignId}-${it.event.id}` : it.event.id);

/** Sponsored units never exceed 25% of the visible results (docs/ADS.md §1.2). */
const MAX_SPONSORED_SHARE = 0.25;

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

/** Inserts units at their 1-based positions; drops organic duplicates; keeps sponsored ≤25% of the visible list. */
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

/** Keeps a sponsored event out of a list whose price/format filters exclude it. */
export function filterAccept(f: { price?: string; format?: string }) {
  return (e: PublicEvent) => (!f.price || (f.price === 'free' ? e.maxPrice === 0 : e.maxPrice > 0)) && (!f.format || e.format === f.format);
}

/** Sponsored units merged into `organic`. Serves once per query; undefined while the organic list is loading. */
export function useSponsored(query: ServeQuery | null, organic: PublicEvent[] | undefined, accept?: (e: PublicEvent) => boolean): FeedItem[] | undefined {
  // Admins can switch sponsored listings off: then nothing is fetched or merged in.
  const { sponsoredListings: listings, ads } = useFeatures();
  const sponsoredListings = listings && ads;
  const key = query && sponsoredListings ? JSON.stringify(query) : '';
  const [served, setServed] = useState<{ key: string; units: { unit: SponsoredUnit; event: PublicEvent }[] }>({ key: '', units: [] });
  const ready = organic !== undefined;
  const organicRef = useRef(organic);
  organicRef.current = organic;
  // /ads/serve isn't filtered per viewer: drop units from organizers this person blocked.
  const blocked = useBlockedIds();

  useEffect(() => {
    if (!key || !ready) return;
    let live = true;
    const q = JSON.parse(key) as ServeQuery;
    (async () => {
      const units = await api.ads.serve(q, await viewerId()).catch(() => [] as SponsoredUnit[]);
      const known = new Map((organicRef.current ?? []).map((e) => [e.id, e]));
      const resolved = await Promise.all(units.map(async (unit) => ({ unit, event: known.get(unit.eventId) ?? (await eventById(unit.eventId)) })));
      if (live) setServed({ key, units: resolved.filter((r): r is { unit: SponsoredUnit; event: PublicEvent } => !!r.event) });
    })();
    return () => {
      live = false;
    };
  }, [key, ready]);

  return useMemo(() => {
    if (!organic) return undefined;
    const units = served.key === key ? served.units.filter((s) => !blocked.has(s.event.organizerId) && (!accept || accept(s.event))) : [];
    return mergeSponsored(organic, units);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organic, served, key, blocked]);
}

/* ------------------------------------------------------------------ Qualified impressions */

const DEBOUNCE_MS = 2000;
const MAX_WAIT_MS = 6000;
const BATCH = 20;
const reported = new Set<string>();
let queue: string[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let firstQueuedAt = 0;

async function flush() {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = undefined;
  const vid = await viewerId();
  while (queue.length) {
    const batch = queue.splice(0, BATCH);
    api.ads.impressions(batch, vid).catch(() => {
      /* tokens expire after 30 min server-side; a lost batch is never billed */
    });
  }
}

/** Queues a qualified impression (each token once). Ignored while the app isn't in the foreground. */
export function reportImpression(token: string) {
  if (reported.has(token) || AppState.currentState !== 'active') return;
  reported.add(token);
  if (!queue.length) firstQueuedAt = Date.now();
  queue.push(token);
  if (flushTimer) clearTimeout(flushTimer);
  if (queue.length >= BATCH) {
    void flush();
    return;
  }
  flushTimer = setTimeout(() => void flush(), Math.max(0, Math.min(DEBOUNCE_MS, firstQueuedAt + MAX_WAIT_MS - Date.now())));
}

AppState.addEventListener('change', (s) => {
  if (s !== 'active' && queue.length) void flush();
});

/**
 * FlatList viewability for sponsored rows: an item counts once it meets the threshold for 1 s (`minimumViewTime`).
 * `itemVisiblePercentThreshold: 50` = at least half of the card itself is on screen, matching the billing rule in docs/ADS.md.
 */
export const AD_VIEWABILITY = { itemVisiblePercentThreshold: 50, minimumViewTime: 1000 } as const;

/** Stable onViewableItemsChanged for lists of FeedItem (FlatList forbids changing it after mount). */
export function useAdViewability(gate?: () => boolean) {
  const gateRef = useRef(gate);
  gateRef.current = gate;
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: Viewable[] }) => {
    if (gateRef.current && !gateRef.current()) return;
    for (const v of viewableItems) if (v.isViewable && v.item?.unit) reportImpression(v.item.unit.impressionToken);
  }).current;
  return { viewabilityConfig: AD_VIEWABILITY, onViewableItemsChanged };
}

/**
 * For a sponsored row inside a horizontal FlatList nested in a vertical ScrollView: FlatList only measures its own
 * (horizontal) axis, so the row must also be ≥50% visible vertically, continuously for 1 s, before it's reported.
 */
export function useNestedAdViewability() {
  const horizontal = useRef(new Set<string>());
  const vertical = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const check = useCallback(() => {
    const pending = [...horizontal.current].filter((t) => !reported.has(t));
    if (vertical.current && pending.length) {
      if (!timer.current)
        timer.current = setTimeout(() => {
          timer.current = undefined;
          if (!vertical.current) return;
          for (const t of horizontal.current) reportImpression(t);
        }, 1000);
    } else if (timer.current) {
      clearTimeout(timer.current);
      timer.current = undefined;
    }
  }, []);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: Viewable[] }) => {
    horizontal.current = new Set(viewableItems.filter((v) => v.isViewable && v.item?.unit).map((v) => v.item.unit!.impressionToken));
    check();
  }).current;

  /** Call with the section's vertical visibility (≥50% of the card height on screen). */
  const setVerticallyVisible = useCallback(
    (v: boolean) => {
      if (vertical.current === v) return;
      vertical.current = v;
      check();
    },
    [check],
  );

  return { viewabilityConfig: AD_VIEWABILITY, onViewableItemsChanged, setVerticallyVisible };
}
