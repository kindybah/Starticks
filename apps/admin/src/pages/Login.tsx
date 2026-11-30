import { useState, type FormEvent } from 'react';
import { ApiError } from '@starticks/client';
import { Alert, Button, Field, Icon, Input, Logo, LanguageSwitch } from '@starticks/ui';
import { api, CUSTOMER_URL } from '../api';
import { useAuth } from '../auth';
import { ForgotPassword } from '../components/ForgotPassword';
import { t } from '../i18n';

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
      } else setError(t('common.somethingWentWrong'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <div className="login__panel">
        <Logo product="Admin" size={30} onDark />
        <div className="login__pitch">
          <h2>{t('login.runStarticksPlatform')}</h2>
          <p>{t('login.usersEventsOrdersContent')}</p>
          <ul>
            <li>
              <Icon name="chart" size={18} /> {' '}{t('login.livePlatformMetrics')}
            </li>
            <li>
              <Icon name="shield" size={18} /> {' '}{t('login.moderateUsersEvents')}
            </li>
            <li>
              <Icon name="edit" size={18} /> {' '}{t('login.editHomePageWithout')}
            </li>
          </ul>
        </div>
        <span className="login__fine">{t('login.restrictedAreaActivityLogged')}</span>
      </div>
      <div className="login__formside">
        <div className="login__lang">
          <LanguageSwitch className="lang-switch--sm" label="Language / Langue" />
        </div>
        {forgot ? (
          <div className="login__form">
            <ForgotPassword initialEmail={email} onBack={() => setForgot(false)} onSignedIn={(r) => setSession(r.token, r.user)} />
          </div>
        ) : (
        <form className="login__form stack" onSubmit={submit} noValidate>
          <div className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
            <span className="eyebrow">{t('login.adminConsole')}</span>
            <h1 className="login__title">{t('login.sign')}</h1>
            <p className="muted">{t('login.useAccountAdminAccess')}</p>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
          <Field label={t('common.email')} error={issues.email}>
            {(p) => <Input {...p} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />}
          </Field>
          <div className="login__pw">
            <Field label={t('login.password')} error={issues.password}>
              {(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
            </Field>
            <button type="button" className="linkbtn text-sm login__forgot" onClick={() => setForgot(true)}>
              {t('login.forgotPassword')}
            </button>
          </div>
          <Button type="submit" size="lg" block loading={busy}>
            {t('login.sign')}
          </Button>
          <a className="text-sm muted login__back" href={CUSTOMER_URL}>
            <Icon name="arrowLeft" size={14} /> {' '}{t('login.backStarticks')}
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
        <h1>{t('login.accountDoesntHaveAdmin')}</h1>
        <p className="muted">
          {t('login.youreSigned')}{' '}<strong>{user?.email}</strong>{t('login.askExistingAdminGrant')}{' '}<em>{t('common.users')}</em>{t('login.thenSignAgain')}
        </p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <Button variant="secondary" onClick={logout} icon="logout">
            {t('login.signOut')}
          </Button>
          <a className="btn btn--primary" href={CUSTOMER_URL}>
            {t('login.goStarticksCom')}
          </a>
        </div>
      </div>
    </div>
  );
}
