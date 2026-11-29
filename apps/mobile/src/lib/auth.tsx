import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { User } from '@starticks/shared';
import { api, restoreToken, setUnauthorizedHandler } from './api';

interface AuthState {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (input: { name: string; email: string; password: string }) => Promise<void>;
  logout: () => void;
  refresh: () => Promise<void>;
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
    setUnauthorizedHandler(() => setUser(null));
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
      },
      logout: () => {
        api.setToken(null);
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
