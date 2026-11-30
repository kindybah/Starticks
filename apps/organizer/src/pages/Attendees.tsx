import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Badge, Button, EmptyState, Icon, PageSpinner, Tabs, buttonClass, useAsync, useToast } from '@starticks/ui';
import { formatDateRange, type Attendee } from '@starticks/shared';
import { api } from '../api';
import { usePageHeader } from '../components/Shell';
import { useOrg } from '../org';
import { serialLabel } from '../scanner';
import { Kpi, SearchBox, StatusBadge, Thumb } from '../components/bits';
import { capacity, downloadCsv, shortDateTime, sold } from '../lib';

type Filter = 'all' | 'in' | 'out';
type Kind = 'all' | 'online' | 'physical';

export function Attendees() {
  const { id } = useParams();
  usePageHeader({ title: 'Attendees', back: { to: '/events', label: 'Events' } });
  const toast = useToast();
  const data = useAsync(() => Promise.all([api.organizer.event(id!), api.organizer.attendees(id!)]), [id]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [kind, setKind] = useState<Kind>('all');
  const { can } = useOrg();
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
  if (data.error || !event) return <Alert tone="error">Couldn’t load attendees. {data.error?.message}</Alert>;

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
      toast(`${a.holderName} checked in`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.data?.ticket) {
        data.setData([event!, attendees.map((x) => (x.code === a.code ? { ...x, checkedInAt: err.data.ticket.checkedInAt, checkedInBy: err.data.ticket.checkedInBy } : x))]);
      }
      toast(err instanceof ApiError ? err.message : 'Check-in failed', 'error');
    } finally {
      setBusy(null);
    }
  }

  function exportCsv() {
    downloadCsv(`${event!.slug}-attendees.csv`, [
      ['Name', 'Email', 'Ticket type', 'Kind', 'Serial', 'Code', 'Price', 'Order ID', 'Ordered at', 'Checked in at', 'Checked in by'],
      ...attendees.map((a) => [a.holderName, a.holderEmail, a.tierName, a.physical ? 'Physical' : 'Online', a.serial ?? '', a.code, (a.price / 100).toFixed(2), a.orderId, a.orderCreatedAt, a.checkedInAt ?? '', a.checkedInAt ? (a.checkedInBy ?? 'Owner') : '']),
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
          {can('events.write') && <Link to={`/events/${event.id}/edit`} className={buttonClass('secondary', 'sm')}>Edit event</Link>}
          {can('checkin') && <Link to={`/check-in?event=${event.id}`} className={buttonClass('primary', 'sm')}>Open check-in</Link>}
        </div>
      </div>

      <div className="kpis kpis--3">
        <Kpi icon="ticket" label="Sold" value={`${sold(event)} / ${capacity(event)}`} />
        <Kpi
          icon="check"
          label={kind === 'all' ? 'Checked in' : `Checked in · ${kind === 'online' ? 'Online' : 'Physical'}`}
          value={`${kindIn} / ${ofKind.length}`}
          sub={ofKind.length ? `${Math.round((kindIn / ofKind.length) * 100)}% of ${kind === 'all' ? 'attendees' : `${kind} tickets`}` : undefined}
        />
        <Kpi icon="users" label="Remaining capacity" value={Math.max(0, capacity(event) - sold(event))} />
      </div>

      <div className="toolbar">
        <Tabs
          label="Ticket kind"
          value={kind}
          onChange={setKind}
          items={[
            { value: 'all', label: 'All', count: attendees.length },
            { value: 'online', label: 'Online', count: attendees.length - physicalCount },
            { value: 'physical', label: 'Physical', count: physicalCount },
          ]}
        />
        <label className="att-filter">
          <span className="sr-only">Check-in status</span>
          <select className="input" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            <option value="all">Any status ({ofKind.length})</option>
            <option value="in">Checked in ({kindIn})</option>
            <option value="out">Not checked in ({ofKind.length - kindIn})</option>
          </select>
        </label>
        <span className="spacer" />
        <SearchBox value={q} onChange={setQ} placeholder="Search name, email or code" />
        <Button variant="secondary" icon="download" onClick={exportCsv} disabled={!attendees.length}>
          Export CSV
        </Button>
        {can('print') && (
          <Link to={`/events/${event!.id}/print`} className={buttonClass('primary')}>
            <Icon name="ticket" size={18} /> Print tickets
          </Link>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="card">
          <EmptyState icon="users" title={attendees.length ? 'No matching attendees' : 'No attendees yet'} body={attendees.length ? 'Try a different search or filter.' : 'When people buy tickets they’ll show up here.'} />
        </div>
      ) : (
        <div className="table-wrap card">
          <table className="table">
            <thead>
              <tr>
                <th>Attendee</th>
                <th>Ticket</th>
                <th>Code</th>
                <th className="hide-md">Ordered</th>
                <th className="hide-sm">Checked in by</th>
                <th style={{ textAlign: 'right' }}>Check-in</th>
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
                      <span className="ttag ttag--physical" title="Printed ticket">
                        <Icon name="ticket" size={12} /> Physical {serialLabel(a.serial)}
                      </span>
                    ) : (
                      <span className="ttag ttag--online">Online</span>
                    )}
                  </td>
                  <td><code className="code">{a.code}</code></td>
                  <td className="hide-md muted">{a.physical ? 'Printed' : a.orderCreatedAt ? shortDateTime(a.orderCreatedAt) : ''}</td>
                  <td className="hide-sm text-sm">{a.checkedInAt ? (a.checkedInBy ?? <span className="muted">Owner</span>) : <span className="muted">–</span>}</td>
                  <td style={{ textAlign: 'right' }}>
                    {a.checkedInAt ? (
                      <Badge tone="success" dot>
                        {shortDateTime(a.checkedInAt)}
                      </Badge>
                    ) : (
                      <Button size="sm" variant="secondary" loading={busy === a.code} onClick={() => checkIn(a)}>
                        Check in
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
