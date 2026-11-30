import { useEffect, useId, useMemo, useState } from 'react';
import { ApiError } from '@starticks/client';
import { PLACEMENT_LABELS, type PlacementConfig, type StarticksPlacement } from '@starticks/shared';
import { Alert, Badge, Button, Icon, Input, Select, Skeleton, useAsync, useToast } from '@starticks/ui';
import { api } from '../../api';
import { money } from '../../lib';
import { AdsHead, LoadError, PermButton, dollars, parseCents, usePerms } from './common';

interface Row {
  placement: StarticksPlacement;
  enabled: boolean;
  cpm: string;
  maxSlots: string;
  positions: string;
  minRelevance: string;
}
const toRow = (p: PlacementConfig): Row => ({
  placement: p.placement,
  enabled: p.enabled,
  cpm: dollars(p.cpmCents),
  maxSlots: String(p.maxSlots),
  positions: p.positions.join(', '),
  minRelevance: String(p.minRelevance),
});

const HINT: Record<StarticksPlacement, string> = {
  search: 'Search results',
  discovery: 'Home page feed',
  category: 'Category pages',
  related: 'Related events on an event page',
};

function parseRow(r: Row): { value: PlacementConfig | null; errors: Partial<Record<keyof Row, string>>; warnings: string[] } {
  const errors: Partial<Record<keyof Row, string>> = {};
  const warnings: string[] = [];
  const cpmCents = parseCents(r.cpm);
  if (!(cpmCents >= 50 && cpmCents <= 10_000)) errors.cpm = 'From $0.50 to $100.00';
  const maxSlots = /^\d+$/.test(r.maxSlots.trim()) ? Number(r.maxSlots) : NaN;
  if (!(maxSlots >= 0 && maxSlots <= 4)) errors.maxSlots = 'From 0 to 4';
  const parts = r.positions
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const positions = parts.map((s) => (/^\d+$/.test(s) ? Number(s) : NaN));
  if (!positions.length) errors.positions = 'Add at least one position';
  else if (positions.some((n) => !(n >= 1 && n <= 50))) errors.positions = 'Whole numbers from 1 to 50';
  else if (positions.length > 4) errors.positions = 'Up to 4 positions';
  else if (new Set(positions).size !== positions.length) errors.positions = 'Each position once';
  const minRelevance = /^(0(\.\d+)?|1(\.0+)?)$/.test(r.minRelevance.trim()) ? Number(r.minRelevance) : NaN;
  if (!(minRelevance >= 0 && minRelevance <= 1)) errors.minRelevance = 'From 0 to 1';
  if (!errors.maxSlots && !errors.positions && maxSlots > positions.length) warnings.push(`${maxSlots} slots but only ${positions.length} position${positions.length === 1 ? '' : 's'}: extra units stack at position ${positions[positions.length - 1]}.`);
  if (r.enabled && maxSlots === 0) warnings.push('Enabled with 0 slots, so nothing is served here.');
  if (Object.keys(errors).length) return { value: null, errors, warnings };
  return { value: { placement: r.placement, enabled: r.enabled, cpmCents, maxSlots, positions: [...positions].sort((a, b) => a - b), minRelevance }, errors, warnings };
}

export function AdsPlacements() {
  const toast = useToast();
  const perms = usePerms();
  const canEdit = perms.has('ops');
  const { data, error, reload, setData } = useAsync(() => api.admin.ads.placements(), []);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [preview, setPreview] = useState<StarticksPlacement>('search');
  const [visible, setVisible] = useState(12);

  useEffect(() => {
    if (data) setRows(data.map(toRow));
  }, [data]);
  const parsed = useMemo(() => rows?.map(parseRow) ?? [], [rows]);
  const valid = parsed.length > 0 && parsed.every((p) => p.value);
  const dirty = !!rows && !!data && JSON.stringify(rows) !== JSON.stringify(data.map(toRow));

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs!.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    setSaveError('');
    try {
      const next = await api.admin.ads.savePlacements(parsed.map((p) => p.value!));
      setData(next);
      toast('Placements saved. The ad server uses them on the next request.');
    } catch (e) {
      setSaveError(e instanceof ApiError ? e.message : 'Something went wrong');
    } finally {
      setSaving(false);
    }
  };

  const previewCfg = parsed.find((p) => p.value?.placement === preview)?.value ?? data?.find((p) => p.placement === preview);

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead
        title="Placements"
        sub="Where sponsored units can appear on Starticks, and what each qualified impression costs."
        actions={
          <>
            <Button variant="secondary" disabled={!dirty || saving} onClick={() => data && (setRows(data.map(toRow)), setSaveError(''))}>
              Discard
            </Button>
            <PermButton perm="ops" onClick={save} loading={saving} disabled={!dirty || !valid}>
              Save placements
            </PermButton>
          </>
        }
      />
      {error && <LoadError what="placements" error={error} reload={reload} />}
      {!canEdit && (
        <Alert tone="warning">
          <Icon name="lock" size={18} />
          <span>You can view placements, but changing them needs the ops permission.</span>
        </Alert>
      )}
      {saveError && <Alert tone="error">{saveError}</Alert>}
      {!rows && !error && <Skeleton h={300} />}
      {rows && (
        <section className="card">
          <div className="table-scroll">
            <table className="table table--flush placetable" aria-label="Placement settings">
              <thead>
                <tr>
                  <th>Placement</th>
                  <th>Enabled</th>
                  <th>CPM</th>
                  <th>Max slots</th>
                  <th>Positions</th>
                  <th>Min relevance</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const p = parsed[i]!;
                  const label = PLACEMENT_LABELS[r.placement];
                  const id = `pl-${r.placement}`;
                  return (
                    <tr key={r.placement} className={r.enabled ? '' : 'is-muted'}>
                      <td>
                        <strong id={id}>{label}</strong>
                        <div className="muted text-xs">{HINT[r.placement]}</div>
                        {p.warnings.map((w) => (
                          <div key={w} className="placetable__warn text-xs">
                            <Icon name="help" size={12} /> {w}
                          </div>
                        ))}
                      </td>
                      <td>
                        <label className="switch switch--sm">
                          <input type="checkbox" checked={r.enabled} disabled={!canEdit} onChange={(e) => set(i, { enabled: e.target.checked })} aria-labelledby={id} aria-describedby={`${id}-en`} />
                          <span className="switch__track" aria-hidden="true" />
                          <span id={`${id}-en`} className="text-xs">
                            {r.enabled ? 'On' : 'Off'}
                          </span>
                        </label>
                      </td>
                      <Cell error={p.errors.cpm}>
                        {(a) => (
                          <div className="affix affix--sm">
                            <span className="affix__part" aria-hidden="true">
                              $
                            </span>
                            <Input {...a} className="input--sm" inputMode="decimal" aria-label={`${label} CPM in dollars`} value={r.cpm} disabled={!canEdit} onChange={(e) => set(i, { cpm: e.target.value })} />
                          </div>
                        )}
                      </Cell>
                      <Cell error={p.errors.maxSlots}>
                        {(a) => <Input {...a} className="input--sm placetable__num" inputMode="numeric" aria-label={`${label} max slots`} value={r.maxSlots} disabled={!canEdit} onChange={(e) => set(i, { maxSlots: e.target.value })} />}
                      </Cell>
                      <Cell error={p.errors.positions}>
                        {(a) => <Input {...a} className="input--sm placetable__pos" aria-label={`${label} positions, comma separated`} value={r.positions} disabled={!canEdit} onChange={(e) => set(i, { positions: e.target.value })} placeholder="1, 6" />}
                      </Cell>
                      <Cell error={p.errors.minRelevance}>
                        {(a) => <Input {...a} className="input--sm placetable__num" inputMode="decimal" aria-label={`${label} minimum relevance, 0 to 1`} value={r.minRelevance} disabled={!canEdit} onChange={(e) => set(i, { minRelevance: e.target.value })} />}
                      </Cell>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted text-xs placetable__foot">
            CPM is the price per 1,000 qualified impressions (at least 50% visible for 1 second). Positions are 1-based places in the results list. Relevance runs from 0 to 1; campaigns below the minimum aren’t shown.
          </p>
        </section>
      )}

      {previewCfg && (
        <section className="card card--pad panel" aria-labelledby="mix-title">
          <div className="panel__head">
            <div>
              <h3 id="mix-title">How results mix</h3>
              <p className="muted text-sm">Sponsored units never exceed 25% of visible results, and an organic duplicate is removed in favour of the sponsored card.</p>
            </div>
            {dirty && <Badge tone="warning">Unsaved settings</Badge>}
          </div>
          <div className="mixctl">
            <label className="field">
              <span className="field__label">Placement</span>
              <Select className="input--sm" value={preview} onChange={(e) => setPreview(e.target.value as StarticksPlacement)}>
                {(rows ?? []).map((r) => (
                  <option key={r.placement} value={r.placement}>
                    {PLACEMENT_LABELS[r.placement]}
                  </option>
                ))}
              </Select>
            </label>
            <label className="field">
              <span className="field__label">Results on screen</span>
              <Select className="input--sm" value={visible} onChange={(e) => setVisible(Number(e.target.value))}>
                {[4, 8, 12, 20].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          <MixPreview cfg={previewCfg} visible={visible} />
        </section>
      )}
    </div>
  );
}

function Cell({ error, children }: { error?: string; children: (a: { 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => React.ReactNode }) {
  const id = useId();
  return (
    <td className="placetable__cell">
      {children({ 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? id : undefined })}
      {error && (
        <span className="field__error text-xs" id={id}>
          {error}
        </span>
      )}
    </td>
  );
}

/** Simulates one results page: sponsored at configured positions, capped by slots and the 25% rule. */
function MixPreview({ cfg, visible }: { cfg: PlacementConfig; visible: number }) {
  const cap = Math.floor(visible * 0.25);
  const slots = cfg.enabled ? Math.min(cfg.maxSlots, cap) : 0;
  const sponsoredAt = new Set<number>();
  const sorted = [...cfg.positions].sort((a, b) => a - b);
  for (let i = 0; i < slots; i++) {
    let pos = sorted[i] ?? sorted[sorted.length - 1]!;
    while (sponsoredAt.has(pos)) pos++;
    if (pos <= visible) sponsoredAt.add(pos);
  }
  let organic = 0;
  const items = Array.from({ length: visible }, (_, i) => {
    const pos = i + 1;
    if (sponsoredAt.has(pos)) return { pos, sponsored: true as const };
    organic++;
    return { pos, sponsored: false as const, n: organic };
  });
  const limitedBy = !cfg.enabled ? 'This placement is off.' : cfg.maxSlots > cap ? `Limited to ${cap} by the 25% rule (${visible} results).` : `${slots} of ${cfg.maxSlots} slot${cfg.maxSlots === 1 ? '' : 's'} used.`;
  const hidden = sorted.filter((p) => p > visible);
  return (
    <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
      <p className="text-sm">
        <strong>
          {sponsoredAt.size} sponsored · {organic} organic
        </strong>{' '}
        <span className="muted">
          · {limitedBy} {money(cfg.cpmCents)} CPM.
          {hidden.length > 0 && slots > 0 && ` Position ${hidden.join(', ')} is below the fold here.`}
        </span>
      </p>
      <ol className="mix" aria-label="Simulated results list">
        {items.map((it) => (
          <li key={it.pos} className={`mix__item ${it.sponsored ? 'mix__item--ad' : ''}`}>
            <span className="mix__pos">{it.pos}</span>
            <span className="mix__thumb" aria-hidden="true" />
            <span className="mix__text">
              <span className="mix__title">{it.sponsored ? 'Promoted event' : `Organic result ${it.n}`}</span>
              {it.sponsored && <span className="mix__label">Sponsored</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
