import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, EmptyState, PageSpinner, buttonClass, useAsync } from '@starticks/ui';
import { formatMoney, type Attendee, type PublicEvent } from '@starticks/shared';
import { api } from '../api';
import { usePageHeader } from '../components/Shell';
import { SearchBox, Thumb } from '../components/bits';
import { downloadCsv, shortDateTime } from '../lib';

interface OrderRow {
  orderId: string;
  event: PublicEvent;
  buyer: string;
  email: string;
  tickets: Attendee[];
  amount: number;
  createdAt: string;
}

async function loadOrders(): Promise<OrderRow[]> {
  const events = await api.organizer.events();
  const lists = await Promise.all(events.map((e) => api.organizer.attendees(e.id).then((a) => [e, a] as const)));
  const map = new Map<string, OrderRow>();
  for (const [event, attendees] of lists)
    for (const a of attendees) {
      const row = map.get(a.orderId) ?? { orderId: a.orderId, event, buyer: a.holderName, email: a.holderEmail, tickets: [], amount: 0, createdAt: a.orderCreatedAt };
      row.tickets.push(a);
      row.amount += a.price;
      map.set(a.orderId, row);
    }
  return [...map.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function Orders() {
  usePageHeader({ title: 'Orders' });
  const data = useAsync(loadOrders, []);
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (data.data ?? []).filter((o) => !n || `${o.buyer} ${o.email} ${o.event.title} ${o.orderId}`.toLowerCase().includes(n));
  }, [data.data, q]);

  if (data.loading && !data.data) return <PageSpinner />;
  if (data.error) return <Alert tone="error">Couldn’t load orders. {data.error.message}</Alert>;

  const all = data.data!;
  const total = all.reduce((s, o) => s + o.amount, 0);
  const currency = all[0]?.event.currency ?? 'USD';

  if (!all.length)
    return (
      <div className="card">
        <EmptyState icon="ticket" title="No orders yet" body="Orders show up here as soon as someone buys a ticket." action={<Link to="/events" className={buttonClass('secondary')}>Go to events</Link>} />
      </div>
    );

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <div className="toolbar">
        <p className="text-sm">
          <strong>{all.length}</strong> orders · <strong>{total ? formatMoney(total, currency) : '$0'}</strong> <span className="muted">gross</span>
        </p>
        <span className="spacer" />
        <SearchBox value={q} onChange={setQ} placeholder="Search buyer, email, event or order" />
        <button
          className={buttonClass('secondary')}
          onClick={() =>
            downloadCsv('orders.csv', [
              ['Order ID', 'Buyer', 'Email', 'Event', 'Tickets', 'Amount', 'Date'],
              ...rows.map((o) => [o.orderId, o.buyer, o.email, o.event.title, o.tickets.length, (o.amount / 100).toFixed(2), o.createdAt]),
            ])
          }
        >
          Export CSV
        </button>
      </div>
      {rows.length === 0 ? (
        <div className="card"><EmptyState icon="search" title="No matching orders" /></div>
      ) : (
        <div className="table-wrap card">
          <table className="table">
            <thead>
              <tr>
                <th>Buyer</th>
                <th className="hide-md">Event</th>
                <th>Tickets</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
                <th className="hide-sm" style={{ textAlign: 'right' }}>Date</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.orderId}>
                  <td>
                    <strong>{o.buyer}</strong>
                    <div className="text-xs muted">{o.email}</div>
                  </td>
                  <td className="hide-md">
                    <Link to={`/events/${o.event.id}/attendees`} className="evcell">
                      <Thumb event={o.event} size={36} />
                      <span className="evcell__title truncate" style={{ maxWidth: 280 }}>{o.event.title}</span>
                    </Link>
                  </td>
                  <td>
                    {o.tickets.length} × <span className="muted">{[...new Set(o.tickets.map((t) => t.tierName))].join(', ')}</span>
                  </td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{o.amount ? formatMoney(o.amount, o.event.currency) : 'Free'}</td>
                  <td className="hide-sm muted" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{o.createdAt ? shortDateTime(o.createdAt) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
