import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Button, Field, Icon, Input, Logo, type IconName } from '@starticks/ui';
import { VerifyEmailCard } from '@starticks/ui/notifications';
import { resendCooldown } from '../lib';
import { api, CUSTOMER_URL } from '../api';
import { useAuth } from '../auth';
import { ForgotPassword } from '../components/ForgotPassword';

const PROPS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'spark', title: 'Sell tickets in minutes', body: 'A guided builder takes you from idea to a live event page in one sitting.' },
  { icon: 'dollar', title: 'Get paid fast', body: 'Track every sale in real time, with clear fees and no surprises.' },
  { icon: 'qr', title: 'Check in at the door', body: 'Scan QR codes or type a code: one tap, no double entry.' },
];

function BrandPanel() {
  return (
    <div className="auth__brand">
      <div className="auth__brandinner">
        <span className="eyebrow" style={{ color: 'var(--c-star)' }}>
          Starticks for organizers
        </span>
        <h2 className="auth__headline">Everything you need to fill the room.</h2>
        <ul className="auth__props">
          {PROPS.map((p) => (
            <li key={p.title}>
              <span className="auth__propicon">
                <Icon name={p.icon} size={20} />
              </span>
              <span>
                <strong>{p.title}</strong>
                <span>{p.body}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="auth__ticket" aria-hidden="true">
          <div>
            <span className="text-xs" style={{ opacity: 0.7 }}>TONIGHT · 9:00 PM</span>
            <strong>Midnight Frequencies</strong>
            <span className="text-sm" style={{ opacity: 0.8 }}>342 / 390 sold</span>
          </div>
          <div className="auth__ticketbar">
            <span style={{ width: '88%' }} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const { setSession } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', organizerName: '' });
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const signup = mode === 'signup';
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setIssues({});
    try {
      const r = signup
        ? await api.signup({ name: form.name, email: form.email, password: form.password, organizerName: form.organizerName })
        : await api.login({ email: form.email, password: form.password });
      setSession(r.token, r.user);
      nav('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setIssues(err.issues);
        if (!Object.keys(err.issues).length || err.status !== 400) setError(err.message);
      } else setError('Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="auth__formside">
        <div className="auth__top">
          <Logo product="Organizer" size={28} />
        </div>
        {forgot && !signup ? (
          <div className="auth__form">
            <ForgotPassword
              initialEmail={form.email}
              onBack={() => setForgot(false)}
              onSignedIn={(r) => {
                setSession(r.token, r.user);
                nav('/', { replace: true });
              }}
            />
          </div>
        ) : (
        <form className="auth__form stack" onSubmit={submit} noValidate>
          <div className="stack" style={{ '--gap': '8px' } as React.CSSProperties}>
            <h1 className="auth__title">{signup ? 'Create your organizer account' : 'Welcome back'}</h1>
            <p className="muted">{signup ? 'Free to start. You only pay fees when you sell paid tickets.' : 'Log in to manage your events, sales and check-in.'}</p>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
          {signup && (
            <Field label="Your name" error={issues.name}>
              {(p) => <Input {...p} autoComplete="name" value={form.name} onChange={set('name')} />}
            </Field>
          )}
          {signup && (
            <Field label="Organizer name" hint="Shown on your event pages, e.g. your company or collective." error={issues.organizerName}>
              {(p) => <Input {...p} autoComplete="organization" value={form.organizerName} onChange={set('organizerName')} />}
            </Field>
          )}
          <Field label="Email" error={issues.email}>
            {(p) => <Input {...p} type="email" autoComplete="email" value={form.email} onChange={set('email')} />}
          </Field>
          <div className="auth__pw">
            <Field label="Password" hint={signup ? 'At least 8 characters.' : undefined} error={issues.password}>
              {(p) => (
                <Input {...p} type="password" autoComplete={signup ? 'new-password' : 'current-password'} value={form.password} onChange={set('password')} />
              )}
            </Field>
            {!signup && (
              <button type="button" className="linkbtn text-sm auth__forgot" onClick={() => setForgot(true)}>
                Forgot password?
              </button>
            )}
          </div>
          <Button type="submit" size="lg" block loading={busy}>
            {signup ? 'Create account' : 'Log in'}
          </Button>
          <p className="text-sm muted" style={{ textAlign: 'center' }}>
            {signup ? (
              <>
                Already have an account? <Link to="/login">Log in</Link>
              </>
            ) : (
              <>
                New to Starticks? <Link to="/signup">Create an organizer account</Link>
              </>
            )}
          </p>
        </form>
        )}
        <p className="auth__foot text-xs muted">
          Looking for tickets? <a href={CUSTOMER_URL}>Browse events</a>
        </p>
      </div>
      <BrandPanel />
    </div>
  );
}

export function OrganizerSetup() {
  const { user, setUser, logout } = useAuth();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setUser(await api.becomeOrganizer(name));
    } catch (err) {
      setError(err instanceof ApiError ? (Object.values(err.issues)[0] ?? err.message) : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="auth__formside">
        <div className="auth__top">
          <Logo product="Organizer" size={28} />
          <span className="spacer" />
          <Button variant="ghost" size="sm" onClick={logout}>
            Log out
          </Button>
        </div>
        <form className="auth__form stack" onSubmit={submit} noValidate>
          <span className="badge badge--brand" style={{ alignSelf: 'flex-start' }}>Step 1 of 1</span>
          <div className="stack" style={{ '--gap': '8px' } as React.CSSProperties}>
            <h1 className="auth__title">Set up your organizer profile</h1>
            <p className="muted">Hi {user?.name.split(' ')[0]}! Choose the name attendees will see on your events. You can host as yourself or as a brand.</p>
          </div>
          <Field label="Organizer name" error={error}>
            {(p) => <Input {...p} autoFocus value={name} placeholder="e.g. Pulse Collective" onChange={(e) => setName(e.target.value)} />}
          </Field>
          <Button type="submit" size="lg" block loading={busy}>
            Continue to dashboard
          </Button>
        </form>
        <span />
      </div>
      <BrandPanel />
    </div>
  );
}

const SKIP_KEY = 'starticks.organizer.verifyLater';

/** True when the user chose "Do this later" in this browser session. */
export function verifyDeferred(userId: string): boolean {
  try {
    return sessionStorage.getItem(SKIP_KEY) === userId;
  } catch {
    return false;
  }
}

/** Shown after sign-up (and on new sessions) until the organizer confirms their email or defers it. */
export function VerifyEmailPage({ onLater }: { onLater: () => void }) {
  const { user, verifyEmail, resendCode, logout } = useAuth();
  if (!user) return null;
  return (
    <div className="auth">
      <div className="auth__formside">
        <div className="auth__top">
          <Logo product="Organizer" size={28} />
          <span className="spacer" />
          <Button variant="ghost" size="sm" onClick={logout}>
            Log out
          </Button>
        </div>
        <div className="auth__form">
          <VerifyEmailCard
            email={user.email}
            reason="Confirm it to publish events and get sales updates."
            initialCooldown={resendCooldown(user.createdAt)}
            onVerify={async (code) => {
              await verifyEmail(code);
            }}
            onResend={resendCode}
            onChangeEmail={logout}
            changeLabel="Use a different email"
            onLater={() => {
              try {
                sessionStorage.setItem(SKIP_KEY, user.id);
              } catch {
                /* private mode: still continue */
              }
              onLater();
            }}
            laterLabel="Do this later"
          />
        </div>
        <span />
      </div>
      <BrandPanel />
    </div>
  );
}
