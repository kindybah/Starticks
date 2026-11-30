import { Link } from 'react-router-dom';
import { EmptyState, buttonClass } from '@starticks/ui';
import { usePageHeader } from '../components/Shell';
import { t } from '../i18n';

export function NotFound() {
  usePageHeader({ title: t('notFound.pageNotFound') });
  return (
    <div className="card">
      <EmptyState
        icon="search"
        title={t('notFound.couldntFindPage')}
        body={t('notFound.linkMayBrokenPage')}
        action={<Link to="/" className={buttonClass('primary')}>{t('notFound.backDashboard')}</Link>}
      />
    </div>
  );
}
