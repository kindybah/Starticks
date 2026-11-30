import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { EmptyState, Logo, PageSpinner, buttonClass, useAsync, useT } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { AuthForm } from '../components/AuthForm';
import { EventGrid } from '../components/EventCard';
import { safeNext } from '../lib';


export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const t = useT();
  const next = safeNext(params.get('next'));
  // While a new account is confirming its email, stay on this page instead of redirecting.
  const [verifying, setVerifying] = useState(false);
  useEffect(() => {
    document.title = `${mode === 'login' ? t('nav.login') : t('nav.signup')} · Starticks`;
  }, [mode, t]);
  if (user && !verifying) return <Navigate to={next} replace />;
  return (
    <div className="auth-page">
      <div className="auth-card card card--raised">
        <div style={{ marginBottom: 24 }}>
          <Logo size={32} />
        </div>
        {!verifying && (
          <>
            <h1 className="auth-card__title">{mode === 'login' ? t('authPage.welcome') : t('authPage.create')}</h1>
            <p className="text-sm muted" style={{ marginBottom: 24 }}>
              {mode === 'login' ? t('authPage.loginBody') : t('authPage.signupBody')}
            </p>
          </>
        )}
        <AuthForm key={mode} initialMode={mode} next={next} onSignedUp={() => setVerifying(true)} onDone={() => navigate(next, { replace: true })} />
      </div>
    </div>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <PageSpinner />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

export function Likes() {
  const { likes } = useAuth();
  const t = useT();
  useEffect(() => {
    document.title = `${t('nav.likes')} · Starticks`;
  }, [t]);
  const res = useAsync(() => api.likes(), []);
  // Hide events un-liked on this page without a refetch.
  const events = res.data?.events.filter((e) => likes.has(e.id));
  return (
    <div className="container page">
      <h1 className="page__title">{t('nav.likes')}</h1>
      <p className="muted" style={{ marginBottom: 24 }}>{t('likes.body')}</p>
      {events && events.length === 0 ? (
        <EmptyState
          icon="heart"
          title={t('likes.emptyTitle')}
          body={t('likes.emptyBody')}
          action={
            <Link to="/search" className={buttonClass('primary')}>
              {t('likes.explore')}
            </Link>
          }
        />
      ) : (
        <EventGrid events={events} loading={res.loading} count={4} />
      )}
    </div>
  );
}

export function NotFound() {
  const t = useT();
  useEffect(() => {
    document.title = `${t('notFound.docTitle')} · Starticks`;
  }, [t]);
  return (
    <div className="container page">
      <EmptyState
        icon="search"
        title={t('notFound.title')}
        body={t('notFound.body')}
        action={
          <Link to="/" className={buttonClass('primary')}>
            {t('notFound.home')}
          </Link>
        }
      />
    </div>
  );
}
