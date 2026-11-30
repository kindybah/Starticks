import { Link } from 'react-router-dom';
import { EmptyState, buttonClass } from '@starticks/ui';
import { t } from '../i18n';

export function NotFound() {
  return (
    <div className="card">
      <EmptyState icon="search" title={t('notFound.pageNotFound')} body={t('notFound.adminPageDoesntExist')} action={<Link className={buttonClass()} to="/">{t('notFound.backOverview')}</Link>} />
    </div>
  );
}
