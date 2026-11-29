import { useState, type FormEvent } from 'react';
import { ApiError } from '@starticks/client';
import type { User } from '@starticks/shared';
import { Alert, Button, Field, Input } from '@starticks/ui';
import { useAuth } from '../auth';

/** Shared login/signup form used by the auth pages, the auth modal and checkout. */
export function AuthForm({
  initialMode = 'login',
  reason,
  onDone,
}: {
  initialMode?: 'login' | 'signup';
  reason?: string;
  onDone: (u: User) => void;
}) {
  const { login, signup } = useAuth();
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
      const u = mode === 'login' ? await login(email, password) : await signup(name, email, password);
      onDone(u);
    } catch (err) {
      if (err instanceof ApiError) {
        setIssues(err.issues);
        if (!Object.keys(err.issues).length || err.status !== 400) setError(err.message);
      } else setError('Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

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
      <Field label="Password" error={issues.password} hint={mode === 'signup' ? 'At least 8 characters' : undefined}>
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
