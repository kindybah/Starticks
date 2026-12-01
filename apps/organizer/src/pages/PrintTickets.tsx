import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Badge, Button, EmptyState, Icon, PageSpinner, Select, Tabs, buttonClass, useToast } from '@starticks/ui';
import { formatDateRange, type Attendee, type EventInput, type PrintableTicket, type PublicEvent, type TicketTemplate } from '@starticks/shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { usePageHeader } from '../components/Shell';
import { SearchBox } from '../components/bits';
import { fromEvent, toPayload } from './builder-model';
import { LAYOUT_META, SIZE_SHORT, sampleTicket, specFor, toPrintable, useTemplates } from '../studio/lib';
import { TicketPreview } from '../studio/TicketPreview';
import { usePrintSheet } from '../studio/print';
import { PhysicalTickets } from '../studio/PhysicalTickets';
import '../studio/studio.css';
import { t } from '../i18n';
import { useFeatures } from '../features';

const PREVIEW_LIMIT = 6;
type Mode = 'attendees' | 'physical';

export function PrintTickets() {
  const { id } = useParams();
  const toast = useToast();
  const { user } = useAuth();
  const tpl = useTemplates();
  const [event, setEvent] = useState<PublicEvent | null>(null);
  const [attendees, setAttendees] = useState<Attendee[] | null>(null);
  const [error, setError] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [tier, setTier] = useState('all');
  const [status, setStatus] = useState<'all' | 'in' | 'out'>('all');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [savingDefault, setSavingDefault] = useState(false);
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.get('tab') === 'physical' ? 'physical' : 'attendees';
  const setMode = (m: Mode) => setParams(m === 'physical' ? { tab: 'physical' } : {}, { replace: true });
  const printer = usePrintSheet();
  const { printedTickets } = useFeatures();
  const attendeesRef = useRef<Attendee[] | null>(null);
  attendeesRef.current = attendees;
  usePageHeader({ title: t('common.printTickets'), back: { to: id ? `/events/${id}/attendees` : '/events', label: t('printTickets.attendees') }, hideCreate: true });

  useEffect(() => {
    if (!id) return;
    Promise.all([api.organizer.event(id), api.organizer.attendees(id)]).then(
      ([e, a]) => {
        setEvent(e);
        setAttendees(a);
        setTemplateId(e.ticketTemplateId ?? 'builtin:classic');
        setPicked(new Set(a.map((x) => x.code)));
      },
      (e: Error) => setError(e.message),
    );
  }, [id]);

  /** After a print batch is created or voided: fresh tier counts and attendee list (new codes are selectable too). */
  const refresh = useCallback(async () => {
    if (!id) return;
    const [e, a] = await Promise.all([api.organizer.event(id), api.organizer.attendees(id)]);
    const known = new Set((attendeesRef.current ?? []).map((x) => x.code));
    const live = new Set(a.map((x) => x.code));
    setEvent(e);
    setAttendees(a);
    setPicked((s) => new Set([...[...s].filter((c) => live.has(c)), ...a.filter((x) => !known.has(x.code)).map((x) => x.code)]));
  }, [id]);

  const template: TicketTemplate = tpl.find(templateId);
  const spec = specFor(template);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (attendees ?? []).filter(
      (a) =>
        (tier === 'all' || a.tierId === tier) &&
        (status === 'all' || (status === 'in' ? !!a.checkedInAt : !a.checkedInAt)) &&
        (!needle || `${a.holderName} ${a.holderEmail} ${a.code}`.toLowerCase().includes(needle)),
    );
  }, [attendees, tier, status, q]);

  // Switched off by an admin: printing (and issuing printed batches) is unavailable for now.
  if (!printedTickets)
    return (
      <EmptyState
        icon="ticket"
        title={t('feature.printedOffTitle')}
        body={t('feature.printedOff')}
        action={
          <Link to={id ? `/events/${id}/attendees` : '/events'} className={buttonClass('secondary')}>
            {t('printTickets.attendees')}
          </Link>
        }
      />
    );
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!event || !attendees || tpl.loading) return <PageSpinner />;

  const selected = attendees.filter((a) => picked.has(a.code));
  const tickets = selected.map((a) => toPrintable(a, event));
  const allFilteredOn = filtered.length > 0 && filtered.every((a) => picked.has(a.code));

  const toggle = (code: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(code)) n.delete(code);
      else n.add(code);
      return n;
    });
  const toggleFiltered = () =>
    setPicked((s) => {
      const n = new Set(s);
      for (const a of filtered) {
        if (allFilteredOn) n.delete(a.code);
        else n.add(a.code);
      }
      return n;
    });

  // Waits for the ticket fonts and images, then opens the print dialog.
  const print = (list: PrintableTicket[]) => void printer.print(template, list);

  async function makeDefault() {
    if (!event) return;
    setSavingDefault(true);
    try {
      const e = await api.organizer.update(event.id, { ...toPayload(fromEvent(event)), ticketTemplateId: template.id } as EventInput);
      setEvent(e);
      toast(t('printTickets.nameNowEventsTicket', { name: template.name }));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('printTickets.couldNotUpdateEvent'), 'error');
    } finally {
      setSavingDefault(false);
    }
  }

  return (
    <div className="printpage">
      <section className="card printhead">
        <div style={{ minWidth: 0 }}>
          <h1 className="h3 truncate">{event.title}</h1>
          <p className="muted text-sm">{formatDateRange(event.startsAt, event.endsAt, event.timezone)}</p>
        </div>
        {mode === 'attendees' && (
          <div className="printhead__actions">
            <Button variant="secondary" icon="eye" loading={printer.preparing} onClick={() => print([sampleTicket(user?.organizerName), sampleTicket(user?.organizerName, 1), sampleTicket(user?.organizerName, 2)].slice(0, spec.perPage))}>
              {t('printTickets.printSample')}
            </Button>
            <Button icon="download" disabled={!tickets.length || printer.preparing} onClick={() => print(tickets)}>
              {t('printTickets.printLengthTicket', { count: tickets.length })}
            </Button>
          </div>
        )}
      </section>

      <Tabs
        label={t('printTickets.whatPrint')}
        value={mode}
        onChange={setMode}
        items={[
          { value: 'attendees', label: t('printTickets.attendeeTickets'), count: attendees.length },
          { value: 'physical', label: t('printTickets.physicalTickets') },
        ]}
      />

      {mode === 'physical' ? (
        <PhysicalTickets event={event} attendees={attendees} tpl={tpl} printer={printer} onChanged={refresh} />
      ) : (

      <div className="printgrid">
        <div className="stack" style={{ '--gap': '16px', minWidth: 0 } as React.CSSProperties}>
          <section className="card panel">
            <header>
              <h2>{t('printTickets.design')}</h2>
              <p className="muted">
                {LAYOUT_META[template.layout].label} · {SIZE_SHORT[template.size]}
              </p>
            </header>
            <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
              <Select aria-label={t('printTickets.ticketTemplate')} value={template.id} onChange={(e) => setTemplateId(e.target.value)}>
                <optgroup label={t('common.presets')}>
                  {tpl.builtin.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </optgroup>
                {tpl.custom.length > 0 && (
                  <optgroup label={t('common.myTemplates')}>
                    {tpl.custom.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </Select>
              <div className="row" style={{ flexWrap: 'wrap', '--gap': '8px' } as React.CSSProperties}>
                {event.ticketTemplateId === template.id || (!event.ticketTemplateId && template.id === 'builtin:classic') ? (
                  <Badge tone="success" dot>
                    {t('printTickets.eventsTicketDesign')}
                  </Badge>
                ) : (
                  <Button size="sm" variant="secondary" loading={savingDefault} onClick={makeDefault}>
                    {t('printTickets.useEvent')}
                  </Button>
                )}
                <Link to="/studio" className={buttonClass('ghost', 'sm')}>
                  <Icon name="edit" size={16} /> {t('printTickets.openStudio')}
                </Link>
              </div>
              <Alert tone="info">
                <Icon name="download" size={18} />
                <span>
                  {t('printTickets.tipChoose')}{' '}<strong>{t('printTickets.savePdf')}</strong> {t('printTickets.destinationPrintDialogGet')}
                </span>
              </Alert>
            </div>
          </section>

          <section className="card panel">
            <header>
              <h2>{t('printTickets.ticketsPrint')}</h2>
              <p className="muted">
                {t('printTickets.lengthLength2Selected', { length: selected.length, length2: attendees.length })}
              </p>
            </header>
            {attendees.length === 0 ? (
              <EmptyState icon="ticket" title={t('printTickets.noTicketsSold')} body={t('printTickets.usePrintSampleTest')} />
            ) : (
              <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
                <div className="printfilters">
                  <SearchBox value={q} onChange={setQ} placeholder={t('printTickets.searchNameEmailCode')} />
                  <Select aria-label={t('common.ticketType')} value={tier} onChange={(e) => setTier(e.target.value)}>
                    <option value="all">{t('printTickets.allTicketTypes')}</option>
                    {event.tiers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                  <Select aria-label={t('printTickets.checkStatus')} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                    <option value="all">{t('printTickets.anyStatus')}</option>
                    <option value="out">{t('printTickets.notChecked')}</option>
                    <option value="in">{t('printTickets.checked')}</option>
                  </Select>
                </div>
                <div className="table-wrap printtable">
                  <table className="table">
                    <thead>
                      <tr>
                        <th style={{ width: 40 }}>
                          <input type="checkbox" aria-label={t('printTickets.selectAllShown')} checked={allFilteredOn} onChange={toggleFiltered} />
                        </th>
                        <th>{t('printTickets.attendee')}</th>
                        <th>{t('printTickets.ticket')}</th>
                        <th>{t('printTickets.ticketId')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((a) => (
                        <tr key={a.code} onClick={() => toggle(a.code)} style={{ cursor: 'pointer' }}>
                          <td onClick={(e) => e.stopPropagation()}>
                            <input type="checkbox" aria-label={t('printTickets.selectHoldername', { holderName: a.holderName })} checked={picked.has(a.code)} onChange={() => toggle(a.code)} />
                          </td>
                          <td>
                            <strong>{a.holderName}</strong>
                            <div className="text-xs muted">{a.holderEmail}</div>
                          </td>
                          <td>
                            {a.tierName}
                            {a.checkedInAt && (
                              <div>
                                <Badge tone="success">{t('printTickets.checked')}</Badge>
                              </div>
                            )}
                          </td>
                          <td>
                            <span className="code">{a.code}</span>
                          </td>
                        </tr>
                      ))}
                      {filtered.length === 0 && (
                        <tr>
                          <td colSpan={4} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                            {t('printTickets.noTicketsMatchThese')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>

        <section className="card panel printpreview">
          <header>
            <h2>{t('common.preview')}</h2>
            <p className="muted">
              {tickets.length
                ? `${t('printTickets.showingOf', { shown: Math.min(PREVIEW_LIMIT, tickets.length), total: tickets.length })} · ${spec.perPage > 1 ? t('printTickets.perPagePages', { perPage: spec.perPage, count: Math.ceil(tickets.length / spec.perPage) }) : t('printTickets.onePerPage')}`
                : t('printTickets.selectTicketsPreviewThem')}
            </p>
          </header>
          <div className="printpreview__sheet">
            {(tickets.length ? tickets.slice(0, PREVIEW_LIMIT) : [sampleTicket(user?.organizerName)]).map((t) => (
              <TicketPreview key={t.code} template={template} ticket={t} maxHeight={260} />
            ))}
          </div>
        </section>
      </div>

      )}

      {printer.sheet}
    </div>
  );
}
