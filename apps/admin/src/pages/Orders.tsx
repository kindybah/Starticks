import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { minorToInput, type AdminOrder, type Order } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Field, Modal, Tabs, Textarea, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { PageHead, SearchBox, TableSkeleton } from '../components/bits';
import { dateTime, downloadCsv, money } from '../lib';
import { t } from '../i18n';

type Filter = 'all' | Order['status'];

function OrderStatus({ o }: { o: AdminOrder }) {
  if (o.status === 'paid')
    return (
      <Badge tone="success" dot>
        {t('common.paid')}
      </Badge>
    );
  if (o.status === 'pending')
    return (
      <Badge tone="warning" dot>
        {t('common.pending')}
      </Badge>
    );
  if (o.status === 'refunded')
    return (
      <Badge tone="danger" dot>
        {t('common.refunded')}
      </Badge>
    );
  return <Badge dot>{t('orders.expired')}</Badge>;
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
      title={t('orders.refundOrder')}
      width={500}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="refund-form" variant="danger" loading={busy}>
            {order.total > 0 ? t('orders.refundTotal', { total: money(order.total, order.currency) }) : t('orders.cancelFreeOrder')}
          </Button>
        </div>
      }
    >
      <form id="refund-form" className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={submit} noValidate>
        <div className="receipt">
          <div className="receipt__row">
            <span className="muted">{t('common.order')}</span>
            <code className="code">{order.id}</code>
          </div>
          <div className="receipt__row">
            <span className="muted">{t('orders.buyer')}</span>
            <span>
              {order.buyerName} · {order.buyerEmail}
            </span>
          </div>
          <div className="receipt__row">
            <span className="muted">{t('common.event')}</span>
            <span className="cell-clip">{order.eventTitle}</span>
          </div>
          <div className="receipt__row">
            <span>
              {t('orders.lengthTicket', { count: order.tickets.length })}
            </span>
            <span>{money(order.subtotal, order.currency)}</span>
          </div>
          {order.fees > 0 && (
            <div className="receipt__row">
              <span>{t('common.serviceFee')}</span>
              <span>{money(order.fees, order.currency)}</span>
            </div>
          )}
          {!!order.tax && (
            <div className="receipt__row">
              <span>{t('orders.tax')}</span>
              <span>{money(order.tax, order.currency)}</span>
            </div>
          )}
          <div className="receipt__row receipt__row--total">
            <span>{t('orders.refundCard')}</span>
            <span>{money(order.total, order.currency)}</span>
          </div>
        </div>
        <p className="text-sm muted">
          {t('orders.refundExplain', { count: order.tickets.length })}
        </p>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label={t('orders.reason')} optional hint={t('orders.recordsEGEvent')}>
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
  // Paid totals per currency (never add GNF to USD): "$1,234 + GNF 500,000".
  const paidTotals = useMemo(() => {
    const by = new Map<string, number>();
    for (const o of rows) if (o.status === 'paid') by.set(o.currency, (by.get(o.currency) ?? 0) + o.total);
    if (!by.size) by.set('USD', 0);
    return [...by].sort(([a], [b]) => (a === 'USD' ? -1 : b === 'USD' ? 1 : a.localeCompare(b))).map(([c, n]) => money(n, c)).join(' + ');
  }, [rows]);

  const exportCsv = () =>
    downloadCsv(`starticks-orders-${new Date().toISOString().slice(0, 10)}.csv`, [
      [t('orders.orderId'), t('csv.date'), t('finance.buyer'), t('orders.buyerEmail'), t('csv.event'), t('finance.organizer'), t('csv.tickets'), t('csv.subtotal'), t('csv.fees'), t('csv.tax'), t('csv.total'), t('csv.refunded'), t('csv.currency'), t('csv.status')],
      ...rows.map((o) => [
        o.id,
        o.createdAt,
        o.buyerName,
        o.buyerEmail,
        o.eventTitle,
        o.organizerName,
        o.tickets.length,
        minorToInput(o.subtotal, o.currency),
        minorToInput(o.fees, o.currency),
        minorToInput((o.tax ?? 0), o.currency),
        minorToInput(o.total, o.currency),
        minorToInput((o.refundedAmount ?? 0), o.currency),
        o.currency,
        o.status,
      ]),
    ]);

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead
        title={t('common.orders')}
        sub={t('orders.500MostRecentOrders')}
        actions={
          <Button variant="secondary" icon="download" onClick={exportCsv} disabled={!rows.length}>
            {t('orders.exportCsv')}
          </Button>
        }
      />
      <div className="card">
        <div className="toolbar">
          <Tabs
            label={t('orders.filterStatus')}
            value={filter}
            onChange={setFilter}
            items={[
              { value: 'all', label: t('common.all'), count: counts.all },
              { value: 'paid', label: t('common.paid'), count: counts.paid },
              { value: 'pending', label: t('common.pending'), count: counts.pending },
              { value: 'refunded', label: t('common.refunded'), count: counts.refunded },
              { value: 'expired', label: t('orders.expired'), count: counts.expired },
            ]}
          />
          <SearchBox label={t('orders.searchOrders')} placeholder={t('orders.searchOrderIdBuyer')} value={q} onChange={setQ} />
        </div>
        {data && rows.length > 0 && (
          <div className="toolbar__summary toolbar__summary--pad">
            <strong>{rows.length.toLocaleString()}</strong> {' '}{t('orders.orders')}{' '}<strong>{paidTotals}</strong> {' '}{t('orders.paid')}
          </div>
        )}
        {loading && !data && <TableSkeleton />}
        {error && <EmptyState icon="x" title={t('orders.couldntLoadOrders')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />}
        {data && rows.length === 0 && (
          <EmptyState
            icon="ticket"
            title={data.length ? t('orders.noOrdersMatch') : t('orders.noOrders')}
            body={data.length ? t('orders.tryDifferentSearchStatus') : t('orders.ordersAppearHereSoon')}
          />
        )}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>{t('common.order')}</th>
                  <th>{t('orders.buyer')}</th>
                  <th>{t('common.event')}</th>
                  <th>{t('common.status')}</th>
                  <th className="num">{t('orders.tickets')}</th>
                  <th className="num">{t('common.total')}</th>
                  <th>{t('common.date')}</th>
                  <th>
                    <span className="sr-only">{t('common.actions')}</span>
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
                      {o.status === 'refunded' && !!o.refundedAmount && <div className="text-xs text-danger nowrap">{t('orders.refundedamountRefunded', { refundedAmount: money(o.refundedAmount, o.currency) })}</div>}
                    </td>
                    <td className="nowrap text-sm">{dateTime(o.createdAt)}</td>
                    <td className="num">
                      {o.status === 'paid' && (
                        <Button size="sm" variant="secondary" onClick={() => setRefunding(o)} aria-label={t('orders.refundOrderId', { id: o.id })}>
                          {t('common.refund')}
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
            toast(r.total > 0 ? t('orders.refundedRefundedamountO2name', { refundedAmount: money(r.refundedAmount ?? r.total, r.currency), o2name: o2name(refunding) }) : t('orders.orderCancelled'));
          }}
        />
      )}
    </div>
  );
}

const o2name = (o: AdminOrder) => o.buyerName.split(' ')[0] || o.buyerEmail;
