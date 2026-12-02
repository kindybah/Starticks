import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { eventPath, formatDateRange, formatMoney, slugify, type OrderWithEvent, type RefundReason } from '@starticks/shared';
import { Button, Icon, Spinner, buttonClass, useT } from '@starticks/ui';
import { trackPurchase } from '../ads';
import { api } from '../api';
import { useAuth } from '../auth';
import { PrintTicketsButton } from '../components/PrintTickets';
import { downloadIcs, shortLocation } from '../lib';
import { TicketQrList } from './Tickets';
import { ConfirmingPayment, STATUS_POLL_MS, refundCopy } from './checkout-shared';
import '../guest.css';

const POLL_MS = 1500;
const POLL_LIMIT_MS = 60_000;
const STORAGE_KEY = 'starticks.lastGuestOrder';

/**
 * Guest checkout return URLs. They reuse the existing /checkout/complete route (no account needed when `guest=1`);
 * the API fills {ORDER_ID} and {GUEST_TOKEN} before sending the buyer to Stripe.
 */
export function guestReturnUrls(origin = window.location.origin) {
  const base = `${origin}/checkout/complete?guest=1&order={ORDER_ID}&token={GUEST_TOKEN}`;
  return { successUrl: base, cancelUrl: `${base}&cancelled=1` };
}

export const guestOrderPath = (id: string, token: string) =>
  `/checkout/complete?guest=1&order=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`;

/** Remembers the last guest order so the confirmation page survives a refresh. Returns false if storage is unavailable. */
export function saveGuestOrder(id: string, token: string): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ id, token }));
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

function loadGuestToken(id: string): string {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { id?: string; token?: string } | null;
    return v && v.id === id && typeof v.token === 'string' ? v.token : '';
  } catch {
    return '';
  }
}

const eventLink = (o: OrderWithEvent) => eventPath({ id: o.event.id, slug: slugify(o.event.title) });

function ResultCard({ icon, tone, title, children }: { icon: 'check' | 'clock' | 'x' | 'arrowLeft'; tone?: 'warn' | 'neutral'; title: string; children: React.ReactNode }) {
  return (
    <div className="container page checkout-result">
      <div className="checkout-result__card">
        <div className={`checkout-result__icon${tone ? ` checkout-result__icon--${tone}` : ''}`}>
          <Icon name={icon} size={28} />
        </div>
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  );
}

/**
 * Confirmation page for guest orders: loads the order with its one-time access token, polls while Stripe confirms,
 * releases the hold when the buyer cancelled on Stripe, and shows the tickets once paid.
 */
export function GuestOrderPage({ orderId, urlToken, cancelled, elements = false }: { orderId: string; urlToken: string; cancelled: boolean; elements?: boolean }) {
  const navigate = useNavigate();
  const t = useT();
  const [token] = useState(() => urlToken || loadGuestToken(orderId));
  const [order, setOrder] = useState<OrderWithEvent | null>(null);
  const [error, setError] = useState('');
  const [timedOut, setTimedOut] = useState(false);
  const [cancelDone, setCancelDone] = useState(!cancelled);
  const [refundReason, setRefundReason] = useState<RefundReason>();
  const started = useRef(Date.now());

  // Keep the token out of the address bar (history, shared screenshots) once it's safely stored for refreshes.
  useEffect(() => {
    if (!urlToken || !orderId) return;
    if (saveGuestOrder(orderId, urlToken)) {
      navigate(`/checkout/complete?guest=1&order=${encodeURIComponent(orderId)}${cancelled ? '&cancelled=1' : ''}${elements ? '&elements=1' : ''}`, { replace: true });
    }
  }, [urlToken, orderId, cancelled, elements, navigate]);

  useEffect(() => {
    if (!orderId || !token) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const late = Date.now() - started.current > POLL_LIMIT_MS;
        if (elements && !cancelled) {
          // Custom checkout: poll the payment status (it asks Stripe if the webhook is late), then load the order once.
          const s = await api.orderStatus(orderId, token);
          if (!live) return;
          setRefundReason(s.refundReason);
          if (s.status === 'pending' && !late) {
            timer = setTimeout(tick, STATUS_POLL_MS);
            return;
          }
        }
        const o = await api.guestOrder(orderId, token);
        if (!live) return;
        setOrder(o);
        trackPurchase(o);
        if (o.status !== 'pending') return;
        if (late) return setTimedOut(true);
        timer = setTimeout(tick, elements ? STATUS_POLL_MS : POLL_MS);
      } catch (err) {
        if (live) setError(err instanceof ApiError ? err.message : t('result.loadError'));
      }
    };
    (async () => {
      if (cancelled) {
        try {
          await api.cancelGuestOrder(orderId, token);
        } catch {
          /* already paid or expired: the order status below tells the story */
        }
        if (!live) return;
        setCancelDone(true);
      }
      await tick();
    })();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [orderId, token, cancelled, elements]);

  if (!orderId || !token || error) {
    return (
      <ResultCard icon="x" tone="warn" title={t('result.notFound')}>
        <p className="muted">
          {error ? t('guest.linkOld') : t('guest.linkMissing')} {t('guest.ifPaid')}
        </p>
        <div className="row checkout-result__actions">
          <Link to="/search" className={buttonClass('primary', 'lg')}>{t('nav.findEvents')}</Link>
          <Link to="/login?next=%2Ftickets" className={buttonClass('ghost', 'lg')}>{t('guest.signIn')}</Link>
        </div>
      </ResultCard>
    );
  }

  if (elements && !cancelled && !order) return <ConfirmingPayment />;

  if (!cancelDone || !order) {
    return (
      <div className="container page checkout-result" aria-busy="true">
        <div className="checkout-result__card">
          <div className="checkout-result__pulse"><Spinner label={cancelled ? t('result.cancelling') : t('guest.loading')} /></div>
          <h1>{cancelled ? t('result.cancellingCheckout') : `${t('guest.loading')}…`}</h1>
        </div>
      </div>
    );
  }

  if (order.status === 'pending' && !timedOut) return <ConfirmingPayment />;

  if (order.status === 'pending') {
    return (
      <ResultCard icon="clock" tone="warn" title={t('result.still')}>
        <p className="muted">
          {t('guest.notYet')} <strong>{order.buyerEmail}</strong> {t('guest.whenClears')}
        </p>
        <div className="row checkout-result__actions">
          <Button size="lg" onClick={() => window.location.reload()}>{t('result.checkAgain')}</Button>
          {order.checkoutUrl && (
            <a href={order.checkoutUrl} className={buttonClass('secondary', 'lg')}>{t('guest.finish')}</a>
          )}
        </div>
      </ResultCard>
    );
  }

  if (order.status === 'expired') {
    return (
      <ResultCard icon={cancelled ? 'x' : 'clock'} tone={cancelled ? 'neutral' : 'warn'} title={cancelled ? t('result.cancelled') : t('result.expired')}>
        <p className="muted">
          {cancelled ? t('result.cancelledBody') : t('result.expiredBody')}
        </p>
        <div className="row checkout-result__actions">
          <Link to={eventLink(order)} className={buttonClass('primary', 'lg')}>{t('result.backToEvent')}</Link>
          <Link to="/" className={buttonClass('ghost', 'lg')}>{t('result.home')}</Link>
        </div>
      </ResultCard>
    );
  }

  if (order.status === 'refunded') {
    return (
      <ResultCard icon="arrowLeft" tone="warn" title={t('result.refunded')}>
        <p className="muted">{refundCopy(refundReason, formatMoney(order.refundedAmount ?? order.total, order.currency), t)}</p>
        <Link to={eventLink(order)} className={buttonClass('primary', 'lg')}>{t('result.backToEvent')}</Link>
      </ResultCard>
    );
  }

  return <GuestOrderPaid order={order} />;
}

function GuestOrderPaid({ order }: { order: OrderWithEvent }) {
  const { user } = useAuth();
  const t = useT();
  const e = order.event;
  const n = order.tickets.length;
  const free = order.total === 0;
  // Orders are attached to an existing account with that email; otherwise they wait under a `guest_` id until sign-up.
  const hasAccount = !order.userId.startsWith('guest_');
  const signedInAsBuyer = user?.email.toLowerCase() === order.buyerEmail.toLowerCase();

  return (
    <div className="container page checkout-done guest-done">
      <header className="checkout-done__hero">
        <div className="checkout-result__icon"><Icon name="check" size={28} /></div>
        <div>
          <p className="eyebrow">{t('tickets.orderRef', { ref: order.id.slice(0, 8).toUpperCase() })}</p>
          <h1>{free ? t('co.going') : t('result.paid')}</h1>
          <p className="muted">
            {t('co.ticketsFor', { count: n })} <strong>{e.title}</strong>. {t('guest.emailed', { count: n })} <strong>{order.buyerEmail}</strong>.
          </p>
        </div>
      </header>

      <section className="checkout-done__event card card--pad">
        <div>
          <p className="order__date">{formatDateRange(e.startsAt, e.endsAt, e.timezone)}</p>
          <p className="text-sm muted">{shortLocation(e, t)}</p>
        </div>
        <dl className="checkout-done__totals">
          <div><dt>{t('co.subtotal')}</dt><dd>{free ? t('price.free') : formatMoney(order.subtotal, order.currency)}</dd></div>
          {order.fees > 0 && <div><dt>{t('co.serviceFee')}</dt><dd>{formatMoney(order.fees, order.currency)}</dd></div>}
          {(order.tax ?? 0) > 0 && <div><dt>{t('result.tax')}</dt><dd>{formatMoney(order.tax!, order.currency)}</dd></div>}
          <div className="checkout-done__total"><dt>{free ? t('co.total') : t('result.paidLabel')}</dt><dd>{free ? t('price.free') : formatMoney(order.total, order.currency)}</dd></div>
        </dl>
      </section>

      <h2 className="checkout-done__h2">{t('result.yourTickets')}</h2>
      <p className="text-sm muted">{t('guest.showQr')}</p>
      <TicketQrList order={order} size={152} />

      <div className="row checkout-result__actions guest-done__actions">
        {e.format === 'online' && e.onlineUrl && (
          <a href={e.onlineUrl} target="_blank" rel="noreferrer" className={buttonClass('primary')}>
            <Icon name="external" size={18} /> {t('tickets.joinOnline')}
          </a>
        )}
        <Button variant="secondary" icon="calendar" onClick={() => downloadIcs(e)}>{t('common.addToCalendar')}</Button>
        <PrintTicketsButton order={order} />
        <Link to={eventLink(order)} className={buttonClass('ghost')}>{t('result.eventPage')}</Link>
      </div>

      <aside className="guest-cta">
        <div className="guest-cta__icon"><Icon name="ticket" size={24} /></div>
        <div className="guest-cta__body">
          {signedInAsBuyer ? (
            <>
              <h3>{t('guest.saved')}</h3>
              <p className="text-sm muted">{t('guest.savedBody')}</p>
            </>
          ) : hasAccount ? (
            <>
              <h3>{t('guest.hasAccount', { email: order.buyerEmail })}</h3>
              <p className="text-sm muted">{t('guest.hasAccountBody')}</p>
            </>
          ) : (
            <>
              <h3>
                {t('guest.createPre')} <span className="guest-cta__email">{order.buyerEmail}</span> {t('guest.createPost')}
              </h3>
              <p className="text-sm muted">{t('guest.createBody')}</p>
            </>
          )}
        </div>
        <div className="guest-cta__action">
          {signedInAsBuyer ? (
            <Link to="/tickets" className={buttonClass('primary', 'lg')}>{t('nav.myTickets')}</Link>
          ) : hasAccount ? (
            <Link to="/login?next=%2Ftickets" className={buttonClass('primary', 'lg')}>{t('guest.signIn')}</Link>
          ) : (
            <Link to="/signup?next=%2Ftickets" className={buttonClass('primary', 'lg')}>{t('auth.createAccount')}</Link>
          )}
        </div>
      </aside>
    </div>
  );
}
