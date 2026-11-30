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
import { t as tr } from '../i18n';

type Tab = 'all' | 'presets' | 'mine';

export function Studio() {
  usePageHeader({ title: tr('common.printStudio') });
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
      toast(tr('studio.templateDeleted'));
      setDel(null);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : tr('studio.couldNotDeleteTemplate'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ '--gap': '24px' } as React.CSSProperties}>
      <section className="studio-hero card">
        <div className="studio-hero__copy">
          <span className="eyebrow">{tr('common.printStudio')}</span>
          <h1 className="h3">{tr('studio.designTicketsPeopleKeep')}</h1>
          <p className="muted">
            {tr('studio.startProfessionallyDesignedPreset')}
          </p>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <Link to="/studio/new" className={buttonClass('primary')}>
              <Icon name="plus" size={18} /> {tr('studio.newTemplate')}
            </Link>
            <Link to="/events" className={buttonClass('secondary')}>
              <Icon name="ticket" size={18} /> {tr('studio.printTicketsEvent')}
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
              {tr('studio.startPreset')}
            </h2>
            <p className="text-sm muted">{tr('studio.modernDesignsGradientsPatterns')}</p>
          </div>
        </div>
        <div className="presets__row">
          {STUDIO_PRESETS.map((p) => (
            <button key={p.key} type="button" className="preset" onClick={() => nav(`/studio/new?preset=${p.key}`)} aria-label={tr('studio.startNameBlurb', { name: p.name, blurb: p.blurb })}>
              <span className="preset__art" aria-hidden="true">
                <TicketPreview template={p.template} ticket={sample} maxHeight={112} />
              </span>
              <span className="preset__new" aria-hidden="true">
                {tr('studio.new')}
              </span>
              <span className="preset__name">{tr(`preset.${p.key}`)}</span>
              <span className="text-xs muted">{p.blurb}</span>
            </button>
          ))}
        </div>
      </section>

      <Tabs
        label={tr('studio.templates')}
        value={tab}
        onChange={setTab}
        items={[
          { value: 'all', label: tr('studio.allTemplates'), count: tpl.all.length },
          { value: 'presets', label: tr('common.presets'), count: tpl.builtin.length },
          { value: 'mine', label: tr('common.myTemplates'), count: tpl.custom.length },
        ]}
      />

      <div className="gtools">
        <SearchBox value={q} onChange={setQ} placeholder={tr('studio.searchTemplates')} />
        <Select aria-label={tr('studio.filterPrintSize')} value={size} onChange={(e) => setSize(e.target.value as TicketSize | 'all')}>
          <option value="all">{tr('studio.allSizes')}</option>
          {TICKET_SIZES.map((s) => (
            <option key={s} value={s}>
              {SIZE_SHORT[s]}
            </option>
          ))}
        </Select>
      </div>
      <div className="gfilters" role="group" aria-label={tr('studio.filterLayout')}>
        {(['all', ...TICKET_LAYOUTS] as const).map((l) => (
          <button key={l} type="button" className={cx('st-chip', layout === l && 'st-chip--on')} aria-pressed={layout === l} onClick={() => setLayout(l)}>
            {l === 'all' ? tr('studio.allLayouts') : LAYOUT_META[l].label}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        filtering ? (
          <EmptyState
            icon="search"
            title={tr('studio.noTemplatesMatch')}
            body={tr('studio.tryAnotherSearchClear')}
            action={
              <Button variant="secondary" onClick={clearFilters}>
                {tr('studio.clearFilters')}
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon="ticket"
            title={tr('studio.noCustomTemplates')}
            body={tr('studio.startPresetAboveDuplicate')}
            action={
              <Link to="/studio/new" className={buttonClass('primary')}>
                <Icon name="plus" size={18} /> {' '}{tr('studio.newTemplate')}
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
                  {t.builtin ? <Badge>{tr('studio.preset')}</Badge> : <Badge tone="brand">{tr('studio.yours')}</Badge>}
                </div>
                <div className="tcard__actions">
                  <Button size="sm" onClick={() => setApply(t)}>
                    {tr('studio.use')}
                  </Button>
                  <Button size="sm" variant="secondary" icon="copy" onClick={() => nav(`/studio/new?from=${encodeURIComponent(t.id)}`)}>
                    {tr('common.duplicate')}
                  </Button>
                  {!t.builtin && (
                    <>
                      <Button size="sm" variant="ghost" icon="edit" onClick={() => nav(`/studio/${t.id}`)}>
                        {tr('common.edit')}
                      </Button>
                      <Button size="sm" variant="ghost" icon="trash" aria-label={tr('studio.deleteName', { name: t.name })} onClick={() => setDel(t)} />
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
        title={tr('studio.deleteTemplate')}
        footer={
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setDel(null)}>
              {tr('common.cancel')}
            </Button>
            <Button variant="danger" loading={busy} onClick={remove}>
              {tr('studio.deleteTemplate2')}
            </Button>
          </div>
        }
      >
        <p>
          <strong>{del?.name}</strong> {tr('studio.removedTemplatesUsedEvent')}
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
    d.background.type === 'gradient' && tr('studio.featGradient'),
    d.background.type === 'image' && tr('studio.featPhoto'),
    d.background.pattern !== 'none' && d.background.pattern[0]!.toUpperCase() + d.background.pattern.slice(1),
    d.sheen && tr('studio.featFoil'),
    d.qr.barcode && tr('studio.featBarcode'),
    d.badge.text && tr('studio.featBadge', { text: d.badge.text }),
    d.numbering && tr('studio.featNumbered'),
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
      toast(tr('studio.nameNowTicketDesign', { name: template.name, count: picked.size }));
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : tr('studio.couldNotUpdateEvents'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={tr('studio.useName', { name: template.name })}
      width={560}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="ghost" onClick={onClose}>
            {tr('common.cancel')}
          </Button>
          <Button disabled={!picked.size} loading={busy} onClick={save}>
            {picked.size ? tr('studio.applyToEvents', { count: picked.size }) : tr('studio.applyToEventsNone')}
          </Button>
        </div>
      }
    >
      <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
        <p className="muted text-sm">{tr('studio.attendeesPrintableTicketsBox')}</p>
        {error && <Alert tone="error">{error}</Alert>}
        {events.loading ? (
          <PageSpinner />
        ) : list.length === 0 ? (
          <p className="muted">{tr('studio.haveNoUpcomingEvents')}</p>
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
                {e.ticketTemplateId === template.id && <Badge tone="success">{tr('studio.use2')}</Badge>}
              </label>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
