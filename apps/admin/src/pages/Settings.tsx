import { useMemo, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { FULL_RESET_PHRASE, type FeatureId, type PurgeResult, type PurgeTarget } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, Skeleton, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { PageHead, useConfirm } from '../components/bits';
import { useFeatures } from '../features';
import { FEATURES, PURGE_TARGETS } from '../i18n/shared';
import { locale, t } from '../i18n';

function SettingsNav() {
  return (
    <nav className="subnav" aria-label={t('settings.sections')}>
      <NavLink to="/settings/features" className="subnav__link">
        <Icon name="settings" size={16} /> {t('shell.features')}
      </NavLink>
      <NavLink to="/settings/purge" className="subnav__link">
        <Icon name="trash" size={16} /> {t('shell.dataPurge')}
      </NavLink>
    </nav>
  );
}

const num = (n: number) => n.toLocaleString(locale());

/* ============================================================ Features */

export function Features() {
  const { flags, error, reload, setFlags } = useFeatures();
  const toast = useToast();
  const confirm = useConfirm();
  const [saving, setSaving] = useState<Partial<Record<FeatureId, boolean>>>({});

  /** Optimistic: flip locally, save, and roll back (just this switch) if the server refuses. */
  const save = async (id: FeatureId, on: boolean) => {
    const label = FEATURES.find((f) => f.id === id)!.label;
    setFlags((f) => (f ? { ...f, [id]: on } : f));
    setSaving((s) => ({ ...s, [id]: true }));
    try {
      const next = await api.admin.setFeatures({ [id]: on });
      setFlags((f) => (f ? { ...next } : next));
      toast(on ? t('features.turnedOn', { label }) : t('features.turnedOff', { label }));
    } catch (e) {
      setFlags((f) => (f ? { ...f, [id]: !on } : f));
      toast(t('features.couldntSave', { label, error: errorMessage(e) }), 'error');
    } finally {
      setSaving((s) => ({ ...s, [id]: false }));
    }
  };

  const regular = FEATURES.filter((f) => f.id !== 'maintenance');
  const maint = FEATURES.find((f) => f.id === 'maintenance')!;
  const maintOn = !!flags?.maintenance;

  const toggleMaintenance = (on: boolean) => {
    if (!on) return void save('maintenance', false);
    confirm.ask({
      title: t('features.maintenanceConfirmTitle'),
      body: (
        <div className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
          <p>{t('features.maintenanceConfirmBody')}</p>
          <p className="muted text-sm">{t('features.maintenanceConfirmAdmins')}</p>
        </div>
      ),
      confirmLabel: t('features.maintenanceTurnOn'),
      danger: true,
      run: () => save('maintenance', true),
    });
  };

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead title={t('shell.features')} sub={t('features.sub')} />
      <SettingsNav />
      {error && !flags && <EmptyState icon="x" title={t('features.couldntLoad')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />}

      <section className={`card card--pad maint-card ${maintOn ? 'is-on' : ''}`} aria-labelledby="maint-title">
        <div className="feature-row">
          <span className="maint-card__icon" aria-hidden="true">
            <Icon name="lock" size={20} />
          </span>
          <div className="feature-row__text">
            <div className="row" style={{ gap: 8 }}>
              <h3 id="maint-title">{maint.label}</h3>
              {flags && (maintOn ? <Badge tone="danger" dot>{t('features.on')}</Badge> : <Badge dot>{t('features.off')}</Badge>)}
            </div>
            <p className="muted text-sm">{maint.description}</p>
          </div>
          {flags ? (
            <label className="switch switch--warn">
              <input type="checkbox" role="switch" checked={maintOn} disabled={saving.maintenance} onChange={(e) => toggleMaintenance(e.target.checked)} aria-labelledby="maint-title" />
              <span className="switch__track" aria-hidden="true" />
            </label>
          ) : (
            <Skeleton h={26} w={44} r={13} />
          )}
        </div>
      </section>

      <section className="card" aria-labelledby="features-title">
        <div className="panel__head panel__head--pad">
          <div>
            <h3 id="features-title">{t('features.listTitle')}</h3>
            <p className="muted text-sm">{t('features.listSub')}</p>
          </div>
        </div>
        <ul className="feature-list">
          {regular.map((f) => {
            const on = flags?.[f.id];
            const id = `feature-${f.id}`;
            return (
              <li key={f.id} className={`feature-row ${flags && !on ? 'is-off' : ''}`}>
                <div className="feature-row__text">
                  <span className="feature-row__label" id={id}>
                    {f.label}
                  </span>
                  <span className="muted text-sm">{f.description}</span>
                </div>
                {flags ? (
                  <label className="switch">
                    <span className="feature-row__state text-sm">{on ? t('features.on') : t('features.off')}</span>
                    <input type="checkbox" role="switch" checked={!!on} disabled={saving[f.id]} onChange={(e) => void save(f.id, e.target.checked)} aria-labelledby={id} />
                    <span className="switch__track" aria-hidden="true" />
                  </label>
                ) : (
                  <Skeleton h={26} w={44} r={13} />
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {confirm.node}
    </div>
  );
}

/* ============================================================ Data purge */

const keyOf = (targets: PurgeTarget[], days: number) => {
  const sorted = [...targets].sort();
  const usesDays = sorted.some((id) => PURGE_TARGETS.find((p) => p.id === id)?.usesDays);
  return `${sorted.join(',')}|${usesDays ? days : ''}`;
};
const total = (r: PurgeResult) => Object.values(r.counts).reduce<number>((a, b) => a + (b ?? 0), 0);

export function Purge() {
  const toast = useToast();
  const confirm = useConfirm();
  const [selected, setSelected] = useState<PurgeTarget[]>([]);
  const [daysText, setDaysText] = useState('90');
  const [preview, setPreview] = useState<{ key: string; result: PurgeResult } | null>(null);
  const [done, setDone] = useState<PurgeResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const days = Number(daysText);
  const daysValid = Number.isInteger(days) && days >= 1 && days <= 3650;
  const usesDays = selected.some((id) => PURGE_TARGETS.find((p) => p.id === id)?.usesDays);
  const key = useMemo(() => keyOf(selected, days), [selected, days]);
  const fresh = !!preview && preview.key === key;
  const count = fresh ? total(preview.result) : 0;
  const canPreview = selected.length > 0 && (!usesDays || daysValid);

  const toggle = (id: PurgeTarget, on: boolean) => {
    setSelected((s) => (on ? [...s, id] : s.filter((x) => x !== id)));
    setDone(null);
  };

  const translateError = (e: unknown) => {
    if (e instanceof ApiError && e.status === 400 && /demo/i.test(e.message)) return t('purge.demoAdminRefused');
    return errorMessage(e);
  };

  const body = () => ({ targets: selected, olderThanDays: usesDays ? days : 90 });

  const runPreview = async () => {
    setBusy(true);
    setError('');
    setDone(null);
    try {
      const result = await api.admin.purge({ ...body(), confirm: false });
      setPreview({ key, result });
    } catch (e) {
      setError(translateError(e));
    } finally {
      setBusy(false);
    }
  };

  const runPurge = () =>
    confirm.ask({
      title: t('purge.confirmTitle', { count }),
      body: (
        <div className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
          <p>{t('purge.confirmBody')}</p>
          <ul className="purge-sum">
            {PURGE_TARGETS.filter((p) => preview!.result.counts[p.id] !== undefined).map((p) => (
              <li key={p.id}>
                <span>{p.label}</span>
                <strong>{num(preview!.result.counts[p.id] ?? 0)}</strong>
              </li>
            ))}
          </ul>
          <p className="muted text-sm">{t('purge.neverTouches')}</p>
        </div>
      ),
      confirmLabel: t('purge.purgeItems', { count, n: num(count) }),
      danger: true,
      typeToConfirm: 'PURGE',
      run: async () => {
        try {
          let r = await api.admin.purge({ ...body(), confirm: true });
          // Big tables are purged in slices: keep going (adding up the counts) until the server says it's finished.
          for (let i = 0; r.more && i < 200; i++) {
            const next = await api.admin.purge({ ...body(), confirm: true });
            const counts = { ...r.counts };
            for (const [k, v] of Object.entries(next.counts)) counts[k as PurgeTarget] = (counts[k as PurgeTarget] ?? 0) + (v ?? 0);
            r = { ...next, counts };
          }
          setDone(r);
          setPreview(null);
          toast(t('purge.purgedToast', { count: total(r), n: num(total(r)) }));
        } catch (e) {
          throw new Error(translateError(e));
        }
      },
    });

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead title={t('shell.dataPurge')} sub={t('purge.sub')} />
      <SettingsNav />
      <Alert tone="info">
        <Icon name="shield" size={18} />
        <span>{t('purge.neverTouches')}</span>
      </Alert>

      <div className="grid-2">
        <section className="card card--pad panel stack" style={{ '--gap': '16px' } as React.CSSProperties} aria-labelledby="purge-what">
          <h3 id="purge-what">{t('purge.whatToPurge')}</h3>
          <ul className="checklist purge-list">
            {PURGE_TARGETS.map((p) => (
              <li key={p.id}>
                <label className="check checklist__item purge-item">
                  <input type="checkbox" checked={selected.includes(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} />
                  <span>
                    {p.label}
                    <small className="checklist__hint">{p.description}</small>
                    {p.id === 'demo' && (
                      <small className="checklist__hint">
                        {t('purge.demoAlso')} <Link to="/demo">{t('shell.demoData')}</Link>
                      </small>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="purge-days">
            <Field
              label={t('purge.olderThan')}
              hint={usesDays ? t('purge.olderThanHint') : selected.length ? t('purge.olderThanDemoOnly') : t('purge.olderThanHint')}
              error={usesDays && !daysValid ? t('purge.daysInvalid') : undefined}
            >
              {(p) => (
                <div className="affix purge-days__input">
                  <Input {...p} type="number" inputMode="numeric" min={1} max={3650} value={daysText} disabled={!usesDays} onChange={(e) => setDaysText(e.target.value)} />
                  <span className="affix__part" aria-hidden="true">{t('purge.days')}</span>
                </div>
              )}
            </Field>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="row purge-actions">
            <Button variant="secondary" icon="eye" onClick={runPreview} loading={busy} disabled={!canPreview}>
              {t('purge.preview')}
            </Button>
            <Button variant="danger" icon="trash" onClick={runPurge} disabled={!fresh || count === 0 || busy}>
              {fresh ? t('purge.purgeItems', { count, n: num(count) }) : t('purge.purge')}
            </Button>
          </div>
          {!fresh && !done && selected.length > 0 && <p className="muted text-sm">{preview ? t('purge.selectionChanged') : t('purge.previewFirst')}</p>}
        </section>

        <section className="card card--pad panel stack" style={{ '--gap': '14px' } as React.CSSProperties} aria-live="polite">
          {done ? (
            <>
              <div className="row" style={{ gap: 8 }}>
                <h3>{t('purge.resultTitle')}</h3>
                <span className="spacer" />
                <Badge tone="success" dot>
                  {t('purge.done')}
                </Badge>
              </div>
              <Alert tone="info">
                <Icon name="check" size={18} />
                <span>{t('purge.purgedToast', { count: total(done), n: num(total(done)) })}</span>
              </Alert>
              <Counts result={done} />
            </>
          ) : fresh ? (
            <>
              <div className="row" style={{ gap: 8 }}>
                <h3>{t('purge.previewTitle')}</h3>
                <span className="spacer" />
                <Badge tone="warning">{t('purge.notDeletedYet')}</Badge>
              </div>
              <Counts result={preview.result} />
              {count === 0 && <p className="muted text-sm">{t('purge.nothingToPurge')}</p>}
            </>
          ) : (
            <>
              <h3>{t('purge.previewTitle')}</h3>
              <p className="muted text-sm">{t('purge.previewEmpty')}</p>
            </>
          )}
        </section>
      </div>
      <ResetEverything />
      {confirm.node}
    </div>
  );
}

/** Danger zone: delete ALL app data except the signed-in admin (and optionally the settings). Never touches Stripe. */
function ResetEverything() {
  const [phrase, setPhrase] = useState('');
  const [keepSettings, setKeepSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState<number | null>(null);
  const [error, setError] = useState('');
  const ready = phrase.trim() === FULL_RESET_PHRASE;
  const run = async () => {
    setBusy(true);
    setError('');
    let total = 0;
    try {
      // The server works in slices of a few seconds; keep going until it reports done.
      for (let i = 0; i < 500; i++) {
        const r = await api.admin.resetEverything({ confirm: FULL_RESET_PHRASE, keepSettings });
        total += r.deleted;
        setDeleted(total);
        if (r.done) break;
      }
      setPhrase('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card card--pad panel stack" style={{ '--gap': '14px', borderColor: 'var(--c-danger, #c62a37)' } as React.CSSProperties} aria-labelledby="reset-title">
      <h3 id="reset-title" style={{ color: 'var(--c-danger, #c62a37)' }}>{t('reset.title')}</h3>
      <p>{t('reset.body')}</p>
      <ul className="text-sm" style={{ margin: 0, paddingLeft: 18 }}>
        <li>{t('reset.deletes')}</li>
        <li>{t('reset.keeps')}</li>
        <li>{t('reset.stripe')}</li>
      </ul>
      <label className="check">
        <input type="checkbox" checked={keepSettings} onChange={(e) => setKeepSettings(e.target.checked)} disabled={busy} />
        <span>{t('reset.keepSettings')}</span>
      </label>
      <Field label={t('reset.typeToConfirm', { phrase: FULL_RESET_PHRASE })}>
        {(p) => <Input {...p} value={phrase} onChange={(e) => setPhrase(e.target.value)} autoComplete="off" disabled={busy} placeholder={FULL_RESET_PHRASE} />}
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      {deleted !== null && <Alert tone="info">{busy ? t('reset.progress', { n: num(deleted) }) : t('reset.done', { n: num(deleted) })}</Alert>}
      <div>
        <Button variant="danger" onClick={run} disabled={!ready || busy} loading={busy}>
          {t('reset.button')}
        </Button>
      </div>
    </section>
  );
}

function Counts({ result }: { result: PurgeResult }) {
  const rows = PURGE_TARGETS.filter((p) => result.counts[p.id] !== undefined);
  return (
    <table className="table table--flush purge-counts">
      <tbody>
        {rows.map((p) => (
          <tr key={p.id}>
            <td>
              {p.label}
              {p.usesDays && <div className="muted text-xs">{t('purge.olderThanN', { count: result.olderThanDays })}</div>}
            </td>
            <td className="num">
              <strong>{num(result.counts[p.id] ?? 0)}</strong>
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th>{t('purge.total')}</th>
          <th className="num">{num(total(result))}</th>
        </tr>
      </tfoot>
    </table>
  );
}
