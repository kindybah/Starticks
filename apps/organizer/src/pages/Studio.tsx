import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Badge, Button, EmptyState, Icon, Modal, PageSpinner, Select, Tabs, buttonClass, cx, useAsync, useToast } from '@starticks/ui';
import { TICKET_LAYOUTS, TICKET_SIZES, formatCardDate, type EventInput, type PublicEvent, type TicketLayout, type TicketSize, type TicketTemplate } from '@starticks/shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { usePageHeader } from '../components/Shell';
import { SearchBox, Thumb } from '../components/bits';
import { fromEvent, toPayload } from './builder-model';
import { LAYOUT_META, SIZE_SHORT, sampleTicket, useTemplates } from '../studio/lib';
import { TicketPreview } from '../studio/TicketPreview';
import { STUDIO_PRESETS } from '../studio/presets';
import '../studio/studio.css';

type Tab = 'all' | 'presets' | 'mine';

export function Studio() {
  usePageHeader({ title: 'Print studio' });
  const { user } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const tpl = useTemplates();
  const [tab, setTab] = useState<Tab>('all');
  const [apply, setApply] = useState<TicketTemplate | null>(null);
  const [del, setDel] = useState<TicketTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [layout, setLayout] = useState<TicketLayout | 'all'>('all');
  const [size, setSize] = useState<TicketSize | 'all'>('all');
  const sample = useMemo(() => sampleTicket(user?.organizerName), [user?.organizerName]);

  if (tpl.loading) return <PageSpinner />;
  const base = tab === 'presets' ? tpl.builtin : tab === 'mine' ? tpl.custom : tpl.all;
  const needle = q.trim().toLowerCase();
  const shown = base.filter(
    (t) =>
      (layout === 'all' || t.layout === layout) &&
      (size === 'all' || t.size === size) &&
      (!needle || `${t.name} ${LAYOUT_META[t.layout].label} ${SIZE_SHORT[t.size]}`.toLowerCase().includes(needle)),
  );
  const filtering = !!needle || layout !== 'all' || size !== 'all';
  const clearFilters = () => {
    setQ('');
    setLayout('all');
    setSize('all');
  };

  async function remove() {
    if (!del) return;
    setBusy(true);
    try {
      await api.organizer.deleteTemplate(del.id);
      tpl.setCustom(tpl.custom.filter((t) => t.id !== del.id));
      toast('Template deleted');
      setDel(null);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not delete the template', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ '--gap': '24px' } as React.CSSProperties}>
      <section className="studio-hero card">
        <div className="studio-hero__copy">
          <span className="eyebrow">Print studio</span>
          <h1 className="h3">Design tickets people keep</h1>
          <p className="muted">
            Start from a professionally designed preset or build your own. Every ticket carries a scannable QR code and its unique ticket ID, and prints at
            true size on ticket stock, A4/Letter sheets, 80 mm thermal printers or lanyard badges.
          </p>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <Link to="/studio/new" className={buttonClass('primary')}>
              <Icon name="plus" size={18} /> New template
            </Link>
            <Link to="/events" className={buttonClass('secondary')}>
              <Icon name="ticket" size={18} /> Print tickets for an event
            </Link>
          </div>
        </div>
        <div className="studio-hero__art" aria-hidden="true">
          <div className="studio-hero__t1">
            <TicketPreview template={tpl.builtin[1]!} ticket={sampleTicket(user?.organizerName, 1)} shadow />
          </div>
          <div className="studio-hero__t2">
            <TicketPreview template={tpl.builtin[0]!} ticket={sample} shadow />
          </div>
        </div>
      </section>

      {tpl.error && <Alert tone="error">{tpl.error}</Alert>}

      <section className="presets" aria-labelledby="presets-h">
        <div className="presets__head">
          <div>
            <h2 id="presets-h" className="h3">
              Start from a preset
            </h2>
            <p className="text-sm muted">Modern designs with gradients, patterns, foil and barcodes. Customise one and it’s saved as your own template.</p>
          </div>
        </div>
        <div className="presets__row">
          {STUDIO_PRESETS.map((p) => (
            <button key={p.key} type="button" className="preset" onClick={() => nav(`/studio/new?preset=${p.key}`)} aria-label={`Start from ${p.name}: ${p.blurb}`}>
              <span className="preset__art" aria-hidden="true">
                <TicketPreview template={p.template} ticket={sample} maxHeight={112} />
              </span>
              <span className="preset__new" aria-hidden="true">
                New
              </span>
              <span className="preset__name">{p.name}</span>
              <span className="text-xs muted">{p.blurb}</span>
            </button>
          ))}
        </div>
      </section>

      <Tabs
        label="Templates"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'all', label: 'All templates', count: tpl.all.length },
          { value: 'presets', label: 'Presets', count: tpl.builtin.length },
          { value: 'mine', label: 'My templates', count: tpl.custom.length },
        ]}
      />

      <div className="gtools">
        <SearchBox value={q} onChange={setQ} placeholder="Search templates" />
        <Select aria-label="Filter by print size" value={size} onChange={(e) => setSize(e.target.value as TicketSize | 'all')}>
          <option value="all">All sizes</option>
          {TICKET_SIZES.map((s) => (
            <option key={s} value={s}>
              {SIZE_SHORT[s]}
            </option>
          ))}
        </Select>
      </div>
      <div className="gfilters" role="group" aria-label="Filter by layout">
        {(['all', ...TICKET_LAYOUTS] as const).map((l) => (
          <button key={l} type="button" className={cx('st-chip', layout === l && 'st-chip--on')} aria-pressed={layout === l} onClick={() => setLayout(l)}>
            {l === 'all' ? 'All layouts' : LAYOUT_META[l].label}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        filtering ? (
          <EmptyState
            icon="search"
            title="No templates match"
            body="Try another search or clear the filters."
            action={
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon="ticket"
            title="No custom templates yet"
            body="Start from a preset above or duplicate one below to make it yours: add your logo, colours and terms."
            action={
              <Link to="/studio/new" className={buttonClass('primary')}>
                <Icon name="plus" size={18} /> New template
              </Link>
            }
          />
        )
      ) : (
        <div className="tgrid">
          {shown.map((t) => (
            <article key={t.id} className="card tcard">
              <div className="tcard__art">
                <TicketPreview template={t} ticket={sample} maxHeight={170} />
              </div>
              <div className="tcard__body">
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <h3 className="tcard__name truncate">{t.name}</h3>
                    <p className="text-xs muted">
                      {LAYOUT_META[t.layout].label} · {SIZE_SHORT[t.size]}
                    </p>
                    <DesignTags t={t} />
                  </div>
                  {t.builtin ? <Badge>Preset</Badge> : <Badge tone="brand">Yours</Badge>}
                </div>
                <div className="tcard__actions">
                  <Button size="sm" onClick={() => setApply(t)}>
                    Use
                  </Button>
                  <Button size="sm" variant="secondary" icon="copy" onClick={() => nav(`/studio/new?from=${encodeURIComponent(t.id)}`)}>
                    Duplicate
                  </Button>
                  {!t.builtin && (
                    <>
                      <Button size="sm" variant="ghost" icon="edit" onClick={() => nav(`/studio/${t.id}`)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" icon="trash" aria-label={`Delete ${t.name}`} onClick={() => setDel(t)} />
                    </>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {apply && <ApplyModal template={apply} onClose={() => setApply(null)} />}

      <Modal
        open={!!del}
        onClose={() => setDel(null)}
        title="Delete template?"
        footer={
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setDel(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={remove}>
              Delete template
            </Button>
          </div>
        }
      >
        <p>
          <strong>{del?.name}</strong> will be removed. Templates used by an event can’t be deleted until those events use another design.
        </p>
      </Modal>
    </div>
  );
}

/** Little chips for the design options a template uses (gradient, pattern, foil, barcode…). */
function DesignTags({ t }: { t: TicketTemplate }) {
  const d = t.design;
  if (!d) return null;
  const tags = [
    d.background.type === 'gradient' && 'Gradient',
    d.background.type === 'image' && 'Photo',
    d.background.pattern !== 'none' && d.background.pattern[0]!.toUpperCase() + d.background.pattern.slice(1),
    d.sheen && 'Foil',
    d.qr.barcode && 'Barcode',
    d.badge.text && `“${d.badge.text}” badge`,
    d.numbering && 'Numbered',
  ].filter(Boolean) as string[];
  if (!tags.length) return null;
  return (
    <div className="tcard__tags" style={{ marginTop: 6 }}>
      {tags.slice(0, 4).map((x) => (
        <span key={x} className="tcard__tag">
          {x}
        </span>
      ))}
    </div>
  );
}

/** Set a template as the ticket design for one or more events. */
function ApplyModal({ template, onClose }: { template: TicketTemplate; onClose: () => void }) {
  const toast = useToast();
  const events = useAsync(() => api.organizer.events(), []);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = (events.data ?? []).filter((e) => Date.parse(e.endsAt) >= Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function save() {
    setBusy(true);
    setError('');
    try {
      for (const id of picked) {
        const e: PublicEvent = await api.organizer.event(id);
        await api.organizer.update(id, { ...toPayload(fromEvent(e)), ticketTemplateId: template.id } as EventInput);
      }
      toast(`“${template.name}” is now the ticket design for ${picked.size} event${picked.size === 1 ? '' : 's'}`);
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not update the events');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Use “${template.name}”`}
      width={560}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!picked.size} loading={busy} onClick={save}>
            Apply to {picked.size || ''} event{picked.size === 1 ? '' : 's'}
          </Button>
        </div>
      }
    >
      <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
        <p className="muted text-sm">Attendees’ printable tickets and your box-office prints will use this design.</p>
        {error && <Alert tone="error">{error}</Alert>}
        {events.loading ? (
          <PageSpinner />
        ) : list.length === 0 ? (
          <p className="muted">You have no upcoming events yet.</p>
        ) : (
          <div className="applylist">
            {list.map((e) => (
              <label key={e.id} className="applylist__row">
                <input type="checkbox" checked={picked.has(e.id)} onChange={() => toggle(e.id)} />
                <Thumb event={e} size={40} />
                <span style={{ minWidth: 0, flex: 1 }}>
                  <strong className="truncate" style={{ display: 'block' }}>
                    {e.title}
                  </strong>
                  <span className="text-xs muted">{formatCardDate(e.startsAt, e.timezone)}</span>
                </span>
                {e.ticketTemplateId === template.id && <Badge tone="success">In use</Badge>}
              </label>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
