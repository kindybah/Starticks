import { useMemo, useState } from 'react';
import { Alert, Button, Field, Icon, Select, useToast } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import { EXPERIMENT_METRICS, changedVariable, type CreativeVersion, type Experiment, type ExperimentMetric } from '@starticks/shared';
import { api } from '../../../api';
import { dateLong, errMsg, hasFeature, isForbidden, money, num, pct } from './format';
import { ConfirmDialog, SectionCard, StatusBadge } from './ui';

const VAR_LABEL = {
  image: 'Image',
  headline: 'Headline',
  primaryText: 'Ad text',
  cta: 'Button',
} as const;

function diffs(a: CreativeVersion, b: CreativeVersion) {
  const out: string[] = [];
  if (JSON.stringify(a.images) !== JSON.stringify(b.images)) out.push('image');
  if (a.headline !== b.headline) out.push('headline');
  if (a.primaryText !== b.primaryText || (a.description ?? '') !== (b.description ?? '')) out.push('ad text');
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
        <SectionCard title="Creative testing" id="ex-locked">
          <div className="ws-upsell">
            <span className="ws-upsell__icon">
              <Icon name="spark" size={22} />
            </span>
            <div>
              <strong>Test two versions of your ad and see which one sells more tickets</strong>
              <p className="muted text-sm">
                Creative testing is included with Pro and Managed campaigns. Starticks splits viewers at random between two versions that differ in one thing, then tells you if the difference is real
                or just chance.
              </p>
              <p className="text-sm">To use it, duplicate this campaign and choose Pro Campaign when you set the package.</p>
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
      ? `Version ${result!.winner === 'A' ? vA?.version : vB?.version} is the winner`
      : state === 'inconclusive'
        ? 'No clear winner yet'
        : state === 'insufficient_data'
          ? 'Not enough data yet'
          : x.status === 'scheduled'
            ? 'Starts soon'
            : 'Collecting data';
  const tone = state === 'winner' ? 'success' : state === 'inconclusive' ? 'warning' : 'brand';
  const statusLabel = x.status === 'ended' ? 'Ended' : x.status === 'scheduled' ? 'Scheduled' : 'Running';

  return (
    <SectionCard
      title="Current test"
      id="ex-cur"
      sub={`${VAR_LABEL[x.changedVariable]} test · ${metric.label} · ${x.allocationBps === 5000 ? '50/50' : '70/30'} split · ${dateLong(x.start)} – ${dateLong(x.end)}`}
      action={
        x.status !== 'ended' ? (
          <Button size="sm" variant="secondary" onClick={() => setConfirm(true)}>
            End test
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
              {result.pValue !== undefined && <>p-value {result.pValue < 0.001 ? '< 0.001' : result.pValue.toFixed(3)} </>}
              {result.liftPct !== undefined && <>· lift {result.liftPct}% </>}
              {result.pValue !== undefined && <>· a winner needs p &lt; 0.05</>}
            </span>
          )}
        </div>
        <div className="ws-method">
          <span className="ws-method__pill ws-method__pill--ok">
            <Icon name="check" size={14} /> Starticks placements: randomized test
          </span>
          {x.method.meta === 'observational' && (
            <span className="ws-method__pill ws-method__pill--warn">
              <Icon name="help" size={14} /> Observational on Meta — not a randomized test
            </span>
          )}
          {x.method.meta === 'meta_split_test' && (
            <span className="ws-method__pill ws-method__pill--ok">
              <Icon name="check" size={14} /> Meta split test
            </span>
          )}
        </div>
        {result ? (
          <div className="table-wrap">
            <table className="table ws-table">
              <caption className="sr-only">Results per version (Starticks placements)</caption>
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col" className="num">
                    Impressions
                  </th>
                  <th scope="col" className="num">
                    Clicks
                  </th>
                  <th scope="col" className="num">
                    Attributed orders
                  </th>
                  <th scope="col" className="num">
                    Spend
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
                        {k}: version {v?.version ?? '?'} {result.winner === k && <span className="ws-live">Winner</span>}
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
          <p className="muted text-sm">Results appear once the test has delivered.</p>
        )}
        {result?.note && <p className="text-sm ws-note">{result.note}</p>}
      </div>
      <ConfirmDialog
        open={confirm}
        title="End this test?"
        confirmLabel="End test"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          try {
            await api.organizer.ads.endExperiment(c.id);
            toast('Test ended. The result is saved here.');
            onChange();
          } catch (e) {
            toast(errMsg(e), 'error');
          }
        }}
      >
        <p>Both versions stop being compared and the current result is kept. The live creative keeps running.</p>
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
      ? 'Choose start and end dates'
      : endIso <= startIso
        ? 'The test must end after it starts'
        : startIso < c.schedule.start || endIso > c.schedule.end
          ? 'Keep the test inside the campaign schedule'
          : '';
  const ok = changed && changed !== 'many' && !dateErr;

  if (versions.length < 2)
    return (
      <SectionCard title="Start a test" id="ex-new">
        <div className="ws-locked">
          <Icon name="image" size={18} />
          <p className="text-sm">You need two creative versions to test. Create a new version in the Creative tab that changes one thing, like the image or the headline.</p>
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
      toast('Test started');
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
      Version {v.version} · {v.review === 'approved' ? 'approved' : v.review === 'pending' ? 'in review' : 'rejected'}
      {v.id === c.liveCreativeId ? ' · live' : ''}
    </option>
  );

  return (
    <SectionCard title="Start a test" id="ex-new" sub="Compare two versions that differ in exactly one thing, so you know what made the difference.">
      <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
        <div className="ws-grid2 ws-grid2--tight">
          <Field label="Version A">
            {(p) => (
              <Select {...p} value={a} onChange={(e) => setA(e.target.value)}>
                {versions.map(opt)}
              </Select>
            )}
          </Field>
          <Field label="Version B">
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
              <Icon name="help" size={16} /> Pick two different versions.
            </>
          ) : changed === null ? (
            <>
              <Icon name="x" size={16} /> These versions are identical. Change one thing to test it.
            </>
          ) : changed === 'many' ? (
            <>
              <Icon name="x" size={16} /> More than one thing changed ({diffs(va, vb).join(', ')}). Test one change at a time so the result means something.
            </>
          ) : (
            <>
              <Icon name="check" size={16} /> Only the <strong>{VAR_LABEL[changed!].toLowerCase()}</strong> changed. Good to test.
            </>
          )}
        </div>
        <fieldset className="ws-fieldset">
          <legend className="field__label">What counts as better</legend>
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
          <legend className="field__label">Split</legend>
          <div className="ws-seg" role="radiogroup" aria-label="Split">
            {[
              [5000, '50/50'],
              [7000, '70/30 (more to A)'],
            ].map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={alloc === v} className="ws-seg__opt" onClick={() => setAlloc(v as number)}>
                {l}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="ws-grid2 ws-grid2--tight">
          <Field label="Test starts">
            {(p) => <input {...p} className="input" type="datetime-local" value={start} min={local(c.schedule.start)} max={local(c.schedule.end)} onChange={(e) => setStart(e.target.value)} />}
          </Field>
          <Field label="Test ends" error={dateErr && start && end ? dateErr : undefined} hint={`Campaign ends ${dateLong(c.schedule.end)}`}>
            {(p) => <input {...p} className="input" type="datetime-local" value={end} min={start} max={local(c.schedule.end)} onChange={(e) => setEnd(e.target.value)} />}
          </Field>
        </div>
        {c.channels.some((x) => x.enabled && x.channel !== 'starticks') && (
          <p className="text-xs muted">
            On Starticks placements viewers are split at random. On Facebook and Instagram both versions run and Meta decides who sees which, so those results are observational and don’t decide the
            winner.
          </p>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <div>
          <Button disabled={!ok} loading={busy} onClick={submit}>
            Start test
          </Button>
        </div>
      </div>
    </SectionCard>
  );
}
