import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { AD_CHANNELS, PACKAGE_FEATURES, allocatePackage, type AdChannel, type AdPackage, type AdPackageInput, type PackageFeature } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, Skeleton, Textarea, useAsync, useToast } from '@starticks/ui';
import { api } from '../../api';
import { TableSkeleton } from '../../components/bits';
import { dateTime, money } from '../../lib';
import { Affix, AdsHead, CHANNEL_LABEL, ChannelMark, LoadError, PermButton, dollars, parseCents, usePerms } from './common';
import { t as tr, locale } from '../../i18n';

const FEATURE_LABEL: Record<PackageFeature, string> = {
  get marketplace() { return tr('adsPackages.starticksPlacements'); },
  get social() { return tr('adsPackages.facebookInstagram'); },
  get experiments() { return tr('adsPackages.creativeExperiments'); },
  get suggestions() { return tr('adsPackages.optimisationSuggestions'); },
  get managed_review() { return tr('adsPackages.managedReview'); },
  get priority_support() { return tr('adsPackages.prioritySupport'); },
};

const total = (p: Pick<AdPackageInput, 'starticksMediaCents' | 'metaMediaCents' | 'feeCents'>) => p.starticksMediaCents + p.metaMediaCents + p.feeCents;

function PriceCell({ p }: { p: AdPackage }) {
  return (
    <>
      {p.pricing === 'from' && <span className="muted text-xs">{tr('adsPackages.from')}{' '}</span>}
      <strong>{money(p.priceCents)}</strong>
    </>
  );
}

/* ------------------------------------------------------------------ list */

export function AdsPackages() {
  const { data, error, reload } = useAsync(() => api.admin.ads.packages(), []);
  const nav = useNavigate();
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of data?.versions ?? []) m.set(v.key, (m.get(v.key) ?? 0) + 1);
    return m;
  }, [data]);

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead
        title={tr('adsPackages.packages')}
        sub="What organizers can buy. Editing a package saves a new version; campaigns already purchased keep the snapshot they bought."
        actions={
          <PermButton perm="finance" icon="plus" onClick={() => nav('/ads/packages/new')}>
            {tr('adsPackages.newPackage')}
          </PermButton>
        }
      />
      {error && <LoadError what="packages" error={error} reload={reload} />}
      {!data && !error && <TableSkeleton rows={4} />}
      {data && (
        <section className="card">
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>{tr('adsPackages.package')}</th>
                  <th>{tr('adsPackages.version')}</th>
                  <th className="num">{tr('adsPackages.price')}</th>
                  <th className="num">{tr('adsPackages.starticksMedia')}</th>
                  <th className="num">{tr('adsPackages.metaMedia')}</th>
                  <th className="num">{tr('adsPackages.fee')}</th>
                  <th>{tr('common.channels')}</th>
                  <th>{tr('adsPackages.days')}</th>
                  <th>{tr('common.unusedMedia')}</th>
                  <th>{tr('adsPackages.saved')}</th>
                  <th aria-label={tr('common.actions')} />
                </tr>
              </thead>
              <tbody>
                {data.latest.length === 0 && (
                  <tr>
                    <td colSpan={11}>
                      <EmptyState icon="ticket" title={tr('adsPackages.noPackages')} />
                    </td>
                  </tr>
                )}
                {data.latest.map((p) => (
                  <tr key={p.id} className={p.active ? '' : 'is-muted'}>
                    <td>
                      <Link to={`/ads/packages/${p.key}`} className="rowlink">
                        <strong>{p.name}</strong>
                      </Link>
                      <div className="muted text-xs">
                        <code className="code">{p.key}</code> {!p.active && <Badge>{tr('common.hidden')}</Badge>}
                      </div>
                    </td>
                    <td className="nowrap">
                      v{p.version} <span className="muted text-xs">{tr('adsPackages.of')}{' '}{counts.get(p.key) ?? 1}</span>
                    </td>
                    <td className="num nowrap">
                      <PriceCell p={p} />
                    </td>
                    <td className="num">{money(p.starticksMediaCents)}</td>
                    <td className="num">{money(p.metaMediaCents)}</td>
                    <td className="num">{money(p.feeCents)}</td>
                    <td>
                      <span className="row" style={{ gap: 4 }}>
                        {p.channels.map((c) => (
                          <span key={c} title={CHANNEL_LABEL[c]}>
                            <ChannelMark channel={c} size={20} />
                            <span className="sr-only">{CHANNEL_LABEL[c]}</span>
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className="nowrap">
                      {p.minDays}–{p.maxDays}
                    </td>
                    <td>{p.unusedMedia === 'refund' ? tr('common.refund') : tr('common.credit')}</td>
                    <td className="nowrap text-sm">
                      {dateTime(p.createdAt)}
                      <div className="muted text-xs">{p.createdBy}</div>
                    </td>
                    <td className="actions-cell">
                      <Link to={`/ads/packages/${p.key}`} className="btn btn--secondary btn--sm">
                        {tr('adsPackages.open')}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ editor */

interface Form {
  key: string;
  name: string;
  description: string;
  pricing: 'fixed' | 'from';
  starticks: string;
  meta: string;
  fee: string;
  sBps: string;
  mBps: string;
  fBps: string;
  maxPrice: string;
  channels: AdChannel[];
  features: PackageFeature[];
  minDays: string;
  maxDays: string;
  unusedMedia: 'refund' | 'credit';
  termsText: string;
  active: boolean;
  position: string;
  reason: string;
}

const toForm = (p?: AdPackage): Form => ({
  key: p?.key ?? '',
  name: p?.name ?? '',
  description: p?.description ?? '',
  pricing: p?.pricing ?? 'fixed',
  starticks: dollars(p?.starticksMediaCents ?? 0),
  meta: dollars(p?.metaMediaCents ?? 0),
  fee: dollars(p?.feeCents ?? 0),
  sBps: String((p?.scaling?.starticksBps ?? 1500) / 100),
  mBps: String((p?.scaling?.metaBps ?? 7000) / 100),
  fBps: String((p?.scaling?.feeBps ?? 1500) / 100),
  maxPrice: p?.maxPriceCents ? dollars(p.maxPriceCents) : '',
  channels: p?.channels ?? ['starticks'],
  features: p?.features ?? ['marketplace'],
  minDays: String(p?.minDays ?? 3),
  maxDays: String(p?.maxDays ?? 30),
  unusedMedia: p?.unusedMedia ?? 'refund',
  termsText: p?.termsText ?? '',
  active: p?.active ?? true,
  position: String(p?.position ?? 10),
  reason: '',
});

const int = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);
const pctToBps = (s: string) => (/^\d+(\.\d{0,2})?$/.test(s.trim()) ? Math.round(Number(s.trim()) * 100) : NaN);

function fromForm(f: Form): { value: AdPackageInput | null; errors: Record<string, string>; warnings: string[] } {
  const errors: Record<string, string> = {};
  const warnings: string[] = [];
  const starticksMediaCents = parseCents(f.starticks);
  const metaMediaCents = parseCents(f.meta);
  const feeCents = parseCents(f.fee);
  const minDays = int(f.minDays);
  const maxDays = int(f.maxDays);
  const position = int(f.position);
  if (!/^[a-z0-9_]{3,40}$/.test(f.key)) errors.key = tr('adsPackages.use340Lowercase');
  if (f.name.trim().length < 2 || f.name.trim().length > 60) errors.name = tr('adsPackages.enterName260');
  if (f.description.trim().length > 400) errors.description = tr('adsPackages.keepUnder400Characters');
  if (!(starticksMediaCents >= 0)) errors.starticksMediaCents = tr('adsPackages.enterAmountEG');
  if (!(metaMediaCents >= 0)) errors.metaMediaCents = tr('adsPackages.enterAmountEG2');
  if (!(feeCents >= 0)) errors.feeCents = tr('adsPackages.enterAmountEG3');
  const sum = (starticksMediaCents || 0) + (metaMediaCents || 0) + (feeCents || 0);
  if (!errors.starticksMediaCents && !errors.metaMediaCents && !errors.feeCents && sum <= 0) errors.feeCents = tr('adsPackages.packagePriceCant0');
  let scaling: AdPackageInput['scaling'];
  let maxPriceCents: number | undefined;
  if (f.pricing === 'from') {
    const s = { starticksBps: pctToBps(f.sBps), metaBps: pctToBps(f.mBps), feeBps: pctToBps(f.fBps) };
    if ([s.starticksBps, s.metaBps, s.feeBps].some((x) => !(x >= 0 && x <= 10_000))) errors.scaling = tr('adsPackages.enterPercentages0100');
    else if (s.starticksBps + s.metaBps + s.feeBps !== 10_000) errors.scaling = tr('adsPackages.splitTotal', { now: ((s.starticksBps + s.metaBps + s.feeBps) / 100).toLocaleString(locale()) });
    scaling = s;
    if (f.maxPrice.trim()) {
      maxPriceCents = parseCents(f.maxPrice);
      if (!(maxPriceCents >= 0)) errors.maxPriceCents = tr('adsPackages.enterAmountLeaveEmpty');
      else if (maxPriceCents < sum) errors.maxPriceCents = tr('adsPackages.maximumBelowBasePrice', { sum: money(sum) });
    }
  }
  if (!f.channels.length) errors.channels = tr('adsPackages.pickLeastOneChannel');
  if (!(minDays >= 1 && minDays <= 90)) errors.minDays = tr('adsPackages.190Days');
  if (!(maxDays >= 1 && maxDays <= 120)) errors.maxDays = tr('adsPackages.1120Days');
  else if (minDays >= 1 && maxDays < minDays) errors.maxDays = tr('adsPackages.mustLeastMinimum');
  if (f.termsText.trim().length < 20) errors.termsText = tr('adsPackages.termsNeedLeast20');
  if (f.termsText.trim().length > 5000) errors.termsText = tr('adsPackages.keepTermsUnder5');
  if (!(position >= 0 && position <= 100)) errors.position = tr('adsPackages.0100');

  const meta = f.channels.some((c) => c !== 'starticks');
  if (metaMediaCents > 0 && !meta) warnings.push(tr('adsPackages.metaMediaSetBut'));
  if (meta && !(metaMediaCents > 0) && !(f.pricing === 'from' && (scaling?.metaBps ?? 0) > 0)) warnings.push(tr('adsPackages.facebookInstagramChannelBut'));
  if (starticksMediaCents > 0 && !f.channels.includes('starticks')) warnings.push(tr('adsPackages.starticksMediaSetBut'));
  if (meta && !f.features.includes('social')) warnings.push(tr('adsPackages.socialChannelsButFacebook'));

  if (Object.keys(errors).length) return { value: null, errors, warnings };
  return {
    value: {
      key: f.key,
      name: f.name.trim(),
      description: f.description.trim(),
      pricing: f.pricing,
      currency: 'USD',
      starticksMediaCents,
      metaMediaCents,
      feeCents,
      scaling: f.pricing === 'from' ? scaling : undefined,
      maxPriceCents: f.pricing === 'from' ? maxPriceCents : undefined,
      channels: AD_CHANNELS.filter((c) => f.channels.includes(c)),
      features: PACKAGE_FEATURES.filter((x) => f.features.includes(x)),
      minDays,
      maxDays,
      unusedMedia: f.unusedMedia,
      termsText: f.termsText.trim(),
      active: f.active,
      position,
    },
    errors,
    warnings,
  };
}

/** Human-readable field changes between two package versions. */
const DIFF_FIELDS: { k: keyof AdPackage; label: string; fmt?: (v: unknown) => string }[] = [
  { k: 'name', get label() { return tr('adsPackages.name'); } },
  { k: 'description', get label() { return tr('adsPackages.description'); } },
  { k: 'pricing', get label() { return tr('adsPackages.pricing'); }, fmt: (v) => (v === 'from' ? tr('adsPackages.scales') : tr('adsPackages.fixed')) },
  { k: 'priceCents', get label() { return tr('adsPackages.price'); }, fmt: (v) => money(Number(v ?? 0)) },
  { k: 'starticksMediaCents', get label() { return tr('adsPackages.starticksMedia'); }, fmt: (v) => money(Number(v ?? 0)) },
  { k: 'metaMediaCents', get label() { return tr('adsPackages.metaMedia'); }, fmt: (v) => money(Number(v ?? 0)) },
  { k: 'feeCents', get label() { return tr('adsPackages.fee'); }, fmt: (v) => money(Number(v ?? 0)) },
  { k: 'scaling', get label() { return tr('adsPackages.scaling'); }, fmt: (v) => (v ? `${(v as { starticksBps: number }).starticksBps / 100}% / ${(v as { metaBps: number }).metaBps / 100}% / ${(v as { feeBps: number }).feeBps / 100}%` : '—') },
  { k: 'maxPriceCents', get label() { return tr('adsPackages.maximumPrice'); }, fmt: (v) => (v ? money(Number(v)) : tr('adsPackages.none')) },
  { k: 'channels', get label() { return tr('common.channels'); }, fmt: (v) => ((v as AdChannel[]) ?? []).map((c) => CHANNEL_LABEL[c]).join(', ') },
  { k: 'features', get label() { return tr('adsPackages.features'); }, fmt: (v) => ((v as PackageFeature[]) ?? []).map((c) => FEATURE_LABEL[c]).join(', ') || tr('adsPackages.none') },
  { k: 'minDays', get label() { return tr('adsPackages.minimumDays'); } },
  { k: 'maxDays', get label() { return tr('adsPackages.maximumDays'); } },
  { k: 'unusedMedia', get label() { return tr('common.unusedMedia'); }, fmt: (v) => (v === 'credit' ? tr('adsPackages.keptCredit') : tr('adsPackages.refunded')) },
  { k: 'termsText', get label() { return tr('adsPackages.terms'); }, fmt: (v) => `${String(v ?? '').length} characters` },
  { k: 'active', get label() { return tr('adsPackages.offeredOrganizers'); }, fmt: (v) => (v ? tr('adsPackages.yes') : tr('adsPackages.no')) },
  { k: 'position', get label() { return tr('adsPackages.sortPosition'); } },
];
function diff(prev: Partial<AdPackage> | undefined, next: Partial<AdPackage>) {
  if (!prev) return [];
  return DIFF_FIELDS.filter((f) => JSON.stringify(prev[f.k] ?? null) !== JSON.stringify(next[f.k] ?? null)).map((f) => ({
    label: f.label,
    before: f.fmt ? f.fmt(prev[f.k]) : String(prev[f.k] ?? '—'),
    after: f.fmt ? f.fmt(next[f.k]) : String(next[f.k] ?? '—'),
  }));
}

function DiffList({ rows }: { rows: { label: string; before: string; after: string }[] }) {
  if (!rows.length) return <p className="muted text-sm">{tr('adsPackages.noChanges')}</p>;
  return (
    <ul className="difflist">
      {rows.map((r) => (
        <li key={r.label}>
          <span className="difflist__label">{r.label}</span>
          <span className="difflist__vals">
            <del>{r.before}</del>
            <Icon name="arrowRight" size={12} />
            <ins>{r.after}</ins>
          </span>
        </li>
      ))}
    </ul>
  );
}

function AllocationBar({ s, m, f }: { s: number; m: number; f: number }) {
  const t = s + m + f || 1;
  return (
    <div className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
      <div className="allocbar" aria-hidden="true">
        <span className="allocbar__s" style={{ flex: s / t || 0.0001 }} />
        <span className="allocbar__m" style={{ flex: m / t || 0.0001 }} />
        <span className="allocbar__f" style={{ flex: f / t || 0.0001 }} />
      </div>
      <div className="alloclegend">
        {(
          [
            ['s', tr('adsPackages.starticksMedia'), s],
            ['m', tr('adsPackages.metaMedia'), m],
            ['f', tr('common.serviceFee'), f],
          ] as const
        ).map(([k, label, v]) => (
          <div key={k} className="alloclegend__row">
            <span className={`alloclegend__sw allocbar__${k}`} />
            <span>{label}</span>
            <span className="spacer" />
            <strong>{money(v)}</strong>
            <span className="muted text-xs alloclegend__pct">{Math.round((v / t) * 100)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdsPackageEditor() {
  const { key } = useParams();
  const isNew = key === 'new';
  const nav = useNavigate();
  const toast = useToast();
  const perms = usePerms();
  const canEdit = perms.has('finance');
  const { data, error, reload } = useAsync(() => api.admin.ads.packages(), []);
  const latest = data?.latest.find((p) => p.key === key);
  const versions = useMemo(() => (data?.versions ?? []).filter((v) => v.key === key).sort((a, b) => b.version - a.version), [data, key]);
  const [form, setForm] = useState<Form | null>(null);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [samplePrice, setSamplePrice] = useState('');

  useEffect(() => {
    if (!data) return;
    setForm(toForm(isNew ? undefined : latest));
    setSamplePrice(latest ? dollars(latest.priceCents * 2) : '');
  }, [data, isNew, latest]);

  const parsed = useMemo(() => (form ? fromForm(form) : null), [form]);
  const dirty = !!form && JSON.stringify({ ...form, reason: '' }) !== JSON.stringify(toForm(isNew ? undefined : latest));

  if (error)
    return (
      <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
        <AdsHead title={tr('adsPackages.package')} />
        <LoadError what={tr('adsPackages.package2')} error={error} reload={reload} />
      </div>
    );
  if (data && !isNew && !latest)
    return (
      <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
        <AdsHead title={tr('adsPackages.package')} />
        <div className="card">
          <EmptyState icon="ticket" title={tr('adsPackages.packageNotFound')} action={<Link to="/ads/packages">{tr('adsPackages.backPackages')}</Link>} />
        </div>
      </div>
    );

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f!, [k]: v }));
    setIssues({});
  };
  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const err = (k: string) => issues[k] ?? (dirty ? parsed?.errors[k] : undefined);

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!parsed?.value || !canEdit) return;
    setSaving(true);
    setSaveError('');
    try {
      const p = await api.admin.ads.savePackage({ ...parsed.value, reason: form!.reason.trim() || undefined });
      toast(tr('adsPackages.nameSavedVersionVersion', { name: p.name, version: p.version }));
      if (isNew) nav(`/ads/packages/${p.key}`, { replace: true });
      reload();
    } catch (ex) {
      if (ex instanceof ApiError) {
        setIssues(ex.issues);
        setSaveError(Object.keys(ex.issues).length ? tr('adsPackages.fixHighlightedFields') : ex.message);
      } else setSaveError(tr('common.somethingWentWrong'));
    } finally {
      setSaving(false);
    }
  }

  const v = parsed?.value;
  const s = parseCents(form?.starticks ?? '') || 0;
  const m = parseCents(form?.meta ?? '') || 0;
  const f = parseCents(form?.fee ?? '') || 0;
  const base = s + m + f;
  const sample = parseCents(samplePrice);
  const scaled = v && v.pricing === 'from' && sample > 0 ? allocatePackage(v, sample) : null;
  const pending = v && latest ? diff(latest, { ...v, priceCents: total(v) }) : [];
  const nextVersion = (versions[0]?.version ?? 0) + 1;

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead
        title={isNew ? tr('adsPackages.newPackage') : (latest?.name ?? tr('adsPackages.package'))}
        sub={
          isNew ? (
            tr('adsPackages.createsVersion1New')
          ) : latest ? (
            <>
              {tr('adsPackages.versionVersionSaved', { version: latest.version })}{' '}<strong>{latest.createdBy}</strong> {' '}{tr('adsPackages.datetimeSavingCreatesVersion', { dateTime: dateTime(latest.createdAt), nextVersion })}</>
          ) : undefined
        }
        actions={
          <>
            <Link to="/ads/packages" className="btn btn--ghost">
              <Icon name="arrowLeft" size={18} /> {' '}{tr('adsPackages.allPackages')}
            </Link>
            <Button variant="secondary" disabled={!dirty || saving} onClick={() => (setForm(toForm(isNew ? undefined : latest)), setIssues({}), setSaveError(''))}>
              {tr('common.discard')}
            </Button>
            <PermButton perm="finance" onClick={() => save()} loading={saving} disabled={!dirty || !v}>
              {isNew ? tr('adsPackages.createPackage') : tr('adsPackages.saveVersionNextversion', { nextVersion })}
            </PermButton>
          </>
        }
      />

      <Alert tone="info">
        <Icon name="shield" size={18} />
        <span>
          {tr('adsPackages.existingCampaignsKeepPackage')}
        </span>
      </Alert>
      {!canEdit && (
        <Alert tone="warning">
          <Icon name="lock" size={18} />
          <span>{tr('adsPackages.viewPackagesButChanging')}</span>
        </Alert>
      )}

      {!form ? (
        <div className="fees">
          <Skeleton h={640} />
          <Skeleton h={360} />
        </div>
      ) : (
        <div className="fees">
          <form className="card card--pad stack fees__form" style={{ '--gap': '28px' } as React.CSSProperties} onSubmit={save} noValidate aria-label={tr('adsPackages.packageDetails')}>
            {saveError && <Alert tone="error">{saveError}</Alert>}
            <fieldset className="fees__group" disabled={!canEdit}>
              <legend>
                <h3>{tr('adsPackages.basics')}</h3>
              </legend>
              <div className="fees__row">
                <Field label={tr('adsPackages.name')} error={err('name')}>
                  {(p) => <Input {...p} maxLength={60} value={form.name} onChange={(e) => set('name', e.target.value)} />}
                </Field>
                <Field label={tr('adsPackages.key')} error={err('key')} hint={isNew ? tr('adsPackages.cantChangedLater') : tr('adsPackages.fixedPackage')}>
                  {(p) => <Input {...p} value={form.key} readOnly={!isNew} onChange={(e) => set('key', e.target.value.toLowerCase())} className="mono" />}
                </Field>
              </div>
              <Field label={tr('adsPackages.description')} error={err('description')} hint={tr('adsPackages.shownOrganizersWhenChoosing')}>
                {(p) => <Textarea {...p} rows={2} maxLength={400} value={form.description} onChange={(e) => set('description', e.target.value)} />}
              </Field>
            </fieldset>

            <fieldset className="fees__group" disabled={!canEdit}>
              <legend>
                <h3>{tr('adsPackages.priceSplit')}</h3>
                <p className="muted text-sm">{tr('adsPackages.priceSumThreeParts')}</p>
              </legend>
              <div className="field">
                <span className="field__label" id="pricing-label">
                  {tr('adsPackages.pricing')}
                </span>
                <div className="seg" role="radiogroup" aria-labelledby="pricing-label">
                  {(
                    [
                      ['fixed', tr('adsPackages.fixed'), tr('adsPackages.onePrice')],
                      ['from', tr('adsPackages.from'), tr('adsPackages.organizerPicksBudgetAbove')],
                    ] as const
                  ).map(([val, label, hint]) => (
                    <label key={val} className={`seg__opt ${form.pricing === val ? 'is-on' : ''}`}>
                      <input type="radio" name="pricing" value={val} checked={form.pricing === val} onChange={() => set('pricing', val)} />
                      <strong>{label}</strong>
                      <span className="muted text-xs">{hint}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="fees__row fees__row--3">
                <Field label={tr('adsPackages.starticksMedia')} error={err('starticksMediaCents')}>
                  {(p) => (
                    <Affix prefix="$">
                      <Input {...p} inputMode="decimal" value={form.starticks} onChange={(e) => set('starticks', e.target.value)} />
                    </Affix>
                  )}
                </Field>
                <Field label={tr('adsPackages.metaMedia')} error={err('metaMediaCents')}>
                  {(p) => (
                    <Affix prefix="$">
                      <Input {...p} inputMode="decimal" value={form.meta} onChange={(e) => set('meta', e.target.value)} />
                    </Affix>
                  )}
                </Field>
                <Field label={tr('common.serviceFee')} error={err('feeCents')}>
                  {(p) => (
                    <Affix prefix="$">
                      <Input {...p} inputMode="decimal" value={form.fee} onChange={(e) => set('fee', e.target.value)} />
                    </Affix>
                  )}
                </Field>
              </div>
              {form.pricing === 'from' && (
                <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
                  <div className="field">
                    <span className="field__label" id="scaling-label">
                      {tr('adsPackages.scalingAboveBasePrice')}
                    </span>
                    <span className="field__hint">{tr('adsPackages.howEachExtraDollar')}</span>
                  </div>
                  <div className="fees__row fees__row--3" role="group" aria-labelledby="scaling-label">
                    <Field label="Starticks">
                      {(p) => (
                        <Affix suffix="%">
                          <Input {...p} inputMode="decimal" value={form.sBps} onChange={(e) => set('sBps', e.target.value)} aria-invalid={!!err('scaling') || undefined} />
                        </Affix>
                      )}
                    </Field>
                    <Field label="Meta">
                      {(p) => (
                        <Affix suffix="%">
                          <Input {...p} inputMode="decimal" value={form.mBps} onChange={(e) => set('mBps', e.target.value)} aria-invalid={!!err('scaling') || undefined} />
                        </Affix>
                      )}
                    </Field>
                    <Field label={tr('adsPackages.fee')}>
                      {(p) => (
                        <Affix suffix="%">
                          <Input {...p} inputMode="decimal" value={form.fBps} onChange={(e) => set('fBps', e.target.value)} aria-invalid={!!err('scaling') || undefined} />
                        </Affix>
                      )}
                    </Field>
                  </div>
                  {err('scaling') && (
                    <span className="field__error" role="alert">
                      {err('scaling')}
                    </span>
                  )}
                  <Field label={tr('adsPackages.maximumPrice')} optional error={err('maxPriceCents')} hint={tr('adsPackages.leaveEmptyNoMaximum')}>
                    {(p) => (
                      <Affix prefix="$">
                        <Input {...p} inputMode="decimal" value={form.maxPrice} onChange={(e) => set('maxPrice', e.target.value)} />
                      </Affix>
                    )}
                  </Field>
                </div>
              )}
            </fieldset>

            <fieldset className="fees__group" disabled={!canEdit}>
              <legend>
                <h3>{tr('adsPackages.whatsIncluded')}</h3>
              </legend>
              <div className="field">
                <span className="field__label" id="ch-label">
                  {tr('common.channels')}
                </span>
                <div className="checkgrid" role="group" aria-labelledby="ch-label">
                  {AD_CHANNELS.map((c) => (
                    <label key={c} className={`checkopt ${form.channels.includes(c) ? 'is-on' : ''}`}>
                      <input type="checkbox" checked={form.channels.includes(c)} onChange={() => set('channels', toggle(form.channels, c))} />
                      <ChannelMark channel={c} size={20} /> {CHANNEL_LABEL[c]}
                    </label>
                  ))}
                </div>
                {err('channels') && (
                  <span className="field__error" role="alert">
                    {err('channels')}
                  </span>
                )}
              </div>
              <div className="field">
                <span className="field__label" id="feat-label">
                  {tr('adsPackages.features')}
                </span>
                <div className="checkgrid" role="group" aria-labelledby="feat-label">
                  {PACKAGE_FEATURES.map((x) => (
                    <label key={x} className={`checkopt ${form.features.includes(x) ? 'is-on' : ''}`}>
                      <input type="checkbox" checked={form.features.includes(x)} onChange={() => set('features', toggle(form.features, x))} />
                      {FEATURE_LABEL[x]}
                    </label>
                  ))}
                </div>
              </div>
              <div className="fees__row fees__row--3">
                <Field label={tr('adsPackages.minimumDays')} error={err('minDays')}>
                  {(p) => (
                    <Affix suffix="days">
                      <Input {...p} inputMode="numeric" value={form.minDays} onChange={(e) => set('minDays', e.target.value)} />
                    </Affix>
                  )}
                </Field>
                <Field label={tr('adsPackages.maximumDays')} error={err('maxDays')}>
                  {(p) => (
                    <Affix suffix="days">
                      <Input {...p} inputMode="numeric" value={form.maxDays} onChange={(e) => set('maxDays', e.target.value)} />
                    </Affix>
                  )}
                </Field>
                <Field label={tr('adsPackages.sortPosition')} error={err('position')} hint={tr('adsPackages.lowerShowsFirst')}>
                  {(p) => <Input {...p} inputMode="numeric" value={form.position} onChange={(e) => set('position', e.target.value)} />}
                </Field>
              </div>
              <label className="switch">
                <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} />
                <span className="switch__track" aria-hidden="true" />
                <span>{tr('adsPackages.offerPackageOrganizers')}</span>
              </label>
            </fieldset>

            <fieldset className="fees__group" disabled={!canEdit}>
              <legend>
                <h3>{tr('adsPackages.terms')}</h3>
                <p className="muted text-sm">{tr('adsPackages.organizersAcceptTheseCheckout')}</p>
              </legend>
              <div className="field">
                <span className="field__label" id="unused-label">
                  {tr('adsPackages.unusedMediaAfterSettlement')}
                </span>
                <div className="seg" role="radiogroup" aria-labelledby="unused-label">
                  {(
                    [
                      ['refund', tr('adsPackages.refund'), tr('adsPackages.backOriginalCard')],
                      ['credit', tr('adsPackages.credit'), tr('adsPackages.keptStarticksAdsCredit')],
                    ] as const
                  ).map(([val, label, hint]) => (
                    <label key={val} className={`seg__opt ${form.unusedMedia === val ? 'is-on' : ''}`}>
                      <input type="radio" name="unused" value={val} checked={form.unusedMedia === val} onChange={() => set('unusedMedia', val)} />
                      <strong>{label}</strong>
                      <span className="muted text-xs">{hint}</span>
                    </label>
                  ))}
                </div>
              </div>
              <Field label={tr('adsPackages.termsText')} error={err('termsText')} hint={`${form.termsText.trim().length}/5000`}>
                {(p) => <Textarea {...p} rows={8} maxLength={5000} value={form.termsText} onChange={(e) => set('termsText', e.target.value)} />}
              </Field>
              <Field label={tr('adsPackages.reasonChange')} optional hint={tr('adsPackages.savedAuditHistory')}>
                {(p) => <Input {...p} maxLength={200} value={form.reason} onChange={(e) => set('reason', e.target.value)} placeholder={tr('adsPackages.eGRaiseMeta')} />}
              </Field>
            </fieldset>
            <button type="submit" hidden />
          </form>

          <aside className="card card--pad fees__preview" aria-label={tr('adsPackages.pricePreview')} aria-live="polite">
            <div className="row" style={{ alignItems: 'baseline' }}>
              <h3>{tr('common.preview')}</h3>
              <span className="spacer" />
              {dirty && <Badge tone="warning">{tr('adsPackages.unsaved')}</Badge>}
            </div>
            <div className="pkgtotal">
              <span className="receipt__title">{form.pricing === 'from' ? tr('adsPackages.basePrice') : tr('adsPackages.organizerPays')}</span>
              <strong className="pkgtotal__big">{money(base)}</strong>
              <span className="muted text-xs">
                {money(s)} + {money(m)} + {money(f)}
              </span>
            </div>
            <div>
              <div className="cms__label">{tr('adsPackages.allocationBasePrice')}</div>
              <AllocationBar s={s} m={m} f={f} />
            </div>
            {form.pricing === 'from' && (
              <div className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
                <Field label={tr('adsPackages.tryPurchasePrice')}>
                  {(p) => (
                    <Affix prefix="$">
                      <Input {...p} inputMode="decimal" value={samplePrice} onChange={(e) => setSamplePrice(e.target.value)} />
                    </Affix>
                  )}
                </Field>
                {scaled ? (
                  sample <= base ? (
                    <p className="muted text-xs">{tr('adsPackages.belowBasePriceBase')}</p>
                  ) : (
                    <AllocationBar s={scaled.starticks} m={scaled.meta} f={scaled.fee} />
                  )
                ) : (
                  <p className="muted text-xs">{v ? tr('adsPackages.enterPriceSeeHow') : tr('adsPackages.fixFormSeeScaled')}</p>
                )}
                {v?.maxPriceCents && sample > v.maxPriceCents && <p className="text-danger text-xs">{tr('adsPackages.aboveMaximumMaxpricecentsOrganizers', { maxPriceCents: money(v.maxPriceCents) })}</p>}
              </div>
            )}
            {parsed?.warnings.map((w) => (
              <Alert key={w} tone="warning">
                <span>{w}</span>
              </Alert>
            ))}
            {!isNew && latest && dirty && (
              <div>
                <div className="cms__label">{tr('adsPackages.changesVersionNextversion', { nextVersion })}</div>
                {v ? <DiffList rows={pending} /> : <p className="muted text-sm">{tr('adsPackages.fixFormSeeChanges')}</p>}
              </div>
            )}
          </aside>
        </div>
      )}

      {!isNew && versions.length > 0 && (
        <section className="card panel" aria-labelledby="hist-title">
          <div className="panel__head panel__head--pad">
            <div>
              <h3 id="hist-title">{tr('adsPackages.versionHistory')}</h3>
              <p className="muted text-sm">{tr('adsPackages.everySavedVersionCampaigns')}</p>
            </div>
          </div>
          <ol className="versions">
            {versions.map((ver, i) => {
              const prev = versions[i + 1];
              const rows = diff(prev, ver);
              return (
                <li key={ver.id} className="versions__item">
                  <details open={i === 0}>
                    <summary>
                      <span className="versions__v">v{ver.version}</span>
                      <span className="versions__meta">
                        <strong>
                          <PriceCell p={ver} />
                        </strong>
                        <span className="muted text-xs">
                          {dateTime(ver.createdAt)} · {ver.createdBy}
                        </span>
                      </span>
                      {i === 0 && <Badge tone="success">{tr('adsPackages.current')}</Badge>}
                      <span className="spacer" />
                      <span className="muted text-xs">{prev ? tr('adsPackages.lengthChangeValue', { count: rows.length }) : tr('adsPackages.firstVersion')}</span>
                    </summary>
                    <div className="versions__body">
                      {prev ? <DiffList rows={rows} /> : <p className="muted text-sm">{tr('adsPackages.createdStarticksmediacentsStarticksM', { starticksMediaCents: money(ver.starticksMediaCents), metaMediaCents: money(ver.metaMediaCents), feeCents: money(ver.feeCents) })}</p>}
                    </div>
                  </details>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}
