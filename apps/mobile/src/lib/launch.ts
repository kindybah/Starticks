import { useSyncExternalStore } from 'react';
import { kv, today } from './storage';

/*
 * App launch state shared by the root layout, onboarding and Home: whether first-run onboarding is done (persisted in
 * SecureStore like the session), whether the animated splash is still covering the screen, and the once-a-day
 * "Selling fast" popup.
 */

const ONBOARDED_KEY = 'starticks.onboarded';
const INTENT_KEY = 'starticks.intent';
const SELLING_FAST_KEY = 'starticks.sellingFast';

export type Intent = 'attendee' | 'organizer';

type State = { splashDone: boolean; onboarding: boolean };
let state: State = { splashDone: false, onboarding: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useLaunchState = () => useSyncExternalStore(subscribe, () => state, () => state);
export const launchState = () => state;
export const setSplashDone = () => set({ splashDone: true });
export const setOnboardingVisible = (onboarding: boolean) => set({ onboarding });

/** True once onboarding was finished or skipped on this device. */
export async function isOnboarded() {
  return (await kv.get(ONBOARDED_KEY)) === '1';
}

export async function completeOnboarding(intent?: Intent) {
  await kv.set(ONBOARDED_KEY, '1');
  if (intent) await kv.set(INTENT_KEY, intent);
}

/* ------------------------------------------------------------------ Selling fast popup */

/** One check per app session; the popup itself shows at most once per calendar day. */
let checkedThisSession = false;
export const sellingFastCheckedThisSession = () => checkedThisSession;

export async function shouldShowSellingFast() {
  if (checkedThisSession) return false;
  return (await kv.get(SELLING_FAST_KEY)) !== today();
}

export async function markSellingFastShown() {
  checkedThisSession = true;
  await kv.set(SELLING_FAST_KEY, today());
}
