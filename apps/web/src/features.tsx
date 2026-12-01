import { useEffect, useSyncExternalStore } from 'react';
import { ApiError } from '@starticks/client';
import { DEFAULT_FEATURES, type FeatureFlags, type TFunction } from '@starticks/shared';
import { Icon, useT } from '@starticks/ui';
import { api } from './api';

/**
 * Feature switches set by admins (admin → Settings → Features).
 *
 * Fetched once at startup, cached in memory and localStorage, and refreshed when the tab regains focus or
 * becomes visible (at most once a minute). While loading or offline it fails open: every feature on, except
 * maintenance which stays off. The API enforces the same switches, so this only keeps people away from errors.
 */
const KEY = 'starticks.features';
const MIN_INTERVAL = 60_000;

/** Fail-open defaults: everything on, maintenance off. */
const FALLBACK: FeatureFlags = { ...DEFAULT_FEATURES, maintenance: false };

function readCache(): FeatureFlags | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...FALLBACK, ...(JSON.parse(raw) as Partial<FeatureFlags>) };
  } catch {
    /* private mode or bad JSON */
  }
  return null;
}

const cached = readCache();
let flags: FeatureFlags = cached ?? FALLBACK;
/** True once there is something better than the defaults: a cached copy, or the first fetch has finished. */
let settled = cached !== null;
let lastFetch = 0;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: FeatureFlags) {
  const changed = (Object.keys(next) as (keyof FeatureFlags)[]).some((k) => next[k] !== flags[k]);
  if (!changed) return;
  flags = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
}

/** Fetches the switches unless they were fetched in the last minute (`force` skips that check). */
export function refreshFeatures(force = false): Promise<void> {
  if (inflight) return inflight;
  if (!force && Date.now() - lastFetch < MIN_INTERVAL) return Promise.resolve();
  lastFetch = Date.now();
  inflight = api
    .features()
    .then((f) => set({ ...FALLBACK, ...f }))
    .catch(() => {
      /* offline: keep the cached/default switches */
    })
    .finally(() => {
      inflight = null;
      if (!settled) {
        settled = true;
        listeners.forEach((l) => l());
      }
    });
  return inflight;
}

let started = false;
function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  void refreshFeatures(true);
  const onWake = () => {
    if (document.visibilityState === 'visible') void refreshFeatures();
  };
  window.addEventListener('focus', onWake);
  document.addEventListener('visibilitychange', onWake);
  // Another tab fetched newer switches.
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) set(readCache() ?? FALLBACK);
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => flags;

/** The current feature switches (re-renders when they change). */
export function useFeatures(): FeatureFlags {
  useEffect(start, []);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * True once the switches are known (cached from an earlier visit, or fetched/failed this visit). Lets first-visit UI
 * such as the welcome overlay wait a moment instead of flashing up and disappearing.
 */
export function useFeaturesSettled(): boolean {
  useEffect(start, []);
  return useSyncExternalStore(subscribe, () => settled, () => settled);
}

/** True when the API refused because a feature is switched off (403) or maintenance mode is on (503). */
export function featureBlock(err: unknown): 'off' | 'maintenance' | null {
  if (!(err instanceof ApiError)) return null;
  if (err.status === 503 && err.issues?.feature === 'maintenance') return 'maintenance';
  if (err.status === 403 && err.issues?.feature === 'off') return 'off';
  return null;
}

/**
 * A friendly message for a feature-switch refusal, or null for any other error. Also refreshes the switches so
 * the page catches up (hides the button that just failed). English shows the server's specific message.
 */
export function featureMessage(err: unknown, t: TFunction, lang: string): string | null {
  const kind = featureBlock(err);
  if (!kind) return null;
  void refreshFeatures(true);
  if (kind === 'maintenance') return t('maint.action');
  return lang === 'en' && err instanceof ApiError && err.message ? err.message : t('feature.paused');
}

/** Sticky site-wide notice while maintenance mode is on. */
export function MaintenanceBanner() {
  const t = useT();
  const { maintenance } = useFeatures();
  if (!maintenance) return null;
  return (
    <div className="maint-banner" role="status">
      <div className="container maint-banner__inner">
        <Icon name="clock" size={16} />
        <span>{t('maint.banner')}</span>
      </div>
    </div>
  );
}
