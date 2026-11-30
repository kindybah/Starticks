import { useEffect } from 'react';
import { Button, useT } from '@starticks/ui';
import { NotificationList } from '@starticks/ui/notifications';
import { useNotificationCenter } from '../notifications';

export function NotificationsPage() {
  const n = useNotificationCenter();
  const t = useT();
  useEffect(() => {
    document.title = `${t('notif.title')} · Starticks`;
  }, [t]);
  return (
    <div className="container notif-page">
      <div className="notif-page__head">
        <div>
          <h1>{t('notif.title')}</h1>
          <p className="muted text-sm">{n.unread ? t('notif.unread', { n: n.unread }) : t('notif.caughtUp')}</p>
        </div>
        <Button variant="secondary" size="sm" icon="check" onClick={() => void n.markAll()} disabled={!n.unread}>
          {t('notif.markAll')}
        </Button>
      </div>
      <div className="card notif-page__list">
        <NotificationList items={n.items} loading={n.loading && !n.loaded} onItem={n.open} />
      </div>
    </div>
  );
}
