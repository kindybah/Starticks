import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import type { User } from '@starticks/shared';
import { Alert, Button, Field, Input, useI18n } from '@starticks/ui';
import { VerifyEmailCard } from '@starticks/ui/notifications';
import { useAuth } from '../auth';
import { featureMessage, useFeatures } from '../features';

/** Shared login/signup form used by the auth pages, the auth modal and checkout. */
export function AuthForm({
  initialMode = 'login',
  reason,
  onDone,
  onSignedUp,
  next,
  onLeave,
}: {
  initialMode?: 'login' | 'signup';
  reason?: string;
  /** Called once auth is complete: after login, or after sign-up + email verification (or "do this later"). */
  onDone: (u: User) => void;
  /** Called as soon as the account exists, before verification (lets pages hold off redirecting). */
  onSignedUp?: () => void;
  /** Where to land after a password reset (defaults to the current page). */
  next?: string;
  /** Called when the form links away (e.g. to reset a password), so a modal host can close. */
  onLeave?: () => void;
}) {
  const loc = useLocation();
  const { t, lang } = useI18n();
  const { signups } = useFeatures();
  const { login, signup, logout, verifyEmail, resendCode } = useAuth();
  const [pending, setPending] = useState<User | null>(null);
  const [mode, setMode] = useState(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [issues, setIssues] = useState<Record<string, string>>({});

  // Sign-ups switched off by an admin: the sign-up tab only shows a notice (logging in still works).
  const signupsOff = mode === 'signup' && !signups;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    setIssues({});
    try {
      if (mode === 'login') onDone(await login(email, password));
      else {
        const u = await signup(name, email, password);
        onSignedUp?.();
        if (u.emailVerified === false) setPending(u);
        else onDone(u);
      }
    } catch (err) {
      const blocked = featureMessage(err, t, lang);
      if (blocked) setNotice(blocked);
      else if (err instanceof ApiError) {
        setIssues(err.issues);
        if (!Object.keys(err.issues).length || err.status !== 400) setError(err.message);
      } else setError(t('common.genericError'));
    } finally {
      setBusy(false);
    }
  }

  if (pending)
    return (
      <VerifyEmailCard
        email={pending.email}
        onVerify={async (code) => {
          const u = await verifyEmail(code);
          setTimeout(() => onDone(u), 900);
        }}
        onResend={resendCode}
        title={t('verify.title')}
        changeLabel={t('verify.change')}
        laterLabel={t('verify.later')}
        onChangeEmail={() => {
          // Start over with another address: sign out of the unconfirmed account and reopen the form.
          logout();
          setPending(null);
          setPassword('');
        }}
        onLater={() => onDone(pending)}
      />
    );

  return (
    <form className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={submit} noValidate>
      {reason && <Alert>{reason}</Alert>}
      <div className="auth-switch" role="tablist" aria-label={t('auth.tabsLabel')}>
        <button type="button" role="tab" aria-selected={mode === 'login'} onClick={() => setMode('login')}>
          {t('nav.login')}
        </button>
        <button type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => setMode('signup')}>
          {t('nav.signup')}
        </button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {notice && <Alert tone="warning">{notice}</Alert>}
      {signupsOff ? (
        <>
          <Alert tone="warning">{t('feature.signupsOff')}</Alert>
          <Button type="button" size="lg" block onClick={() => setMode('login')}>
            {t('nav.login')}
          </Button>
        </>
      ) : (
        <>
          {mode === 'signup' && (
            <Field label={t('auth.fullName')} error={issues.name}>
              {(p) => <Input {...p} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />}
            </Field>
          )}
          <Field label={t('auth.email')} error={issues.email}>
            {(p) => (
              <Input {...p} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            )}
          </Field>
          <Field
            label={t('auth.password')}
            error={issues.password}
            hint={mode === 'signup' ? t('auth.passwordHint') : undefined}
          >
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            )}
          </Field>
          {mode === 'login' && (
            <p className="auth-forgot">
              <Link
                to={`/forgot-password?${new URLSearchParams({ ...(email ? { email } : {}), next: next ?? loc.pathname + loc.search })}`}
                onClick={onLeave}
              >
                {t('auth.forgot')}
              </Link>
            </p>
          )}
          <Button type="submit" size="lg" block loading={busy}>
            {mode === 'login' ? t('nav.login') : t('auth.createAccount')}
          </Button>
          {signups && (
            <p className="text-sm muted" style={{ textAlign: 'center' }}>
              {mode === 'login' ? t('auth.newHere') : t('auth.haveAccount')}{' '}
              <button type="button" className="link-btn" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
                {mode === 'login' ? t('auth.createAnAccount') : t('nav.login')}
              </button>
            </p>
          )}
        </>
      )}
    </form>
  );
}
