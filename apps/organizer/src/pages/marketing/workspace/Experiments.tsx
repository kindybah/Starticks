import { useMemo, useState } from 'react';
import { Alert, Button, Field, Icon, Select, useToast } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import { changedVariable, type CreativeVersion, type Experiment, type ExperimentMetric } from '@starticks/shared';
import { EXPERIMENT_METRICS } from '../../../i18n/shared';
import { api } from '../../../api';
import { dateLong, errMsg, hasFeature, isForbidden, money, num, pct } from './format';
import { ConfirmDialog, SectionCard, StatusBadge } from './ui';
import { t } from '../../../i18n';

const VAR_LABEL = {
  get image() { return t('experiments.image'); },
  get headline() { return t('common.headline'); },
  get primaryText() { return t('experiments.adText'); },
  get cta() { return t('common.button'); },
} as const;

function diffs(a: CreativeVersion, b: CreativeVersion) {
  const out: string[] = [];
  if (JSON.stringify(a.images) !== JSON.stringify(b.images)) out.push('image');
  if (a.headline !== b.headline) out.push('headline');
  if (a.primaryText !== b.primaryText || (a.description ?? '') !== (b.description ?? '')) out.push(t('experiments.adText2'));
  if (a.cta !== b.cta) out.push('button');
  return out;
}

/** datetime-local value in the viewer's time zone. */
const local = (iso: string) => {
  const d = new Date(iso);
  const off = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
};

export function ExperimentsTab({ view, onChange }: { view: CampaignView; onChange: () => void }) {
  const c = view.campaign;
  const [locked, setLocked] = useState(!hasFeature(c, 'experiments'));
  const x = c.experiment;

  if (locked)
    return (
      <div className="ws-tab">
        <SectionCard title={t('experiments.creativeTesting')} id="ex-locked">
          <div className="ws-upsell">
            <span className="ws-upsell__icon">
              <Icon name="spark" size={22} />
            </span>
            <div>
              <strong>{t('experiments.testTwoVersionsAd')}</strong>
              <p className="muted text-sm">
                {t('experiments.creativeTestingIncludedPro')}
              </p>
              <p className="text-sm">{t('experiments.useDuplicateCampaignChoose')}</p>
            </div>
          </div>
        </SectionCard>
      </div>
    );

  return (
    <div className="stack ws-tab" style={{ '--gap': '20px' } as React.CSSProperties}>
      {x && <ExperimentResult x={x} result={x.status === 'ended' ? (x.result ?? view.experimentResult) : view.experimentResult} view={view} onChange={onChange} />}
      {(!x || x.status === 'ended') && <NewExperiment view={view} onChange={onChange} onLocked={() => setLocked(true)} />}
    </div>
  );
}

function ExperimentResult({ x, result, view, onChange }: { x: Experiment; result: Experiment['result']; view: CampaignView; onChange: () => void }) {
  const c = view.campaign;
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const metric = EXPERIMENT_METRICS.find((m) => m.id === x.primaryMetric)!;
  const vA = c.creatives.find((v) => v.id === x.variantA);
  const vB = c.creatives.find((v) => v.id === x.variantB);
  const fmtRate = (r: number) => (x.primaryMetric === 'cost_per_order' ? (r ? money(Math.round(r)) : '—') : pct(r, 2));
  const state = result?.state;
  const headline =
    state === 'winner'
      ? t('experiments.versionValueWinner', { value: result!.winner === 'A' ? vA?.version : vB?.version })
      : state === 'inconclusive'
        ? t('experiments.noClearWinner')
        : state === 'insufficient_data'
          ? t('experiments.notEnoughData')
          : x.status === 'scheduled'
            ? t('experiments.startsSoon')
            : t('experiments.collectingData');
  const tone = state === 'winner' ? 'success' : state === 'inconclusive' ? 'warning' : 'brand';
  const statusLabel = x.status === 'ended' ? t('common.ended') : x.status === 'scheduled' ? t('experiments.scheduled') : t('experiments.running');

  return (
    <SectionCard
      title={t('experiments.currentTest')}
      id="ex-cur"
      sub={t('experiments.varLabelTestLabel', { VAR_LABEL: VAR_LABEL[x.changedVariable], label: metric.label, value: x.allocationBps === 5000 ? '50/50' : '70/30', dateLong: dateLong(x.start), dateLong2: dateLong(x.end) })}
      action={
        x.status !== 'ended' ? (
          <Button size="sm" variant="secondary" onClick={() => setConfirm(true)}>
            {t('experiments.endTest')}
          </Button>
        ) : undefined
      }
    >
      <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
        <div className="ws-verdict">
          <StatusBadge tone={x.status === 'ended' ? undefined : 'brand'}>{statusLabel}</StatusBadge>
          <strong className={`ws-verdict__title ws-verdict__title--${tone}`}>{headline}</strong>
          {result && (
            <span className="text-sm muted">
              {result.pValue !== undefined && <>{t('experiments.pValue')}{' '}{result.pValue < 0.001 ? '< 0.001' : result.pValue.toFixed(3)} </>}
              {result.liftPct !== undefined && <>{t('experiments.liftLiftpct', { liftPct: result.liftPct })}{' '}</>}
              {result.pValue !== undefined && <>{t('experiments.winnerNeedsP0')}</>}
            </span>
          )}
        </div>
        <div className="ws-method">
          <span className="ws-method__pill ws-method__pill--ok">
            <Icon name="check" size={14} /> {t('experiments.starticksPlacementsRandomizedTest')}
          </span>
          {x.method.meta === 'observational' && (
            <span className="ws-method__pill ws-method__pill--warn">
              <Icon name="help" size={14} /> {t('experiments.observationalMetaNotRandomized')}
            </span>
          )}
          {x.method.meta === 'meta_split_test' && (
            <span className="ws-method__pill ws-method__pill--ok">
              <Icon name="check" size={14} /> {t('experiments.metaSplitTest')}
            </span>
          )}
        </div>
        {result ? (
          <div className="table-wrap">
            <table className="table ws-table">
              <caption className="sr-only">{t('experiments.resultsPerVersionStarticks')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('experiments.version')}</th>
                  <th scope="col" className="num">
                    {t('common.impressions')}
                  </th>
                  <th scope="col" className="num">
                    {t('common.clicks')}
                  </th>
                  <th scope="col" className="num">
                    {t('common.attributedOrders')}
                  </th>
                  <th scope="col" className="num">
                    {t('common.spend')}
                  </th>
                  <th scope="col" className="num">
                    {metric.label}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(['A', 'B'] as const).map((k) => {
                  const arm = result.arms[k];
                  const v = k === 'A' ? vA : vB;
                  return (
                    <tr key={k}>
                      <th scope="row">
                        {t('experiments.kVersion', { k })}{' '}{v?.version ?? '?'} {result.winner === k && <span className="ws-live">{t('experiments.winner')}</span>}
                        <span className="muted text-xs ws-block truncate">{v?.headline}</span>
                      </th>
                      <td className="num tnum">{num(arm.impressions)}</td>
                      <td className="num tnum">{num(arm.clicks)}</td>
                      <td className="num tnum">{num(arm.orders)}</td>
                      <td className="num tnum">{money(arm.spendCents)}</td>
                      <td className="num tnum">
                        <strong>{fmtRate(arm.rate)}</strong>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted text-sm">{t('experiments.resultsAppearOnceTest')}</p>
        )}
        {result?.note && <p className="text-sm ws-note">{result.note}</p>}
      </div>
      <ConfirmDialog
        open={confirm}
        title={t('experiments.endTest2')}
        confirmLabel={t('experiments.endTest')}
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          try {
            await api.organizer.ads.endExperiment(c.id);
            toast(t('experiments.testEndedResultSaved'));
            onChange();
          } catch (e) {
            toast(errMsg(e), 'error');
          }
        }}
      >
        <p>{t('experiments.bothVersionsStopBeing')}</p>
      </ConfirmDialog>
    </SectionCard>
  );
}

function NewExperiment({ view, onChange, onLocked }: { view: CampaignView; onChange: () => void; onLocked: () => void }) {
  const c = view.campaign;
  const toast = useToast();
  const versions = [...c.creatives].sort((a, b) => a.version - b.version);
  const [a, setA] = useState(versions[0]?.id ?? '');
  const [b, setB] = useState(versions[1]?.id ?? '');
  const [metric, setMetric] = useState<ExperimentMetric>('ctr');
  const [alloc, setAlloc] = useState(5000);
  const nowIso = new Date().toISOString();
  const minStart = nowIso > c.schedule.start ? nowIso : c.schedule.start;
  const [start, setStart] = useState(local(minStart));
  const [end, setEnd] = useState(local(c.schedule.end));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const va = c.creatives.find((v) => v.id === a);
  const vb = c.creatives.find((v) => v.id === b);
  const changed = useMemo(() => (va && vb && va.id !== vb.id ? changedVariable(va, vb) : undefined), [va, vb]);
  // datetime-local drops seconds: snap values within a minute of the schedule's edges onto them.
  const snap = (v: string, edge: string) => {
    if (!v) return '';
    const iso = new Date(v).toISOString();
    return Math.abs(Date.parse(iso) - Date.parse(edge)) < 60_000 ? edge : iso;
  };
  const startIso = snap(start, c.schedule.start > nowIso ? c.schedule.start : minStart);
  const endIso = snap(end, c.schedule.end);
  const dateErr =
    !startIso || !endIso
      ? t('experiments.chooseStartEndDates')
      : endIso <= startIso
        ? t('experiments.testMustEndAfter')
        : startIso < c.schedule.start || endIso > c.schedule.end
          ? t('experiments.keepTestInsideCampaign')
          : '';
  const ok = changed && changed !== 'many' && !dateErr;

  if (versions.length < 2)
    return (
      <SectionCard title={t('experiments.startTest')} id="ex-new">
        <div className="ws-locked">
          <Icon name="image" size={18} />
          <p className="text-sm">{t('experiments.needTwoCreativeVersions')}</p>
        </div>
      </SectionCard>
    );

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await api.organizer.ads.setExperiment(c.id, {
        variantA: a,
        variantB: b,
        primaryMetric: metric,
        allocationBps: alloc,
        start: startIso,
        end: endIso,
      });
      toast(t('experiments.testStarted'));
      onChange();
    } catch (e) {
      if (isForbidden(e)) onLocked();
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const opt = (v: CreativeVersion) => (
    <option key={v.id} value={v.id}>
      {t('experiments.versionVersion', { version: v.version })}{' '}{v.review === 'approved' ? 'approved' : v.review === 'pending' ? t('experiments.review') : 'rejected'}
      {v.id === c.liveCreativeId ? t('experiments.live') : ''}
    </option>
  );

  return (
    <SectionCard title={t('experiments.startTest')} id="ex-new" sub={t('experiments.compareTwoVersionsDiffer')}>
      <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
        <div className="ws-grid2 ws-grid2--tight">
          <Field label={t('experiments.version2')}>
            {(p) => (
              <Select {...p} value={a} onChange={(e) => setA(e.target.value)}>
                {versions.map(opt)}
              </Select>
            )}
          </Field>
          <Field label={t('experiments.versionB')}>
            {(p) => (
              <Select {...p} value={b} onChange={(e) => setB(e.target.value)}>
                {versions.map(opt)}
              </Select>
            )}
          </Field>
        </div>
        <div className={`ws-changed ${ok || (changed && changed !== 'many') ? 'ws-changed--ok' : 'ws-changed--bad'}`} role="status">
          {!va || !vb || va.id === vb.id ? (
            <>
              <Icon name="help" size={16} /> {t('experiments.pickTwoDifferentVersions')}</>
          ) : changed === null ? (
            <>
              <Icon name="x" size={16} /> {t('experiments.theseVersionsIdenticalChange')}</>
          ) : changed === 'many' ? (
            <>
              <Icon name="x" size={16} /> {t('experiments.moreThanOneThing', { join: diffs(va, vb).join(', ') })}</>
          ) : (
            <>
              <Icon name="check" size={16} /> {t('experiments.only')}{' '}<strong>{VAR_LABEL[changed!].toLowerCase()}</strong> {t('experiments.changedGoodTest')}</>
          )}
        </div>
        <fieldset className="ws-fieldset">
          <legend className="field__label">{t('experiments.whatCountsBetter')}</legend>
          <div className="ws-radios">
            {EXPERIMENT_METRICS.map((m) => (
              <label key={m.id} className="check">
                <input type="radio" name="metric" value={m.id} checked={metric === m.id} onChange={() => setMetric(m.id)} />
                {m.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="ws-fieldset">
          <legend className="field__label">{t('experiments.split')}</legend>
          <div className="ws-seg" role="radiogroup" aria-label={t('experiments.split')}>
            {[
              [5000, '50/50'],
              [7000, t('experiments.split7030')],
            ].map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={alloc === v} className="ws-seg__opt" onClick={() => setAlloc(v as number)}>
                {l}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="ws-grid2 ws-grid2--tight">
          <Field label={t('experiments.testStarts')}>
            {(p) => <input {...p} className="input" type="datetime-local" value={start} min={local(c.schedule.start)} max={local(c.schedule.end)} onChange={(e) => setStart(e.target.value)} />}
          </Field>
          <Field label={t('experiments.testEnds')} error={dateErr && start && end ? dateErr : undefined} hint={t('experiments.campaignEndsDatelong', { dateLong: dateLong(c.schedule.end) })}>
            {(p) => <input {...p} className="input" type="datetime-local" value={end} min={start} max={local(c.schedule.end)} onChange={(e) => setEnd(e.target.value)} />}
          </Field>
        </div>
        {c.channels.some((x) => x.enabled && x.channel !== 'starticks') && (
          <p className="text-xs muted">
            {t('experiments.starticksPlacementsViewersSplit')}
          </p>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <div>
          <Button disabled={!ok} loading={busy} onClick={submit}>
            {t('experiments.startTest2')}
          </Button>
        </div>
      </div>
    </SectionCard>
  );
}
