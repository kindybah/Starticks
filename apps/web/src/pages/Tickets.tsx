import { useEffect, useState } from 'react';
import { PrintTicketsButton } from '../components/PrintTickets';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { formatCardDate, formatDateRange, formatMoney, type OrderWithEvent } from '@starticks/shared';
import { Badge, Button, Cover, EmptyState, Icon, Skeleton, Tabs, buttonClass, useAsync, useI18n, useT } from '@starticks/ui';
import { api } from '../api';
import { downloadIcs, shortLocation } from '../lib';

/** QR codes for an order's tickets (shared with the checkout confirmation page). */
export function TicketQrList({ order, size = 168 }: { order: OrderWithEvent; size?: number }) {
  const tr = useT();
  return (
    <div className="qr-row">
      {order.tickets.map((t) => (
        <div key={t.code} className={`qr-card qr-card--lg${t.checkedInAt ? ' qr-card--used' : ''}`}>
          <QRCodeSVG value={t.code} size={size} marginSize={0} />
          <div className="qr-card__tier">{t.tierName}</div>
          <code className="qr-card__code">{t.code}</code>
          <div className="text-xs muted">{t.holderName}</div>
          {t.checkedInAt ? <Badge tone="success" dot>{tr('tickets.checkedIn')}</Badge> : <Badge tone="brand">{tr('tickets.valid')}</Badge>}
        </div>
      ))}
    </div>
  );
}

function OrderCard({ order, defaultOpen, onChanged }: { order: OrderWithEvent; defaultOpen?: boolean; onChanged?: () => void }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(!!defaultOpen);
  const [cancelling, setCancelling] = useState(false);
  const e = order.event;
  const n = order.tickets.length;
  const checked = order.tickets.filter((t) => t.checkedInAt).length;
  const pending = order.status === 'pending';
  const refunded = order.status === 'refunded';
  const cancel = async () => {
    setCancelling(true);
    try {
      await api.cancelOrder(order.id);
    } finally {
      setCancelling(false);
      onChanged?.();
    }
  };
  return (
    <article className="order card">
      <div className="order__head">
        <Link to={`/e/event-${e.id}`} className="order__thumb">
          <Cover src={e.coverUrl} alt="" seed={e.id} ratio="1 / 1" />
        </Link>
        <div className="order__info">
          <p className="order__date">{formatCardDate(e.startsAt, e.timezone)}</p>
          <h3 className="order__title">
            <Link to={`/e/event-${e.id}`}>{e.title}</Link>
          </h3>
          <p className="text-sm muted">{shortLocation(e, t)}</p>
          <p className="text-sm order__meta">
            <span>
              <Icon name="ticket" size={14} /> {t('tickets.count', { count: n })}
            </span>
            <span>{order.total ? formatMoney(order.total, order.currency) : t('price.free')}</span>
            <span className="muted">{t('tickets.orderRef', { ref: order.id.slice(0, 8).toUpperCase() })}</span>
            {pending && <Badge tone="warning" dot>{t('tickets.awaiting')}</Badge>}
            {refunded && <Badge>{t('tickets.refunded')}</Badge>}
            {!pending && !refunded && checked > 0 && <Badge tone="success">{checked === n ? t('tickets.checkedIn') : t('tickets.partChecked', { checked, n })}</Badge>}
          </p>
        </div>
        {pending ? (
          <div className="order__pay">
            {order.checkoutUrl && (
              <a href={order.checkoutUrl} className={buttonClass('primary')}>
                {t('tickets.completePayment')} <Icon name="arrowRight" size={16} />
              </a>
            )}
            <Button variant="ghost" size="sm" onClick={cancel} loading={cancelling}>
              {t('tickets.cancelOrder')}
            </Button>
          </div>
        ) : refunded ? (
          <span className="order__note text-sm muted">{t('tickets.void', { amount: formatMoney(order.refundedAmount ?? order.total, order.currency) })}</span>
        ) : (
          <Button variant={open ? 'secondary' : 'primary'} onClick={() => setOpen(!open)} aria-expanded={open} className="order__toggle">
            {open ? t('tickets.hide') : t('tickets.show')}
          </Button>
        )}
      </div>
      {pending && (
        <p className="order__hold text-sm">
          <Icon name="clock" size={14} />{' '}
          {t('tickets.heldUntil', {
            time: order.expiresAt ? new Date(order.expiresAt).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }) : t('tickets.checkoutExpires'),
          })}
        </p>
      )}
      {open && !pending && !refunded && (
        <div className="order__tickets">
          <TicketQrList order={order} />
          <div className="row order__foot">
            <span className="text-sm muted">{formatDateRange(e.startsAt, e.endsAt, e.timezone)}</span>
            <span className="spacer" />
            {e.format === 'online' && e.onlineUrl && (
              <a href={e.onlineUrl} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm')}>
                <Icon name="external" size={16} /> {t('tickets.joinOnline')}
              </a>
            )}
            <PrintTicketsButton order={order} />
            <Button size="sm" variant="secondary" icon="calendar" onClick={() => downloadIcs(e)}>
              {t('common.addToCalendar')}
            </Button>
          </div>
        </div>
      )}
    </article>
  );
}

export function Tickets() {
  const orders = useAsync(() => api.orders(), []);
  const t = useT();
  useEffect(() => {
    document.title = `${t('nav.myTickets')} · Starticks`;
  }, [t]);
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const now = Date.now();
  // Abandoned checkouts aren't orders as far as the buyer is concerned.
  const visible = (orders.data ?? []).filter((o) => o.status !== 'expired');
  const upcoming = visible.filter((o) => Date.parse(o.event.endsAt) >= now).sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || a.event.startsAt.localeCompare(b.event.startsAt)); // unpaid checkouts first: their hold runs out
  const past = visible.filter((o) => Date.parse(o.event.endsAt) < now);
  const firstPaid = upcoming.findIndex((o) => o.status === 'paid' || !o.status);
  const list = tab === 'upcoming' ? upcoming : past;

  return (
    <div className="container page">
      <h1 className="page__title">{t('nav.myTickets')}</h1>
      <Tabs
        label={t('tickets.groups')}
        value={tab}
        onChange={setTab}
        items={[
          { value: 'upcoming', label: t('tickets.upcoming'), count: upcoming.length },
          { value: 'past', label: t('tickets.past'), count: past.length },
        ]}
      />
      <div className="stack" style={{ '--gap': '16px', marginTop: 24 } as React.CSSProperties}>
        {orders.loading && !orders.data ? (
          [0, 1].map((i) => (
            <div key={i} className="card card--pad row">
              <Skeleton h={96} w={96} r={12} />
              <div className="stack" style={{ flex: 1, '--gap': '8px' } as React.CSSProperties}>
                <Skeleton h={14} w="30%" />
                <Skeleton h={20} w="60%" />
                <Skeleton h={14} w="40%" />
              </div>
            </div>
          ))
        ) : orders.error ? (
          <EmptyState icon="x" title={t('tickets.loadError')} body={orders.error.message} action={<Button variant="secondary" onClick={orders.reload}>{t('common.tryAgain')}</Button>} />
        ) : list.length === 0 ? (
          <EmptyState
            icon="ticket"
            title={tab === 'upcoming' ? t('tickets.emptyUpcoming') : t('tickets.emptyPast')}
            body={tab === 'upcoming' ? t('tickets.emptyUpcomingBody') : t('tickets.emptyPastBody')}
            action={
              <Link to="/search" className={buttonClass('primary')}>
                {t('nav.findEvents')}
              </Link>
            }
          />
        ) : (
          list.map((o, i) => <OrderCard key={o.id} order={o} defaultOpen={i === firstPaid && tab === 'upcoming'} onChanged={orders.reload} />)
        )}
      </div>
    </div>
  );
}
