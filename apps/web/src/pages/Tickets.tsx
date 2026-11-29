import { useState } from 'react';
import { PrintTicketsButton } from '../components/PrintTickets';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { formatCardDate, formatDateRange, formatMoney, type OrderWithEvent } from '@starticks/shared';
import { Badge, Button, Cover, EmptyState, Icon, Skeleton, Tabs, buttonClass, useAsync } from '@starticks/ui';
import { api } from '../api';
import { downloadIcs, shortLocation } from '../lib';

function OrderCard({ order, defaultOpen }: { order: OrderWithEvent; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  const e = order.event;
  const n = order.tickets.length;
  const checked = order.tickets.filter((t) => t.checkedInAt).length;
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
          <p className="text-sm muted">{shortLocation(e)}</p>
          <p className="text-sm order__meta">
            <span>
              <Icon name="ticket" size={14} /> {n} ticket{n > 1 ? 's' : ''}
            </span>
            <span>{order.total ? formatMoney(order.total, order.currency) : 'Free'}</span>
            <span className="muted">Order #{order.id.slice(0, 8).toUpperCase()}</span>
            {checked > 0 && <Badge tone="success">{checked === n ? 'Checked in' : `${checked}/${n} checked in`}</Badge>}
          </p>
        </div>
        <Button variant={open ? 'secondary' : 'primary'} onClick={() => setOpen(!open)} aria-expanded={open} className="order__toggle">
          {open ? 'Hide tickets' : 'Show tickets'}
        </Button>
      </div>
      {open && (
        <div className="order__tickets">
          <div className="qr-row">
            {order.tickets.map((t) => (
              <div key={t.code} className={`qr-card qr-card--lg${t.checkedInAt ? ' qr-card--used' : ''}`}>
                <QRCodeSVG value={t.code} size={168} marginSize={0} />
                <div className="qr-card__tier">{t.tierName}</div>
                <code className="qr-card__code">{t.code}</code>
                <div className="text-xs muted">{t.holderName}</div>
                {t.checkedInAt ? <Badge tone="success" dot>Checked in</Badge> : <Badge tone="brand">Valid</Badge>}
              </div>
            ))}
          </div>
          <div className="row order__foot">
            <span className="text-sm muted">{formatDateRange(e.startsAt, e.endsAt, e.timezone)}</span>
            <span className="spacer" />
            {e.format === 'online' && e.onlineUrl && (
              <a href={e.onlineUrl} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm')}>
                <Icon name="external" size={16} /> Join online
              </a>
            )}
            <PrintTicketsButton order={order} />
            <Button size="sm" variant="secondary" icon="calendar" onClick={() => downloadIcs(e)}>
              Add to calendar
            </Button>
          </div>
        </div>
      )}
    </article>
  );
}

export function Tickets() {
  const orders = useAsync(() => api.orders(), []);
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const now = Date.now();
  const upcoming = (orders.data ?? []).filter((o) => Date.parse(o.event.endsAt) >= now).sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt));
  const past = (orders.data ?? []).filter((o) => Date.parse(o.event.endsAt) < now);
  const list = tab === 'upcoming' ? upcoming : past;

  return (
    <div className="container page">
      <h1 className="page__title">My tickets</h1>
      <Tabs
        label="Ticket groups"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'upcoming', label: 'Upcoming', count: upcoming.length },
          { value: 'past', label: 'Past', count: past.length },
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
          <EmptyState icon="x" title="Couldn’t load your tickets" body={orders.error.message} action={<Button variant="secondary" onClick={orders.reload}>Try again</Button>} />
        ) : list.length === 0 ? (
          <EmptyState
            icon="ticket"
            title={tab === 'upcoming' ? 'No upcoming tickets' : 'No past events yet'}
            body={tab === 'upcoming' ? 'When you get tickets, they’ll show up here with a QR code for entry.' : 'Events you’ve attended will appear here.'}
            action={
              <Link to="/search" className={buttonClass('primary')}>
                Find events
              </Link>
            }
          />
        ) : (
          list.map((o, i) => <OrderCard key={o.id} order={o} defaultOpen={i === 0 && tab === 'upcoming'} />)
        )}
      </div>
    </div>
  );
}
