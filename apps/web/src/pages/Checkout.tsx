import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { eventPath, formatDateRange, formatMoney, slugify, type OrderWithEvent } from '@starticks/shared';
import { Button, Icon, Spinner, buttonClass } from '@starticks/ui';
import { trackPurchase } from '../ads';
import { api } from '../api';
import { downloadIcs, shortLocation } from '../lib';
import { RequireAuth } from './Misc';
import { TicketQrList } from './Tickets';
import { GuestOrderPage } from './GuestOrder';

const POLL_MS = 1500;
const POLL_LIMIT_MS = 60_000;
const APP_RETURN = 'starticks://checkout/complete';

const eventLink = (o: OrderWithEvent) => eventPath({ id: o.event.id, slug: slugify(o.event.title) });

/**
 * Return page after Stripe Checkout. With `app=1` (checkout started in the mobile app) it hands straight back to the
 * app; that path needs no web session, since the app's in-app browser usually isn't signed in.
 */
export function CheckoutComplete() {
  const [params] = useSearchParams();
  const orderId = params.get('order') ?? '';
  if (params.get('app') === '1') return <AppReturn orderId={orderId} />;
  // Guest checkout: the order is read with its one-time token, so no sign-in is needed.
  if (params.get('guest') === '1')
    return <GuestOrderPage orderId={orderId} urlToken={params.get('token') ?? ''} cancelled={params.get('cancelled') === '1'} />;
  return (
    <RequireAuth>
      <CheckoutStatus orderId={orderId} />
    </RequireAuth>
  );
}

function AppReturn({ orderId }: { orderId: string }) {
  const href = `${APP_RETURN}?order=${encodeURIComponent(orderId)}`;
  useEffect(() => {
    window.location.replace(href);
  }, [href]);
  return (
    <div className="container page checkout-result">
      <div className="checkout-result__card">
        <div className="checkout-result__icon"><Icon name="check" size={28} /></div>
        <h1>Payment received</h1>
        <p className="muted">Returning you to the Starticks app… If nothing happens, tap the button below.</p>
        <a className={buttonClass('primary', 'lg')} href={href}>
          Open the Starticks app
        </a>
      </div>
    </div>
  );
}

/** Waits for the Stripe webhook to confirm the order, then shows the tickets. */
function CheckoutStatus({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<OrderWithEvent | null>(null);
  const [error, setError] = useState('');
  const [timedOut, setTimedOut] = useState(false);
  const started = useRef(Date.now());

  useEffect(() => {
    if (!orderId) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const o = await api.order(orderId);
        if (!live) return;
        setOrder(o);
        trackPurchase(o);
        if (o.status !== 'pending') return;
        if (Date.now() - started.current > POLL_LIMIT_MS) return setTimedOut(true);
        timer = setTimeout(tick, POLL_MS);
      } catch (err) {
        if (!live) return;
        setError(err instanceof ApiError ? err.message : 'We couldn’t load your order.');
      }
    };
    void tick();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [orderId]);

  if (!orderId || error) {
    return (
      <div className="container page checkout-result">
        <div className="checkout-result__card">
          <div className="checkout-result__icon checkout-result__icon--warn"><Icon name="x" size={28} /></div>
          <h1>We couldn’t find that order</h1>
          <p className="muted">{error || 'The link is missing an order reference.'} If you were charged, your tickets will still appear in My tickets.</p>
          <Link to="/tickets" className={buttonClass('primary', 'lg')}>My tickets</Link>
        </div>
      </div>
    );
  }

  if (!order || (order.status === 'pending' && !timedOut)) {
    return (
      <div className="container page checkout-result" aria-busy="true">
        <div className="checkout-result__card">
          <div className="checkout-result__pulse"><Spinner label="Confirming your payment" /></div>
          <h1>Confirming your payment…</h1>
          <p className="muted">This usually takes a few seconds. Please keep this page open.</p>
        </div>
      </div>
    );
  }

  if (order.status === 'pending') {
    return (
      <div className="container page checkout-result">
        <div className="checkout-result__card">
          <div className="checkout-result__icon checkout-result__icon--warn"><Icon name="clock" size={28} /></div>
          <h1>Still confirming</h1>
          <p className="muted">Your bank is taking a little longer than usual. We’ll email your tickets as soon as the payment clears, and they’ll appear in My tickets.</p>
          <div className="row checkout-result__actions">
            <Link to="/tickets" className={buttonClass('primary', 'lg')}>My tickets</Link>
            <Button variant="secondary" size="lg" onClick={() => window.location.reload()}>Check again</Button>
          </div>
        </div>
      </div>
    );
  }

  if (order.status === 'expired' || order.status === 'refunded') {
    const refunded = order.status === 'refunded';
    return (
      <div className="container page checkout-result">
        <div className="checkout-result__card">
          <div className="checkout-result__icon checkout-result__icon--warn"><Icon name={refunded ? 'arrowLeft' : 'clock'} size={28} /></div>
          <h1>{refunded ? 'This order was refunded' : 'This checkout expired'}</h1>
          <p className="muted">
            {refunded
              ? `${formatMoney(order.refundedAmount ?? order.total, order.currency)} is on its way back to your card. The tickets from this order aren’t valid.`
              : 'The seats were released because payment wasn’t completed in time. No money was taken.'}
          </p>
          <Link to={eventLink(order)} className={buttonClass('primary', 'lg')}>Back to the event</Link>
        </div>
      </div>
    );
  }

  const e = order.event;
  const n = order.tickets.length;
  return (
    <div className="container page checkout-done">
      <header className="checkout-done__hero">
        <div className="checkout-result__icon"><Icon name="check" size={28} /></div>
        <div>
          <p className="eyebrow">Order #{order.id.slice(0, 8).toUpperCase()}</p>
          <h1>Payment confirmed 🎉</h1>
          <p className="muted">
            {n} ticket{n > 1 ? 's' : ''} for <strong>{e.title}</strong>. A confirmation is on its way to {order.buyerEmail}.
          </p>
        </div>
      </header>
      <section className="checkout-done__event card card--pad">
        <div>
          <p className="order__date">{formatDateRange(e.startsAt, e.endsAt, e.timezone)}</p>
          <p className="text-sm muted">{shortLocation(e)}</p>
        </div>
        <dl className="checkout-done__totals">
          <div><dt>Subtotal</dt><dd>{formatMoney(order.subtotal, order.currency)}</dd></div>
          {order.fees > 0 && <div><dt>Service fee</dt><dd>{formatMoney(order.fees, order.currency)}</dd></div>}
          {(order.tax ?? 0) > 0 && <div><dt>Tax</dt><dd>{formatMoney(order.tax!, order.currency)}</dd></div>}
          <div className="checkout-done__total"><dt>Paid</dt><dd>{formatMoney(order.total, order.currency)}</dd></div>
        </dl>
      </section>
      <h2 className="checkout-done__h2">Your tickets</h2>
      <p className="text-sm muted">Show these QR codes at the entrance. They’re also saved in My tickets.</p>
      <TicketQrList order={order} size={152} />
      <div className="row checkout-result__actions">
        <Link to="/tickets" className={buttonClass('primary', 'lg')}>View my tickets</Link>
        <Button variant="secondary" size="lg" icon="calendar" onClick={() => downloadIcs(e)}>Add to calendar</Button>
        <Link to={eventLink(order)} className={buttonClass('ghost', 'lg')}>Event page</Link>
      </div>
    </div>
  );
}

/** Stripe "back" / cancel: release the held seats straight away. */
export function CheckoutCancelled() {
  const [params] = useSearchParams();
  const orderId = params.get('order') ?? '';
  const [order, setOrder] = useState<OrderWithEvent | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!orderId) return setDone(true);
    let live = true;
    (async () => {
      try {
        await api.cancelOrder(orderId);
      } catch {
        /* already expired/paid or signed out: the page copy still applies */
      }
      try {
        const o = await api.order(orderId);
        if (live) setOrder(o);
      } catch {
        /* ignore */
      }
      if (live) setDone(true);
    })();
    return () => {
      live = false;
    };
  }, [orderId]);

  if (!done) {
    return (
      <div className="container page checkout-result" aria-busy="true">
        <div className="checkout-result__card">
          <div className="checkout-result__pulse"><Spinner label="Cancelling" /></div>
          <h1>Cancelling your checkout…</h1>
        </div>
      </div>
    );
  }

  // If the payment actually went through (e.g. back button after paying), say so instead.
  if (order?.status === 'paid') {
    return (
      <div className="container page checkout-result">
        <div className="checkout-result__card">
          <div className="checkout-result__icon"><Icon name="check" size={28} /></div>
          <h1>You’re all set</h1>
          <p className="muted">This order was already paid, so your tickets are safe in My tickets.</p>
          <Link to="/tickets" className={buttonClass('primary', 'lg')}>View my tickets</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container page checkout-result">
      <div className="checkout-result__card">
        <div className="checkout-result__icon checkout-result__icon--neutral"><Icon name="x" size={28} /></div>
        <h1>Checkout cancelled</h1>
        <p className="muted">No payment was taken and the seats you held have been released. You can pick tickets again any time.</p>
        <div className="row checkout-result__actions">
          {order ? (
            <Link to={eventLink(order)} className={buttonClass('primary', 'lg')}>Back to event</Link>
          ) : (
            <Link to="/search" className={buttonClass('primary', 'lg')}>Find events</Link>
          )}
          <Link to="/" className={buttonClass('ghost', 'lg')}>Home</Link>
        </div>
      </div>
    </div>
  );
}
