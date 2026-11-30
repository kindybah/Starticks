import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import type { User } from '@starticks/shared';
import { Alert, Button, Field, Input } from '@starticks/ui';
import { VerifyEmailCard } from '@starticks/ui/notifications';
import { useAuth } from '../auth';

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
  const { login, signup, logout, verifyEmail, resendCode } = useAuth();
  const [pending, setPending] = useState<User | null>(null);
  const [mode, setMode] = useState(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<Record<string, string>>({});

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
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
      if (err instanceof ApiError) {
        setIssues(err.issues);
        if (!Object.keys(err.issues).length || err.status !== 400) setError(err.message);
      } else setError('Something went wrong. Please try again.');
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
      <div className="auth-switch" role="tablist" aria-label="Log in or sign up">
        <button type="button" role="tab" aria-selected={mode === 'login'} onClick={() => setMode('login')}>
          Log in
        </button>
        <button type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => setMode('signup')}>
          Sign up
        </button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {mode === 'signup' && (
        <Field label="Full name" error={issues.name}>
          {(p) => <Input {...p} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />}
        </Field>
      )}
      <Field label="Email address" error={issues.email}>
        {(p) => (
          <Input {...p} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        )}
      </Field>
      <Field
        label="Password"
        error={issues.password}
        hint={mode === 'signup' ? 'At least 8 characters' : undefined}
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
            Forgot password?
          </Link>
        </p>
      )}
      <Button type="submit" size="lg" block loading={busy}>
        {mode === 'login' ? 'Log in' : 'Create account'}
      </Button>
      <p className="text-sm muted" style={{ textAlign: 'center' }}>
        {mode === 'login' ? 'New to Starticks? ' : 'Already have an account? '}
        <button type="button" className="link-btn" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
          {mode === 'login' ? 'Create an account' : 'Log in'}
        </button>
      </p>
    </form>
  );
}
