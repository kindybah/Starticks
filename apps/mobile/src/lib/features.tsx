import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '@starticks/client';
import { DEFAULT_FEATURES, type FeatureFlags } from '@starticks/shared';
import { api } from './api';
import { currentLanguage, tr, useT } from './i18n';
import { kv } from './storage';
import { colors, fonts } from './theme';

/*
 * Feature switches set by admins (admin → Settings → Features).
 *
 * Fetched once at startup, cached in memory and in the app's kv store, and refreshed when the app comes back to the
 * foreground (at most once a minute). While loading or offline it fails open: every feature on, except maintenance,
 * which stays off. The API enforces the same switches; this only keeps people away from errors.
 */

const KEY = 'starticks.features';
const MIN_INTERVAL = 60_000;
/** How long the first launch waits for the switches before deciding about onboarding. */
const FIRST_FETCH_WAIT = 1500;

/** Fail-open defaults: everything on, maintenance off. */
const FALLBACK: FeatureFlags = { ...DEFAULT_FEATURES, maintenance: false };

type State = { flags: FeatureFlags; ready: boolean };
let state: State = { flags: FALLBACK, ready: false };
let lastFetch = 0;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function setFlags(next: FeatureFlags, persist: boolean) {
  const changed = (Object.keys(next) as (keyof FeatureFlags)[]).some((k) => next[k] !== state.flags[k]);
  if (changed) emit({ flags: next });
  if (persist) void kv.set(KEY, JSON.stringify(next));
}

/** Fetches the switches unless they were fetched in the last minute (`force` skips that check). */
export function refreshFeatures(force = false): Promise<void> {
  if (inflight) return inflight;
  if (!force && Date.now() - lastFetch < MIN_INTERVAL) return Promise.resolve();
  lastFetch = Date.now();
  inflight = api
    .features()
    .then((f) => setFlags({ ...FALLBACK, ...f }, true))
    .catch(() => {
      /* offline: keep the cached/default switches */
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

let started = false;
/**
 * Loads the cached switches, then fetches fresh ones. Resolves when the app can rely on them: at once when a cached
 * copy exists, otherwise after the first fetch (or FIRST_FETCH_WAIT, whichever comes first).
 */
export function startFeatures(): Promise<void> {
  if (started) return Promise.resolve();
  started = true;
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void refreshFeatures();
  });
  return kv.get(KEY).then(async (raw) => {
    let cached = false;
    if (raw) {
      try {
        setFlags({ ...FALLBACK, ...(JSON.parse(raw) as Partial<FeatureFlags>) }, false);
        cached = true;
      } catch {
        /* bad cache: ignore */
      }
    }
    const fetching = refreshFeatures(true);
    if (!cached) await Promise.race([fetching, new Promise<void>((r) => setTimeout(r, FIRST_FETCH_WAIT))]);
    emit({ ready: true });
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const snapshot = () => state;

/** The current feature switches (re-renders when they change). */
export function useFeatures(): FeatureFlags {
  return useSyncExternalStore(subscribe, snapshot, snapshot).flags;
}

/** True once the switches are known (cached, fetched, or the first-launch wait ran out). */
export function useFeaturesReady(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot).ready;
}

/** 'off' when the API refused because a feature is switched off (403), 'maintenance' in maintenance mode (503). */
export function featureBlock(err: unknown): 'off' | 'maintenance' | null {
  if (!(err instanceof ApiError)) return null;
  if (err.status === 503 && err.issues?.feature === 'maintenance') return 'maintenance';
  if (err.status === 403 && err.issues?.feature === 'off') return 'off';
  return null;
}

/**
 * A friendly message for a feature-switch refusal, or null for any other error. Also refreshes the switches so the
 * screen catches up. English shows the server's specific message; French a translated one.
 */
export function featureMessage(err: unknown): string | null {
  const kind = featureBlock(err);
  if (!kind) return null;
  void refreshFeatures(true);
  if (kind === 'maintenance') return tr('maint.action');
  return currentLanguage() === 'en' && err instanceof ApiError && err.message ? err.message : tr('feature.paused');
}

/**
 * Wraps the app: while maintenance mode is on, a notice sits above every screen. It takes the top safe-area inset
 * itself and hands the screens below a zero top inset, so their headers don't pad twice.
 */
export function MaintenanceFrame({ children }: { children: ReactNode }) {
  const { maintenance } = useFeatures();
  const insets = useSafeAreaInsets();
  const t = useT();
  if (!maintenance) return <>{children}</>;
  return (
    <View style={s.frame}>
      <View style={[s.banner, { paddingTop: insets.top + 8 }]} accessibilityRole="alert">
        <Text style={s.text}>{t('maint.banner')}</Text>
      </View>
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
        <View style={s.frame}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

const s = StyleSheet.create({
  frame: { flex: 1 },
  banner: { backgroundColor: colors.yellow, paddingHorizontal: 16, paddingBottom: 8 },
  text: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color: colors.black, textAlign: 'center' },
});
