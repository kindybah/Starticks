import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Button, Field, Input, useI18n, useT, useToast } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';

const UPDATED = '2026-11-29';
const CONTACT = 'privacy@starticks.com';

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  const { t, locale } = useI18n();
  const updated = new Date(`${UPDATED}T12:00:00Z`).toLocaleDateString(locale, { month: 'long', day: 'numeric', year: 'numeric' });
  useEffect(() => {
    document.title = `${title} · Starticks`;
  }, [title]);
  return (
    <article className="container legal">
      <p className="eyebrow">{t('legal.eyebrow')}</p>
      <h1>{title}</h1>
      <p className="muted text-sm">{t('legal.updated', { date: updated })}</p>
      <div className="legal__body">{children}</div>
    </article>
  );
}

const Mail = () => <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;

/**
 * Template privacy policy covering what Starticks actually stores. Have it reviewed by a lawyer for your
 * jurisdiction (e.g. GDPR/CCPA specifics) before launch. The French text is a courtesy translation.
 */
export function Privacy() {
  const t = useT();
  return (
    <LegalPage title={t('legal.privacy')}>
      <p>{t('privacy.intro')}</p>
      <h2>{t('privacy.collect')}</h2>
      <ul>
        {['account', 'orders', 'organizer', 'likes', 'technical'].map((k) => (
          <li key={k}>
            <strong>{t(`privacy.collect.${k}`)}</strong> {t(`privacy.collect.${k}.body`)}
          </li>
        ))}
      </ul>
      <p>{t('privacy.noSell')}</p>
      <h2>{t('privacy.use')}</h2>
      <ul>
        <li>{t('privacy.use.1')}</li>
        <li>{t('privacy.use.2')}</li>
        <li>{t('privacy.use.3')}</li>
      </ul>
      <h2>{t('privacy.camera')}</h2>
      <p>{t('privacy.camera.body')}</p>
      <h2>{t('privacy.where')}</h2>
      <p>{t('privacy.where.body')}</p>
      <h2>{t('privacy.keep')}</h2>
      <p>{t('privacy.keep.body')}</p>
      <h2>{t('privacy.rights')}</h2>
      <ul>
        <li>{t('privacy.rights.1')}</li>
        <li>
          {t('privacy.rights.2')} <Link to="/account/delete">starticks.com/account/delete</Link>.
        </li>
        <li>
          {t('privacy.rights.3')} <Mail />.
        </li>
      </ul>
      <h2>{t('privacy.children')}</h2>
      <p>{t('privacy.children.body')}</p>
      <h2>{t('privacy.changes')}</h2>
      <p>{t('privacy.changes.body')}</p>
      <h2>{t('privacy.contact')}</h2>
      <p>
        {t('privacy.contact.body')} <Mail />.
      </p>
    </LegalPage>
  );
}

export function Terms() {
  const t = useT();
  return (
    <LegalPage title={t('legal.terms')}>
      <p>{t('terms.intro')}</p>
      <h2>{t('terms.accounts')}</h2>
      <p>{t('terms.accounts.body')}</p>
      <h2>{t('terms.tickets')}</h2>
      <ul>
        <li>{t('terms.tickets.1')}</li>
        <li>{t('terms.tickets.2')}</li>
        <li>{t('terms.tickets.3')}</li>
      </ul>
      <h2>{t('terms.organizers')}</h2>
      <p>{t('terms.organizers.body')}</p>
      <h2>{t('terms.use')}</h2>
      <p>{t('terms.use.body')}</p>
      <h2>{t('terms.liability')}</h2>
      <p>{t('terms.liability.body')}</p>
      <h2>{t('terms.changes')}</h2>
      <p>
        {t('terms.changes.body')} <Mail />.
      </p>
    </LegalPage>
  );
}

/** Account deletion page; Google Play requires a web URL for it, and the app links here too. */
export function DeleteAccount() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const t = useT();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.deleteAccount(password);
      logout();
      toast(t('delete.done'));
      navigate('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.genericError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <LegalPage title={t('delete.title')}>
      <p>{t('delete.intro')}</p>
      <ul>
        <li>{t('delete.1')}</li>
        <li>{t('delete.2')}</li>
        <li>
          {t('delete.3')} (<Link to="/privacy">{t('delete.3link')}</Link>).
        </li>
        <li>{t('delete.4')}</li>
      </ul>
      {user ? (
        <form className="legal__form stack" onSubmit={submit} noValidate>
          <p>
            {t('delete.signedInAs')} <strong>{user.email}</strong>.
          </p>
          {error && <Alert tone="error">{error}</Alert>}
          <Field label={t('delete.confirm')}>
            {(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />}
          </Field>
          <Button type="submit" variant="danger" loading={busy} disabled={!password}>
            {t('delete.submit')}
          </Button>
        </form>
      ) : (
        <Alert tone="info">
          <span>
            <Link to="/login?next=/account/delete">{t('nav.login')}</Link> {t('delete.loginPre')} <Mail /> {t('delete.loginPost')}
          </span>
        </Alert>
      )}
    </LegalPage>
  );
}
