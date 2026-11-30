import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { createClient } from '@starticks/client';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'https://starticks.com/api';
const TOKEN_KEY = 'starticks.mobile';
/** The organizer account a team member acts for (same key the client uses for localStorage on web). */
const ORG_KEY = `${TOKEN_KEY}.org`;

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

// The client persists the org choice to localStorage, which React Native doesn't have: mirror it to SecureStore.
const orgStorage = {
  get: async () => (Platform.OS === 'web' ? globalThis.localStorage?.getItem(ORG_KEY) ?? null : SecureStore.getItemAsync(ORG_KEY)),
  set: async (id: string | null) => {
    if (Platform.OS === 'web') return; // api.setOrg already wrote localStorage
    if (id) await SecureStore.setItemAsync(ORG_KEY, id);
    else await SecureStore.deleteItemAsync(ORG_KEY);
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

/** Sets the organizer account organizer calls act for (x-org-id) and remembers it on this device. null clears it. */
export async function saveOrg(id: string | null) {
  api.setOrg(id);
  await orgStorage.set(id).catch(() => {});
}

/** Restores a saved session (and the organizer account chosen last time) at startup, before the first authenticated request. */
export async function restoreToken() {
  try {
    const t = await storage.get();
    if (t && !api.token) api.setToken(t);
  } catch {
    /* no saved session */
  }
  try {
    const org = await orgStorage.get();
    if (org && api.token) api.setOrg(org);
  } catch {
    /* no saved organization */
  }
}
