import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User } from '@starticks/shared';
import { applyTheme } from '@starticks/ui';
import { api } from './api';

interface AuthState {
  user: User | null;
  loading: boolean;
  setSession: (token: string, user: User) => void;
  logout: () => void;
}

const Ctx = createContext<AuthState>(null!);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(!!api.token);

  useEffect(() => {
    if (!api.token) return;
    api
      .me()
      .then(setUser)
      .catch(() => api.setToken(null))
      .finally(() => setLoading(false));
  }, []);

  const savedTheme = user?.theme;
  useEffect(() => {
    if (savedTheme) applyTheme(savedTheme);
  }, [savedTheme]);

  const setSession = useCallback((token: string, u: User) => {
    api.setToken(token);
    setUser(u);
  }, []);
  const logout = useCallback(() => {
    api.setToken(null);
    setUser(null);
  }, []);

  return <Ctx.Provider value={{ user, loading, setSession, logout }}>{children}</Ctx.Provider>;
}
