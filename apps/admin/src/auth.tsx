import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User } from '@starticks/shared';
import { applyLanguage, applyTheme, hasChosenLanguage, useLanguage } from '@starticks/ui';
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

  // The account's language follows the admin too; a choice made only on this device is saved to the account.
  const savedLanguage = user?.language;
  useEffect(() => {
    if (savedLanguage) applyLanguage(savedLanguage);
  }, [savedLanguage]);
  const lang = useLanguage();
  const userId = user?.id;
  useEffect(() => {
    if (userId && !savedLanguage && hasChosenLanguage()) api.setPreferences({ language: lang }).catch(() => undefined);
  }, [userId, savedLanguage, lang]);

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
