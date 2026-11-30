import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { eventPath, formatDateRange, formatMoney, slugify, type OrderWithEvent } from '@starticks/shared';
import { Button, Icon, Spinner, buttonClass } from '@starticks/ui';
import { trackPurchase } from '../ads';
import { api } from '../api';
import { useAuth } from '../auth';
import { PrintTicketsButton } from '../components/PrintTickets';
import { downloadIcs, shortLocation } from '../lib';
import { TicketQrList } from './Tickets';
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
export function GuestOrderPage({ orderId, urlToken, cancelled }: { orderId: string; urlToken: string; cancelled: boolean }) {
  const navigate = useNavigate();
  const [token] = useState(() => urlToken || loadGuestToken(orderId));
  const [order, setOrder] = useState<OrderWithEvent | null>(null);
  const [error, setError] = useState('');
  const [timedOut, setTimedOut] = useState(false);
  const [cancelDone, setCancelDone] = useState(!cancelled);
  const started = useRef(Date.now());

  // Keep the token out of the address bar (history, shared screenshots) once it's safely stored for refreshes.
  useEffect(() => {
    if (!urlToken || !orderId) return;
    if (saveGuestOrder(orderId, urlToken)) {
      navigate(`/checkout/complete?guest=1&order=${encodeURIComponent(orderId)}${cancelled ? '&cancelled=1' : ''}`, { replace: true });
    }
  }, [urlToken, orderId, cancelled, navigate]);

  useEffect(() => {
    if (!orderId || !token) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const o = await api.guestOrder(orderId, token);
        if (!live) return;
        setOrder(o);
        trackPurchase(o);
        if (o.status !== 'pending') return;
        if (Date.now() - started.current > POLL_LIMIT_MS) return setTimedOut(true);
        timer = setTimeout(tick, POLL_MS);
      } catch (err) {
        if (live) setError(err instanceof ApiError ? err.message : 'We couldn’t load your order.');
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
  }, [orderId, token, cancelled]);

  if (!orderId || !token || error) {
    return (
      <ResultCard icon="x" tone="warn" title="We couldn’t find that order">
        <p className="muted">
          {error ? 'This link may be incomplete or out of date.' : 'This link is missing its order details.'} If you paid, your tickets are in the confirmation email we sent you.
        </p>
        <div className="row checkout-result__actions">
          <Link to="/search" className={buttonClass('primary', 'lg')}>Find events</Link>
          <Link to="/login?next=%2Ftickets" className={buttonClass('ghost', 'lg')}>Sign in</Link>
        </div>
      </ResultCard>
    );
  }

  if (!cancelDone || !order) {
    return (
      <div className="container page checkout-result" aria-busy="true">
        <div className="checkout-result__card">
          <div className="checkout-result__pulse"><Spinner label={cancelled ? 'Cancelling' : 'Loading your order'} /></div>
          <h1>{cancelled ? 'Cancelling your checkout…' : 'Loading your order…'}</h1>
        </div>
      </div>
    );
  }

  if (order.status === 'pending' && !timedOut) {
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
      <ResultCard icon="clock" tone="warn" title="Still confirming">
        <p className="muted">
          We haven’t received the payment confirmation yet. If you paid, your tickets will be emailed to <strong>{order.buyerEmail}</strong> as soon as it clears.
        </p>
        <div className="row checkout-result__actions">
          <Button size="lg" onClick={() => window.location.reload()}>Check again</Button>
          {order.checkoutUrl && (
            <a href={order.checkoutUrl} className={buttonClass('secondary', 'lg')}>Finish payment</a>
          )}
        </div>
      </ResultCard>
    );
  }

  if (order.status === 'expired') {
    return (
      <ResultCard icon={cancelled ? 'x' : 'clock'} tone={cancelled ? 'neutral' : 'warn'} title={cancelled ? 'Checkout cancelled' : 'This checkout expired'}>
        <p className="muted">
          {cancelled
            ? 'No payment was taken and the seats you held have been released. You can pick tickets again any time.'
            : 'The seats were released because payment wasn’t completed in time. No money was taken.'}
        </p>
        <div className="row checkout-result__actions">
          <Link to={eventLink(order)} className={buttonClass('primary', 'lg')}>Back to the event</Link>
          <Link to="/" className={buttonClass('ghost', 'lg')}>Home</Link>
        </div>
      </ResultCard>
    );
  }

  if (order.status === 'refunded') {
    return (
      <ResultCard icon="arrowLeft" tone="warn" title="This order was refunded">
        <p className="muted">
          {formatMoney(order.refundedAmount ?? order.total, order.currency)} is on its way back to your card. The tickets from this order aren’t valid.
        </p>
        <Link to={eventLink(order)} className={buttonClass('primary', 'lg')}>Back to the event</Link>
      </ResultCard>
    );
  }

  return <GuestOrderPaid order={order} />;
}

function GuestOrderPaid({ order }: { order: OrderWithEvent }) {
  const { user } = useAuth();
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
          <p className="eyebrow">Order #{order.id.slice(0, 8).toUpperCase()}</p>
          <h1>{free ? 'You’re going!' : 'Payment confirmed'}</h1>
          <p className="muted">
            {n} ticket{n > 1 ? 's' : ''} for <strong>{e.title}</strong>. We’ve emailed {n > 1 ? 'them' : 'it'} to <strong>{order.buyerEmail}</strong>.
          </p>
        </div>
      </header>

      <section className="checkout-done__event card card--pad">
        <div>
          <p className="order__date">{formatDateRange(e.startsAt, e.endsAt, e.timezone)}</p>
          <p className="text-sm muted">{shortLocation(e)}</p>
        </div>
        <dl className="checkout-done__totals">
          <div><dt>Subtotal</dt><dd>{free ? 'Free' : formatMoney(order.subtotal, order.currency)}</dd></div>
          {order.fees > 0 && <div><dt>Service fee</dt><dd>{formatMoney(order.fees, order.currency)}</dd></div>}
          {(order.tax ?? 0) > 0 && <div><dt>Tax</dt><dd>{formatMoney(order.tax!, order.currency)}</dd></div>}
          <div className="checkout-done__total"><dt>{free ? 'Total' : 'Paid'}</dt><dd>{free ? 'Free' : formatMoney(order.total, order.currency)}</dd></div>
        </dl>
      </section>

      <h2 className="checkout-done__h2">Your tickets</h2>
      <p className="text-sm muted">Show these QR codes at the entrance. Keep the confirmation email handy: it has them too.</p>
      <TicketQrList order={order} size={152} />

      <div className="row checkout-result__actions guest-done__actions">
        {e.format === 'online' && e.onlineUrl && (
          <a href={e.onlineUrl} target="_blank" rel="noreferrer" className={buttonClass('primary')}>
            <Icon name="external" size={18} /> Join online
          </a>
        )}
        <Button variant="secondary" icon="calendar" onClick={() => downloadIcs(e)}>Add to calendar</Button>
        <PrintTicketsButton order={order} />
        <Link to={eventLink(order)} className={buttonClass('ghost')}>Event page</Link>
      </div>

      <aside className="guest-cta">
        <div className="guest-cta__icon"><Icon name="ticket" size={24} /></div>
        <div className="guest-cta__body">
          {signedInAsBuyer ? (
            <>
              <h3>Saved to your account</h3>
              <p className="text-sm muted">These tickets are in My tickets, alongside the rest of your orders.</p>
            </>
          ) : hasAccount ? (
            <>
              <h3>Already have an account with {order.buyerEmail}?</h3>
              <p className="text-sm muted">This order has been added to it. Sign in to see it in My tickets, together with your other orders.</p>
            </>
          ) : (
            <>
              <h3>
                Create an account with <span className="guest-cta__email">{order.buyerEmail}</span> to keep your tickets in one place
              </h3>
              <p className="text-sm muted">Once you confirm that email, this order and any other guest orders appear in My tickets automatically.</p>
            </>
          )}
        </div>
        <div className="guest-cta__action">
          {signedInAsBuyer ? (
            <Link to="/tickets" className={buttonClass('primary', 'lg')}>My tickets</Link>
          ) : hasAccount ? (
            <Link to="/login?next=%2Ftickets" className={buttonClass('primary', 'lg')}>Sign in</Link>
          ) : (
            <Link to="/signup?next=%2Ftickets" className={buttonClass('primary', 'lg')}>Create account</Link>
          )}
        </div>
      </aside>
    </div>
  );
}
