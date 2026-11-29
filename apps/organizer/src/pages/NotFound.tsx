import { Link } from 'react-router-dom';
import { EmptyState, buttonClass } from '@starticks/ui';
import { usePageHeader } from '../components/Shell';

export function NotFound() {
  usePageHeader({ title: 'Page not found' });
  return (
    <div className="card">
      <EmptyState
        icon="search"
        title="We couldn’t find that page"
        body="The link may be broken, or the page may have moved."
        action={<Link to="/" className={buttonClass('primary')}>Back to dashboard</Link>}
      />
    </div>
  );
}
