import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, type AuthResult } from '@starticks/client';
import { Alert, Button, Field, Icon, Input } from '@starticks/ui';
import { OtpInput } from '@starticks/ui/notifications';
import { api } from '../api';
import { t } from '../i18n';

/**
 * Two-step password reset: email → 6-digit code + new password. The API answers the first step the same way
 * for every address, so we always move on to the code step (no account enumeration).
 */
export function ForgotPassword({ initialEmail = '', onBack, onSignedIn }: { initialEmail?: string; onBack: () => void; onSignedIn: (r: AuthResult) => void }) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [cooldown, setCooldown] = useState(0);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const fail = (err: unknown) => {
    if (err instanceof ApiError) {
      setIssues(err.issues);
      // Field-level issues are shown inline; anything else (429, network) as a banner.
      setError(Object.keys(err.issues).length && err.status === 400 ? '' : err.message);
    } else setError(t('forgotPassword.somethingWentWrongTry'));
  };

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError('');
    setIssues({});
    try {
      await api.forgotPassword(email.trim());
      setResent(step === 'code');
      setStep('code');
      setCode('');
      setCooldown(60);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function reset(e?: FormEvent) {
    e?.preventDefault();
    const local: Record<string, string> = {};
    if (!/^\d{6}$/.test(code)) local.code = t('forgotPassword.enter6DigitCode');
    if (password.length < 8) local.password = t('forgotPassword.useLeast8Characters');
    if (Object.keys(local).length) {
      setIssues(local);
      return;
    }
    setBusy(true);
    setError('');
    setIssues({});
    try {
      onSignedIn(await api.resetPassword({ email: email.trim(), code, password }));
    } catch (err) {
      fail(err);
      if (err instanceof ApiError && err.issues.code) setCode('');
    } finally {
      setBusy(false);
    }
  }

  if (step === 'email')
    return (
      <form className="stack forgot" onSubmit={sendCode} noValidate>
        <div className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
          <span className="forgot__icon" aria-hidden="true">
            <Icon name="shield" size={22} />
          </span>
          <h1 className="forgot__title">{t('forgotPassword.resetPassword')}</h1>
          <p className="muted">{t('forgotPassword.enterEmailSignWell')}</p>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label={t('common.email')} error={issues.email}>
          {(p) => <Input {...p} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />}
        </Field>
        <Button type="submit" size="lg" block loading={busy} disabled={!email.trim()}>
          {t('forgotPassword.sendCode')}
        </Button>
        <button type="button" className="linkbtn forgot__back" onClick={onBack}>
          <Icon name="arrowLeft" size={14} /> {' '}{t('forgotPassword.backSign')}
        </button>
      </form>
    );

  return (
    <form className="stack forgot" onSubmit={reset} noValidate>
      <div className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
        <span className="forgot__icon" aria-hidden="true">
          <Icon name="check" size={22} />
        </span>
        <h1 className="forgot__title">{t('forgotPassword.checkEmail')}</h1>
        <p className="muted">
          {t('forgotPassword.ifAccountExists')}{' '}<strong className="forgot__email">{email.trim()}</strong>{t('forgotPassword.sent6DigitCode')}
        </p>
      </div>
      {resent && !error && <Alert>{t('forgotPassword.newCodeWayUse')}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="field">
        <span className="field__label" id="reset-code-label">
          {t('forgotPassword.code')}
        </span>
        <OtpInput value={code} onChange={(v) => (setCode(v), setIssues(({ code: _, ...rest }) => rest))} invalid={!!issues.code} autoFocus disabled={busy} label={t('forgotPassword.resetCodeLabel')} />
        {issues.code && (
          <span className="field__error" role="alert">
            {issues.code === 'Incorrect code' ? t('forgotPassword.codeIsntRightCheck') : issues.code === 'Expired' ? t('forgotPassword.codeHasExpiredSend') : issues.code}
          </span>
        )}
      </div>
      <Field label={t('forgotPassword.newPassword')} hint={t('forgotPassword.least8CharactersYoull')} error={issues.password}>
        {(p) => (
          <div className="pwfield">
            <Input {...p} type={show ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" className="pwfield__toggle" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? t('forgotPassword.hidePassword') : t('forgotPassword.showPassword')}>
              <Icon name="eye" size={18} />
            </button>
          </div>
        )}
      </Field>
      <Button type="submit" size="lg" block loading={busy}>
        {t('forgotPassword.resetPasswordSign')}
      </Button>
      <div className="row forgot__links">
        <button type="button" className="linkbtn" onClick={() => sendCode()} disabled={busy || cooldown > 0}>
          {cooldown > 0 ? t('forgotPassword.resendCodeCooldownS', { cooldown }) : t('forgotPassword.resendCode')}
        </button>
        <span className="spacer" />
        <button type="button" className="linkbtn" onClick={() => (setStep('email'), setError(''), setIssues({}))}>
          {t('forgotPassword.useDifferentEmail')}
        </button>
      </div>
      <button type="button" className="linkbtn forgot__back" onClick={onBack}>
        <Icon name="arrowLeft" size={14} /> {' '}{t('forgotPassword.backSign')}
      </button>
    </form>
  );
}
