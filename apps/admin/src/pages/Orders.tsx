import { useMemo, useState } from 'react';
import { Button, EmptyState, useAsync } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { PageHead, SearchBox, TableSkeleton } from '../components/bits';
import { dateTime, downloadCsv, money } from '../lib';

export function Orders() {
  const [q, setQ] = useState('');
  const { data, error, loading, reload } = useAsync(() => api.admin.orders(500), []);
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? []).filter((o) => !term || [o.id, o.buyerName, o.buyerEmail, o.eventTitle, o.organizerName].join(' ').toLowerCase().includes(term));
  }, [data, q]);
  const total = rows.reduce((n, o) => n + o.total, 0);

  const exportCsv = () =>
    downloadCsv(`starticks-orders-${new Date().toISOString().slice(0, 10)}.csv`, [
      ['Order ID', 'Date', 'Buyer', 'Buyer email', 'Event', 'Organizer', 'Tickets', 'Subtotal', 'Fees', 'Total', 'Currency', 'Status'],
      ...rows.map((o) => [o.id, o.createdAt, o.buyerName, o.buyerEmail, o.eventTitle, o.organizerName, o.tickets.length, (o.subtotal / 100).toFixed(2), (o.fees / 100).toFixed(2), (o.total / 100).toFixed(2), o.currency, o.status]),
    ]);

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead
        title="Orders"
        sub="The 500 most recent orders across all organizers."
        actions={
          <Button variant="secondary" icon="download" onClick={exportCsv} disabled={!rows.length}>
            Export CSV
          </Button>
        }
      />
      <div className="card">
        <div className="toolbar">
          <div className="toolbar__summary">
            <strong>{rows.length.toLocaleString()}</strong> orders · <strong>{money(total)}</strong> total
          </div>
          <SearchBox label="Search orders" placeholder="Search order ID, buyer, event or organizer" value={q} onChange={setQ} />
        </div>
        {loading && !data && <TableSkeleton />}
        {error && <EmptyState icon="x" title="Couldn’t load orders" body={errorMessage(error)} action={<Button onClick={reload}>Try again</Button>} />}
        {data && rows.length === 0 && <EmptyState icon="ticket" title={data.length ? 'No orders match' : 'No orders yet'} body={data.length ? 'Try a different search.' : 'Orders appear here as soon as tickets are sold.'} />}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Buyer</th>
                  <th>Event</th>
                  <th>Organizer</th>
                  <th className="num">Tickets</th>
                  <th className="num">Total</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <code className="code">{o.id}</code>
                    </td>
                    <td>
                      <div className="cell-user__name">{o.buyerName}</div>
                      <div className="muted text-sm">{o.buyerEmail}</div>
                    </td>
                    <td className="cell-clip">{o.eventTitle}</td>
                    <td>{o.organizerName || <span className="muted">—</span>}</td>
                    <td className="num">{o.tickets.length}</td>
                    <td className="num">
                      <strong>{money(o.total, o.currency)}</strong>
                      {o.fees > 0 && <div className="muted text-xs">incl. {money(o.fees, o.currency)} fees</div>}
                    </td>
                    <td className="nowrap text-sm">{dateTime(o.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
