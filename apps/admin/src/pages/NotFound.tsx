import { Link } from 'react-router-dom';
import { EmptyState, buttonClass } from '@starticks/ui';

export function NotFound() {
  return (
    <div className="card">
      <EmptyState icon="search" title="Page not found" body="That admin page doesn’t exist." action={<Link className={buttonClass()} to="/">Back to overview</Link>} />
    </div>
  );
}
