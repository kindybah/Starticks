import { Link } from 'react-router-dom';
import { NotificationBell } from '@starticks/ui/notifications';
import { useNotificationCenter } from '../notifications';

export function HeaderBell() {
  const n = useNotificationCenter();
  return (
    <NotificationBell
      items={n.items.slice(0, 20)}
      unread={n.unread}
      loading={n.loading && !n.loaded}
      onOpen={() => void n.refresh()}
      onMarkAll={() => void n.markAll()}
      onItem={n.open}
      footer={<Link to="/notifications">View all notifications</Link>}
    />
  );
}
