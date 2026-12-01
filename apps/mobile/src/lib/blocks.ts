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
  await (blocked ? api.block(organizerId) : api.unblock(organizerId));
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
