import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Small key/value store for app preferences (language, onboarding, popup dates). SecureStore on iOS/Android (the store
 * the app already uses for its session and Starticks Ads ids), localStorage on the web preview. Never throws.
 * Keys may only contain [A-Za-z0-9._-].
 */
export const kv = {
  async get(k: string): Promise<string | null> {
    try {
      return Platform.OS === 'web' ? (globalThis.localStorage?.getItem(k) ?? null) : await SecureStore.getItemAsync(k);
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

/** Local calendar day, e.g. "2026-11-30" (used for once-a-day prompts). */
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
