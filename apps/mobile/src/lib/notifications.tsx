import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { api } from './api';
import { useAuth } from './auth';

interface NotificationsState {
  unread: number;
  /** Re-fetches the unread count (cheap: 1 item). */
  refreshCount: () => Promise<void>;
  setUnread: (n: number) => void;
}

const Ctx = createContext<NotificationsState>({ unread: 0, refreshCount: async () => {}, setUnread: () => {} });

/** Keeps the unread badge fresh: on sign-in, when the app returns to the foreground, and every 60 s while open. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [unread, setUnread] = useState(0);

  const refreshCount = useCallback(async () => {
    if (!api.token) return setUnread(0);
    try {
      setUnread((await api.notifications(1)).unread);
    } catch {
      /* offline: keep the last value */
    }
  }, []);

  useEffect(() => {
    if (!user) {
      setUnread(0);
      return;
    }
    void refreshCount();
    let timer: ReturnType<typeof setInterval> | undefined = setInterval(refreshCount, 60_000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        void refreshCount();
        timer ??= setInterval(refreshCount, 60_000);
      } else if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    });
    return () => {
      sub.remove();
      if (timer) clearInterval(timer);
    };
  }, [user?.id, refreshCount]);

  const value = useMemo(() => ({ unread, refreshCount, setUnread }), [unread, refreshCount]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useNotifications = () => useContext(Ctx);
