import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { NotificationBell, useNotifications, type NotificationItem } from '@starticks/ui/notifications';
import { api, CUSTOMER_URL } from '../api';
import { useAuth } from '../auth';
import { useLive } from '../live';

const ORGANIZER_URL = (import.meta.env.VITE_ORGANIZER_URL ?? 'http://localhost:5174').replace(/\/$/, '');
const APP_URL: Record<string, string> = { web: CUSTOMER_URL, organizer: ORGANIZER_URL };
const ADMIN_ORIGIN = /^https:\/\/admin\.starticks\.com/;

/** The signed-in admin's own notifications (e.g. admin access granted, plus anything from their other roles). */
export function AdminBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const n = useNotifications({
    enabled: !!user,
    load: (limit) => api.notifications(limit),
    markRead: (ids) => api.markNotificationsRead(ids),
  });
  // Realtime: a pushed `notification` means the list changed; refresh the bell right away.
  const { subscribe } = useLive();
  const refresh = n.refresh;
  useEffect(() => subscribe((e) => e.type === 'notification' && void refresh()), [subscribe, refresh]);
  const open = (item: NotificationItem) => {
    if (!item.readAt) void n.markOne(item.id);
    const link = item.link;
    if (!link) return;
    if (ADMIN_ORIGIN.test(link)) navigate(link.replace(ADMIN_ORIGIN, '') || '/');
    else if (/^https?:\/\//.test(link)) window.location.href = link;
    else if (item.app && item.app !== 'admin') window.open(`${APP_URL[item.app] ?? ''}${link}`, '_blank', 'noopener');
    else navigate(link);
  };
  return (
    <NotificationBell
      items={n.items}
      unread={n.unread}
      loading={n.loading && !n.loaded}
      onOpen={() => void n.refresh()}
      onMarkAll={() => void n.markAll()}
      onItem={open}
    />
  );
}
