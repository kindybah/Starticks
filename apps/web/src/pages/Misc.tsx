import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { EmptyState, Logo, PageSpinner, buttonClass, useAsync } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { AuthForm } from '../components/AuthForm';
import { EventGrid } from '../components/EventCard';

/** Only allow same-site relative redirects after login. */
function safeNext(n: string | null) {
  return n && n.startsWith('/') && !n.startsWith('//') ? n : '/';
}

export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const next = safeNext(params.get('next'));
  // While a new account is confirming its email, stay on this page instead of redirecting.
  const [verifying, setVerifying] = useState(false);
  if (user && !verifying) return <Navigate to={next} replace />;
  return (
    <div className="auth-page">
      <div className="auth-card card card--raised">
        <div style={{ marginBottom: 24 }}>
          <Logo size={32} />
        </div>
        {!verifying && (
          <>
            <h1 className="auth-card__title">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
            <p className="text-sm muted" style={{ marginBottom: 24 }}>
              {mode === 'login' ? 'Log in to see your tickets and liked events.' : 'Get tickets, save events and never miss a night out.'}
            </p>
          </>
        )}
        <AuthForm key={mode} initialMode={mode} onSignedUp={() => setVerifying(true)} onDone={() => navigate(next, { replace: true })} />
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
  const res = useAsync(() => api.likes(), []);
  // Hide events un-liked on this page without a refetch.
  const events = res.data?.events.filter((e) => likes.has(e.id));
  return (
    <div className="container page">
      <h1 className="page__title">Likes</h1>
      <p className="muted" style={{ marginBottom: 24 }}>Events you’ve saved for later.</p>
      {events && events.length === 0 ? (
        <EmptyState
          icon="heart"
          title="No liked events yet"
          body="Tap the heart on any event to save it here."
          action={
            <Link to="/search" className={buttonClass('primary')}>
              Explore events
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
  useEffect(() => {
    document.title = 'Page not found · Starticks';
  }, []);
  return (
    <div className="container page">
      <EmptyState
        icon="search"
        title="This page wandered off"
        body="The page you’re looking for doesn’t exist or has moved."
        action={
          <Link to="/" className={buttonClass('primary')}>
            Back to home
          </Link>
        }
      />
    </div>
  );
}
