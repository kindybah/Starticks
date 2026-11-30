import { useEffect, useId, useMemo, useState } from 'react';
import { ApiError } from '@starticks/client';
import { type PlacementConfig, type StarticksPlacement } from '@starticks/shared';
import { PLACEMENT_LABELS } from '../../i18n/shared';
import { Alert, Badge, Button, Icon, Input, Select, Skeleton, useAsync, useToast } from '@starticks/ui';
import { api } from '../../api';
import { money } from '../../lib';
import { AdsHead, LoadError, PermButton, dollars, parseCents, usePerms } from './common';
import { t } from '../../i18n';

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
  get search() { return t('adsPlacements.searchResults'); },
  get discovery() { return t('adsPlacements.homePageFeed'); },
  get category() { return t('adsPlacements.categoryPages'); },
  get related() { return t('adsPlacements.relatedEventsEventPage'); },
};

function parseRow(r: Row): { value: PlacementConfig | null; errors: Partial<Record<keyof Row, string>>; warnings: string[] } {
  const errors: Partial<Record<keyof Row, string>> = {};
  const warnings: string[] = [];
  const cpmCents = parseCents(r.cpm);
  if (!(cpmCents >= 50 && cpmCents <= 10_000)) errors.cpm = t('adsPlacements.05010000');
  const maxSlots = /^\d+$/.test(r.maxSlots.trim()) ? Number(r.maxSlots) : NaN;
  if (!(maxSlots >= 0 && maxSlots <= 4)) errors.maxSlots = t('adsPlacements.04');
  const parts = r.positions
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const positions = parts.map((s) => (/^\d+$/.test(s) ? Number(s) : NaN));
  if (!positions.length) errors.positions = t('adsPlacements.addLeastOnePosition');
  else if (positions.some((n) => !(n >= 1 && n <= 50))) errors.positions = t('adsPlacements.wholeNumbers150');
  else if (positions.length > 4) errors.positions = t('adsPlacements.up4Positions');
  else if (new Set(positions).size !== positions.length) errors.positions = t('adsPlacements.eachPositionOnce');
  const minRelevance = /^(0(\.\d+)?|1(\.0+)?)$/.test(r.minRelevance.trim()) ? Number(r.minRelevance) : NaN;
  if (!(minRelevance >= 0 && minRelevance <= 1)) errors.minRelevance = t('adsPlacements.01');
  if (!errors.maxSlots && !errors.positions && maxSlots > positions.length) warnings.push(t('adsPlacements.maxslotsSlotsButOnly', { maxSlots, count: positions.length, positions: positions[positions.length - 1] }));
  if (r.enabled && maxSlots === 0) warnings.push(t('adsPlacements.enabled0SlotsSo'));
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
      toast(t('adsPlacements.placementsSavedAdServer'));
    } catch (e) {
      setSaveError(e instanceof ApiError ? e.message : t('common.somethingWentWrong'));
    } finally {
      setSaving(false);
    }
  };

  const previewCfg = parsed.find((p) => p.value?.placement === preview)?.value ?? data?.find((p) => p.placement === preview);

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead
        title={t('adsPlacements.placements')}
        sub={t('adsPlacements.whereSponsoredUnitsAppear')}
        actions={
          <>
            <Button variant="secondary" disabled={!dirty || saving} onClick={() => data && (setRows(data.map(toRow)), setSaveError(''))}>
              {t('common.discard')}
            </Button>
            <PermButton perm="ops" onClick={save} loading={saving} disabled={!dirty || !valid}>
              {t('adsPlacements.savePlacements')}
            </PermButton>
          </>
        }
      />
      {error && <LoadError what="placements" error={error} reload={reload} />}
      {!canEdit && (
        <Alert tone="warning">
          <Icon name="lock" size={18} />
          <span>{t('adsPlacements.viewPlacementsButChanging')}</span>
        </Alert>
      )}
      {saveError && <Alert tone="error">{saveError}</Alert>}
      {!rows && !error && <Skeleton h={300} />}
      {rows && (
        <section className="card">
          <div className="table-scroll">
            <table className="table table--flush placetable" aria-label={t('adsPlacements.placementSettings')}>
              <thead>
                <tr>
                  <th>{t('adsPlacements.placement')}</th>
                  <th>{t('adsPlacements.enabled')}</th>
                  <th>{t('adsPlacements.cpm')}</th>
                  <th>{t('adsPlacements.maxSlots')}</th>
                  <th>{t('adsPlacements.positions')}</th>
                  <th>{t('adsPlacements.minRelevance')}</th>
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
                            {r.enabled ? t('adsPlacements.on') : t('adsPlacements.off')}
                          </span>
                        </label>
                      </td>
                      <Cell error={p.errors.cpm}>
                        {(a) => (
                          <div className="affix affix--sm">
                            <span className="affix__part" aria-hidden="true">
                              $
                            </span>
                            <Input {...a} className="input--sm" inputMode="decimal" aria-label={t('adsPlacements.labelCpmDollars', { label })} value={r.cpm} disabled={!canEdit} onChange={(e) => set(i, { cpm: e.target.value })} />
                          </div>
                        )}
                      </Cell>
                      <Cell error={p.errors.maxSlots}>
                        {(a) => <Input {...a} className="input--sm placetable__num" inputMode="numeric" aria-label={t('adsPlacements.labelMaxSlots', { label })} value={r.maxSlots} disabled={!canEdit} onChange={(e) => set(i, { maxSlots: e.target.value })} />}
                      </Cell>
                      <Cell error={p.errors.positions}>
                        {(a) => <Input {...a} className="input--sm placetable__pos" aria-label={t('adsPlacements.labelPositionsCommaSeparated', { label })} value={r.positions} disabled={!canEdit} onChange={(e) => set(i, { positions: e.target.value })} placeholder="1, 6" />}
                      </Cell>
                      <Cell error={p.errors.minRelevance}>
                        {(a) => <Input {...a} className="input--sm placetable__num" inputMode="decimal" aria-label={t('adsPlacements.labelMinimumRelevance0', { label })} value={r.minRelevance} disabled={!canEdit} onChange={(e) => set(i, { minRelevance: e.target.value })} />}
                      </Cell>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted text-xs placetable__foot">
            {t('adsPlacements.cpmPricePer1')}
          </p>
        </section>
      )}

      {previewCfg && (
        <section className="card card--pad panel" aria-labelledby="mix-title">
          <div className="panel__head">
            <div>
              <h3 id="mix-title">{t('adsPlacements.howResultsMix')}</h3>
              <p className="muted text-sm">{t('adsPlacements.sponsoredUnitsNeverExceed')}</p>
            </div>
            {dirty && <Badge tone="warning">{t('adsPlacements.unsavedSettings')}</Badge>}
          </div>
          <div className="mixctl">
            <label className="field">
              <span className="field__label">{t('adsPlacements.placement')}</span>
              <Select className="input--sm" value={preview} onChange={(e) => setPreview(e.target.value as StarticksPlacement)}>
                {(rows ?? []).map((r) => (
                  <option key={r.placement} value={r.placement}>
                    {PLACEMENT_LABELS[r.placement]}
                  </option>
                ))}
              </Select>
            </label>
            <label className="field">
              <span className="field__label">{t('adsPlacements.resultsScreen')}</span>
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
  const limitedBy = !cfg.enabled ? t('adsPlacements.placementOff') : cfg.maxSlots > cap ? t('adsPlacements.limitedCap25Rule', { cap, visible }) : t('adsPlacements.slotsUsed', { slots, count: cfg.maxSlots });
  const hidden = sorted.filter((p) => p > visible);
  return (
    <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
      <p className="text-sm">
        <strong>
          {t('adsPlacements.sizeSponsoredOrganicOrganic', { size: sponsoredAt.size, organic })}</strong>{' '}
        <span className="muted">
          {t('adsPlacements.limitedbyCpmcentsCpm', { limitedBy, cpmCents: money(cfg.cpmCents) })}{hidden.length > 0 && slots > 0 && t('adsPlacements.positionJoinBelowFold', { join: hidden.join(', ') })}
        </span>
      </p>
      <ol className="mix" aria-label={t('adsPlacements.simulatedResultsList')}>
        {items.map((it) => (
          <li key={it.pos} className={`mix__item ${it.sponsored ? 'mix__item--ad' : ''}`}>
            <span className="mix__pos">{it.pos}</span>
            <span className="mix__thumb" aria-hidden="true" />
            <span className="mix__text">
              <span className="mix__title">{it.sponsored ? t('adsPlacements.promotedEvent') : t('adsPlacements.organicResultN', { n: it.n })}</span>
              {it.sponsored && <span className="mix__label">{t('adsPlacements.sponsored')}</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
