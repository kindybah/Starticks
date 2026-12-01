import { useEffect, useSyncExternalStore } from 'react';
import { ApiError } from '@starticks/client';
import { DEFAULT_FEATURES, type FeatureFlags } from '@starticks/shared';
import { Icon } from '@starticks/ui';
import { api } from './api';
import { currentLanguage, t } from './i18n';

/**
 * Feature switches set by admins (admin → Settings → Features).
 *
 * Fetched once at startup, cached in memory and localStorage, and refreshed when the tab regains focus or
 * becomes visible (at most once a minute). While loading or offline it fails open: every feature on, except
 * maintenance which stays off. The API enforces the same switches; this only keeps people away from errors.
 */
const KEY = 'starticks.organizer.features';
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

let flags: FeatureFlags = readCache() ?? FALLBACK;
let lastFetch = 0;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: FeatureFlags) {
  if (!(Object.keys(next) as (keyof FeatureFlags)[]).some((k) => next[k] !== flags[k])) return;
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
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) set(readCache() ?? FALLBACK);
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const snapshot = () => flags;

/** The current feature switches (re-renders when they change). */
export function useFeatures(): FeatureFlags {
  useEffect(start, []);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** 'off' when the API refused because a feature is switched off (403), 'maintenance' for maintenance mode (503). */
export function featureBlock(err: unknown): 'off' | 'maintenance' | null {
  if (!(err instanceof ApiError)) return null;
  if (err.status === 503 && err.issues?.feature === 'maintenance') return 'maintenance';
  if (err.status === 403 && err.issues?.feature === 'off') return 'off';
  return null;
}

/**
 * A friendly message for a feature-switch refusal, or null for any other error. Also refreshes the switches so the
 * page catches up. English shows the server's specific message; other languages a translated one.
 */
export function featureMessage(err: unknown): string | null {
  const kind = featureBlock(err);
  if (!kind) return null;
  void refreshFeatures(true);
  if (kind === 'maintenance') return t('maint.action');
  return currentLanguage() === 'en' && err instanceof ApiError && err.message ? err.message : t('feature.paused');
}

/** `featureMessage`, else the API's message, else `fallback`: for catch blocks. */
export function errorText(err: unknown, fallback: string): string {
  return featureMessage(err) ?? (err instanceof ApiError ? err.message : fallback);
}

/** Notice shown while maintenance mode is on. `scanner` adds that check-in keeps working. */
export function MaintenanceBanner({ scanner }: { scanner?: boolean }) {
  const { maintenance } = useFeatures();
  if (!maintenance) return null;
  return (
    <div className="maint-banner" role="status">
      <Icon name="clock" size={16} />
      <span>{scanner ? t('maint.scanner') : t('maint.banner')}</span>
    </div>
  );
}
