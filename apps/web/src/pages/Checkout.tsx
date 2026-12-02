import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { eventPath, formatDateRange, formatMoney, slugify, type OrderWithEvent, type RefundReason } from '@starticks/shared';
import { Button, Icon, Spinner, buttonClass, useT } from '@starticks/ui';
import { trackPurchase } from '../ads';
import { api } from '../api';
import { downloadIcs, shortLocation } from '../lib';
import { RequireAuth } from './Misc';
import { TicketQrList } from './Tickets';
import { GuestOrderPage } from './GuestOrder';
import { ConfirmingPayment, STATUS_POLL_MS, isElementsReturn, refundCopy } from './checkout-shared';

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
  const elements = isElementsReturn(params);
  if (params.get('guest') === '1')
    return <GuestOrderPage orderId={orderId} urlToken={params.get('token') ?? ''} cancelled={params.get('cancelled') === '1'} elements={elements} />;
  return (
    <RequireAuth>
      <CheckoutStatus orderId={orderId} elements={elements} />
    </RequireAuth>
  );
}

function AppReturn({ orderId }: { orderId: string }) {
  const t = useT();
  const href = `${APP_RETURN}?order=${encodeURIComponent(orderId)}`;
  useEffect(() => {
    window.location.replace(href);
  }, [href]);
  return (
    <div className="container page checkout-result">
      <div className="checkout-result__card">
        <div className="checkout-result__icon"><Icon name="check" size={28} /></div>
        <h1>{t('result.received')}</h1>
        <p className="muted">{t('result.returning')}</p>
        <a className={buttonClass('primary', 'lg')} href={href}>
          {t('result.openApp')}
        </a>
      </div>
    </div>
  );
}

/** Waits for the Stripe webhook to confirm the order, then shows the tickets. */
function CheckoutStatus({ orderId, elements }: { orderId: string; elements: boolean }) {
  const [order, setOrder] = useState<OrderWithEvent | null>(null);
  const [refundReason, setRefundReason] = useState<RefundReason>();
  const [error, setError] = useState('');
  const [timedOut, setTimedOut] = useState(false);
  const started = useRef(Date.now());
  const t = useT();
  useEffect(() => {
    document.title = `${t('result.docTitle')} · Starticks`;
  }, [t]);

  useEffect(() => {
    if (!orderId) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const late = Date.now() - started.current > POLL_LIMIT_MS;
        if (elements) {
          // Custom checkout: wait for the payment status, then load the order (with its tickets) once.
          const s = await api.orderStatus(orderId);
          if (!live) return;
          setRefundReason(s.refundReason);
          if (s.status === 'pending' && !late) {
            timer = setTimeout(tick, STATUS_POLL_MS);
            return;
          }
        }
        const o = await api.order(orderId);
        if (!live) return;
        setOrder(o);
        trackPurchase(o);
        if (o.status !== 'pending') return;
        if (late) return setTimedOut(true);
        timer = setTimeout(tick, elements ? STATUS_POLL_MS : POLL_MS);
      } catch (err) {
        if (!live) return;
        setError(err instanceof ApiError ? err.message : t('result.loadError'));
      }
    };
    void tick();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [orderId, elements]);

  if (!orderId || error) {
    return (
      <div className="container page checkout-result">
        <div className="checkout-result__card">
          <div className="checkout-result__icon checkout-result__icon--warn"><Icon name="x" size={28} /></div>
          <h1>{t('result.notFound')}</h1>
          <p className="muted">{error || t('result.missingRef')} {t('result.ifCharged')}</p>
          <Link to="/tickets" className={buttonClass('primary', 'lg')}>{t('nav.myTickets')}</Link>
        </div>
      </div>
    );
  }

  if (!order || (order.status === 'pending' && !timedOut)) return <ConfirmingPayment />;

  if (order.status === 'pending') {
    return (
      <div className="container page checkout-result">
        <div className="checkout-result__card">
          <div className="checkout-result__icon checkout-result__icon--warn"><Icon name="clock" size={28} /></div>
          <h1>{t('result.still')}</h1>
          <p className="muted">{t('result.stillBody')}</p>
          <div className="row checkout-result__actions">
            <Link to="/tickets" className={buttonClass('primary', 'lg')}>{t('nav.myTickets')}</Link>
            <Button variant="secondary" size="lg" onClick={() => window.location.reload()}>{t('result.checkAgain')}</Button>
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
          <h1>{refunded ? t('result.refunded') : t('result.expired')}</h1>
          <p className="muted">
            {refunded
              ? refundCopy(refundReason, formatMoney(order.refundedAmount ?? order.total, order.currency), t)
              : t('result.expiredBody')}
          </p>
          <Link to={eventLink(order)} className={buttonClass('primary', 'lg')}>{t('result.backToEvent')}</Link>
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
          <p className="eyebrow">{t('tickets.orderRef', { ref: order.id.slice(0, 8).toUpperCase() })}</p>
          <h1>{t('result.paid')} 🎉</h1>
          <p className="muted">
            {t('co.ticketsFor', { count: n })} <strong>{e.title}</strong>. {t('result.confirmationTo', { email: order.buyerEmail })}
          </p>
        </div>
      </header>
      <section className="checkout-done__event card card--pad">
        <div>
          <p className="order__date">{formatDateRange(e.startsAt, e.endsAt, e.timezone)}</p>
          <p className="text-sm muted">{shortLocation(e, t)}</p>
        </div>
        <dl className="checkout-done__totals">
          <div><dt>{t('co.subtotal')}</dt><dd>{formatMoney(order.subtotal, order.currency)}</dd></div>
          {order.fees > 0 && <div><dt>{t('co.serviceFee')}</dt><dd>{formatMoney(order.fees, order.currency)}</dd></div>}
          {(order.tax ?? 0) > 0 && <div><dt>{t('result.tax')}</dt><dd>{formatMoney(order.tax!, order.currency)}</dd></div>}
          <div className="checkout-done__total"><dt>{t('result.paidLabel')}</dt><dd>{formatMoney(order.total, order.currency)}</dd></div>
        </dl>
      </section>
      <h2 className="checkout-done__h2">{t('result.yourTickets')}</h2>
      <p className="text-sm muted">{t('result.showQr')}</p>
      <TicketQrList order={order} size={152} />
      <div className="row checkout-result__actions">
        <Link to="/tickets" className={buttonClass('primary', 'lg')}>{t('common.viewMyTickets')}</Link>
        <Button variant="secondary" size="lg" icon="calendar" onClick={() => downloadIcs(e)}>{t('common.addToCalendar')}</Button>
        <Link to={eventLink(order)} className={buttonClass('ghost', 'lg')}>{t('result.eventPage')}</Link>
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
  const t = useT();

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
          <div className="checkout-result__pulse"><Spinner label={t('result.cancelling')} /></div>
          <h1>{t('result.cancellingCheckout')}</h1>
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
          <h1>{t('result.allSet')}</h1>
          <p className="muted">{t('result.alreadyPaid')}</p>
          <Link to="/tickets" className={buttonClass('primary', 'lg')}>{t('common.viewMyTickets')}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container page checkout-result">
      <div className="checkout-result__card">
        <div className="checkout-result__icon checkout-result__icon--neutral"><Icon name="x" size={28} /></div>
        <h1>{t('result.cancelled')}</h1>
        <p className="muted">{t('result.cancelledBody')}</p>
        <div className="row checkout-result__actions">
          {order ? (
            <Link to={eventLink(order)} className={buttonClass('primary', 'lg')}>{t('result.backToEvent')}</Link>
          ) : (
            <Link to="/search" className={buttonClass('primary', 'lg')}>{t('nav.findEvents')}</Link>
          )}
          <Link to="/" className={buttonClass('ghost', 'lg')}>{t('result.home')}</Link>
        </div>
      </div>
    </div>
  );
}
