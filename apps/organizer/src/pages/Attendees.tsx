import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Badge, Button, EmptyState, Icon, PageSpinner, Tabs, buttonClass, useAsync, useToast } from '@starticks/ui';
import { formatDateRange, minorToInput, type Attendee } from '@starticks/shared';
import { api } from '../api';
import { usePageHeader } from '../components/Shell';
import { useOrg } from '../org';
import { serialLabel } from '../scanner';
import { Kpi, SearchBox, StatusBadge, Thumb } from '../components/bits';
import { capacity, downloadCsv, shortDateTime, sold } from '../lib';
import { t } from '../i18n';
import { useFeatures } from '../features';

type Filter = 'all' | 'in' | 'out';
type Kind = 'all' | 'online' | 'physical';

export function Attendees() {
  const { id } = useParams();
  usePageHeader({ title: t('attendees.attendees'), back: { to: '/events', label: t('common.events') } });
  const toast = useToast();
  const data = useAsync(() => Promise.all([api.organizer.event(id!), api.organizer.attendees(id!)]), [id]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [kind, setKind] = useState<Kind>('all');
  const { can } = useOrg();
  const { printedTickets } = useFeatures();
  const [busy, setBusy] = useState<string | null>(null);

  const [event, attendees] = data.data ?? [null, [] as Attendee[]];
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return attendees.filter(
      (a) =>
        (filter === 'all' || (filter === 'in' ? !!a.checkedInAt : !a.checkedInAt)) &&
        (kind === 'all' || (kind === 'physical' ? !!a.physical : !a.physical)) &&
        (!n || `${a.holderName} ${a.holderEmail} ${a.code} ${serialLabel(a.serial)}`.toLowerCase().includes(n)),
    );
  }, [attendees, q, filter, kind]);

  if (data.loading && !data.data) return <PageSpinner />;
  if (data.error || !event) return <Alert tone="error">{t('attendees.couldntLoadAttendeesMessage', { message: data.error?.message })}</Alert>;

  // Counts follow the Online / Physical tab, so "Checked in" means checked in among the tickets shown.
  const ofKind = kind === 'all' ? attendees : attendees.filter((a) => (kind === 'physical' ? !!a.physical : !a.physical));
  const checkedIn = attendees.filter((a) => a.checkedInAt).length;
  const kindIn = ofKind.filter((a) => a.checkedInAt).length;
  const physicalCount = attendees.filter((a) => a.physical).length;

  async function checkIn(a: Attendee) {
    setBusy(a.code);
    try {
      const r = await api.organizer.checkIn(a.code, event!.id);
      data.setData([event!, attendees.map((x) => (x.code === a.code ? { ...x, checkedInAt: r.ticket.checkedInAt, checkedInBy: r.ticket.checkedInBy } : x))]);
      toast(t('attendees.holdernameChecked', { holderName: a.holderName }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.data?.ticket) {
        data.setData([event!, attendees.map((x) => (x.code === a.code ? { ...x, checkedInAt: err.data.ticket.checkedInAt, checkedInBy: err.data.ticket.checkedInBy } : x))]);
      }
      toast(err instanceof ApiError ? err.message : t('attendees.checkFailed'), 'error');
    } finally {
      setBusy(null);
    }
  }

  function exportCsv() {
    downloadCsv(`${event!.slug}-attendees.csv`, [
      [t('attendees.csvName'), t('common.email'), t('common.ticketType'), t('attendees.csvKind'), t('attendees.csvSerial'), t('attendees.csvCode'), t('attendees.csvPrice'), t('money.currency'), t('attendees.orderId'), t('attendees.ordered'), t('attendees.checked'), t('attendees.checked2')],
      ...attendees.map((a) => [a.holderName, a.holderEmail, a.tierName, a.physical ? t('attendees.physical') : t('attendees.online'), a.serial ?? '', a.code, minorToInput(a.price, event!.currency), event!.currency, a.orderId, a.orderCreatedAt, a.checkedInAt ?? '', a.checkedInAt ? (a.checkedInBy ?? t('attendees.owner')) : '']),
    ]);
  }

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <div className="card evhead">
        <Thumb event={event} size={64} />
        <div className="stack" style={{ '--gap': '4px', minWidth: 0 } as React.CSSProperties}>
          <div className="row" style={{ flexWrap: 'wrap', '--gap': '8px' } as React.CSSProperties}>
            <h2 className="evhead__title">{event.title}</h2>
            <StatusBadge event={event} />
          </div>
          <span className="text-sm muted">{formatDateRange(event.startsAt, event.endsAt, event.timezone)}</span>
        </div>
        <span className="spacer" />
        <div className="row evhead__actions">
          {can('events.write') && <Link to={`/events/${event.id}/edit`} className={buttonClass('secondary', 'sm')}>{t('attendees.editEvent')}</Link>}
          {can('checkin') && <Link to={`/check-in?event=${event.id}`} className={buttonClass('primary', 'sm')}>{t('attendees.openCheck')}</Link>}
        </div>
      </div>

      <div className="kpis kpis--3">
        <Kpi icon="ticket" label={t('attendees.sold')} value={`${sold(event)} / ${capacity(event)}`} />
        <Kpi
          icon="check"
          label={kind === 'all' ? t('attendees.checked3') : t('attendees.checkedInKind', { kind: kind === 'online' ? t('attendees.online') : t('attendees.physical') })}
          value={`${kindIn} / ${ofKind.length}`}
          sub={ofKind.length ? t(kind === 'all' ? 'attendees.pctOfAttendees' : kind === 'online' ? 'attendees.pctOfOnline' : 'attendees.pctOfPhysical', { pct: Math.round((kindIn / ofKind.length) * 100) }) : undefined}
        />
        <Kpi icon="users" label={t('attendees.remainingCapacity')} value={Math.max(0, capacity(event) - sold(event))} />
      </div>

      <div className="toolbar">
        <Tabs
          label={t('attendees.ticketKind')}
          value={kind}
          onChange={setKind}
          items={[
            { value: 'all', label: t('common.all'), count: attendees.length },
            { value: 'online', label: t('common.online'), count: attendees.length - physicalCount },
            { value: 'physical', label: t('attendees.physical'), count: physicalCount },
          ]}
        />
        <label className="att-filter">
          <span className="sr-only">{t('attendees.checkStatus')}</span>
          <select className="input" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            <option value="all">{t('attendees.anyStatusLength', { length: ofKind.length })}</option>
            <option value="in">{t('attendees.checkedKindin', { kindIn })}</option>
            <option value="out">{t('attendees.notCheckedLength', { length: ofKind.length - kindIn })}</option>
          </select>
        </label>
        <span className="spacer" />
        <SearchBox value={q} onChange={setQ} placeholder={t('attendees.searchNameEmailCode')} />
        <Button variant="secondary" icon="download" onClick={exportCsv} disabled={!attendees.length}>
          {t('common.exportCsv')}
        </Button>
        {can('print') &&
          (printedTickets ? (
            <Link to={`/events/${event!.id}/print`} className={buttonClass('primary')}>
              <Icon name="ticket" size={18} /> {t('common.printTickets')}
            </Link>
          ) : (
            <Button icon="ticket" disabled title={t('feature.printedOff')}>
              {t('common.printTickets')}
            </Button>
          ))}
      </div>

      {rows.length === 0 ? (
        <div className="card">
          <EmptyState icon="users" title={attendees.length ? t('attendees.noMatchingAttendees') : t('attendees.noAttendees')} body={attendees.length ? t('attendees.tryDifferentSearchFilter') : t('attendees.whenPeopleBuyTickets')} />
        </div>
      ) : (
        <div className="table-wrap card">
          <table className="table">
            <thead>
              <tr>
                <th>{t('attendees.attendee')}</th>
                <th>{t('attendees.ticket')}</th>
                <th>{t('attendees.code')}</th>
                <th className="hide-md">{t('attendees.ordered2')}</th>
                <th className="hide-sm">{t('attendees.checked2')}</th>
                <th style={{ textAlign: 'right' }}>{t('common.check')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.code}>
                  <td>
                    <strong>{a.holderName}</strong>
                    <div className="text-xs muted">{a.holderEmail}</div>
                  </td>
                  <td>
                    <div>{a.tierName}</div>
                    {a.physical ? (
                      <span className="ttag ttag--physical" title={t('attendees.printedTicket')}>
                        <Icon name="ticket" size={12} /> {t('attendees.physicalSeriallabel', { serialLabel: serialLabel(a.serial) })}
                      </span>
                    ) : (
                      <span className="ttag ttag--online">{t('common.online')}</span>
                    )}
                  </td>
                  <td><code className="code">{a.code}</code></td>
                  <td className="hide-md muted">{a.physical ? t('attendees.printed') : a.orderCreatedAt ? shortDateTime(a.orderCreatedAt) : ''}</td>
                  <td className="hide-sm text-sm">{a.checkedInAt ? (a.checkedInBy ?? <span className="muted">{t('attendees.owner')}</span>) : <span className="muted">–</span>}</td>
                  <td style={{ textAlign: 'right' }}>
                    {a.checkedInAt ? (
                      <Badge tone="success" dot>
                        {shortDateTime(a.checkedInAt)}
                      </Badge>
                    ) : (
                      <Button size="sm" variant="secondary" loading={busy === a.code} onClick={() => checkIn(a)}>
                        {t('attendees.check')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
