import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { createClient } from '@starticks/client';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'https://starticks.com/api';
const TOKEN_KEY = 'starticks.mobile';

// SecureStore is native-only; the web build (used for previews) keeps the token in localStorage.
const storage = {
  get: async () => (Platform.OS === 'web' ? globalThis.localStorage?.getItem(TOKEN_KEY) ?? null : SecureStore.getItemAsync(TOKEN_KEY)),
  set: async (t: string | null) => {
    if (Platform.OS === 'web') {
      if (t) globalThis.localStorage?.setItem(TOKEN_KEY, t);
      else globalThis.localStorage?.removeItem(TOKEN_KEY);
      return;
    }
    if (t) await SecureStore.setItemAsync(TOKEN_KEY, t);
    else await SecureStore.deleteItemAsync(TOKEN_KEY);
  },
};

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

export const api = createClient({
  tokenKey: TOKEN_KEY,
  base: API_URL,
  onUnauthorized: () => onUnauthorized(),
  onTokenChange: (t) => {
    storage.set(t).catch(() => {});
  },
});

/** Restores a saved session at startup (before the first authenticated request). */
export async function restoreToken() {
  try {
    const t = await storage.get();
    if (t && !api.token) api.setToken(t);
  } catch {
    /* no saved session */
  }
}
