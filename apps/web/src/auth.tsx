import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { User } from '@starticks/shared';
import { Modal, applyLanguage, applyTheme, hasChosenLanguage, useI18n } from '@starticks/ui';
import { VerifyEmailCard } from '@starticks/ui/notifications';
import { api } from './api';
import { resendCooldown } from './lib';
import { AuthForm } from './components/AuthForm';

interface AuthState {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<User>;
  signup: (name: string, email: string, password: string) => Promise<User>;
  logout: () => void;
  refresh: () => Promise<void>;
  /** Opens the login/signup modal; resolves after a successful auth (or never, if dismissed). */
  requireAuth: (reason?: string) => Promise<User>;
  likes: Set<string>;
  toggleLike: (eventId: string) => Promise<void>;
  /** Confirms the emailed 6-digit code and updates the user. Throws ApiError on a wrong/expired code. */
  verifyEmail: (code: string) => Promise<User>;
  resendCode: () => Promise<void>;
  /** Resolves with a verified user, opening the verify-email dialog first if needed (never resolves if dismissed). */
  requireVerified: (reason?: string) => Promise<User>;
}

const Ctx = createContext<AuthState | null>(null);

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { t, lang } = useI18n();
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!api.token);
  const [likes, setLikes] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<{ reason?: string; resolve: (u: User) => void } | null>(null);
  const [verify, setVerify] = useState<{ reason?: string; resolve: (u: User) => void } | null>(null);

  const refresh = useCallback(async () => {
    if (!api.token) {
      setUser(null);
      setReady(true);
      return;
    }
    try {
      setUser(await api.me());
    } catch {
      setUser(null);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The account's saved theme follows the user across devices.
  const savedTheme = user?.theme;
  useEffect(() => {
    if (savedTheme) applyTheme(savedTheme);
  }, [savedTheme]);

  // Same for the interface language. An account without one adopts the language picked on this device.
  const savedLanguage = user?.language;
  const signedIn = !!user;
  useEffect(() => {
    if (savedLanguage) applyLanguage(savedLanguage);
    else if (signedIn && hasChosenLanguage()) api.setPreferences({ language: lang }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedLanguage, signedIn]);

  useEffect(() => {
    if (!user) {
      setLikes(new Set());
      return;
    }
    api.likes().then((r) => setLikes(new Set(r.ids)), () => {});
  }, [user]);

  const login = useCallback(async (email: string, password: string) => {
    const r = await api.login({ email, password });
    api.setToken(r.token);
    setUser(r.user);
    return r.user;
  }, []);

  const signup = useCallback(async (name: string, email: string, password: string) => {
    const r = await api.signup({ name, email, password });
    api.setToken(r.token);
    setUser(r.user);
    return r.user;
  }, []);

  const logout = useCallback(() => {
    api.setToken(null);
    setUser(null);
  }, []);

  const requireAuth = useCallback(
    (reason?: string) =>
      user ? Promise.resolve(user) : new Promise<User>((resolve) => setModal({ reason, resolve })),
    [user],
  );

  const verifyEmail = useCallback(async (code: string) => {
    const u = await api.verifyEmail(code);
    setUser(u);
    return u;
  }, []);

  const resendCode = useCallback(async () => {
    await api.resendCode();
  }, []);

  const requireVerified = useCallback(
    async (reason?: string) => {
      const u = await requireAuth(reason);
      if (u.emailVerified !== false) return u;
      return new Promise<User>((resolve) => setVerify({ reason, resolve }));
    },
    [requireAuth],
  );

  const toggleLike = useCallback(
    async (eventId: string) => {
      await requireAuth(t('auth.reasonLike'));
      const liked = likes.has(eventId);
      setLikes((s) => {
        const n = new Set(s);
        if (liked) n.delete(eventId);
        else n.add(eventId);
        return n;
      });
      try {
        if (liked) await api.unlike(eventId);
        else await api.like(eventId);
      } catch {
        setLikes((s) => {
          const n = new Set(s);
          if (liked) n.add(eventId);
          else n.delete(eventId);
          return n;
        });
      }
    },
    [likes, requireAuth, t],
  );

  const value = useMemo(
    () => ({ user, ready, login, signup, logout, refresh, requireAuth, likes, toggleLike, verifyEmail, resendCode, requireVerified }),
    [user, ready, login, signup, logout, refresh, requireAuth, likes, toggleLike, verifyEmail, resendCode, requireVerified],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <Modal open={!!modal} onClose={() => setModal(null)} title={t('auth.modalTitle')} width={440}>
        {modal && (
          <AuthForm
            reason={modal.reason}
            onLeave={() => setModal(null)}
            onDone={(u) => {
              modal.resolve(u);
              setModal(null);
            }}
          />
        )}
      </Modal>
      <Modal open={!!verify && !!user} onClose={() => setVerify(null)} title={t('auth.confirmTitle')} width={460}>
        {verify && user && (
          <VerifyEmailCard
            email={user.email}
            reason={verify.reason}
            title={t('verify.title')}
            changeLabel={t('verify.change')}
            laterLabel={t('verify.later')}
            initialCooldown={resendCooldown(user.createdAt)}
            onVerify={async (code) => {
              const u = await verifyEmail(code);
              // Let the success state show for a beat before closing.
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
