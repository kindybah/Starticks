import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Button, Field, Icon, Input, PageSpinner, Select, Textarea, cx, useToast } from '@starticks/ui';
import {
  BUILTIN_TEMPLATES,
  TICKET_FONTS,
  TICKET_LAYOUTS,
  TICKET_SIZES,
  TICKET_SIZE_SPECS,
  TicketTemplateInput,
  type TicketFields,
  type TicketLayout,
} from '@starticks/shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { usePageHeader } from '../components/Shell';
import { BRAND_SWATCHES, FONT_LABELS, HEX, LAYOUT_META, PALETTES, sampleTicket, toInput } from '../studio/lib';
import { TicketPreview } from '../studio/TicketPreview';

const FIELD_LABELS: Record<keyof TicketFields, string> = {
  date: 'Date & time',
  venue: 'Venue',
  tier: 'Ticket type',
  holder: 'Attendee name',
  price: 'Price',
  orderId: 'Order number',
  organizer: 'Organizer name',
  terms: 'Terms & conditions',
};
const COLOR_LABELS = { background: 'Background', text: 'Text', accent: 'Accent', muted: 'Secondary text' } as const;

export function TemplateEditor() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const [draft, setDraft] = useState<TicketTemplateInput | null>(null);
  const [saved, setSaved] = useState('');
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sampleIdx, setSampleIdx] = useState(0);
  usePageHeader({ title: id ? 'Edit template' : 'New template', back: { to: '/studio', label: 'Print studio' }, hideCreate: true });

  useEffect(() => {
    const from = search.get('from') ?? 'builtin:classic';
    const load = async () => {
      if (id) {
        const { custom } = await api.organizer.templates();
        const t = custom.find((x) => x.id === id);
        if (!t) throw new Error('Template not found');
        return toInput(t);
      }
      const builtin = BUILTIN_TEMPLATES.find((t) => t.id === from);
      if (builtin) return { ...toInput(builtin), name: `${builtin.name} (custom)` };
      const { custom } = await api.organizer.templates();
      const t = custom.find((x) => x.id === from);
      return t ? { ...toInput(t), name: `${t.name} copy` } : toInput(BUILTIN_TEMPLATES[0]!);
    };
    load().then(
      (d) => {
        setDraft(d);
        // A duplicate is unsaved until it's created.
        setSaved(id ? JSON.stringify(d) : '');
      },
      (e: Error) => setError(e.message),
    );
  }, [id, search]);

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
  const sample = useMemo(() => sampleTicket(user?.organizerName, sampleIdx), [user?.organizerName, sampleIdx]);

  if (error && !draft) return <Alert tone="error">{error}</Alert>;
  if (!draft) return <PageSpinner />;

  const set = (patch: Partial<TicketTemplateInput>) => {
    setDraft((d) => ({ ...d!, ...patch }));
    if (Object.keys(issues).length) setIssues({});
  };
  const setColor = (k: keyof TicketTemplateInput['colors'], v: string) => set({ colors: { ...draft.colors, [k]: v } });
  const setLayout = (layout: TicketLayout) => set({ layout, size: LAYOUT_META[layout].size });

  async function save() {
    if (Object.keys(local).length) {
      setIssues(local);
      setError('Fix the highlighted fields to save.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const t = id ? await api.organizer.updateTemplate(id, draft!) : await api.organizer.createTemplate(draft!);
      setSaved(JSON.stringify(toInput(t)));
      setDraft(toInput(t));
      toast(id ? 'Template saved' : 'Template created');
      if (!id) nav(`/studio/${t.id}`, { replace: true });
    } catch (e) {
      if (e instanceof ApiError) {
        setIssues(e.issues);
        setError(e.message);
      } else setError('Could not save the template');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="editor">
      <div className="editor__form stack" style={{ '--gap': '20px' } as React.CSSProperties}>
        {error && <Alert tone="error">{error}</Alert>}

        <Section title="Template">
          <Field label="Name" error={allIssues.name}>
            {(p) => <Input {...p} value={draft.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />}
          </Field>
          <div className="field">
            <span className="field__label">Layout</span>
            <div className="layoutpick" role="radiogroup" aria-label="Layout">
              {TICKET_LAYOUTS.map((l) => (
                <button key={l} type="button" role="radio" aria-checked={draft.layout === l} className={cx('layoutpick__opt', draft.layout === l && 'layoutpick__opt--on')} onClick={() => setLayout(l)}>
                  <LayoutGlyph layout={l} />
                  <span className="layoutpick__name">{LAYOUT_META[l].label}</span>
                  <span className="text-xs muted">{LAYOUT_META[l].blurb}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="grid2">
            <Field label="Paper size" hint="Changing layout picks the recommended size.">
              {(p) => (
                <Select {...p} value={draft.size} onChange={(e) => set({ size: e.target.value as TicketTemplateInput['size'] })}>
                  {TICKET_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {TICKET_SIZE_SPECS[s].label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Typeface">
              {(p) => (
                <Select {...p} value={draft.font} onChange={(e) => set({ font: e.target.value as TicketTemplateInput['font'] })}>
                  {TICKET_FONTS.map((f) => (
                    <option key={f} value={f}>
                      {FONT_LABELS[f]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        </Section>

        <Section title="Colours" sub="Pick a palette, then fine-tune. The QR code always prints on white so it scans on any colour.">
          <div className="palettes">
            {PALETTES.map((p) => (
              <button key={p.name} type="button" className="palette" onClick={() => set({ colors: { ...p.colors } })} aria-label={`Apply ${p.name} palette`}>
                <span className="palette__chips">
                  {Object.values(p.colors).map((c, i) => (
                    <span key={i} style={{ background: c }} />
                  ))}
                </span>
                <span className="text-xs">{p.name}</span>
              </button>
            ))}
          </div>
          <div className="colorrows">
            {(Object.keys(COLOR_LABELS) as (keyof typeof COLOR_LABELS)[]).map((k) => (
              <ColorRow key={k} label={COLOR_LABELS[k]} value={draft.colors[k]} error={allIssues[`colors.${k}`]} onChange={(v) => setColor(k, v)} />
            ))}
          </div>
        </Section>

        <Section title="Branding">
          <ImageField label="Logo" hint="Transparent PNG or SVG works best. Shown in the ticket header." value={draft.logoUrl} error={allIssues.logoUrl} onChange={(logoUrl) => set({ logoUrl })} />
          <ImageField
            label="Background image"
            hint="Softened with your background colour so text stays readable."
            value={draft.backgroundImageUrl}
            error={allIssues.backgroundImageUrl}
            onChange={(backgroundImageUrl) => set({ backgroundImageUrl })}
          />
        </Section>

        <Section title="Content">
          <div className="field">
            <span className="field__label">QR code position</span>
            <div className="segmented" role="radiogroup" aria-label="QR code position">
              {(['right', 'left'] as const).map((q) => (
                <button key={q} type="button" role="radio" aria-checked={draft.qrPosition === q} className="segmented__opt" onClick={() => set({ qrPosition: q })}>
                  {q === 'right' ? 'Right' : 'Left'}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="field__label">Show on ticket</span>
            <span className="field__hint">The QR code and ticket ID are always printed.</span>
            <div className="fieldtoggles">
              {(Object.keys(FIELD_LABELS) as (keyof TicketFields)[]).map((f) => (
                <label key={f} className="check">
                  <input type="checkbox" checked={draft.fields[f]} onChange={(e) => set({ fields: { ...draft.fields, [f]: e.target.checked } })} />
                  {FIELD_LABELS[f]}
                </label>
              ))}
            </div>
          </div>
          <Field label="Terms & conditions" optional hint={`${draft.terms.length}/400${draft.fields.terms ? '' : ' · Turn on “Terms & conditions” above to print them.'}`} error={allIssues.terms}>
            {(p) => <Textarea {...p} rows={3} maxLength={400} value={draft.terms} placeholder="e.g. Non-transferable. Valid for one entry. Re-entry with stub only." onChange={(e) => set({ terms: e.target.value })} />}
          </Field>
        </Section>

        <div className="editor__bar">
          <span className="text-sm muted">{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
          <span className="spacer" />
          <Button variant="ghost" onClick={() => nav('/studio')}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!dirty && !!id} onClick={save}>
            {id ? 'Save template' : 'Create template'}
          </Button>
        </div>
      </div>

      <aside className="editor__preview" aria-label="Live preview">
        <div className="editor__previewhead">
          <span className="eyebrow">Live preview</span>
          <span className="text-xs muted">{TICKET_SIZE_SPECS[draft.size].label}</span>
        </div>
        <div className="editor__stage">
          <TicketPreview template={draft} ticket={sample} maxHeight={520} />
        </div>
        <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
          <Button size="sm" variant="secondary" icon="users" onClick={() => setSampleIdx((i) => i + 1)}>
            Try another attendee
          </Button>
        </div>
        <p className="text-xs muted" style={{ textAlign: 'center' }}>
          Sample data. Real tickets use each attendee’s name, ticket type and unique code.
        </p>
      </aside>
    </div>
  );
}

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="card panel">
      <header>
        <h2>{title}</h2>
        {sub && <p className="muted">{sub}</p>}
      </header>
      <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
        {children}
      </div>
    </section>
  );
}

function ColorRow({ label, value, error, onChange }: { label: string; value: string; error?: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const valid = HEX.test(text);
  return (
    <div className="colorrow">
      <span className="colorrow__label">{label}</span>
      <label className="colorrow__well" style={{ background: HEX.test(value) ? value : '#fff' }}>
        <span className="sr-only">{label} colour picker</span>
        <input type="color" value={HEX.test(value) ? value.toLowerCase() : '#000000'} onChange={(e) => onChange(e.target.value.toUpperCase())} />
      </label>
      <Input
        aria-label={`${label} hex`}
        aria-invalid={!valid || !!error || undefined}
        className="colorrow__hex"
        value={text}
        maxLength={7}
        onChange={(e) => {
          let v = e.target.value.trim().toUpperCase();
          if (v && !v.startsWith('#')) v = `#${v}`;
          setText(v);
          if (HEX.test(v)) onChange(v);
        }}
        onBlur={() => !HEX.test(text) && setText(value)}
      />
      <div className="colorrow__swatches">
        {BRAND_SWATCHES.map((s) => (
          <button key={s} type="button" className={cx('swatch', s === value.toUpperCase() && 'swatch--on')} style={{ background: s }} aria-label={`${label} ${s}`} onClick={() => onChange(s)} />
        ))}
      </div>
      {(!valid || error) && <span className="field__error colorrow__err">{error ?? 'Use a hex colour like #FFC32C'}</span>}
    </div>
  );
}

function ImageField({ label, hint, value, error, onChange }: { label: string; hint: string; value: string; error?: string; onChange: (v: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function upload(file: File) {
    setErr('');
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setErr('Use a JPG, PNG or WebP image');
    if (file.size > 5 * 1024 * 1024) return setErr('Images must be under 5 MB');
    setBusy(true);
    try {
      onChange(await api.organizer.uploadImage(file));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Field label={label} optional hint={hint} error={error ?? (err || undefined)}>
      {(p) => (
        <div className="imgfield">
          <div className="imgfield__thumb">{value ? <img src={value} alt="" /> : <Icon name="image" size={22} />}</div>
          <div className="imgfield__main">
            <Input {...p} type="url" placeholder="Paste an image URL, or upload" value={value} onChange={(e) => onChange(e.target.value.trim())} />
            <div className="row" style={{ '--gap': '8px' } as React.CSSProperties}>
              <Button size="sm" variant="secondary" icon="upload" loading={busy} onClick={() => input.current?.click()}>
                Upload
              </Button>
              {value && (
                <Button size="sm" variant="ghost" icon="x" onClick={() => onChange('')}>
                  Remove
                </Button>
              )}
            </div>
          </div>
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload(f);
              e.target.value = '';
            }}
          />
        </div>
      )}
    </Field>
  );
}

/** Tiny schematic of each layout for the layout picker. */
function LayoutGlyph({ layout }: { layout: TicketLayout }) {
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
