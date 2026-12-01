import { useEffect, useRef, useSyncExternalStore } from 'react';
import { api } from './api';
import { useAuth } from './auth';
import { useAsync } from './hooks';

/*
 * Blocked organizers. A module-level "blocks version" bumps after every block / unblock so the feeds (Home, Search,
 * Selling fast) and every blocked-list reader refresh in the background, without a global store.
 */
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const getVersion = () => version;

/** Tells every listener the blocked list changed. */
export function bumpBlocks() {
  version += 1;
  listeners.forEach((l) => l());
}

/*
 * Blocked organizer ids for the current session, cached for client-side filtering of content the server doesn't
 * filter per viewer (sponsored units). Keyed by the session token: loaded once per sign-in, then kept in step by
 * block / unblock. It has its own revision so loading it never counts as a "blocks changed" event.
 */
let cache: { token: string; ids: Set<string> } | null = null;
let pending: string | null = null;
let cacheRev = 0;
const cacheListeners = new Set<() => void>();
const subscribeCache = (l: () => void) => {
  cacheListeners.add(l);
  return () => void cacheListeners.delete(l);
};
const getCacheRev = () => cacheRev;
function setCache(token: string, ids: string[]) {
  cache = { token, ids: new Set(ids) };
  cacheRev += 1;
  cacheListeners.forEach((l) => l());
}
function ensureCache() {
  const token = api.token;
  if (!token || cache?.token === token || pending === token) return;
  pending = token;
  api
    .blocks()
    .then((list) => {
      if (pending === token) setCache(token, list.map((b) => b.id));
    })
    .catch(() => {})
    .finally(() => {
      if (pending === token) pending = null;
    });
}

/** Ids of the organizers the signed-in person blocked (empty when signed out or not loaded yet). */
export function useBlockedIds(): ReadonlySet<string> {
  const { user } = useAuth();
  useSyncExternalStore(subscribeCache, getCacheRev, getCacheRev);
  useEffect(() => {
    if (user) ensureCache();
  }, [user?.id]);
  return user && api.token && cache?.token === api.token ? cache.ids : EMPTY;
}
const EMPTY: ReadonlySet<string> = new Set();

export function useBlocksVersion() {
  return useSyncExternalStore(subscribe, getVersion, getVersion);
}

/** Runs `fn` after each block / unblock (not on mount). */
export function useOnBlocksChange(fn: () => void) {
  const v = useBlocksVersion();
  const seen = useRef(v);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (v === seen.current) return;
    seen.current = v;
    fnRef.current();
  }, [v]);
}

/** Blocks or unblocks an organizer, then refreshes the feeds. */
export async function setOrganizerBlocked(organizerId: string, blocked: boolean) {
  const res = await (blocked ? api.block(organizerId) : api.unblock(organizerId));
  if (api.token) {
    pending = null;
    setCache(api.token, res.blocked);
  }
  bumpBlocks();
}

export type BlockedOrganizer = Awaited<ReturnType<typeof api.blocks>>[number];

/** The signed-in person's blocked organizers (empty when signed out). Refreshes after every block / unblock. */
export function useBlocks() {
  const { user } = useAuth();
  const res = useAsync<BlockedOrganizer[]>(() => (user ? api.blocks() : Promise.resolve([])), [user?.id]);
  useOnBlocksChange(() => void res.refresh());
  return res;
}
