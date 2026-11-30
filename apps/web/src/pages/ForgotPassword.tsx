import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Button, Field, Icon, Input, Logo, useT } from '@starticks/ui';
import { OtpInput } from '@starticks/ui/notifications';
import { api } from '../api';
import { useAuth } from '../auth';
import { safeNext } from '../lib';

const COOLDOWN = 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Email → 6-digit code + new password → signed in. Copy never reveals whether an account exists. */
export function ForgotPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const t = useT();
  const next = safeNext(params.get('next'));
  const [step, setStep] = useState<'email' | 'reset' | 'done'>('email');
  const [email, setEmail] = useState(params.get('email') ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [cooldown, setCooldown] = useState(0);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    document.title = `${t('forgot.title')} · Starticks`;
  }, [t]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const fail = (err: unknown) => {
    if (err instanceof ApiError) {
      // The API's per-field label for the code is terse ("Incorrect code"); show its full sentence instead.
      setIssues(err.issues.code ? { ...err.issues, code: err.message } : err.issues);
      if (!Object.keys(err.issues).length) setError(err.message);
    } else setError(t('common.genericError'));
  };

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    setError('');
    setIssues({});
    if (!EMAIL_RE.test(email.trim())) return setIssues({ email: t('forgot.errEmail') });
    setBusy(true);
    try {
      await api.forgotPassword(email.trim());
      setStep('reset');
      setCooldown(COOLDOWN);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError('');
    setResent(false);
    try {
      await api.forgotPassword(email.trim());
      setCooldown(COOLDOWN);
      setResent(true);
      setCode('');
    } catch (err) {
      fail(err);
    }
  }

  async function reset(e: FormEvent) {
    e.preventDefault();
    setError('');
    setIssues({});
    if (code.length !== 6) return setIssues({ code: t('forgot.errCode') });
    if (password.length < 8) return setIssues({ password: t('forgot.errPassword') });
    setBusy(true);
    try {
      await api.resetPassword({ email: email.trim(), code, password });
      await refresh();
      setStep('done');
      setTimeout(() => navigate(next, { replace: true }), 1200);
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card card card--raised">
        <div style={{ marginBottom: 24 }}>
          <Logo size={32} />
        </div>

        {step === 'email' && (
          <form className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={sendCode} noValidate>
            <div>
              <h1 className="auth-card__title">{t('forgot.title')}</h1>
              <p className="text-sm muted">{t('forgot.intro')}</p>
            </div>
            {error && <Alert tone="error">{error}</Alert>}
            <Field label={t('auth.email')} error={issues.email}>
              {(p) => <Input {...p} type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} required />}
            </Field>
            <Button type="submit" size="lg" block loading={busy}>
              {t('forgot.send')}
            </Button>
            <p className="text-sm muted" style={{ textAlign: 'center' }}>
              {t('forgot.remembered')} <Link to={`/login${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`}>{t('forgot.backToLogin')}</Link>
            </p>
          </form>
        )}

        {step === 'reset' && (
          <form className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={reset} noValidate>
            <div>
              <h1 className="auth-card__title">{t('verify.title')}</h1>
              <p className="text-sm muted">
                {t('forgot.sentPre')} <strong>{email.trim()}</strong>{t('forgot.sentPost')}
              </p>
            </div>
            {error && <Alert tone="error">{error}</Alert>}
            {resent && !error && <Alert>{t('forgot.resent')}</Alert>}
            <div className="forgot__field">
              <span className="forgot__label" id="code-label">{t('forgot.code')}</span>
              <OtpInput value={code} onChange={setCode} autoFocus invalid={!!issues.code} label={t('forgot.code')} />
              {issues.code && <p className="forgot__error" role="alert">{issues.code}</p>}
            </div>
            <Field label={t('forgot.newPassword')} error={issues.password} hint={issues.password ? undefined : t('auth.passwordHint')}>
              {(p) => (
                <div className="pw-input">
                  <Input
                    {...p}
                    type={show ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button type="button" className="pw-input__toggle" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? t('forgot.hidePassword') : t('forgot.showPassword')}>
                    <Icon name="eye" size={18} />
                    <span>{show ? t('forgot.hide') : t('forgot.show')}</span>
                  </button>
                </div>
              )}
            </Field>
            <Button type="submit" size="lg" block loading={busy}>
              {t('forgot.submit')}
            </Button>
            <div className="forgot__links text-sm">
              <button type="button" className="link-btn" onClick={resend} disabled={cooldown > 0}>
                {cooldown > 0 ? t('forgot.resendIn', { s: cooldown }) : t('forgot.resend')}
              </button>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setStep('email');
                  setCode('');
                  setError('');
                  setResent(false);
                }}
              >
                {t('verify.change')}
              </button>
            </div>
          </form>
        )}

        {step === 'done' && (
          <div className="forgot__done" role="status">
            <div className="checkout-result__icon"><Icon name="check" size={28} /></div>
            <h1 className="auth-card__title">{t('forgot.updated')}</h1>
            <p className="text-sm muted">{t('forgot.updatedBody')}</p>
          </div>
        )}
      </div>
    </div>
  );
}
