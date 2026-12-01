import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Button, Icon, Input, PageSpinner, Textarea, cx, useToast } from '@starticks/ui';
import {
  BUILTIN_TEMPLATES,
  TICKET_LAYOUTS,
  TICKET_SIZES,
  TICKET_SIZE_SPECS,
  TicketTemplateInput,
  type TicketDesign,
  type TicketFields,
  type TicketLayout,
  type TicketSize,
} from '@starticks/shared';
import { MM_TO_PX, TicketFace } from '@starticks/ui/ticket';
import { api } from '../api';
import { useAuth } from '../auth';
import { usePageHeader } from '../components/Shell';
import { FONT_LABELS, LAYOUT_META, PALETTES, SIZE_SHORT, placeholderTicket, sampleTicket, specFor, toInput } from '../studio/lib';
import { qrFor } from '../studio/TicketPreview';
import { useHistory } from '../studio/history';
import { AngleDial, ColorField, FontPicker, Panel, PatternPicker, Row, Segmented, Slider, Toggle } from '../studio/controls';
import { contrastChecks, dominantColors, suggestPalettes, type PaletteSuggestion } from '../studio/color';
import { findPreset } from '../studio/presets';
import { usePrintSheet } from '../studio/print';
import '../studio/studio.css';
import { t as tr } from '../i18n';
import { useFeatures } from '../features';

type Draft = TicketTemplateInput;
type PanelId = 'layout' | 'type' | 'colors' | 'background' | 'qr' | 'elements' | 'fields' | 'size';
type Zoom = 'fit' | '100' | '200';

const FIELD_LABELS: Record<keyof TicketFields, string> = {
  get date() { return tr('templateEditor.dateTime'); },
  get venue() { return tr('templateEditor.venue'); },
  get tier() { return tr('common.ticketType'); },
  get holder() { return tr('templateEditor.attendeeName'); },
  get price() { return tr('templateEditor.price'); },
  get orderId() { return tr('templateEditor.orderNumber'); },
  get organizer() { return tr('common.organizerName'); },
  get terms() { return tr('templateEditor.termsConditions'); },
};
const COLOR_LABELS = { get background() { return tr('templateEditor.background'); }, get text() { return tr('templateEditor.text'); }, get accent() { return tr('templateEditor.accent'); }, get muted() { return tr('templateEditor.secondaryText'); } } as const;
const badgeIdeas = () => ['VIP', tr('templateEditor.ideaBackstage'), tr('templateEditor.ideaEarlyBird'), tr('templateEditor.ideaStaff'), tr('templateEditor.ideaPress')];

/** Which parts of a template each inspector panel owns (for "Reset section" and error routing). */
const SECTION_KEYS: Record<PanelId, { top: (keyof Draft)[]; design: (keyof TicketDesign)[] }> = {
  layout: { top: ['layout'], design: ['radius', 'border', 'borderColor', 'perforation', 'align'] },
  type: { top: ['font'], design: ['titleScale', 'titleWeight', 'uppercaseTitle'] },
  colors: { top: ['colors'], design: [] },
  background: { top: ['backgroundImageUrl'], design: ['background', 'sheen'] },
  qr: { top: ['qrPosition'], design: ['qr'] },
  elements: { top: ['logoUrl'], design: ['logoSize', 'logoPosition', 'badge', 'customLines', 'watermark', 'numbering', 'admitText'] },
  fields: { top: ['fields', 'terms'], design: [] },
  size: { top: ['size'], design: [] },
};
const PANEL_TITLES: Record<PanelId, string> = {
  get layout() { return tr('templateEditor.layout'); },
  get type() { return tr('templateEditor.typography'); },
  get colors() { return tr('templateEditor.colours'); },
  get background() { return tr('templateEditor.background'); },
  get qr() { return tr('templateEditor.qrCodes'); },
  get elements() { return tr('templateEditor.elements'); },
  get fields() { return tr('templateEditor.fields'); },
  get size() { return tr('templateEditor.printSize'); },
};

/** The panel an API/zod issue path belongs to, so errors open the right place. */
function panelFor(path: string): PanelId | null {
  const [head, sub] = path.split('.');
  if (head === 'name') return null;
  if (head === 'design' && sub) return (Object.keys(SECTION_KEYS) as PanelId[]).find((p) => SECTION_KEYS[p].design.includes(sub as keyof TicketDesign)) ?? null;
  return (Object.keys(SECTION_KEYS) as PanelId[]).find((p) => SECTION_KEYS[p].top.includes(head as keyof Draft)) ?? null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function TemplateEditor() {
  const { id } = useParams();
  const { maintenance } = useFeatures();
  const [search] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const hist = useHistory<Draft | null>(null);
  const draft = hist.value;
  const [baseline, setBaseline] = useState<Draft | null>(null);
  const [saved, setSaved] = useState('');
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'save' | 'copy'>('');
  const [sampleIdx, setSampleIdx] = useState(0);
  const [useSample, setUseSample] = useState(true);
  const [kind, setKind] = useState<'online' | 'physical'>('online');
  const [zoom, setZoom] = useState<Zoom>('fit');
  const [mat, setMat] = useState<'dark' | 'light'>('dark');
  const [compare, setCompare] = useState(false);
  const [open, setOpen] = useState<Set<PanelId>>(new Set(['layout', 'colors']));
  const printer = usePrintSheet();
  usePageHeader({ title: id ? tr('templateEditor.editTemplate') : tr('templateEditor.newTemplate'), back: { to: '/studio', label: tr('common.printStudio') }, hideCreate: true });

  useEffect(() => {
    const from = search.get('from') ?? 'builtin:classic';
    const preset = findPreset(search.get('preset'));
    const load = async (): Promise<Draft> => {
      if (id) {
        const { custom } = await api.organizer.templates();
        const t = custom.find((x) => x.id === id);
        if (!t) throw new Error(tr('templateEditor.templateNotFound'));
        return toInput(t);
      }
      if (preset) return toInput(preset.template);
      const builtin = BUILTIN_TEMPLATES.find((t) => t.id === from);
      if (builtin) return { ...toInput(builtin), name: `${builtin.name} (custom)` };
      const { custom } = await api.organizer.templates();
      const t = custom.find((x) => x.id === from);
      return t ? { ...toInput(t), name: `${t.name} copy`.slice(0, 60) } : toInput(BUILTIN_TEMPLATES[0]!);
    };
    load().then(
      (d) => {
        hist.reset(d);
        setBaseline(d);
        // A duplicate or preset is unsaved until it's created.
        setSaved(id ? JSON.stringify(d) : '');
        setIssues({});
        setError('');
      },
      (e: Error) => setError(e.message),
    );
  }, [id, search, hist.reset]);

  const dirty = !!draft && JSON.stringify(draft) !== saved;
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const local = useMemo(() => {
    if (!draft) return {};
    const r = TicketTemplateInput.safeParse(draft);
    const out: Record<string, string> = {};
    if (!r.success) for (const i of r.error.issues) out[i.path.join('.')] ??= i.message;
    return out;
  }, [draft]);
  const allIssues = { ...local, ...issues };
  const checks = useMemo(() => (draft ? contrastChecks(draft) : []), [draft]);
  const failing = checks.filter((c) => !c.ok);

  const ticket = useMemo(
    () => (useSample ? sampleTicket(user?.organizerName, sampleIdx, { physical: kind === 'physical' }) : placeholderTicket(kind === 'physical')),
    [useSample, user?.organizerName, sampleIdx, kind],
  );

  /* ---------------- editing helpers */
  const update = useCallback(
    (fn: (d: Draft) => Draft, key = '') => {
      hist.set((d) => (d ? fn(d) : d), key);
      setIssues((x) => (Object.keys(x).length ? {} : x));
    },
    [hist.set],
  );
  const set = (patch: Partial<Draft>, key = '') => update((d) => ({ ...d, ...patch }), key);
  const setD = (patch: Partial<TicketDesign>, key = '') => update((d) => ({ ...d, design: { ...d.design, ...patch } }), key);
  const setBg = (patch: Partial<TicketDesign['background']>, key = '') => update((d) => ({ ...d, design: { ...d.design, background: { ...d.design.background, ...patch } } }), key);
  const setQr = (patch: Partial<TicketDesign['qr']>) => update((d) => ({ ...d, design: { ...d.design, qr: { ...d.design.qr, ...patch } } }));

  const resetSection = (p: PanelId) => {
    if (!baseline) return;
    update((d) => {
      const next: Draft = { ...d, design: { ...d.design } };
      for (const k of SECTION_KEYS[p].top) (next as Record<string, unknown>)[k] = structuredClone(baseline[k]);
      for (const k of SECTION_KEYS[p].design) (next.design as Record<string, unknown>)[k] = structuredClone(baseline.design[k]);
      return next;
    });
  };
  const sectionChanged = (p: PanelId) =>
    !!draft && !!baseline && (SECTION_KEYS[p].top.some((k) => !same(draft[k], baseline[k])) || SECTION_KEYS[p].design.some((k) => !same(draft.design[k], baseline.design[k])));

  const togglePanel = (p: PanelId) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(p)) n.delete(p);
      else n.add(p);
      return n;
    });
  const openPanels = (ps: PanelId[]) => setOpen((s) => new Set([...s, ...ps]));

  /* ---------------- save */
  const save = useCallback(
    async (asNew = false) => {
      if (!draft) return;
      if (Object.keys(local).length) {
        setIssues(local);
        setError(tr('templateEditor.fixHighlightedFieldsSave'));
        openPanels(Object.keys(local).map(panelFor).filter(Boolean) as PanelId[]);
        return;
      }
      setBusy(asNew ? 'copy' : 'save');
      setError('');
      try {
        const body: Draft = asNew ? { ...draft, name: draft.name.endsWith('copy') ? draft.name : `${draft.name} copy`.slice(0, 60) } : draft;
        const t = id && !asNew ? await api.organizer.updateTemplate(id, body) : await api.organizer.createTemplate(body);
        const fresh = toInput(t);
        setSaved(JSON.stringify(fresh));
        hist.reset(fresh);
        setBaseline(fresh);
        toast(asNew ? tr('templateEditor.savedName', { name: t.name }) : id ? tr('templateEditor.templateSaved') : tr('templateEditor.templateCreated'));
        if (!id || asNew) nav(`/studio/${t.id}`, { replace: !asNew });
      } catch (e) {
        if (e instanceof ApiError) {
          setIssues(e.issues);
          setError(e.message);
          openPanels(Object.keys(e.issues).map(panelFor).filter(Boolean) as PanelId[]);
        } else setError(tr('templateEditor.couldNotSaveTemplate'));
      } finally {
        setBusy('');
      }
    },
    [draft, local, id, hist.reset, nav, toast],
  );

  /* ---------------- keyboard shortcuts */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const el = e.target as HTMLElement;
      const typing = el.matches?.('input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, [contenteditable="true"]');
      const k = e.key.toLowerCase();
      if (k === 's') {
        e.preventDefault();
        void save();
      } else if (k === 'z' && !typing) {
        e.preventDefault();
        if (e.shiftKey) hist.redo();
        else hist.undo();
      } else if (k === 'y' && !typing) {
        e.preventDefault();
        hist.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save, hist.undo, hist.redo]);

  if (error && !draft) return <Alert tone="error">{error}</Alert>;
  if (!draft || !baseline) return <PageSpinner />;

  const D = draft.design;
  const setLayout = (layout: TicketLayout) => set({ layout, size: LAYOUT_META[layout].size });
  const setColor = (k: keyof Draft['colors'], v: string) => update((d) => ({ ...d, colors: { ...d.colors, [k]: v } }), `color-${k}`);
  const panelProps = (p: PanelId, icon: ReactNode) => ({
    id: `ip-${p}`,
    title: PANEL_TITLES[p],
    icon,
    open: open.has(p),
    onToggle: () => togglePanel(p),
    onReset: () => resetSection(p),
    resetDisabled: !sectionChanged(p),
  });
  const printPreview = () => {
    const n = specFor(draft).perPage;
    const list = Array.from({ length: n }, (_, i) => (useSample ? sampleTicket(user?.organizerName, i, { physical: kind === 'physical' }) : { ...placeholderTicket(kind === 'physical'), code: `TICKETCOD${i}`, serial: i + 1 }));
    void printer.print(draft, list);
  };

  return (
    <div className="sted">
      {/* ------------------------------------------------ top toolbar */}
      <div className="sted__bar card">
        <div className="sted__name">
          <label htmlFor="tpl-name" className="sr-only">
            {tr('templateEditor.templateName')}
          </label>
          <Input
            id="tpl-name"
            value={draft.name}
            maxLength={60}
            aria-invalid={!!allIssues.name || undefined}
            aria-describedby={allIssues.name ? 'tpl-name-err' : undefined}
            onChange={(e) => set({ name: e.target.value }, 'name')}
            placeholder={tr('templateEditor.templateName')}
          />
          {allIssues.name ? (
            <span id="tpl-name-err" className="field__error" role="alert">
              {allIssues.name}
            </span>
          ) : (
            <span className="text-xs muted" aria-live="polite">
              {dirty ? (id ? tr('common.unsavedChanges') : tr('templateEditor.notSaved')) : tr('common.allChangesSaved')}
            </span>
          )}
        </div>
        <div className="sted__actions">
          <Button variant="ghost" size="sm" icon="eye" onClick={printPreview} loading={printer.preparing}>
            {tr('templateEditor.printPreview')}
          </Button>
          {id && (
            <>
              <Button variant="ghost" size="sm" icon="copy" onClick={() => nav(`/studio/new?from=${encodeURIComponent(id)}`)}>
                {tr('common.duplicate')}
              </Button>
              <Button variant="secondary" size="sm" loading={busy === 'copy'} disabled={!!busy || maintenance} title={maintenance ? tr('maint.saving') : undefined} onClick={() => save(true)}>
                {tr('templateEditor.saveNew')}
              </Button>
            </>
          )}
          <Button size="sm" loading={busy === 'save'} disabled={(!dirty && !!id) || !!busy || maintenance} title={maintenance ? tr('maint.saving') : undefined} onClick={() => save()}>
            {id ? tr('common.save') : tr('templateEditor.createTemplate')}
          </Button>
        </div>
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      <div className="sted__main">
        {/* ------------------------------------------------ canvas */}
        <section className={cx('sted__canvas', `mat--${mat}`)} aria-label={tr('templateEditor.ticketCanvas')}>
          <div className="ctool" role="toolbar" aria-label={tr('templateEditor.canvasTools')}>
            <div className="ctool__group">
              <button type="button" className="st-iconbtn" onClick={hist.undo} disabled={!hist.canUndo} aria-label={tr('templateEditor.undo')} title={tr('templateEditor.undoCtrlZ')}>
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <button type="button" className="st-iconbtn" onClick={hist.redo} disabled={!hist.canRedo} aria-label={tr('templateEditor.redo')} title={tr('templateEditor.redoCtrlShiftZ')}>
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m15 14 5-5-5-5m5 5H9a5 5 0 0 0 0 10h3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <span className="ctool__sep" />
              <button type="button" className={cx('st-chip', compare && 'st-chip--on')} aria-pressed={compare} onClick={() => setCompare((v) => !v)}>
                {tr('templateEditor.beforeAfter')}
              </button>
            </div>
            <div className="ctool__group">
              <Segmented size="sm" label={tr('templateEditor.zoom')} options={['fit', '100', '200'] as const} value={zoom} onChange={setZoom} labels={{ fit: tr('templateEditor.zoomFit'), '100': '100%', '200': '200%' }} />
              <Segmented size="sm" label={tr('templateEditor.canvasBackground')} options={['dark', 'light'] as const} value={mat} onChange={setMat} labels={{ dark: tr('templateEditor.dark'), light: tr('templateEditor.light') }} />
            </div>
          </div>

          <div className={cx('sted__stage', compare && 'sted__stage--compare', compare && specFor(draft).widthMm / specFor(draft).heightMm > 1.3 && 'sted__stage--stacked')}>
            {compare && <Canvas label={tr('templateEditor.before')} template={baseline} ticket={ticket} zoom={zoom} />}
            <Canvas label={compare ? tr('templateEditor.after') : undefined} template={draft} ticket={ticket} zoom={zoom} />
          </div>

          <div className="ctool ctool--foot">
            <div className="ctool__group">
              <Toggle label={tr('templateEditor.sampleData')} checked={useSample} onChange={setUseSample} />
              {useSample && (
                <button type="button" className="st-chip" onClick={() => setSampleIdx((i) => i + 1)}>
                  <Icon name="users" size={14} /> {tr('templateEditor.anotherAttendee')}
                </button>
              )}
            </div>
            <div className="ctool__group">
              <Segmented size="sm" label={tr('templateEditor.ticketKind')} options={['online', 'physical'] as const} value={kind} onChange={setKind} labels={{ online: tr('templateEditor.onlineTicket'), physical: tr('templateEditor.printedTicket') }} />
              <button
                type="button"
                className={cx('st-chip', failing.length ? 'st-chip--warn' : 'st-chip--ok')}
                onClick={() => {
                  openPanels(['colors']);
                  requestAnimationFrame(() => document.getElementById('a11y-checks')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
                }}
              >
                {failing.length ? tr('templateEditor.lengthContrastIssue', { count: failing.length }) : tr('templateEditor.contrastOk')}
              </button>
            </div>
          </div>
          <p className="sted__caption">
            {TICKET_SIZE_SPECS[draft.size].label} · {useSample ? tr('templateEditor.sampleData') : tr('templateEditor.fieldPlaceholders')} · {kind === 'physical' ? tr('templateEditor.printedTicket1Serial') : tr('templateEditor.onlineTicket')}
          </p>
        </section>

        {/* ------------------------------------------------ inspector */}
        <aside className="sted__inspector" aria-label={tr('templateEditor.designInspector')}>
          <Panel {...panelProps('layout', <Icon name="ticket" size={16} />)}>
            <div className="layoutpick layoutpick--compact" role="radiogroup" aria-label={tr('templateEditor.layout')}>
              {TICKET_LAYOUTS.map((l) => (
                <button key={l} type="button" role="radio" aria-checked={draft.layout === l} className={cx('layoutpick__opt', draft.layout === l && 'layoutpick__opt--on')} onClick={() => setLayout(l)}>
                  <LayoutGlyph layout={l} />
                  <span className="layoutpick__name">{LAYOUT_META[l].label}</span>
                </button>
              ))}
            </div>
            <p className="text-xs muted">{tr('templateEditor.blurbChangingLayoutPicks', { blurb: LAYOUT_META[draft.layout].blurb })}</p>
            <Slider label={tr('templateEditor.cornerRadius')} value={D.radius} min={0} max={32} onChange={(radius) => setD({ radius }, 'radius')} format={(v) => `${v}px`} />
            <Row label={tr('templateEditor.border')}>
              <Segmented label={tr('templateEditor.borderStyle')} options={['none', 'solid', 'dashed', 'double'] as const} value={D.border} onChange={(border) => setD({ border })} labels={{ none: tr('templateEditor.none'), solid: tr('templateEditor.solid'), dashed: tr('templateEditor.dashed'), double: tr('templateEditor.double') }} />
            </Row>
            {D.border !== 'none' && <ColorField compact label={tr('templateEditor.borderColour')} value={D.borderColor ?? draft.colors.accent} onChange={(borderColor) => setD({ borderColor }, 'borderColor')} error={allIssues['design.borderColor']} />}
            <Toggle label={tr('templateEditor.perforation')} hint={tr('templateEditor.tearOffNotchesDashed')} checked={D.perforation} onChange={(perforation) => setD({ perforation })} />
            <Row label={tr('templateEditor.alignment')}>
              <Segmented label={tr('templateEditor.textAlignment')} options={['left', 'center'] as const} value={D.align} onChange={(align) => setD({ align })} labels={{ left: tr('templateEditor.left'), center: tr('templateEditor.centre') }} />
            </Row>
          </Panel>

          <Panel {...panelProps('type', <span className="ipanel__aa">Aa</span>)}>
            <FontPicker value={draft.font} onChange={(font) => set({ font })} labels={FONT_LABELS} />
            <Slider label={tr('templateEditor.titleSize')} value={D.titleScale} min={0.8} max={1.6} step={0.05} onChange={(titleScale) => setD({ titleScale }, 'titleScale')} format={(v) => `${Math.round(v * 100)}%`} />
            <Row label={tr('templateEditor.titleWeight')}>
              <Segmented label={tr('templateEditor.titleWeight')} options={['regular', 'bold', 'black'] as const} value={D.titleWeight} onChange={(titleWeight) => setD({ titleWeight })} labels={{ regular: tr('templateEditor.regular'), bold: tr('templateEditor.bold'), black: tr('templateEditor.black') }} />
            </Row>
            <Toggle label={tr('templateEditor.uppercaseTitle')} checked={D.uppercaseTitle} onChange={(uppercaseTitle) => setD({ uppercaseTitle })} />
          </Panel>

          <Panel {...panelProps('colors', <span className="ipanel__dot" />)}>
            <div className="palettes" role="group" aria-label={tr('templateEditor.palettePresets')}>
              {PALETTES.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  className={cx('palette', same(p.colors, draft.colors) && 'palette--on')}
                  aria-pressed={same(p.colors, draft.colors)}
                  onClick={() => update((d) => ({ ...d, colors: { ...p.colors }, design: { ...d.design, background: { ...d.design.background, color2: p.color2 } } }))}
                >
                  <span className="palette__chips" aria-hidden="true">
                    {[...Object.values(p.colors), p.color2].map((c, i) => (
                      <span key={i} style={{ background: c }} />
                    ))}
                  </span>
                  <span className="text-xs">{p.name}</span>
                </button>
              ))}
            </div>
            <LogoPalette
              logoUrl={draft.logoUrl}
              onApply={(s) => update((d) => ({ ...d, colors: { ...s.colors }, design: { ...d.design, background: { ...d.design.background, color2: s.color2 } } }))}
            />
            {(Object.keys(COLOR_LABELS) as (keyof typeof COLOR_LABELS)[]).map((k) => (
              <ColorField key={k} label={COLOR_LABELS[k]} value={draft.colors[k]} error={allIssues[`colors.${k}`]} onChange={(v) => setColor(k, v)} />
            ))}
            <div id="a11y-checks" className="a11y" aria-live="polite">
              <span className="irow__label">{tr('templateEditor.accessibility')}</span>
              <ul>
                {checks.map((c) => (
                  <li key={c.key} className={c.ok ? 'a11y--ok' : 'a11y--bad'}>
                    <span className="a11y__label">{c.label}</span>
                    <span className="a11y__ratio">
                      {c.ratio.toFixed(1)}:1 <span className="a11y__pill">{c.ok ? tr('templateEditor.pass') : tr('templateEditor.needsMin1', { min: c.min })}</span>
                    </span>
                    {c.note && <span className="a11y__note">{c.note}</span>}
                  </li>
                ))}
              </ul>
              {draft.backgroundImageUrl && <p className="text-xs muted">{tr('templateEditor.backgroundPhotoCheckPreview')}</p>}
            </div>
          </Panel>

          <Panel {...panelProps('background', <Icon name="image" size={16} />)}>
            <Row label={tr('templateEditor.fill')}>
              <Segmented
                label={tr('templateEditor.backgroundFill')}
                options={['solid', 'gradient', 'image'] as const}
                value={D.background.type}
                onChange={(type) =>
                  update((d) => ({
                    ...d,
                    // Solid and gradient fills drop the photo (undo brings it back).
                    backgroundImageUrl: type === 'image' ? d.backgroundImageUrl : '',
                    design: { ...d.design, background: { ...d.design.background, type, color2: d.design.background.color2 ?? d.colors.accent } },
                  }))
                }
                labels={{ solid: tr('templateEditor.solid'), gradient: tr('templateEditor.gradient'), image: tr('templateEditor.image') }}
              />
            </Row>
            {D.background.type === 'gradient' && (
              <>
                <ColorField compact label={tr('templateEditor.secondColour')} value={D.background.color2 ?? draft.colors.accent} onChange={(color2) => setBg({ color2 }, 'color2')} error={allIssues['design.background.color2']} />
                <Row label={tr('templateEditor.angle')}>
                  <AngleDial value={D.background.angle} onChange={(angle) => setBg({ angle }, 'angle')} colors={[draft.colors.background, D.background.color2 ?? draft.colors.accent]} />
                </Row>
              </>
            )}
            {D.background.type === 'image' && (
              <>
                <ImageField
                  label={tr('templateEditor.backgroundImage')}
                  hint={tr('templateEditor.jpgPngWebpUnder')}
                  value={draft.backgroundImageUrl}
                  error={allIssues.backgroundImageUrl}
                  onChange={(backgroundImageUrl) => set({ backgroundImageUrl })}
                />
                <Slider label={tr('templateEditor.imageOpacity')} value={D.background.imageOpacity} min={0} max={1} step={0.05} onChange={(imageOpacity) => setBg({ imageOpacity }, 'imageOpacity')} format={(v) => `${Math.round(v * 100)}%`} />
                <Slider label={tr('templateEditor.darkenOverlay')} value={D.background.overlay} min={0} max={1} step={0.05} onChange={(overlay) => setBg({ overlay }, 'overlay')} format={(v) => `${Math.round(v * 100)}%`} />
              </>
            )}
            <Row label={tr('templateEditor.pattern')}>
              <PatternPicker
                value={D.background.pattern}
                onChange={(pattern) => setBg({ pattern })}
                colors={{ background: draft.colors.background, text: draft.colors.text, accent: draft.colors.accent, alt: D.background.color2 ?? draft.colors.muted }}
              />
            </Row>
            {D.background.pattern !== 'none' && (
              <Slider label={tr('templateEditor.patternStrength')} value={D.background.patternOpacity} min={0.02} max={0.6} step={0.02} onChange={(patternOpacity) => setBg({ patternOpacity }, 'patternOpacity')} format={(v) => `${Math.round(v * 100)}%`} />
            )}
            <Toggle label={tr('templateEditor.holographicSheen')} hint="Foil-style shimmer on screen; prints as a soft wash." checked={D.sheen} onChange={(sheen) => setD({ sheen })} />
          </Panel>

          <Panel {...panelProps('qr', <Icon name="qr" size={16} />)}>
            <Row label={tr('templateEditor.position')}>
              <Segmented label={tr('templateEditor.qrCodePosition')} options={['left', 'right'] as const} value={draft.qrPosition} onChange={(qrPosition) => set({ qrPosition })} labels={{ left: tr('templateEditor.left'), right: tr('templateEditor.right') }} />
            </Row>
            <Row label={tr('templateEditor.size')}>
              <Segmented label={tr('templateEditor.qrCodeSize')} options={['s', 'm', 'l'] as const} value={D.qr.size} onChange={(size) => setQr({ size })} labels={{ s: tr('templateEditor.small'), m: tr('templateEditor.medium'), l: tr('templateEditor.large') }} />
            </Row>
            <Toggle label={tr('templateEditor.whiteFrame')} hint={tr('templateEditor.keepsCodeScannableDark')} checked={D.qr.frame} onChange={(frame) => setQr({ frame })} />
            {checks
              .filter((c) => c.key === 'qr' && !c.ok)
              .map((c) => (
                <Alert key={c.key} tone="warning">
                  {c.note ?? tr('templateEditor.lowContrastQrCode')}
                </Alert>
              ))}
            <Toggle label={tr('templateEditor.showTicketCode')} hint={tr('templateEditor.printedUnderQrSo')} checked={D.qr.showCode} onChange={(showCode) => setQr({ showCode })} />
            <Toggle label={tr('templateEditor.code128Barcode')} hint={tr('templateEditor.laserScannersDoor')} checked={D.qr.barcode} onChange={(barcode) => setQr({ barcode })} />
          </Panel>

          <Panel {...panelProps('elements', <Icon name="spark" size={16} />)}>
            <ImageField label={tr('templateEditor.logo')} hint={tr('templateEditor.transparentPngWorksBest')} value={draft.logoUrl} error={allIssues.logoUrl} onChange={(logoUrl) => set({ logoUrl })} />
            <Row label={tr('templateEditor.logoSize')}>
              <Segmented label={tr('templateEditor.logoSize')} options={['s', 'm', 'l'] as const} value={D.logoSize} onChange={(logoSize) => setD({ logoSize })} labels={{ s: 'S', m: 'M', l: 'L' }} />
            </Row>
            <Row label={tr('templateEditor.logoPosition')}>
              <Segmented label={tr('templateEditor.logoPosition')} options={['top-left', 'center', 'top-right'] as const} value={D.logoPosition} onChange={(logoPosition) => setD({ logoPosition })} labels={{ 'top-left': tr('templateEditor.left'), center: tr('templateEditor.centre'), 'top-right': tr('templateEditor.right') }} />
            </Row>
            <div className="isub">
              <span className="irow__label">{tr('templateEditor.badge')}</span>
              <div className="ibadge">
                <Input
                  aria-label={tr('templateEditor.badgeText')}
                  placeholder={tr('templateEditor.eGVip')}
                  maxLength={24}
                  value={D.badge.text}
                  aria-invalid={!!allIssues['design.badge.text'] || undefined}
                  onChange={(e) => setD({ badge: { ...D.badge, text: e.target.value } }, 'badge')}
                />
                <div className="st-chips" role="group" aria-label={tr('templateEditor.badgeIdeas')}>
                  {badgeIdeas().map((b) => (
                    <button key={b} type="button" className={cx('st-chip', D.badge.text === b && 'st-chip--on')} aria-pressed={D.badge.text === b} onClick={() => setD({ badge: { ...D.badge, text: D.badge.text === b ? '' : b } })}>
                      {b}
                    </button>
                  ))}
                </div>
              </div>
              {allIssues['design.badge.text'] && <span className="field__error">{allIssues['design.badge.text']}</span>}
              {D.badge.text && <ColorField compact label={tr('templateEditor.badgeColour')} value={D.badge.color ?? draft.colors.accent} onChange={(color) => setD({ badge: { ...D.badge, color } }, 'badgecolor')} error={allIssues['design.badge.color']} />}
            </div>
            <div className="isub">
              <span className="irow__label">{tr('templateEditor.customLines')}</span>
              <span className="text-xs muted">{tr('templateEditor.likeGateBDress')}</span>
              {D.customLines.map((l, i) => (
                <div key={i} className="cline">
                  <Input
                    aria-label={tr('templateEditor.lineILabel', { i: i + 1 })}
                    placeholder={tr('templateEditor.label')}
                    maxLength={24}
                    value={l.label}
                    aria-invalid={!!allIssues[`design.customLines.${i}.label`] || undefined}
                    onChange={(e) => setD({ customLines: D.customLines.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) }, `cl${i}l`)}
                  />
                  <Input
                    aria-label={tr('templateEditor.lineIValue', { i: i + 1 })}
                    placeholder={tr('templateEditor.value')}
                    maxLength={60}
                    value={l.value}
                    aria-invalid={!!allIssues[`design.customLines.${i}.value`] || undefined}
                    onChange={(e) => setD({ customLines: D.customLines.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) }, `cl${i}v`)}
                  />
                  <button type="button" className="st-iconbtn" aria-label={tr('templateEditor.removeLineI', { i: i + 1 })} onClick={() => setD({ customLines: D.customLines.filter((_, j) => j !== i) })}>
                    <Icon name="trash" size={16} />
                  </button>
                  {(allIssues[`design.customLines.${i}.label`] || allIssues[`design.customLines.${i}.value`]) && (
                    <span className="field__error cline__err">{allIssues[`design.customLines.${i}.label`] ?? allIssues[`design.customLines.${i}.value`]}</span>
                  )}
                </div>
              ))}
              {D.customLines.length < 3 && (
                <Button size="sm" variant="secondary" icon="plus" onClick={() => setD({ customLines: [...D.customLines, { label: '', value: '' }] })}>
                  {tr('templateEditor.addLine')}
                </Button>
              )}
              {allIssues['design.customLines'] && <span className="field__error">{allIssues['design.customLines']}</span>}
            </div>
            <Row label={tr('templateEditor.watermark')} htmlFor="wm" error={allIssues['design.watermark']} hint={tr('templateEditor.largeDiagonalTextBehind')}>
              <Input id="wm" maxLength={30} placeholder={tr('templateEditor.eGVip2026')} value={D.watermark} onChange={(e) => setD({ watermark: e.target.value }, 'watermark')} />
            </Row>
            <Row label={tr('templateEditor.admitText')} htmlFor="admit" error={allIssues['design.admitText']}>
              <Input id="admit" maxLength={24} placeholder={tr('templateEditor.admitOne')} value={D.admitText} onChange={(e) => setD({ admitText: e.target.value }, 'admit')} />
            </Row>
            <Toggle label={tr('templateEditor.numbering')} hint={tr('templateEditor.printsNo0001Printed')} checked={D.numbering} onChange={(numbering) => setD({ numbering })} />
          </Panel>

          <Panel {...panelProps('fields', <Icon name="list" size={16} />)}>
            <span className="text-xs muted">{tr('templateEditor.qrCodeTicketId')}</span>
            <div className="fieldtoggles">
              {(Object.keys(FIELD_LABELS) as (keyof TicketFields)[]).map((f) => (
                <label key={f} className="check">
                  <input type="checkbox" checked={draft.fields[f]} onChange={(e) => set({ fields: { ...draft.fields, [f]: e.target.checked } })} />
                  {FIELD_LABELS[f]}
                </label>
              ))}
            </div>
            <Row label={tr('templateEditor.termsConditions')} htmlFor="terms" error={allIssues.terms} hint={`${draft.terms.length}/400${draft.fields.terms ? '' : ` · ${tr('templateEditor.turnOnTerms')}`}`}>
              <Textarea id="terms" rows={3} maxLength={400} value={draft.terms} placeholder={tr('templateEditor.eGNonTransferable')} onChange={(e) => set({ terms: e.target.value }, 'terms')} />
            </Row>
          </Panel>

          <Panel {...panelProps('size', <Icon name="file" size={16} />)}>
            <div className="sizepick" role="radiogroup" aria-label={tr('templateEditor.printSize')}>
              {TICKET_SIZES.map((s: TicketSize) => {
                const sp = TICKET_SIZE_SPECS[s];
                const ratio = sp.widthMm / sp.heightMm;
                return (
                  <button key={s} type="button" role="radio" aria-checked={draft.size === s} className={cx('sizepick__opt', draft.size === s && 'sizepick__opt--on')} onClick={() => set({ size: s })}>
                    <span className="sizepick__shape" aria-hidden="true">
                      <span style={{ width: ratio >= 1 ? 40 : 40 * ratio, height: ratio >= 1 ? 40 / ratio : 40 }} />
                    </span>
                    <span className="sizepick__text">
                      <strong>{SIZE_SHORT[s]}</strong>
                      <span className="text-xs muted">
                        {tr('templateEditor.roundRound2Mm', { round: Math.round(sp.widthMm), round2: Math.round(sp.heightMm) })}{sp.perPage > 1 ? tr('templateEditor.perpagePerPage', { perPage: sp.perPage }) : ''}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            {LAYOUT_META[draft.layout].size !== draft.size && <p className="text-xs muted">{tr('templateEditor.labelDesignedSizeShort', { label: LAYOUT_META[draft.layout].label, SIZE_SHORT: SIZE_SHORT[LAYOUT_META[draft.layout].size] })}</p>}
          </Panel>
        </aside>
      </div>
      {printer.sheet}
    </div>
  );
}

/* ------------------------------------------------------------------ canvas */

function Canvas({ template, ticket, zoom, label }: { template: Draft; ticket: ReturnType<typeof sampleTicket>; zoom: Zoom; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e!.contentRect.width, h: e!.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const spec = specFor(template);
  const natW = spec.widthMm * MM_TO_PX;
  const natH = spec.heightMm * MM_TO_PX;
  const pad = box.w < 500 ? 24 : 56;
  const fit = box.w ? Math.max(0.1, Math.min((box.w - pad) / natW, (box.h - pad) / natH, 2.5)) : 0;
  const scale = zoom === 'fit' ? fit : zoom === '100' ? 1 : 2;
  return (
    <div className="canvas" data-zoom={zoom}>
      {label && <span className="canvas__label">{label}</span>}
      <div ref={ref} className="canvas__viewport" tabIndex={zoom === 'fit' ? undefined : 0} aria-label={label ? tr('templateEditor.labelPreview', { label }) : tr('templateEditor.ticketPreview')} role="img">
        {scale > 0 && (
          <div className="canvas__inner" style={{ width: Math.max(box.w, natW * scale + pad), height: Math.max(box.h, natH * scale + pad) }}>
            <div className="canvas__paper" style={{ borderRadius: `${template.design.radius * scale}px` }}>
              <TicketFace template={template} ticket={ticket} qr={qrFor(ticket.code)} widthMm={spec.widthMm} heightMm={spec.heightMm} scale={scale} />
            </div>
          </div>
        )}
      </div>
      <span className="canvas__zoom">{Math.round(scale * 100)}%</span>
    </div>
  );
}

/* ------------------------------------------------------------------ logo → palette */

function LogoPalette({ logoUrl, onApply }: { logoUrl: string; onApply: (s: PaletteSuggestion) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [list, setList] = useState<PaletteSuggestion[] | null>(null);
  const [from, setFrom] = useState<string[]>([]);
  useEffect(() => {
    setList(null);
    setErr('');
  }, [logoUrl]);
  async function run() {
    setBusy(true);
    setErr('');
    try {
      const cols = await dominantColors(logoUrl);
      setFrom(cols);
      setList(suggestPalettes(cols));
    } catch (e) {
      setErr(e instanceof Error ? e.message : tr('templateEditor.couldntReadLogo'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="logopal">
      <div className="logopal__head">
        <Button size="sm" variant="secondary" icon="spark" loading={busy} disabled={!logoUrl} onClick={run}>
          {tr('templateEditor.suggestPaletteLogo')}
        </Button>
        {!logoUrl && <span className="text-xs muted">{tr('templateEditor.addLogoElementsFirst')}</span>}
        {from.length > 0 && list && (
          <span className="logopal__src" aria-label={tr('templateEditor.logoColoursJoin', { join: from.join(', ') })}>
            {from.map((c) => (
              <span key={c} style={{ background: c }} title={c} />
            ))}
          </span>
        )}
      </div>
      {err && <span className="field__error">{err}</span>}
      {list && (
        <div className="palettes" role="group" aria-label={tr('templateEditor.palettesLogo')}>
          {list.map((p) => (
            <button key={p.name} type="button" className="palette" onClick={() => onApply(p)}>
              <span className="palette__chips" aria-hidden="true">
                {[...Object.values(p.colors), p.color2].map((c, i) => (
                  <span key={i} style={{ background: c }} />
                ))}
              </span>
              <span className="text-xs">{p.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ image upload */

function ImageField({ label, hint, value, error, onChange }: { label: string; hint: string; value: string; error?: string; onChange: (v: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [drag, setDrag] = useState(false);
  const fieldId = `img-${label.replace(/\W+/g, '-').toLowerCase()}`;
  async function upload(file: File) {
    setErr('');
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setErr(tr('templateEditor.useJpgPngWebp'));
    if (file.size > 5 * 1024 * 1024) return setErr(tr('templateEditor.imagesMustUnder5'));
    setBusy(true);
    try {
      onChange(await api.organizer.uploadImage(file));
    } catch (e) {
      setErr(e instanceof Error ? e.message : tr('common.uploadFailed'));
    } finally {
      setBusy(false);
    }
  }
  const msg = error ?? (err || undefined);
  return (
    <div
      className={cx('imgdrop', drag && 'imgdrop--drag')}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        const f = e.dataTransfer.files?.[0];
        if (f) void upload(f);
      }}
    >
      <label className="irow__label" htmlFor={fieldId}>
        {label} <span className="muted" style={{ fontWeight: 500 }}>{tr('templateEditor.optional')}</span>
      </label>
      <div className="imgdrop__row">
        <div className="imgdrop__thumb">{value ? <img src={value} alt="" /> : <Icon name="image" size={20} />}</div>
        <div className="imgdrop__main">
          <Input id={fieldId} type="url" placeholder={tr('templateEditor.pasteImageUrlUpload')} value={value} aria-invalid={!!msg || undefined} aria-describedby={`${fieldId}-msg`} onChange={(e) => onChange(e.target.value.trim())} />
          <div className="row" style={{ '--gap': '8px' } as React.CSSProperties}>
            <Button size="sm" variant="secondary" icon="upload" loading={busy} onClick={() => input.current?.click()}>
              {tr('common.upload')}
            </Button>
            {value && (
              <Button size="sm" variant="ghost" icon="x" onClick={() => onChange('')}>
                {tr('common.remove')}
              </Button>
            )}
          </div>
        </div>
      </div>
      <span id={`${fieldId}-msg`} className={msg ? 'field__error' : 'text-xs muted'} role={msg ? 'alert' : undefined}>
        {msg ?? tr('templateEditor.hintDropFileHere', { hint })}
      </span>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        aria-label={tr('templateEditor.uploadTolowercase', { toLowerCase: label.toLowerCase() })}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
          e.target.value = '';
        }}
      />
    </div>
  );
}

/** Tiny schematic of each layout for the layout picker. */
export function LayoutGlyph({ layout }: { layout: TicketLayout }) {
  const common = { width: 64, height: 36, viewBox: '0 0 64 36', 'aria-hidden': true } as const;
  switch (layout) {
    case 'classic':
      return (
        <svg {...common}>
          <rect width="64" height="36" rx="3" fill="#000" />
          <rect width="2.5" height="36" fill="#FFC32C" />
          <rect x="8" y="8" width="26" height="4" rx="1" fill="#fff" />
          <rect x="8" y="16" width="18" height="2" rx="1" fill="#71717a" />
          <line x1="44" y1="2" x2="44" y2="34" stroke="#71717a" strokeDasharray="2 2" />
          <rect x="48" y="11" width="12" height="12" rx="1" fill="#fff" />
        </svg>
      );
    case 'festival':
      return (
        <svg {...common}>
          <rect width="64" height="36" rx="3" fill="#00D9C5" />
          <rect width="7" height="36" fill="#000" />
          <path d="M0 4l7-4M0 12l7-4M0 20l7-4M0 28l7-4M0 36l7-4" stroke="#FFC32C" strokeWidth="2" />
          <rect x="12" y="8" width="30" height="6" rx="1" fill="#000" />
          <rect x="12" y="18" width="20" height="2" rx="1" fill="#0B4D47" />
          <rect x="48" y="11" width="12" height="12" rx="1" fill="#fff" />
        </svg>
      );
    case 'minimal':
      return (
        <svg {...common}>
          <rect x="0.5" y="0.5" width="63" height="35" rx="3" fill="#fff" stroke="#d4d4d8" />
          <rect width="64" height="2" fill="#00D9C5" />
          <rect x="7" y="9" width="24" height="3" rx="1" fill="#000" />
          <path d="M7 20h30M7 25h30M7 30h30" stroke="#e4e4e7" />
          <rect x="46" y="12" width="12" height="12" rx="1" fill="#000" />
        </svg>
      );
    case 'stub':
      return (
        <svg {...common}>
          <rect width="64" height="36" rx="2" fill="#FFF8E6" />
          <rect x="3" y="3" width="39" height="30" fill="none" stroke="#000" />
          <rect x="11" y="13" width="23" height="3" rx="1" fill="#1A1A1A" />
          <line x1="46" y1="2" x2="46" y2="34" stroke="#7A6A45" strokeDasharray="1.5 2" />
          <rect x="49" y="12" width="11" height="11" rx="1" fill="#000" />
        </svg>
      );
    case 'thermal':
      return (
        <svg {...common}>
          <rect x="20" y="0.5" width="24" height="35" fill="#fff" stroke="#d4d4d8" />
          <path d="M23 8h18M23 13h18M23 17h12" stroke="#000" strokeDasharray="1.5 1" />
          <rect x="26" y="21" width="12" height="11" fill="#000" />
        </svg>
      );
    case 'badge':
      return (
        <svg {...common}>
          <rect x="10" y="0.5" width="44" height="35" rx="3" fill="#fff" stroke="#d4d4d8" />
          <rect x="10" y="0.5" width="44" height="9" rx="3" fill="#FFC32C" />
          <rect x="27" y="2.5" width="10" height="2" rx="1" fill="#fff" />
          <rect x="15" y="15" width="20" height="5" rx="1" fill="#000" />
          <rect x="15" y="24" width="12" height="3" rx="1.5" fill="#000" />
          <rect x="40" y="20" width="10" height="10" rx="1" fill="#000" />
        </svg>
      );
  }
}
