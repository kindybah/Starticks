import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, EmptyState, PageSpinner, buttonClass, useAsync } from '@starticks/ui';
import { formatAmount, formatMoney, minorToInput, type Attendee, type PublicEvent } from '@starticks/shared';
import { api } from '../api';
import { usePageHeader } from '../components/Shell';
import { SearchBox, Thumb } from '../components/bits';
import { downloadCsv, shortDateTime } from '../lib';
import { t } from '../i18n';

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
  usePageHeader({ title: t('common.orders') });
  const data = useAsync(loadOrders, []);
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (data.data ?? []).filter((o) => !n || `${o.buyer} ${o.email} ${o.event.title} ${o.orderId}`.toLowerCase().includes(n));
  }, [data.data, q]);

  if (data.loading && !data.data) return <PageSpinner />;
  if (data.error) return <Alert tone="error">{t('orders.couldntLoadOrdersMessage', { message: data.error.message })}</Alert>;

  const all = data.data!;
  // Gross per currency, biggest first (amounts in different currencies are never added together).
  const totals = [...all.reduce((m, o) => m.set(o.event.currency, (m.get(o.event.currency) ?? 0) + o.amount), new Map<string, number>())].sort((a, b) => b[1] - a[1]);

  if (!all.length)
    return (
      <div className="card">
        <EmptyState icon="ticket" title={t('orders.noOrders')} body={t('orders.ordersShowUpHere')} action={<Link to="/events" className={buttonClass('secondary')}>{t('orders.goEvents')}</Link>} />
      </div>
    );

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <div className="toolbar">
        <p className="text-sm">
          <strong>{all.length}</strong> {t('orders.orders')}{' '}<strong>{totals.length ? totals.map(([c, v]) => formatAmount(v, c)).join(' + ') : formatAmount(0, 'USD')}</strong> <span className="muted">{t('orders.gross')}</span>
        </p>
        <span className="spacer" />
        <SearchBox value={q} onChange={setQ} placeholder={t('orders.searchBuyerEmailEvent')} />
        <button
          className={buttonClass('secondary')}
          onClick={() =>
            downloadCsv('orders.csv', [
              [t('orders.orderId'), t('orders.buyer'), t('common.email'), t('common.event'), t('common.tickets'), t('common.amount'), t('money.currency'), t('common.date')],
              ...rows.map((o) => [o.orderId, o.buyer, o.email, o.event.title, o.tickets.length, minorToInput(o.amount, o.event.currency), o.event.currency, o.createdAt]),
            ])
          }
        >
          {t('common.exportCsv')}
        </button>
      </div>
      {rows.length === 0 ? (
        <div className="card"><EmptyState icon="search" title={t('orders.noMatchingOrders')} /></div>
      ) : (
        <div className="table-wrap card">
          <table className="table">
            <thead>
              <tr>
                <th>{t('orders.buyer')}</th>
                <th className="hide-md">{t('common.event')}</th>
                <th>{t('common.tickets')}</th>
                <th style={{ textAlign: 'right' }}>{t('common.amount')}</th>
                <th className="hide-sm" style={{ textAlign: 'right' }}>{t('common.date')}</th>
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
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{o.amount ? formatMoney(o.amount, o.event.currency) : t('orders.free')}</td>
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
