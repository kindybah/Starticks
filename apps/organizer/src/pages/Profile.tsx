import { useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '@starticks/client';
import { OrganizerProfileInput, ProfileInput, currencyName, type User } from '@starticks/shared';
import { Alert, Button, Cover, Field, Icon, Input, PageSpinner, Textarea, cx, useAsync, useToast } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { useOrgAccount } from '../useOrgAccount';
import { usePageHeader } from '../components/Shell';
import { UserAvatar } from '../components/bits';
import { VerifiedSeal, useVerificationStatus } from '../components/verification';
import { displayUrl, publicOrganizerUrl } from '../lib';
import { AppearancePanel } from '../components/Appearance';
import { LanguagePanel } from '../components/Language';
import { t, locale, currentLanguage } from '../i18n';
import { CountryPicker, CurrencyPicker } from '../components/RegionPickers';
import { currencyForCountry } from './builder-model';
import { useFeatures } from '../features';

type OrgForm = { organizerName: string; logoUrl: string; coverUrl: string; bio: string; city: string; country: string; currency: string; website: string; instagram: string; x: string; tiktok: string; facebook: string };

const fromUser = (u: User): OrgForm => {
  const p = u.organizerProfile ?? {};
  return {
    organizerName: u.organizerName ?? '',
    logoUrl: p.logoUrl ?? '',
    coverUrl: p.coverUrl ?? '',
    bio: p.bio ?? '',
    city: p.city ?? '',
    country: p.country ?? '',
    currency: p.currency ?? '',
    website: p.website ?? '',
    instagram: p.instagram ?? '',
    x: p.x ?? '',
    tiktok: p.tiktok ?? '',
    facebook: p.facebook ?? '',
  };
};

/** "@pulse", "instagram.com/pulse/" → "pulse". */
const handle = (v: string) => v.trim().replace(/^https?:\/\/(www\.)?[^/]+\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '');

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function ProfilePage() {
  usePageHeader({ title: t('profile.profile') });
  const { account, isOwn, setAccount } = useOrgAccount();
  // Team admins edit the organization's public page; wait for its account before showing the form.
  if (!account) return <PageSpinner />;
  return <ProfileForm key={account.id} orgUser={account} isOwn={isOwn} setOrgUser={setAccount} />;
}

function ProfileForm({ orgUser, isOwn, setOrgUser }: { orgUser: User; isOwn: boolean; setOrgUser: (u: User) => void }) {
  const { maintenance } = useFeatures();
  const maintTitle = maintenance ? t('maint.saving') : undefined;
  const { user, setUser } = useAuth();
  void isOwn; // personal account fields below always belong to the signed-in person
  const toast = useToast();
  const status = useVerificationStatus();
  const page = useAsync(() => api.organizerPage(orgUser.id), [orgUser.id]);

  const [org, setOrg] = useState<OrgForm>(() => fromUser(orgUser));
  const [orgSaved, setOrgSaved] = useState(() => JSON.stringify(fromUser(orgUser)));
  const [orgIssues, setOrgIssues] = useState<Record<string, string>>({});
  const [orgBusy, setOrgBusy] = useState(false);
  const [orgError, setOrgError] = useState('');

  const [acct, setAcct] = useState({ name: user!.name, avatarUrl: user!.avatarUrl ?? '' });
  const [acctIssues, setAcctIssues] = useState<Record<string, string>>({});
  const [acctBusy, setAcctBusy] = useState(false);
  const acctDirty = acct.name !== user!.name || acct.avatarUrl !== (user!.avatarUrl ?? '');
  const orgDirty = JSON.stringify(org) !== orgSaved;

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!orgDirty && !acctDirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [orgDirty, acctDirty]);

  // Like the event builder: the default currency follows the default country until it's picked by hand.
  const [currencyManual, setCurrencyManual] = useState(() => !!org.currency && org.currency !== (org.country ? currencyForCountry(org.country) : ''));
  const setCountry = (c: string) => {
    setO('country', c);
    if (!currencyManual) setO('currency', currencyForCountry(c));
  };

  const setO = (k: keyof OrgForm, v: string) => {
    setOrg((o) => ({ ...o, [k]: v }));
    if (orgIssues[k]) setOrgIssues(({ [k]: _x, ...rest }) => rest);
  };

  async function saveOrg(e?: FormEvent) {
    e?.preventDefault();
    const body = { ...org, instagram: handle(org.instagram), x: handle(org.x), tiktok: handle(org.tiktok) };
    const r = OrganizerProfileInput.safeParse(body);
    if (!r.success) {
      const next: Record<string, string> = {};
      for (const i of r.error.issues) next[String(i.path[0])] ??= i.message;
      setOrgIssues(next);
      requestAnimationFrame(() => document.querySelector<HTMLElement>('.orgform [aria-invalid="true"]')?.focus());
      return;
    }
    setOrgBusy(true);
    setOrgError('');
    try {
      const u = await api.organizer.updateProfile(body);
      setOrgUser(u);
      const f = fromUser(u);
      setOrg(f);
      setOrgSaved(JSON.stringify(f));
      toast(t('profile.publicPageUpdated'));
    } catch (err) {
      if (err instanceof ApiError) {
        setOrgIssues(err.issues);
        setOrgError(err.message);
      } else setOrgError(t('common.somethingWentWrongPlease'));
    } finally {
      setOrgBusy(false);
    }
  }

  async function saveAcct(e?: FormEvent) {
    e?.preventDefault();
    const u = user!;
    // PATCH /me/profile replaces the whole personal profile, so send everything we know.
    const body = { name: acct.name, avatarUrl: acct.avatarUrl, phone: u.phone ?? '', bio: u.bio ?? '', city: u.city ?? '', country: u.country ?? '', birthday: u.birthday ?? '', interests: u.interests ?? [] };
    const r = ProfileInput.safeParse(body);
    if (!r.success) {
      const next: Record<string, string> = {};
      for (const i of r.error.issues) next[String(i.path[0])] ??= i.message;
      setAcctIssues(next);
      return;
    }
    setAcctBusy(true);
    try {
      const next = await api.updateProfile(body as ProfileInput);
      setUser(next);
      setAcct({ name: next.name, avatarUrl: next.avatarUrl ?? '' });
      setAcctIssues({});
      toast(t('profile.accountUpdated'));
    } catch (err) {
      if (err instanceof ApiError) setAcctIssues({ ...err.issues, _: err.message });
      else setAcctIssues({ _: t('common.somethingWentWrongPlease') });
    } finally {
      setAcctBusy(false);
    }
  }

  const url = publicOrganizerUrl(orgUser.id);

  return (
    <div className="profile-grid">
      <div className="stack" style={{ '--gap': '20px', minWidth: 0 } as React.CSSProperties}>
        <form className="card panel orgform" onSubmit={saveOrg} noValidate aria-labelledby="org-title">
          <header className="orghead">
            <div>
              <h2 id="org-title">{t('profile.publicOrganizerPage')}</h2>
              <p className="muted">{t('profile.whatAttendeesSeeWhen')}</p>
            </div>
            <a href={url} target="_blank" rel="noreferrer" className="btn btn--secondary btn--sm">
              <Icon name="external" size={16} /> {t('common.viewPublicPage')}
            </a>
          </header>
          {orgError && <Alert tone="error">{orgError}</Alert>}
          <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
            <Field label={t('common.organizerName')} error={orgIssues.organizerName} hint={t('profile.shownEveryEventPage')}>
              {(p) => <Input {...p} value={org.organizerName} maxLength={80} onChange={(e) => setO('organizerName', e.target.value)} />}
            </Field>

            <div className="imgpair">
              <ImagePicker kind="logo" label={t('profile.logo')} hint={t('profile.squareLeast400400')} url={org.logoUrl} name={org.organizerName} error={orgIssues.logoUrl} onChange={(u) => setO('logoUrl', u)} />
              <ImagePicker kind="cover" label={t('profile.coverImage')} hint={t('profile.wideAbout1600600')} url={org.coverUrl} name={org.organizerName} seed={orgUser.id} error={orgIssues.coverUrl} onChange={(u) => setO('coverUrl', u)} />
            </div>

            <Field label={t('profile.bio')} optional error={orgIssues.bio} hint={t('profile.length1000WhatKind', { length: org.bio.length })}>
              {(p) => <Textarea {...p} rows={4} maxLength={1000} value={org.bio} onChange={(e) => setO('bio', e.target.value)} placeholder={t('profile.rooftopPartiesLateNight')} />}
            </Field>
            <div className="grid2">
              <Field label={t('common.city')} optional error={orgIssues.city}>
                {(p) => <Input {...p} value={org.city} maxLength={80} onChange={(e) => setO('city', e.target.value)} placeholder={t('profile.eGChicago')} autoComplete="address-level2" />}
              </Field>
              <Field label={t('profile.website')} optional error={orgIssues.website}>
                {(p) => <Input {...p} type="url" inputMode="url" value={org.website} onChange={(e) => setO('website', e.target.value)} placeholder="https://" />}
              </Field>
            </div>

            <div className="grid2">
              <Field label={t('money.defaultCountry')} optional error={orgIssues.country} hint={t('money.defaultCountryHint')}>
                {(p) => <CountryPicker field={p} value={org.country} onChange={setCountry} />}
              </Field>
              <Field
                label={t('money.defaultCurrency')}
                optional
                error={orgIssues.currency}
                hint={org.currency ? t('money.defaultCurrencyHint', { name: currencyName(org.currency, currentLanguage()) }) : t('money.defaultCurrencyHintEmpty')}
              >
                {(p) => (
                  <CurrencyPicker
                    field={p}
                    value={org.currency}
                    onChange={(c) => {
                      setCurrencyManual(true);
                      setO('currency', c);
                    }}
                  />
                )}
              </Field>
            </div>

            <fieldset className="socials">
              <legend className="field__label">{t('profile.socialLinks')}</legend>
              <div className="grid2">
                <Social label="Instagram" prefix="@" value={org.instagram} error={orgIssues.instagram} onChange={(v) => setO('instagram', v)} />
                <Social label="X" prefix="@" value={org.x} error={orgIssues.x} onChange={(v) => setO('x', v)} />
                <Social label={t('profile.tiktok')} prefix="@" value={org.tiktok} error={orgIssues.tiktok} onChange={(v) => setO('tiktok', v)} />
                <Social label="Facebook" prefix="fb.com/" value={org.facebook} error={orgIssues.facebook} onChange={(v) => setO('facebook', v)} max={120} />
              </div>
            </fieldset>
          </div>
          <footer className="formfoot">
            <span className="text-xs muted">{orgDirty ? t('common.unsavedChanges') : t('common.allChangesSaved')}</span>
            <span className="spacer" />
            <Button variant="ghost" disabled={!orgDirty || orgBusy} onClick={() => { setOrg(JSON.parse(orgSaved) as OrgForm); setOrgIssues({}); }}>
              {t('profile.discard')}
            </Button>
            <Button type="submit" loading={orgBusy} disabled={!orgDirty || maintenance} title={maintTitle}>
              {t('profile.savePublicPage')}
            </Button>
          </footer>
        </form>

        <form className="card panel" onSubmit={saveAcct} noValidate aria-labelledby="acct-title">
          <header>
            <h2 id="acct-title">{t('profile.account')}</h2>
            <p className="muted">{t('profile.personalNamePhotoStarticks')}</p>
          </header>
          {acctIssues._ && <Alert tone="error">{acctIssues._}</Alert>}
          <div className="acctrow">
            <ImagePicker kind="avatar" label={t('profile.photo')} url={acct.avatarUrl} name={acct.name} error={acctIssues.avatarUrl} onChange={(u) => setAcct((a) => ({ ...a, avatarUrl: u }))} />
            <div className="stack" style={{ '--gap': '16px', flex: 1, minWidth: 0 } as React.CSSProperties}>
              <Field label={t('common.name')} error={acctIssues.name}>
                {(p) => <Input {...p} value={acct.name} maxLength={80} autoComplete="name" onChange={(e) => setAcct((a) => ({ ...a, name: e.target.value }))} />}
              </Field>
              <Field label={t('common.email')} hint={t('profile.contactSupportChangeEmail')}>
                {(p) => <Input {...p} value={user!.email} readOnly disabled />}
              </Field>
            </div>
          </div>
          <footer className="formfoot">
            <span className="spacer" />
            <Button type="submit" loading={acctBusy} disabled={!acctDirty || maintenance} title={maintTitle}>
              {t('profile.saveAccount')}
            </Button>
          </footer>
        </form>

        <AppearancePanel />
        <LanguagePanel />
      </div>

      <aside className="profile-preview" aria-label={t('profile.publicPagePreview')}>
        <span className="eyebrow">{t('common.livePreview')}</span>
        <PreviewCard form={org} id={orgUser.id} verified={status === 'approved'} followers={page.data?.organizer.followers} rating={page.data?.organizer.rating} />
        <p className="text-xs muted">{t('profile.howTopPublicPage')}</p>
      </aside>
    </div>
  );
}

function Social({ label, prefix, value, error, onChange, max = 60 }: { label: string; prefix: string; value: string; error?: string; onChange: (v: string) => void; max?: number }) {
  return (
    <Field label={label} optional error={error}>
      {(p) => (
        <div className={cx('prefixed', error && 'is-error')}>
          <span aria-hidden="true">{prefix}</span>
          <input {...p} className="input" value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} autoCapitalize="none" spellCheck={false} />
        </div>
      )}
    </Field>
  );
}

function ImagePicker({ kind, label, hint, url, name, seed, error, onChange }: { kind: 'logo' | 'cover' | 'avatar'; label: string; hint?: string; url: string; name: string; seed?: string; error?: string; onChange: (u: string) => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState('');

  async function upload(f?: File) {
    if (!f) return;
    if (!IMAGE_TYPES.includes(f.type)) return setErr(t('common.useJpgPngWebp'));
    if (f.size > 5 * 1024 * 1024) return setErr(t('common.imageOver5Mb'));
    setErr('');
    setBusy(true);
    try {
      onChange(await api.uploadAvatar(f));
      toast(t('profile.labelUploadedSavePublish', { label }), 'info');
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('common.uploadFailed'));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }
  const dnd = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setDrag(true);
    },
    onDragLeave: () => setDrag(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setDrag(false);
      void upload(e.dataTransfer.files[0]);
    },
  };

  let art: ReactNode;
  if (kind === 'cover') art = <Cover src={displayUrl(url) || undefined} alt="" seed={seed ?? name} ratio="8 / 3" />;
  else art = <UserAvatar name={name || '?'} url={url || undefined} size={kind === 'avatar' ? 88 : 96} square={kind === 'logo'} />;

  return (
    <div className={cx('imgpick', `imgpick--${kind}`)}>
      <span className="field__label">{label}</span>
      <button type="button" className={cx('imgpick__art', drag && 'is-drag', (err || error) && 'is-error')} onClick={() => input.current?.click()} aria-label={url ? t('profile.changeImage', { label: label.toLowerCase() }) : t('profile.uploadImage', { label: label.toLowerCase() })} {...dnd}>
        {art}
        <span className="imgpick__overlay" aria-hidden="true">
          {busy ? <span className="spinner" /> : <Icon name="camera" size={20} />}
        </span>
      </button>
      <div className="imgpick__actions">
        <Button size="sm" variant="secondary" icon="upload" loading={busy} onClick={() => input.current?.click()}>
          {url ? t('common.replace') : t('common.upload')}
        </Button>
        {url && (
          <Button size="sm" variant="ghost" icon="trash" onClick={() => onChange('')} aria-label={t('profile.removeTolowercase', { toLowerCase: label.toLowerCase() })} />
        )}
      </div>
      {hint && !(err || error) && <span className="field__hint">{t('profile.hintJpgPngWebp', { hint })}</span>}
      {(err || error) && (
        <span className="field__error" role="alert">
          {err || error}
        </span>
      )}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void upload(e.target.files?.[0])} />
    </div>
  );
}

function PreviewCard({ form, id, verified, followers, rating }: { form: OrgForm; id: string; verified: boolean; followers?: number; rating?: { average: number; count: number } }) {
  const links = [
    form.website && { icon: 'globe' as const, label: form.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') },
    form.instagram && { icon: 'camera' as const, label: `@${handle(form.instagram)}` },
    form.x && { icon: 'message' as const, label: t('profile.handleX', { handle: handle(form.x) }) },
    form.tiktok && { icon: 'spark' as const, label: t('profile.handleTiktok', { handle: handle(form.tiktok) }) },
    form.facebook && { icon: 'users' as const, label: 'Facebook' },
  ].filter(Boolean) as { icon: 'globe' | 'camera' | 'message' | 'spark' | 'users'; label: string }[];
  return (
    <div className="opreview">
      <Cover src={displayUrl(form.coverUrl) || undefined} alt="" seed={id} ratio="8 / 3" />
      <div className="opreview__body">
        <span className="opreview__logo">
          <UserAvatar name={form.organizerName || '?'} url={form.logoUrl || undefined} size={72} square />
        </span>
        <h3 className="opreview__name">
          <span className="truncate">{form.organizerName || t('profile.organizerName')}</span>
          {verified && <VerifiedSeal size={18} />}
        </h3>
        <p className="opreview__meta text-sm muted">
          {[form.city, followers !== undefined && t('profile.followers', { count: followers, n: followers.toLocaleString(locale()) }), rating?.count ? `★ ${rating.average.toFixed(1)} (${rating.count})` : null].filter(Boolean).join(' · ') || t('profile.addCityHelpLocals')}
        </p>
        <div className="opreview__cta" aria-hidden="true">
          <span className="btn btn--primary btn--sm">
            <Icon name="plus" size={16} /> {t('profile.follow')}
          </span>
        </div>
        <p className={cx('opreview__bio text-sm', !form.bio && 'muted')}>{form.bio || t('profile.bioAppearsHereTell')}</p>
        {links.length > 0 && (
          <ul className="opreview__links">
            {links.map((l) => (
              <li key={l.label}>
                <Icon name={l.icon} size={14} /> <span className="truncate">{l.label}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
