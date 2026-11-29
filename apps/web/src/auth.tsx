import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { User } from '@starticks/shared';
import { Modal } from '@starticks/ui';
import { api } from './api';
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
}

const Ctx = createContext<AuthState | null>(null);

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!api.token);
  const [likes, setLikes] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<{ reason?: string; resolve: (u: User) => void } | null>(null);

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

  const toggleLike = useCallback(
    async (eventId: string) => {
      await requireAuth('Log in to save events you like.');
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
    [likes, requireAuth],
  );

  const value = useMemo(
    () => ({ user, ready, login, signup, logout, refresh, requireAuth, likes, toggleLike }),
    [user, ready, login, signup, logout, refresh, requireAuth, likes, toggleLike],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <Modal open={!!modal} onClose={() => setModal(null)} title="Welcome to Starticks" width={440}>
        {modal && (
          <AuthForm
            reason={modal.reason}
            onDone={(u) => {
              modal.resolve(u);
              setModal(null);
            }}
          />
        )}
      </Modal>
    </Ctx.Provider>
  );
}
