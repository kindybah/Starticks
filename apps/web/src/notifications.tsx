import { createContext, useCallback, useContext, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useNotifications, type NotificationItem } from '@starticks/ui/notifications';
import { api, ORGANIZER_URL } from './api';
import { useAuth } from './auth';

const ADMIN_URL = (import.meta.env.VITE_ADMIN_URL ?? 'http://localhost:5175').replace(/\/$/, '');
const APP_URL: Record<string, string> = { organizer: ORGANIZER_URL.replace(/\/$/, ''), admin: ADMIN_URL };

type Ctx = ReturnType<typeof useNotifications> & { open: (n: NotificationItem) => void };
const NotificationsCtx = createContext<Ctx | null>(null);

export function useNotificationCenter() {
  const v = useContext(NotificationsCtx);
  if (!v) throw new Error('useNotificationCenter outside NotificationsProvider');
  return v;
}

/** One poller per tab, shared by the header bell and the /notifications page. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const center = useNotifications({
    enabled: !!user,
    limit: 50,
    load: (limit) => api.notifications(limit),
    markRead: (ids) => api.markNotificationsRead(ids),
  });
  const { markOne } = center;

  /** Marks the notification read and follows its link: in this app, another Starticks app, or an absolute URL. */
  const open = useCallback(
    (n: NotificationItem) => {
      if (!n.readAt) void markOne(n.id);
      if (!n.link) return;
      if (/^https?:\/\//.test(n.link)) window.location.href = n.link;
      else if (n.app && n.app !== 'web') window.location.href = `${APP_URL[n.app] ?? ''}${n.link}`;
      else navigate(n.link);
    },
    [markOne, navigate],
  );

  return <NotificationsCtx.Provider value={{ ...center, open }}>{children}</NotificationsCtx.Provider>;
}
