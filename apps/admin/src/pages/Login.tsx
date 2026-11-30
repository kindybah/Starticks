import { useState, type FormEvent } from 'react';
import { ApiError } from '@starticks/client';
import { Alert, Button, Field, Icon, Input, Logo } from '@starticks/ui';
import { api, CUSTOMER_URL } from '../api';
import { useAuth } from '../auth';
import { ForgotPassword } from '../components/ForgotPassword';

export function Login() {
  const { setSession } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [forgot, setForgot] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setIssues({});
    try {
      const r = await api.login({ email, password });
      setSession(r.token, r.user);
    } catch (err) {
      if (err instanceof ApiError) {
        setIssues(err.issues);
        setError(Object.keys(err.issues).length ? '' : err.message);
      } else setError('Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <div className="login__panel">
        <Logo product="Admin" size={30} onDark />
        <div className="login__pitch">
          <h2>Run the Starticks platform.</h2>
          <p>Users, events, orders and the content on the home page, all in one secure console.</p>
          <ul>
            <li>
              <Icon name="chart" size={18} /> Live platform metrics
            </li>
            <li>
              <Icon name="shield" size={18} /> Moderate users and events
            </li>
            <li>
              <Icon name="edit" size={18} /> Edit the home page without a deploy
            </li>
          </ul>
        </div>
        <span className="login__fine">Restricted area. Activity is logged.</span>
      </div>
      <div className="login__formside">
        {forgot ? (
          <div className="login__form">
            <ForgotPassword initialEmail={email} onBack={() => setForgot(false)} onSignedIn={(r) => setSession(r.token, r.user)} />
          </div>
        ) : (
        <form className="login__form stack" onSubmit={submit} noValidate>
          <div className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
            <span className="eyebrow">Admin console</span>
            <h1 className="login__title">Sign in</h1>
            <p className="muted">Use an account with admin access.</p>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="Email" error={issues.email}>
            {(p) => <Input {...p} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />}
          </Field>
          <div className="login__pw">
            <Field label="Password" error={issues.password}>
              {(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
            </Field>
            <button type="button" className="linkbtn text-sm login__forgot" onClick={() => setForgot(true)}>
              Forgot password?
            </button>
          </div>
          <Button type="submit" size="lg" block loading={busy}>
            Sign in
          </Button>
          <a className="text-sm muted login__back" href={CUSTOMER_URL}>
            <Icon name="arrowLeft" size={14} /> Back to starticks
          </a>
        </form>
        )}
      </div>
    </div>
  );
}

export function NoAccess() {
  const { user, logout } = useAuth();
  return (
    <div className="noaccess">
      <div className="noaccess__card card card--pad stack" style={{ '--gap': '16px' } as React.CSSProperties}>
        <Logo product="Admin" size={28} />
        <div className="noaccess__icon">
          <Icon name="shield" size={28} />
        </div>
        <h1>This account doesn’t have admin access</h1>
        <p className="muted">
          You’re signed in as <strong>{user?.email}</strong>. Ask an existing admin to grant you access from <em>Users</em>, then sign in again.
        </p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <Button variant="secondary" onClick={logout} icon="logout">
            Sign out
          </Button>
          <a className="btn btn--primary" href={CUSTOMER_URL}>
            Go to starticks.com
          </a>
        </div>
      </div>
    </div>
  );
}
