import { useState, type FormEvent } from 'react';
import { ApiError } from '@starticks/client';
import type { AdminUser, AdminUserPatch } from '@starticks/shared';
import { Alert, Avatar, Badge, Button, Field, Icon, Input, Modal, Select } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { t } from '../i18n';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Form {
  name: string;
  email: string;
  emailVerified: boolean;
  organizerName: string;
  role: 'user' | 'admin';
  suspended: boolean;
}
const formOf = (u: AdminUser): Form => ({
  name: u.name,
  email: u.email,
  emailVerified: !!u.emailVerified,
  organizerName: u.organizerName ?? '',
  role: u.role === 'admin' ? 'admin' : 'user',
  suspended: !!u.suspended,
});

/**
 * Admin → Users → Manage: edit the profile, set or reset the password, and delete the account.
 * Deleting closes this dialog and asks for confirmation in the page's own dialog (`onDelete`).
 */
export function ManageUser({ user, me, onClose, onSaved, onDelete }: { user: AdminUser | null; me: string; onClose: () => void; onSaved: (u: AdminUser) => void; onDelete: (u: AdminUser) => void }) {
  return (
    <Modal open={!!user} onClose={onClose} title={user ? t('manage.title', { name: user.name }) : ''} width={640}>
      {user && <ManageBody key={user.id} user={user} isMe={user.id === me} onSaved={onSaved} onDelete={onDelete} />}
    </Modal>
  );
}

function ManageBody({ user, isMe, onSaved, onDelete }: { user: AdminUser; isMe: boolean; onSaved: (u: AdminUser) => void; onDelete: (u: AdminUser) => void }) {
  return (
    <div className="manage">
      <div className="manage__who">
        <Avatar name={user.name} size={44} />
        <div>
          <strong>
            {user.name} {isMe && <span className="muted text-xs">{t('common.you')}</span>}
          </strong>
          <div className="muted text-sm">{user.email}</div>
        </div>
        <span className="spacer" />
        <span className="row" style={{ gap: 6 }}>
          {user.role === 'admin' && <Badge tone="brand">{t('common.admin')}</Badge>}
          {user.isDemo && <Badge tone="warning">{t('common.demo')}</Badge>}
          {user.suspended && (
            <Badge tone="danger" dot>
              {t('users.suspended')}
            </Badge>
          )}
        </span>
      </div>
      <EditSection user={user} isMe={isMe} onSaved={onSaved} />
      <PasswordSection user={user} isMe={isMe} />
      <DangerSection user={user} isMe={isMe} onDelete={onDelete} />
    </div>
  );
}

function EditSection({ user, isMe, onSaved }: { user: AdminUser; isMe: boolean; onSaved: (u: AdminUser) => void }) {
  const [form, setForm] = useState<Form>(() => formOf(user));
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const base = formOf(user);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setIssues((i) => ({ ...i, [k]: '' }));
    setSaved(false);
  };

  const patch: AdminUserPatch = {};
  if (form.name.trim() !== base.name) patch.name = form.name.trim();
  if (form.email.trim().toLowerCase() !== base.email.toLowerCase()) patch.email = form.email.trim().toLowerCase();
  if (form.emailVerified !== base.emailVerified) patch.emailVerified = form.emailVerified;
  if (form.organizerName.trim() !== base.organizerName) patch.organizerName = form.organizerName.trim() || null;
  if (form.role !== base.role) patch.role = form.role;
  if (form.suspended !== base.suspended) patch.suspended = form.suspended;
  const dirty = Object.keys(patch).length > 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const bad: Record<string, string> = {};
    if (patch.name !== undefined && patch.name.length < 2) bad.name = t('manage.nameTooShort');
    if (patch.email !== undefined && !EMAIL.test(patch.email)) bad.email = t('manage.emailInvalid');
    if (patch.organizerName && patch.organizerName.length < 2) bad.organizerName = t('manage.organizerTooShort');
    setIssues(bad);
    setError('');
    if (Object.keys(bad).length || !dirty) return;
    setBusy(true);
    try {
      const updated = await api.admin.updateUser(user.id, patch);
      onSaved({ ...updated, eventsCount: user.eventsCount });
      setForm(formOf({ ...updated, eventsCount: user.eventsCount }));
      setSaved(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.issues.email) {
        setIssues({ email: t('manage.emailInUse') });
      } else if (err instanceof ApiError && Object.keys(err.issues).length) {
        setIssues(err.issues);
        setError(errorMessage(err));
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="manage__section" aria-labelledby="manage-edit">
      <h3 id="manage-edit" className="manage__title">
        <Icon name="edit" size={18} /> {t('manage.editTitle')}
      </h3>
      <form className="stack" style={{ '--gap': '14px' } as React.CSSProperties} onSubmit={submit} noValidate>
        <div className="manage__grid">
          <Field label={t('manage.name')} error={issues.name}>
            {(p) => <Input {...p} value={form.name} maxLength={80} autoComplete="off" onChange={(e) => set('name', e.target.value)} />}
          </Field>
          <Field label={t('common.email')} error={issues.email} hint={t('manage.emailHint')}>
            {(p) => <Input {...p} type="email" value={form.email} autoComplete="off" onChange={(e) => set('email', e.target.value)} />}
          </Field>
          <Field label={t('users.organizerProfile')} optional error={issues.organizerName} hint={t('manage.organizerHint')}>
            {(p) => <Input {...p} value={form.organizerName} maxLength={80} autoComplete="off" onChange={(e) => set('organizerName', e.target.value)} />}
          </Field>
          <Field label={t('users.role')} hint={isMe ? t('manage.selfRoleHint') : undefined}>
            {(p) => (
              <Select {...p} value={form.role} disabled={isMe} onChange={(e) => set('role', e.target.value as Form['role'])}>
                <option value="user">{t('users.user')}</option>
                <option value="admin">{t('common.admin')}</option>
              </Select>
            )}
          </Field>
        </div>
        <div className="manage__checks">
          <label className="check">
            <input type="checkbox" checked={form.emailVerified} onChange={(e) => set('emailVerified', e.target.checked)} />
            <span>{t('manage.emailVerified')}</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={form.suspended} disabled={isMe} onChange={(e) => set('suspended', e.target.checked)} />
            <span>
              {t('manage.suspended')}
              <small className="checklist__hint">{t('manage.suspendedHint')}</small>
            </span>
          </label>
        </div>
        {form.role === 'admin' && base.role !== 'admin' && <Alert tone="warning">{t('users.emailAbleManageEvery', { email: form.email })}</Alert>}
        {error && <Alert tone="error">{error}</Alert>}
        {saved && !dirty && (
          <Alert tone="info">
            <Icon name="check" size={18} /> {t('manage.saved')}
          </Alert>
        )}
        <div className="row manage__actions">
          <Button type="submit" loading={busy} disabled={!dirty}>
            {t('manage.saveChanges')}
          </Button>
          {dirty && (
            <Button variant="ghost" onClick={() => { setForm(base); setIssues({}); setError(''); }} disabled={busy}>
              {t('common.discard')}
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}

function PasswordSection({ user, isMe }: { user: AdminUser; isMe: boolean }) {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [signOut, setSignOut] = useState(true);
  const [issue, setIssue] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState<'set' | 'reset' | null>(null);

  const setNew = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setDone('');
    if (password.length < 8) return setIssue(t('manage.passwordTooShort'));
    setIssue('');
    setBusy('set');
    try {
      const r = await api.admin.setUserPassword(user.id, { password, signOutEverywhere: signOut });
      setPassword('');
      setShow(false);
      setDone(r.signedOut ? t('manage.passwordSetSignedOut', { name: user.name }) : t('manage.passwordSetKept', { name: user.name }));
    } catch (err) {
      if (err instanceof ApiError && err.issues.password) setIssue(t('manage.passwordTooShort'));
      else setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const sendReset = async () => {
    setError('');
    setDone('');
    setBusy('reset');
    try {
      await api.admin.setUserPassword(user.id, { sendResetEmail: true });
      setDone(t('manage.resetSent', { email: user.email }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="manage__section" aria-labelledby="manage-pw">
      <h3 id="manage-pw" className="manage__title">
        <Icon name="lock" size={18} /> {t('manage.passwordTitle')}
      </h3>
      <form className="stack" style={{ '--gap': '12px' } as React.CSSProperties} onSubmit={setNew} noValidate>
        <Field label={t('manage.newPassword')} error={issue} hint={t('manage.passwordHint')}>
          {(p) => (
            <div className="pwfield">
              <Input {...p} type={show ? 'text' : 'password'} value={password} autoComplete="new-password" onChange={(e) => { setPassword(e.target.value); setIssue(''); setDone(''); }} />
              <button type="button" className="pwfield__toggle" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? t('forgotPassword.hidePassword') : t('forgotPassword.showPassword')}>
                <Icon name="eye" size={18} />
              </button>
            </div>
          )}
        </Field>
        <label className="check">
          <input type="checkbox" checked={signOut} onChange={(e) => setSignOut(e.target.checked)} />
          <span>
            {t('manage.signOutEverywhere')}
            <small className="checklist__hint">{isMe && signOut ? t('manage.signOutSelfHint') : t('manage.signOutHint')}</small>
          </span>
        </label>
        <div className="row manage__actions">
          <Button type="submit" variant="secondary" icon="lock" loading={busy === 'set'} disabled={!!busy || !password}>
            {t('manage.setPassword')}
          </Button>
          <span className="muted text-sm">{t('manage.or')}</span>
          <Button variant="ghost" icon="mail" loading={busy === 'reset'} disabled={!!busy} onClick={sendReset}>
            {t('manage.emailResetCode')}
          </Button>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        {done && (
          <Alert tone="info">
            <Icon name="check" size={18} />
            <span>{done}</span>
          </Alert>
        )}
      </form>
    </section>
  );
}

function DangerSection({ user, isMe, onDelete }: { user: AdminUser; isMe: boolean; onDelete: (u: AdminUser) => void }) {
  const blocked = isMe ? t('manage.deleteSelf') : user.role === 'admin' ? t('manage.deleteAdminFirst') : '';
  return (
    <section className="manage__section manage__danger" aria-labelledby="manage-danger">
      <h3 id="manage-danger" className="manage__title">
        <Icon name="trash" size={18} /> {t('manage.dangerTitle')}
      </h3>
      <div className="manage__dangerrow">
        <div>
          <strong>{t('manage.deleteAccount')}</strong>
          <p className="muted text-sm">{t('manage.deleteSummary')}</p>
        </div>
        <Button variant="danger" icon="trash" disabled={!!blocked} onClick={() => onDelete(user)}>
          {t('manage.deleteAccount')}
        </Button>
      </div>
      {blocked && <p className="text-sm manage__blocked">{blocked}</p>}
    </section>
  );
}

/** Body of the delete confirmation (shown by the Users page). */
export function DeleteExplainer({ user }: { user: AdminUser }) {
  return (
    <div className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
      <p>{t('manage.deleteIntro', { name: user.name, email: user.email })}</p>
      <div className="manage__lists">
        <div>
          <strong className="text-sm">{t('manage.deletedTitle')}</strong>
          <ul className="text-sm">
            <li>{t('manage.deleted1')}</li>
            <li>{t('manage.deleted2')}</li>
            <li>{t('manage.deleted3')}</li>
          </ul>
        </div>
        <div>
          <strong className="text-sm">{t('manage.keptTitle')}</strong>
          <ul className="text-sm">
            <li>{t('manage.kept1')}</li>
            <li>{t('manage.kept2')}</li>
          </ul>
        </div>
      </div>
      <p className="muted text-sm">{t('manage.deleteBlockedRule')}</p>
    </div>
  );
}

/** Turns the API's delete refusals into translated messages. */
export function deleteErrorMessage(e: unknown, u: AdminUser): string {
  if (e instanceof ApiError && e.status === 409) {
    const n = Number(/(\d+)/.exec(e.message)?.[1] ?? 1);
    return t('manage.deleteBlockedSales', { count: n, name: u.name });
  }
  if (e instanceof ApiError && e.status === 400) return /admin/i.test(e.message) ? t('manage.deleteAdminFirst') : t('manage.deleteSelf');
  return errorMessage(e);
}
