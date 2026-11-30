import { useNavigate } from 'react-router-dom';
import { Icon } from '@starticks/ui';
import { NotificationBell, useNotifications, type NotificationItem } from '@starticks/ui/notifications';
import { api, CUSTOMER_URL } from '../api';
import { useAuth } from '../auth';
import { useRealtimeEvent } from '../realtime';
import { t } from '../i18n';

const ADMIN_URL = (import.meta.env.VITE_ADMIN_URL ?? 'http://localhost:5175').replace(/\/$/, '');
const APP_URL: Record<string, string> = { web: CUSTOMER_URL, admin: ADMIN_URL };

/** Top-bar bell: sales, publish confirmations and account updates. */
export function OrgBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const n = useNotifications({
    enabled: !!user,
    load: (limit) => api.notifications(limit),
    markRead: (ids) => api.markNotificationsRead(ids),
  });
  // Live: a pushed notification refreshes the bell straight away (polling stays as the fallback).
  useRealtimeEvent((e) => {
    if (e.type === 'notification') void n.refresh();
  });
  const open = (item: NotificationItem) => {
    if (!item.readAt) void n.markOne(item.id);
    if (!item.link) return;
    if (/^https?:\/\//.test(item.link)) window.location.href = item.link;
    else if (item.app && item.app !== 'organizer') window.location.href = `${APP_URL[item.app] ?? ''}${item.link}`;
    else navigate(item.link);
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

const BANNER_KEY = 'starticks.organizer.verifyBanner';

/** Shown while the organizer's email is unconfirmed (after "Do this later"); dismissible per session. */
export function OrgVerifyBanner({ onDismiss }: { onDismiss: () => void }) {
  const { user, requireVerified } = useAuth();
  let dismissed = false;
  try {
    dismissed = !!user && sessionStorage.getItem(BANNER_KEY) === user.id;
  } catch {
    /* show it */
  }
  if (!user || user.emailVerified !== false || dismissed) return null;
  return (
    <div className="verify-banner" role="region" aria-label={t('orgNotifications.confirmEmail')}>
      <span className="verify-banner__icon" aria-hidden="true">
        <Icon name="shield" size={16} />
      </span>
      <span className="verify-banner__text">
        <strong>{t('common.confirmEmailPublishEvents')}</strong> {t('orgNotifications.sent6DigitCode', { email: user.email })}
      </span>
      <button className="verify-banner__cta" onClick={() => void requireVerified(t('common.confirmEmailPublishEvents'))}>
        {t('orgNotifications.enterCode')}
      </button>
      <button
        className="verify-banner__close"
        aria-label={t('orgNotifications.dismissNow')}
        onClick={() => {
          try {
            sessionStorage.setItem(BANNER_KEY, user.id);
          } catch {
            /* ignore */
          }
          onDismiss();
        }}
      >
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}
