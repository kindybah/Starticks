import { Button } from '@starticks/ui';
import { NotificationList } from '@starticks/ui/notifications';
import { useNotificationCenter } from '../notifications';

export function NotificationsPage() {
  const n = useNotificationCenter();
  return (
    <div className="container notif-page">
      <div className="notif-page__head">
        <div>
          <h1>Notifications</h1>
          <p className="muted text-sm">{n.unread ? `${n.unread} unread` : 'You’re all caught up'}</p>
        </div>
        <Button variant="secondary" size="sm" icon="check" onClick={() => void n.markAll()} disabled={!n.unread}>
          Mark all as read
        </Button>
      </div>
      <div className="card notif-page__list">
        <NotificationList items={n.items} loading={n.loading && !n.loaded} onItem={n.open} />
      </div>
    </div>
  );
}
