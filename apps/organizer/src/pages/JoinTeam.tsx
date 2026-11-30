import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { ORG_ROLES, type OrgRole } from '@starticks/shared';
import { Alert, Button, Field, Icon, Input, Logo, Spinner, cx, useAsync } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { homeFor, useOrg } from '../org';
import { UserAvatar } from '../components/bits';

type Mode = 'login' | 'signup';

/** /join?token=… — the link in a team invite email (and team_invite notifications). Works signed in or out. */
export function JoinTeam() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { user, logout } = useAuth();
  const org = useOrg();
  const nav = useNavigate();
  const preview = useAsync(() => (token ? api.invitePreview(token) : Promise.reject(new ApiError(404, 'This link is missing its invite code.'))), [token]);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = preview.data ? `Join ${preview.data.orgName} · Starticks Organizer` : 'Join a team · Starticks Organizer';
  }, [preview.data]);

  const p = preview.data;
  const role = p ? ORG_ROLES.find((r) => r.id === p.role) : undefined;
  const sameEmail = !!user && !!p && user.email.toLowerCase() === p.email.toLowerCase();

  async function accept() {
    setAccepting(true);
    setError('');
    try {
      const m = await api.acceptInvite(token);
      // Act for the new team straight away and land on the right home for the role.
      api.setOrg(m.orgId);
      await org.reload();
      nav(homeFor(m), { replace: true });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Couldn’t accept the invite. Try again.');
    } finally {
      setAccepting(false);
    }
  }

  return (
    <div className="join">
      <header className="join__top">
        <Logo product="Organizer" size={28} onDark />
        <span className="spacer" />
        {user && (
          <span className="join__signedin text-sm">
            Signed in as <strong>{user.email}</strong>
          </span>
        )}
      </header>
      <main className="join__main">
        <div className="join__card card" aria-busy={preview.loading}>
          {preview.loading && !p ? (
            <div className="join__loading">
              <Spinner label="Loading invite" />
            </div>
          ) : !p ? (
            <div className="stack join__invalid" style={{ '--gap': '12px' } as React.CSSProperties}>
              <span className="join__badge join__badge--bad" aria-hidden="true">
                <Icon name="x" size={28} />
              </span>
              <h1 className="join__title">This invite can’t be used</h1>
              <p className="muted">{preview.error?.message ?? 'This invite isn’t valid any more.'} Invites can only be used once, and a new invite replaces the old link.</p>
              <a className="btn btn--secondary" href="/">
                Go to Starticks Organizer
              </a>
            </div>
          ) : (
            <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
              <div className="join__head">
                <UserAvatar name={p.orgName} url={p.orgLogoUrl} size={64} square />
                <div className="stack" style={{ '--gap': '4px', minWidth: 0 } as React.CSSProperties}>
                  <span className="eyebrow">Team invite</span>
                  <h1 className="join__title">Join {p.orgName}</h1>
                  <p className="muted text-sm">
                    {p.invitedBy} invited <strong>{p.email}</strong>
                  </p>
                </div>
              </div>

              <div className={cx('join__role', `join__role--${p.role}`)}>
                <span className="join__roleicon" aria-hidden="true">
                  <Icon name={roleIcon(p.role)} size={22} />
                </span>
                <div className="stack" style={{ '--gap': '2px' } as React.CSSProperties}>
                  <strong>You’ll join as {p.roleLabel}</strong>
                  <span className="text-sm">{role?.description}</span>
                </div>
              </div>

              {p.expired ? (
                <Alert tone="warning"><span>
                  <strong>This invite has expired.</strong> Ask {p.invitedBy} to resend it from their Team page; the new email will have a fresh link.
                </span></Alert>
              ) : !user ? (
                <SignInForEmail email={p.email} />
              ) : sameEmail ? (
                <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
                  {error && <Alert tone="error"><span>{error}</span></Alert>}
                  <Button size="lg" block loading={accepting} onClick={accept}>
                    Accept and join {p.orgName}
                  </Button>
                  <p className="text-xs muted" style={{ textAlign: 'center' }}>
                    You can leave the team any time from the account menu.
                  </p>
                </div>
              ) : (
                <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
                  <Alert tone="warning"><span>
                    You’re signed in as <strong>{user.email}</strong>, but this invite is for <strong>{p.email}</strong>. Invites are personal, so only that email can accept it.
                  </span></Alert>
                  <Button size="lg" block variant="secondary" icon="logout" onClick={logout}>
                    Sign out and switch account
                  </Button>
                  <button className="linkbtn text-sm" style={{ alignSelf: 'center' }} onClick={() => nav('/', { replace: true })}>
                    Not now, go to my dashboard
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <p className="join__foot text-xs">Invite links expire after 14 days. Starticks will never ask for your password by email.</p>
      </main>
    </div>
  );
}

function roleIcon(r: OrgRole) {
  return r === 'box_office' ? 'qr' : r === 'finance' ? 'dollar' : r === 'marketing' ? 'spark' : r === 'event_manager' ? 'calendar' : 'shield';
}

/** Sign in, or create an account, with the invited email (fixed). */
function SignInForEmail({ email }: { email: string }) {
  const { setSession } = useAuth();
  const [mode, setMode] = useState<Mode>('signup');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Most invitees are new to Starticks: default to "Create account", and switch to sign in if the email is taken.
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setIssues({});
    setError('');
    try {
      const r = mode === 'signup' ? await api.signup({ name, email, password }) : await api.login({ email, password });
      setSession(r.token, r.user);
    } catch (err) {
      if (err instanceof ApiError) {
        if (mode === 'signup' && err.status === 409) {
          setMode('login');
          setError('You already have a Starticks account with this email. Enter your password to sign in.');
        } else {
          setIssues(err.issues);
          if (!Object.keys(err.issues).length || err.status !== 400) setError(err.message);
        }
      } else setError('Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack join__auth" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={submit} noValidate>
      <div className="seg seg--block" role="tablist" aria-label="Account">
        <button type="button" role="tab" aria-selected={mode === 'signup'} className={cx('seg__opt', mode === 'signup' && 'is-on')} onClick={() => setMode('signup')}>
          I’m new to Starticks
        </button>
        <button type="button" role="tab" aria-selected={mode === 'login'} className={cx('seg__opt', mode === 'login' && 'is-on')} onClick={() => setMode('login')}>
          I have an account
        </button>
      </div>
      {error && <Alert tone={mode === 'login' && !issues.password ? 'info' : 'error'}><span>{error}</span></Alert>}
      <Field label="Email" hint="Invites are personal, so this is fixed.">
        {(p) => <Input {...p} type="email" value={email} readOnly aria-readonly="true" className="join__email" />}
      </Field>
      {mode === 'signup' && (
        <Field label="Your name" hint="Shown to the team, e.g. on who checked a ticket in." error={issues.name}>
          {(p) => <Input {...p} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
      )}
      <Field label={mode === 'signup' ? 'Choose a password' : 'Password'} hint={mode === 'signup' ? 'At least 8 characters.' : undefined} error={issues.password}>
        {(p) => <Input {...p} type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <Button type="submit" size="lg" block loading={busy}>
        {mode === 'signup' ? 'Create account and continue' : 'Sign in and continue'}
      </Button>
      <p className="text-xs muted" style={{ textAlign: 'center' }}>
        Next, you’ll confirm joining the team.
      </p>
    </form>
  );
}
