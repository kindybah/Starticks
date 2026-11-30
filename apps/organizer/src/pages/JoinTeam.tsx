import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { type OrgRole } from '@starticks/shared';
import { ORG_ROLES } from '../i18n/shared';
import { Alert, Button, Field, Icon, Input, Logo, Spinner, cx, useAsync } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { homeFor, useOrg } from '../org';
import { UserAvatar } from '../components/bits';
import { t } from '../i18n';

type Mode = 'login' | 'signup';

/** /join?token=… — the link in a team invite email (and team_invite notifications). Works signed in or out. */
export function JoinTeam() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { user, logout } = useAuth();
  const org = useOrg();
  const nav = useNavigate();
  const preview = useAsync(() => (token ? api.invitePreview(token) : Promise.reject(new ApiError(404, t('joinTeam.linkMissingInviteCode')))), [token]);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = preview.data ? t('joinTeam.joinOrgnameStarticksOrganizer', { orgName: preview.data.orgName }) : t('joinTeam.joinTeamStarticksOrganizer');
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
      setError(e instanceof ApiError ? e.message : t('joinTeam.couldntAcceptInviteTry'));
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
            {t('joinTeam.signed')}{' '}<strong>{user.email}</strong>
          </span>
        )}
      </header>
      <main className="join__main">
        <div className="join__card card" aria-busy={preview.loading}>
          {preview.loading && !p ? (
            <div className="join__loading">
              <Spinner label={t('joinTeam.loadingInvite')} />
            </div>
          ) : !p ? (
            <div className="stack join__invalid" style={{ '--gap': '12px' } as React.CSSProperties}>
              <span className="join__badge join__badge--bad" aria-hidden="true">
                <Icon name="x" size={28} />
              </span>
              <h1 className="join__title">{t('joinTeam.inviteCantUsed')}</h1>
              <p className="muted">{preview.error?.message ?? t('joinTeam.inviteIsntValidAny')} {t('joinTeam.invitesOnlyUsedOnce')}</p>
              <a className="btn btn--secondary" href="/">
                {t('joinTeam.goStarticksOrganizer')}
              </a>
            </div>
          ) : (
            <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
              <div className="join__head">
                <UserAvatar name={p.orgName} url={p.orgLogoUrl} size={64} square />
                <div className="stack" style={{ '--gap': '4px', minWidth: 0 } as React.CSSProperties}>
                  <span className="eyebrow">{t('joinTeam.teamInvite')}</span>
                  <h1 className="join__title">{t('joinTeam.joinOrgname', { orgName: p.orgName })}</h1>
                  <p className="muted text-sm">
                    {t('joinTeam.invitedbyInvited', { invitedBy: p.invitedBy })}{' '}<strong>{p.email}</strong>
                  </p>
                </div>
              </div>

              <div className={cx('join__role', `join__role--${p.role}`)}>
                <span className="join__roleicon" aria-hidden="true">
                  <Icon name={roleIcon(p.role)} size={22} />
                </span>
                <div className="stack" style={{ '--gap': '2px' } as React.CSSProperties}>
                  <strong>{t('joinTeam.youllJoinRolelabel', { roleLabel: role?.label ?? p.roleLabel })}</strong>
                  <span className="text-sm">{role?.description}</span>
                </div>
              </div>

              {p.expired ? (
                <Alert tone="warning"><span>
                  <strong>{t('joinTeam.inviteHasExpired')}</strong> {t('joinTeam.askInvitedbyResendTheir', { invitedBy: p.invitedBy })}</span></Alert>
              ) : !user ? (
                <SignInForEmail email={p.email} />
              ) : sameEmail ? (
                <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
                  {error && <Alert tone="error"><span>{error}</span></Alert>}
                  <Button size="lg" block loading={accepting} onClick={accept}>
                    {t('joinTeam.acceptJoinOrgname', { orgName: p.orgName })}
                  </Button>
                  <p className="text-xs muted" style={{ textAlign: 'center' }}>
                    {t('joinTeam.leaveTeamAnyTime')}
                  </p>
                </div>
              ) : (
                <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
                  <Alert tone="warning"><span>
                    {t('joinTeam.youreSigned')}{' '}<strong>{user.email}</strong>{t('joinTeam.butInvite')}{' '}<strong>{p.email}</strong>{t('joinTeam.invitesPersonalSoOnly')}</span></Alert>
                  <Button size="lg" block variant="secondary" icon="logout" onClick={logout}>
                    {t('joinTeam.signOutSwitchAccount')}
                  </Button>
                  <button className="linkbtn text-sm" style={{ alignSelf: 'center' }} onClick={() => nav('/', { replace: true })}>
                    {t('joinTeam.notNowGoMy')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <p className="join__foot text-xs">{t('joinTeam.inviteLinksExpireAfter')}</p>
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
          setError(t('joinTeam.alreadyHaveStarticksAccount'));
        } else {
          setIssues(err.issues);
          if (!Object.keys(err.issues).length || err.status !== 400) setError(err.message);
        }
      } else setError(t('joinTeam.somethingWentWrong'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack join__auth" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={submit} noValidate>
      <div className="seg seg--block" role="tablist" aria-label={t('joinTeam.account')}>
        <button type="button" role="tab" aria-selected={mode === 'signup'} className={cx('seg__opt', mode === 'signup' && 'is-on')} onClick={() => setMode('signup')}>
          {t('joinTeam.imNewStarticks')}
        </button>
        <button type="button" role="tab" aria-selected={mode === 'login'} className={cx('seg__opt', mode === 'login' && 'is-on')} onClick={() => setMode('login')}>
          {t('joinTeam.iHaveAccount')}
        </button>
      </div>
      {error && <Alert tone={mode === 'login' && !issues.password ? 'info' : 'error'}><span>{error}</span></Alert>}
      <Field label={t('common.email')} hint={t('joinTeam.invitesPersonalSoFixed')}>
        {(p) => <Input {...p} type="email" value={email} readOnly aria-readonly="true" className="join__email" />}
      </Field>
      {mode === 'signup' && (
        <Field label={t('common.name')} hint={t('joinTeam.shownTeamEG')} error={issues.name}>
          {(p) => <Input {...p} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
      )}
      <Field label={mode === 'signup' ? t('joinTeam.choosePassword') : t('joinTeam.password')} hint={mode === 'signup' ? t('joinTeam.least8Characters') : undefined} error={issues.password}>
        {(p) => <Input {...p} type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <Button type="submit" size="lg" block loading={busy}>
        {mode === 'signup' ? t('joinTeam.createAccountContinue') : t('joinTeam.signContinue')}
      </Button>
      <p className="text-xs muted" style={{ textAlign: 'center' }}>
        {t('joinTeam.nextYoullConfirmJoining')}
      </p>
    </form>
  );
}
