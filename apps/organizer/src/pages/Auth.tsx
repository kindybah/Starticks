import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Button, Field, Icon, Input, Logo, type IconName } from '@starticks/ui';
import { VerifyEmailCard } from '@starticks/ui/notifications';
import { resendCooldown } from '../lib';
import { api, CUSTOMER_URL } from '../api';
import { useAuth } from '../auth';
import { ForgotPassword } from '../components/ForgotPassword';
import { t } from '../i18n';
import { AuthLanguageSwitch } from '../components/Language';

const PROPS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'spark', get title() { return t('pagesAuth.sellTicketsMinutes'); }, get body() { return t('pagesAuth.guidedBuilderTakesIdea'); } },
  { icon: 'dollar', get title() { return t('pagesAuth.getPaidFast'); }, get body() { return t('pagesAuth.trackEverySaleReal'); } },
  { icon: 'qr', get title() { return t('pagesAuth.checkDoor'); }, get body() { return t('pagesAuth.scanQrCodesType'); } },
];

function BrandPanel() {
  return (
    <div className="auth__brand">
      <div className="auth__brandinner">
        <span className="eyebrow" style={{ color: 'var(--c-star)' }}>
          {t('pagesAuth.starticksOrganizers')}
        </span>
        <h2 className="auth__headline">{t('pagesAuth.everythingNeedFillRoom')}</h2>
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
            <span className="text-xs" style={{ opacity: 0.7 }}>{t('pagesAuth.tonight900Pm')}</span>
            <strong>{t('pagesAuth.midnightFrequencies')}</strong>
            <span className="text-sm" style={{ opacity: 0.8 }}>{t('pagesAuth.342390Sold')}</span>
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
      } else setError(t('pagesAuth.somethingWentWrong'));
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
          <AuthLanguageSwitch />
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
            <h1 className="auth__title">{signup ? t('pagesAuth.createOrganizerAccount') : t('pagesAuth.welcomeBack')}</h1>
            <p className="muted">{signup ? t('pagesAuth.freeStartOnlyPay') : t('pagesAuth.logManageEventsSales')}</p>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
          {signup && (
            <Field label={t('common.name')} error={issues.name}>
              {(p) => <Input {...p} autoComplete="name" value={form.name} onChange={set('name')} />}
            </Field>
          )}
          {signup && (
            <Field label={t('common.organizerName')} hint={t('pagesAuth.shownEventPagesE')} error={issues.organizerName}>
              {(p) => <Input {...p} autoComplete="organization" value={form.organizerName} onChange={set('organizerName')} />}
            </Field>
          )}
          <Field label={t('common.email')} error={issues.email}>
            {(p) => <Input {...p} type="email" autoComplete="email" value={form.email} onChange={set('email')} />}
          </Field>
          <div className="auth__pw">
            <Field label={t('pagesAuth.password')} hint={signup ? t('pagesAuth.least8Characters') : undefined} error={issues.password}>
              {(p) => (
                <Input {...p} type="password" autoComplete={signup ? 'new-password' : 'current-password'} value={form.password} onChange={set('password')} />
              )}
            </Field>
            {!signup && (
              <button type="button" className="linkbtn text-sm auth__forgot" onClick={() => setForgot(true)}>
                {t('pagesAuth.forgotPassword')}
              </button>
            )}
          </div>
          <Button type="submit" size="lg" block loading={busy}>
            {signup ? t('pagesAuth.createAccount') : t('pagesAuth.log')}
          </Button>
          <p className="text-sm muted" style={{ textAlign: 'center' }}>
            {signup ? (
              <>
                {t('pagesAuth.alreadyHaveAccount')}{' '}<Link to="/login">{t('pagesAuth.log')}</Link>
              </>
            ) : (
              <>
                {t('pagesAuth.newStarticks')}{' '}<Link to="/signup">{t('pagesAuth.createOrganizerAccount2')}</Link>
              </>
            )}
          </p>
        </form>
        )}
        <p className="auth__foot text-xs muted">
          {t('pagesAuth.lookingTickets')}{' '}<a href={CUSTOMER_URL}>{t('pagesAuth.browseEvents')}</a>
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
      setError(err instanceof ApiError ? (Object.values(err.issues)[0] ?? err.message) : t('pagesAuth.somethingWentWrong'));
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
          <AuthLanguageSwitch />
          <Button variant="ghost" size="sm" onClick={logout}>
            {t('pagesAuth.logOut')}
          </Button>
        </div>
        <form className="auth__form stack" onSubmit={submit} noValidate>
          <span className="badge badge--brand" style={{ alignSelf: 'flex-start' }}>{t('pagesAuth.step11')}</span>
          <div className="stack" style={{ '--gap': '8px' } as React.CSSProperties}>
            <h1 className="auth__title">{t('pagesAuth.setUpOrganizerProfile')}</h1>
            <p className="muted">{t('pagesAuth.hiSplitChooseName', { split: user?.name.split(' ')[0] })}</p>
          </div>
          <Field label={t('common.organizerName')} error={error}>
            {(p) => <Input {...p} autoFocus value={name} placeholder={t('pagesAuth.eGPulseCollective')} onChange={(e) => setName(e.target.value)} />}
          </Field>
          <Button type="submit" size="lg" block loading={busy}>
            {t('pagesAuth.continueDashboard')}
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
          <AuthLanguageSwitch />
          <Button variant="ghost" size="sm" onClick={logout}>
            {t('pagesAuth.logOut')}
          </Button>
        </div>
        <div className="auth__form">
          <VerifyEmailCard
            email={user.email}
            reason={t('pagesAuth.confirmPublishEventsGet')}
            initialCooldown={resendCooldown(user.createdAt)}
            onVerify={async (code) => {
              await verifyEmail(code);
            }}
            onResend={resendCode}
            onChangeEmail={logout}
            changeLabel={t('pagesAuth.useDifferentEmail')}
            onLater={() => {
              try {
                sessionStorage.setItem(SKIP_KEY, user.id);
              } catch {
                /* private mode: still continue */
              }
              onLater();
            }}
            laterLabel={t('pagesAuth.doLater')}
          />
        </div>
        <span />
      </div>
      <BrandPanel />
    </div>
  );
}
