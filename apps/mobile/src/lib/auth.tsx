import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { User } from '@starticks/shared';
import { api, restoreToken, saveOrg, setUnauthorizedHandler } from './api';

interface AuthState {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  /** Resolves with the new user (emailVerified is false until the emailed code is entered). */
  signup: (input: { name: string; email: string; password: string }) => Promise<User>;
  logout: () => void;
  refresh: () => Promise<void>;
  /** Replaces the cached user, e.g. after verifying the email. */
  updateUser: (u: User) => void;
  /** Sets a new password with the emailed code and signs in on this device (token persisted securely). */
  resetPassword: (input: { email: string; code: string; password: string }) => Promise<User>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    if (!api.token) return setUser(null);
    try {
      setUser(await api.me());
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void saveOrg(null);
      setUser(null);
    });
    (async () => {
      await restoreToken();
      await refresh();
      setReady(true);
    })();
  }, [refresh]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      ready,
      refresh,
      login: async (email, password) => {
        const r = await api.login({ email, password });
        api.setToken(r.token);
        setUser(r.user);
      },
      signup: async (input) => {
        const r = await api.signup(input);
        api.setToken(r.token);
        setUser(r.user);
        return r.user;
      },
      updateUser: (u) => setUser(u),
      resetPassword: async (input) => {
        const r = await api.resetPassword(input); // the client stores the new token (→ SecureStore via onTokenChange)
        setUser(r.user);
        return r.user;
      },
      logout: () => {
        api.setToken(null);
        // The next person to sign in on this device must not act for this user's organizer account.
        void saveOrg(null);
        setUser(null);
      },
    }),
    [user, ready, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
