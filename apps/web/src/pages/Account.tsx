import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { CATEGORIES, profileCompletion, type ProfileInput, type TFunction, type User } from '@starticks/shared';
import { CategoryIcon } from '../components/CategoryIcon';
import { Alert, Badge, Button, Field, Icon, Input, Textarea, useT, useToast } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { UserAvatar } from '../components/Community';
import { AppearanceSection } from '../components/Appearance';
import { LanguageSection } from '../components/LanguageSettings';
import { Opt } from '../components/Opt';
import { categoryName } from '../i18n';

const MAX_AVATAR = 5 * 1024 * 1024;
const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const BIO_MAX = 300;

type Form = { name: string; phone: string; bio: string; city: string; country: string; birthday: string; interests: string[] };

const fromUser = (u: User): Form => ({
  name: u.name ?? '',
  phone: u.phone ?? '',
  bio: u.bio ?? '',
  city: u.city ?? '',
  country: u.country ?? '',
  birthday: u.birthday ?? '',
  interests: u.interests ?? [],
});

/** Saved profile values, for saves that only change the photo. */
const savedInput = (u: User, avatarUrl?: string): ProfileInput => ({ ...fromUser(u), avatarUrl: avatarUrl ?? '' });

const latestBirthday = () => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 13);
  return d.toISOString().slice(0, 10);
};

/** What's still missing, in the same order and rule as profileCompletion(). */
function checklist(u: { name: string; emailVerified?: boolean; avatarUrl?: string; phone: string; bio: string; city: string; birthday: string; interests: string[] }, t: TFunction) {
  return [
    { key: 'name', label: t('profile.todo.name'), done: !!u.name.trim(), target: 'pf-name' },
    { key: 'email', label: t('profile.todo.email'), done: u.emailVerified !== false },
    { key: 'avatar', label: t('profile.todo.avatar'), done: !!u.avatarUrl, target: 'pf-photo' },
    { key: 'phone', label: t('profile.todo.phone'), done: !!u.phone.trim(), target: 'pf-phone' },
    { key: 'bio', label: t('profile.todo.bio'), done: !!u.bio.trim(), target: 'pf-bio' },
    { key: 'city', label: t('profile.todo.city'), done: !!u.city.trim(), target: 'pf-city' },
    { key: 'birthday', label: t('profile.todo.birthday'), done: !!u.birthday, target: 'pf-birthday' },
    { key: 'interests', label: t('profile.todo.interests'), done: u.interests.length > 0, target: 'pf-interests' },
  ];
}

/** Scrolls to a field wrapper and focuses its first control. */
function focusField(id: string, smooth = false) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
  (el.matches('input,textarea,button') ? el : el.querySelector<HTMLElement>('input,textarea,button'))?.focus({ preventScroll: true });
}

export function CompletionRing({ value, size = 76 }: { value: number; size?: number }) {
  const r = (size - 10) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="ring" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--c-surface-3)" strokeWidth={8} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={value >= 100 ? 'var(--c-teal)' : 'var(--c-yellow)'}
        strokeWidth={8}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - value / 100)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dashoffset .4s ease' }}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={size * 0.24} fontWeight={800} fill="var(--c-ink)">
        {value}%
      </text>
    </svg>
  );
}

function AvatarEditor({ user }: { user: User }) {
  const { refresh } = useAuth();
  const toast = useToast();
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const [error, setError] = useState('');

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    if (!AVATAR_TYPES.includes(file.type)) return setError(t('avatar.type'));
    if (file.size > MAX_AVATAR) return setError(t('avatar.size'));
    setPreview(URL.createObjectURL(file));
    setBusy('upload');
    try {
      const url = await api.uploadAvatar(file);
      await api.updateProfile(savedInput(user, url));
      await refresh();
      toast(t('avatar.updated'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('avatar.uploadFailed'));
    } finally {
      setPreview(null);
      setBusy(null);
    }
  }

  async function remove() {
    setError('');
    setBusy('remove');
    try {
      await api.updateProfile(savedInput(user, ''));
      await refresh();
      toast(t('avatar.removed'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('avatar.removeFailed'));
    } finally {
      setBusy(null);
    }
  }

  const src = preview ?? user.avatarUrl;
  return (
    <div className="avatar-edit" id="pf-photo">
      <button type="button" className="avatar-edit__pic" onClick={() => input.current?.click()} aria-label={src ? t('avatar.changeAria') : t('avatar.uploadAria')} disabled={!!busy}>
        <UserAvatar name={user.name} src={src} size={112} />
        <span className="avatar-edit__cam" aria-hidden="true">
          {busy === 'upload' ? <span className="spinner" /> : <Icon name="camera" size={18} />}
        </span>
      </button>
      <div className="avatar-edit__actions">
        <Button variant="secondary" size="sm" icon="upload" onClick={() => input.current?.click()} loading={busy === 'upload'}>
          {user.avatarUrl ? t('avatar.change') : t('avatar.upload')}
        </Button>
        {user.avatarUrl && (
          <Button variant="ghost" size="sm" icon="trash" onClick={remove} loading={busy === 'remove'} disabled={!!busy}>
            {t('common.remove')}
          </Button>
        )}
      </div>
      <p className="text-xs muted">{t('avatar.hint')}</p>
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <input ref={input} type="file" accept={AVATAR_TYPES.join(',')} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={pick} />
    </div>
  );
}

export function Account() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const t = useT();
  const tr = t; // `t` is shadowed by checklist items below
  const [form, setForm] = useState<Form>(() => fromUser(user!));
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = `${t('profile.title')} · Starticks`;
  }, [t]);

  const saved = useMemo(() => fromUser(user!), [user]);
  const dirty = JSON.stringify(saved) !== JSON.stringify(form);
  const live = { ...form, emailVerified: user!.emailVerified, avatarUrl: user!.avatarUrl };
  const pct = profileCompletion(live);
  const todo = checklist(live, t);
  const missing = todo.filter((t) => !t.done);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (issues[k]) setIssues(({ [k]: _drop, ...rest }) => rest);
  };
  const toggleInterest = (id: string) => set('interests', form.interests.includes(id) ? form.interests.filter((x) => x !== id) : [...form.interests, id]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError('');
    setIssues({});
    if (form.name.trim().length < 2) {
      setIssues({ name: t('profile.errName') });
      focusField('pf-name');
      return;
    }
    setBusy(true);
    try {
      await api.updateProfile({ ...form, avatarUrl: user!.avatarUrl ?? '' });
      await refresh();
      toast(t('profile.saved'));
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.issues).length) {
        setIssues(err.issues);
        focusField(`pf-${Object.keys(err.issues)[0]!.split('.')[0]}`);
      } else setError(err instanceof ApiError ? err.message : t('profile.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  const goTo = (id?: string) => id && focusField(id, true);

  return (
    <div className="container page profile">
      <div className="profile__head">
        <h1 className="page__title">{t('profile.title')}</h1>
        <p className="muted">{t('profile.intro')}</p>
      </div>

      <div className="profile__layout">
        <aside className="profile__side">
          <div className="card card--pad stack" style={{ '--gap': '20px' } as React.CSSProperties}>
            <AvatarEditor user={user!} />
            <div className="profile__who">
              <strong>{user!.name}</strong>
              <span className="text-sm muted">{user!.email}</span>
              {user!.emailVerified === false ? <Badge tone="warning">{t('profile.emailUnconfirmed')}</Badge> : <Badge tone="success">{t('profile.emailConfirmed')}</Badge>}
            </div>
          </div>

          <section className="card card--pad completion" aria-labelledby="pc-title">
            <div className="completion__top">
              <CompletionRing value={pct} />
              <div>
                <h2 id="pc-title" className="completion__title">
                  {pct >= 100 ? t('profile.isComplete') : t('profile.complete')}
                </h2>
                <p className="text-sm muted">{pct >= 100 ? t('profile.completeBody') : t('profile.stepsToGo', { count: missing.length })}</p>
              </div>
            </div>
            <div className="progress completion__bar" role="progressbar" aria-label={t('profile.completion')} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${pct}%` }} />
            </div>
            <ul className="checklist">
              {todo.map((t) => (
                <li key={t.key} className={t.done ? 'checklist__done' : undefined}>
                  <span className="checklist__mark" aria-hidden="true">
                    {t.done && <Icon name="check" size={14} />}
                  </span>
                  {t.done || !t.target ? (
                    <span>
                      {t.label}
                      <span className="sr-only">{t.done ? tr('profile.done') : tr('profile.todo')}</span>
                    </span>
                  ) : (
                    <button type="button" className="link-btn" onClick={() => goTo(t.target)}>
                      {t.label}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {dirty && pct > (user!.profileCompletion ?? 0) && <p className="text-xs muted">{t('profile.saveToUpdate')}</p>}
          </section>
        </aside>

        <form className="card card--pad profile__form" onSubmit={save} noValidate>
          {error && <Alert tone="error">{error}</Alert>}

          <fieldset className="pf-group">
            <legend>{t('profile.about')}</legend>
            <div id="pf-name"><Field label={t('profile.name')} error={issues.name}>
              {(p) => <Input {...p} autoComplete="name" value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={80} required />}
            </Field></div>
            <div id="pf-bio"><Field label={<>{t('profile.bio')}<Opt /></>} error={issues.bio} hint={`${form.bio.length}/${BIO_MAX} · ${t('profile.bioHint')}`}>
              {(p) => <Textarea {...p} rows={3} value={form.bio} onChange={(e) => set('bio', e.target.value.slice(0, BIO_MAX))} placeholder={t('profile.bioPlaceholder')} />}
            </Field></div>
            <div id="pf-birthday"><Field label={<>{t('profile.birthday')}<Opt /></>} error={issues.birthday} hint={t('profile.birthdayHint')}>
              {(p) => <Input {...p} type="date" max={latestBirthday()} min="1900-01-01" value={form.birthday} onChange={(e) => set('birthday', e.target.value)} />}
            </Field></div>
          </fieldset>

          <fieldset className="pf-group">
            <legend>{t('profile.contact')}</legend>
            <div id="pf-phone"><Field label={<>{t('profile.phone')}<Opt /></>} error={issues.phone} hint={t('profile.phoneHint')}>
              {(p) => <Input {...p} type="tel" autoComplete="tel" inputMode="tel" placeholder="+1 212 555 0100" value={form.phone} onChange={(e) => set('phone', e.target.value)} />}
            </Field></div>
            <div className="pf-row">
              <div id="pf-city"><Field label={<>{t('search.city')}<Opt /></>} error={issues.city}>
                {(p) => <Input {...p} autoComplete="address-level2" value={form.city} onChange={(e) => set('city', e.target.value)} maxLength={80} />}
              </Field></div>
              <div id="pf-country"><Field label={<>{t('profile.country')}<Opt /></>} error={issues.country}>
                {(p) => <Input {...p} autoComplete="country-name" value={form.country} onChange={(e) => set('country', e.target.value)} maxLength={80} />}
              </Field></div>
            </div>
          </fieldset>

          <fieldset className="pf-group" id="pf-interests">
            <legend>{t('profile.interests')}</legend>
            <p className="text-sm muted">{t('profile.interestsBody')}</p>
            <div className="chips chips--wrap" role="group" aria-label={t('profile.interests')}>
              {CATEGORIES.map((c) => {
                const on = form.interests.includes(c.id);
                return (
                  <button key={c.id} type="button" className="chip interest" aria-pressed={on} onClick={() => toggleInterest(c.id)}>
                    <CategoryIcon id={c.id} size={22} />
                    {categoryName(t, c.id)}
                    {on && <Icon name="check" size={14} />}
                  </button>
                );
              })}
            </div>
            {issues.interests && (
              <span className="field__error" role="alert">
                {issues.interests}
              </span>
            )}
          </fieldset>

          <div className={`savebar${dirty ? ' savebar--dirty' : ''}`}>
            <span className="text-sm muted" aria-live="polite">
              {dirty ? t('profile.unsaved') : t('profile.allSaved')}
            </span>
            <span className="spacer" />
            {dirty && (
              <Button variant="ghost" onClick={() => (setForm(saved), setIssues({}))} disabled={busy}>
                {t('common.discard')}
              </Button>
            )}
            <Button type="submit" loading={busy} disabled={!dirty}>
              {t('profile.save')}
            </Button>
          </div>
        </form>
      </div>

      <div className="settings-grid">
        <AppearanceSection />
        <LanguageSection />
      </div>

      <div className="profile__more">
        <Link to="/following" className="profile__link card">
          <Icon name="users" /> <span>{t('profile.linkFollowing')}</span> <Icon name="chevronRight" size={18} />
        </Link>
        <Link to="/support" className="profile__link card">
          <Icon name="message" /> <span>{t('profile.linkSupport')}</span> <Icon name="chevronRight" size={18} />
        </Link>
        <Link to="/account/delete" className="profile__link card profile__link--danger">
          <Icon name="trash" /> <span>{t('footer.deleteAccount')}</span> <Icon name="chevronRight" size={18} />
        </Link>
      </div>
    </div>
  );
}
