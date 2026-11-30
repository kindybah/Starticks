import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AdminOrder, Order } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Field, Modal, Tabs, Textarea, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { PageHead, SearchBox, TableSkeleton } from '../components/bits';
import { dateTime, downloadCsv, money } from '../lib';

type Filter = 'all' | Order['status'];

function OrderStatus({ o }: { o: AdminOrder }) {
  if (o.status === 'paid')
    return (
      <Badge tone="success" dot>
        Paid
      </Badge>
    );
  if (o.status === 'pending')
    return (
      <Badge tone="warning" dot>
        Pending
      </Badge>
    );
  if (o.status === 'refunded')
    return (
      <Badge tone="danger" dot>
        Refunded
      </Badge>
    );
  return <Badge dot>Expired</Badge>;
}

function RefundModal({ order, onClose, onDone }: { order: AdminOrder; onClose: () => void; onDone: (o: Order) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onDone(await api.admin.refundOrder(order.id, reason.trim() || undefined));
    } catch (ex) {
      setError(errorMessage(ex));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title="Refund this order?"
      width={500}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="refund-form" variant="danger" loading={busy}>
            {order.total > 0 ? `Refund ${money(order.total, order.currency)}` : 'Cancel free order'}
          </Button>
        </div>
      }
    >
      <form id="refund-form" className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={submit} noValidate>
        <div className="receipt">
          <div className="receipt__row">
            <span className="muted">Order</span>
            <code className="code">{order.id}</code>
          </div>
          <div className="receipt__row">
            <span className="muted">Buyer</span>
            <span>
              {order.buyerName} · {order.buyerEmail}
            </span>
          </div>
          <div className="receipt__row">
            <span className="muted">Event</span>
            <span className="cell-clip">{order.eventTitle}</span>
          </div>
          <div className="receipt__row">
            <span>
              {order.tickets.length} ticket{order.tickets.length === 1 ? '' : 's'}
            </span>
            <span>{money(order.subtotal, order.currency)}</span>
          </div>
          {order.fees > 0 && (
            <div className="receipt__row">
              <span>Service fee</span>
              <span>{money(order.fees, order.currency)}</span>
            </div>
          )}
          {!!order.tax && (
            <div className="receipt__row">
              <span>Tax</span>
              <span>{money(order.tax, order.currency)}</span>
            </div>
          )}
          <div className="receipt__row receipt__row--total">
            <span>Refund to card</span>
            <span>{money(order.total, order.currency)}</span>
          </div>
        </div>
        <p className="text-sm muted">
          The full amount goes back to the buyer’s card through Stripe (usually 5–10 days). All {order.tickets.length} ticket{order.tickets.length === 1 ? ' is' : 's are'} voided, the seats are released,
          and the buyer gets an email. This can’t be undone.
        </p>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Reason" optional hint="For your records, e.g. “Event moved, buyer can’t attend”.">
          {(p) => <Textarea {...p} rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </form>
    </Modal>
  );
}

export function Orders() {
  const toast = useToast();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  // Deep links from elsewhere in the console (e.g. a support request's recent orders) prefill the search.
  useEffect(() => setQ(params.get('q') ?? ''), [params]);
  const [filter, setFilter] = useState<Filter>('all');
  const [refunding, setRefunding] = useState<AdminOrder | null>(null);
  const { data, error, loading, reload, setData } = useAsync(() => api.admin.orders(500), []);
  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: 0, paid: 0, pending: 0, refunded: 0, expired: 0 };
    for (const o of data ?? []) {
      c.all++;
      c[o.status]++;
    }
    return c;
  }, [data]);
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? [])
      .filter((o) => filter === 'all' || o.status === filter)
      .filter((o) => !term || [o.id, o.buyerName, o.buyerEmail, o.eventTitle, o.organizerName].join(' ').toLowerCase().includes(term));
  }, [data, q, filter]);
  const total = rows.filter((o) => o.status === 'paid').reduce((n, o) => n + o.total, 0);

  const exportCsv = () =>
    downloadCsv(`starticks-orders-${new Date().toISOString().slice(0, 10)}.csv`, [
      ['Order ID', 'Date', 'Buyer', 'Buyer email', 'Event', 'Organizer', 'Tickets', 'Subtotal', 'Fees', 'Tax', 'Total', 'Refunded', 'Currency', 'Status'],
      ...rows.map((o) => [
        o.id,
        o.createdAt,
        o.buyerName,
        o.buyerEmail,
        o.eventTitle,
        o.organizerName,
        o.tickets.length,
        (o.subtotal / 100).toFixed(2),
        (o.fees / 100).toFixed(2),
        ((o.tax ?? 0) / 100).toFixed(2),
        (o.total / 100).toFixed(2),
        ((o.refundedAmount ?? 0) / 100).toFixed(2),
        o.currency,
        o.status,
      ]),
    ]);

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead
        title="Orders"
        sub="The 500 most recent orders across all organizers. Refund paid orders from here."
        actions={
          <Button variant="secondary" icon="download" onClick={exportCsv} disabled={!rows.length}>
            Export CSV
          </Button>
        }
      />
      <div className="card">
        <div className="toolbar">
          <Tabs
            label="Filter by status"
            value={filter}
            onChange={setFilter}
            items={[
              { value: 'all', label: 'All', count: counts.all },
              { value: 'paid', label: 'Paid', count: counts.paid },
              { value: 'pending', label: 'Pending', count: counts.pending },
              { value: 'refunded', label: 'Refunded', count: counts.refunded },
              { value: 'expired', label: 'Expired', count: counts.expired },
            ]}
          />
          <SearchBox label="Search orders" placeholder="Search order ID, buyer, event or organizer" value={q} onChange={setQ} />
        </div>
        {data && rows.length > 0 && (
          <div className="toolbar__summary toolbar__summary--pad">
            <strong>{rows.length.toLocaleString()}</strong> orders · <strong>{money(total)}</strong> paid
          </div>
        )}
        {loading && !data && <TableSkeleton />}
        {error && <EmptyState icon="x" title="Couldn’t load orders" body={errorMessage(error)} action={<Button onClick={reload}>Try again</Button>} />}
        {data && rows.length === 0 && (
          <EmptyState
            icon="ticket"
            title={data.length ? 'No orders match' : 'No orders yet'}
            body={data.length ? 'Try a different search or status.' : 'Orders appear here as soon as tickets are sold.'}
          />
        )}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Buyer</th>
                  <th>Event</th>
                  <th>Status</th>
                  <th className="num">Tickets</th>
                  <th className="num">Total</th>
                  <th>Date</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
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
                    <td className="cell-clip">
                      {o.eventTitle}
                      <div className="muted text-xs">{o.organizerName || '—'}</div>
                    </td>
                    <td>
                      <OrderStatus o={o} />
                    </td>
                    <td className="num">{o.tickets.length}</td>
                    <td className="num">
                      <strong className={o.status === 'refunded' || o.status === 'expired' ? 'strike' : undefined}>{money(o.total, o.currency)}</strong>
                      {(o.fees > 0 || !!o.tax) && (
                        <div className="muted text-xs nowrap">
                          {[o.fees > 0 && `${money(o.fees, o.currency)} fees`, !!o.tax && `${money(o.tax, o.currency)} tax`].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      {o.status === 'refunded' && !!o.refundedAmount && <div className="text-xs text-danger nowrap">{money(o.refundedAmount, o.currency)} refunded</div>}
                    </td>
                    <td className="nowrap text-sm">{dateTime(o.createdAt)}</td>
                    <td className="num">
                      {o.status === 'paid' && (
                        <Button size="sm" variant="secondary" onClick={() => setRefunding(o)} aria-label={`Refund order ${o.id}`}>
                          Refund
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
      {refunding && (
        <RefundModal
          order={refunding}
          onClose={() => setRefunding(null)}
          onDone={(r) => {
            setRefunding(null);
            setData((data ?? []).map((o) => (o.id === r.id ? { ...o, ...r, eventTitle: o.eventTitle, organizerName: o.organizerName } : o)));
            toast(r.total > 0 ? `Refunded ${money(r.refundedAmount ?? r.total, r.currency)} to ${o2name(refunding)}` : 'Order cancelled');
          }}
        />
      )}
    </div>
  );
}

const o2name = (o: AdminOrder) => o.buyerName.split(' ')[0] || o.buyerEmail;
