import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User } from '@starticks/shared';
import { Modal, applyLanguage, applyTheme, hasChosenLanguage, useLanguage } from '@starticks/ui';
import { VerifyEmailCard } from '@starticks/ui/notifications';
import { api } from './api';
import { resendCooldown } from './lib';
import { t } from './i18n';

interface AuthState {
  user: User | null;
  loading: boolean;
  setSession: (token: string, user: User) => void;
  setUser: (u: User) => void;
  logout: () => void;
  verifyEmail: (code: string) => Promise<User>;
  resendCode: () => Promise<void>;
  /** Resolves once the email is confirmed, opening the verify dialog first if needed (never resolves if dismissed). */
  requireVerified: (reason?: string) => Promise<User>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthState>(null!);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(!!api.token);
  const [verify, setVerify] = useState<{ reason?: string; resolve: (u: User) => void } | null>(null);

  useEffect(() => {
    if (!api.token) return;
    api
      .me()
      .then(setUser)
      .catch(() => api.setToken(null))
      .finally(() => setLoading(false));
  }, []);

  // The account's saved theme follows the user across devices.
  const savedTheme = user?.theme;
  useEffect(() => {
    if (savedTheme) applyTheme(savedTheme);
  }, [savedTheme]);

  // So does the saved language (the first-sign-in welcome asks for it when the account has none).
  const savedLanguage = user?.language;
  useEffect(() => {
    if (savedLanguage) applyLanguage(savedLanguage);
  }, [savedLanguage]);
  // Chosen on this device (e.g. on the sign-in page) but not on the account yet: save it so it follows them.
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
    // Don't carry the organization choice over to whoever signs in next on this browser.
    api.setOrg(null);
    setUser(null);
  }, []);
  const refresh = useCallback(async () => {
    if (api.token) setUser(await api.me());
  }, []);
  const verifyEmail = useCallback(async (code: string) => {
    const u = await api.verifyEmail(code);
    setUser(u);
    return u;
  }, []);
  const resendCode = useCallback(async () => {
    await api.resendCode();
  }, []);
  const requireVerified = useCallback(
    (reason?: string) =>
      user && user.emailVerified !== false ? Promise.resolve(user) : new Promise<User>((resolve) => setVerify({ reason, resolve })),
    [user],
  );

  return (
    <Ctx.Provider value={{ user, loading, setSession, setUser, logout, verifyEmail, resendCode, requireVerified, refresh }}>
      {children}
      <Modal open={!!verify && !!user} onClose={() => setVerify(null)} title={t('srcAuthCtx.confirmEmail')} width={460}>
        {verify && user && (
          <VerifyEmailCard
            email={user.email}
            reason={verify.reason}
            initialCooldown={resendCooldown(user.createdAt)}
            onVerify={async (code) => {
              const u = await verifyEmail(code);
              setTimeout(() => {
                verify.resolve(u);
                setVerify(null);
              }, 900);
            }}
            onResend={resendCode}
          />
        )}
      </Modal>
    </Ctx.Provider>
  );
}
