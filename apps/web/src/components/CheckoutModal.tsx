import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { ApiError } from '@starticks/client';
import {
  computeTotals,
  formatCardDate,
  formatMoney,
  ticketFee,
  type OrderWithEvent,
  type PublicEvent,
} from '@starticks/shared';
import { Alert, Badge, Button, Cover, Field, Icon, Input, Modal, QtyStepper, buttonClass } from '@starticks/ui';
import { attributionFor, marketingFields, trackPurchase } from '../ads';
import { api } from '../api';
import { useAuth } from '../auth';
import { downloadIcs, remaining } from '../lib';
import { AuthForm } from './AuthForm';
import { VerifyEmailCard } from '@starticks/ui/notifications';
import { isUnverified, resendCooldown } from '../lib';
import { financeFrom, useSite } from '../site';
import { guestOrderPath, guestReturnUrls, saveGuestOrder } from '../pages/GuestOrder';
import '../guest.css';

const HOLD_SECONDS = 10 * 60;
const MAX_TOTAL = 10;

function useCountdown(active: boolean) {
  const [left, setLeft] = useState(HOLD_SECONDS);
  useEffect(() => {
    if (!active) {
      setLeft(HOLD_SECONDS);
      return;
    }
    const end = Date.now() + HOLD_SECONDS * 1000;
    const t = setInterval(() => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000))), 1000);
    return () => clearInterval(t);
  }, [active]);
  return left;
}

type Step = 'tickets' | 'details' | 'done';
/** Signed-out visitors choose between a guest checkout and signing in. */
type GuestMode = 'choose' | 'guest' | 'auth';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function CheckoutModal({ event, open, onClose, onPurchased }: { event: PublicEvent; open: boolean; onClose: () => void; onPurchased?: () => void }) {
  const { user, verifyEmail, resendCode, logout, refresh } = useAuth();
  // A code is emailed at sign-up; only allow "resend" once the 60 s cooldown since then has passed.
  const verifyCooldown = user ? resendCooldown(user.createdAt) : 0;
  const [step, setStep] = useState<Step>('tickets');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [order, setOrder] = useState<OrderWithEvent | null>(null);
  const [guestMode, setGuestMode] = useState<GuestMode>('choose');
  const [confirmEmail, setConfirmEmail] = useState('');
  const navigate = useNavigate();

  const site = useSite();
  const finance = financeFrom(site.data?.pricing);
  const paymentsMode = site.data?.payments ?? 'test';
  const tiers = useMemo(() => [...event.tiers].sort((a, b) => a.position - b.position), [event.tiers]);
  const totalQty = Object.values(qty).reduce((a, b) => a + b, 0);
  // Same maths the API uses (admin-configured fee %, fixed fee, cap, who pays, tax).
  const prices = tiers.flatMap((t) => Array.from({ length: qty[t.id] ?? 0 }, () => t.price));
  const totals = computeTotals(prices, finance);
  const { subtotal, fees, tax, total } = totals;
  const free = event.maxPrice === 0;
  const paymentsOff = paymentsMode === 'off' && total > 0;

  const holding = open && totalQty > 0 && step !== 'done';
  const left = useCountdown(holding);
  const expired = holding && left === 0;

  useEffect(() => {
    if (open) {
      setStep('tickets');
      setError('');
      setIssues({});
      setOrder(null);
      setGuestMode('choose');
      // Preselect one ticket when there's only a single tier: one less tap.
      const only = tiers.length === 1 ? tiers[0] : undefined;
      setQty(only && remaining(only) > 0 ? { [only.id]: 1 } : {});
    }
    // Reset only when the modal opens; event refreshes after purchase must not wipe the success step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (user) {
      setName((n) => n || user.name);
      setEmail((e) => e || user.email);
    }
  }, [user]);

  function guestIssues() {
    const v: Record<string, string> = {};
    if (name.trim().length < 2) v.name = 'Enter the attendee name';
    if (!EMAIL_RE.test(email.trim())) v.email = 'Enter a valid email';
    else if (confirmEmail.trim().toLowerCase() !== email.trim().toLowerCase()) v.confirmEmail = 'The emails don’t match';
    return v;
  }

  async function place(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setIssues({});
    try {
      const origin = window.location.origin;
      if (!user) {
        const v = guestIssues();
        if (Object.keys(v).length) {
          setIssues(v);
          setBusy(false);
          return;
        }
        const o = await api.createGuestOrder({
          eventId: event.id,
          items: Object.entries(qty)
            .filter(([, n]) => n > 0)
            .map(([tierId, quantity]) => ({ tierId, quantity })),
          buyer: { name: name.trim(), email: email.trim() },
          attributionClickId: attributionFor(event.id),
          ...marketingFields(),
          // The API fills {ORDER_ID} and {GUEST_TOKEN}; the token is the guest's only key to the confirmation page.
          ...guestReturnUrls(origin),
        });
        saveGuestOrder(o.id, o.guestToken);
        if (o.status === 'pending' && o.checkoutUrl) {
          window.location.assign(o.checkoutUrl);
          return;
        }
        // Free order: confirmed already, show the tickets on the guest confirmation page.
        onClose();
        navigate(guestOrderPath(o.id, o.guestToken));
        return;
      }
      const o = await api.createOrder({
        eventId: event.id,
        items: Object.entries(qty)
          .filter(([, n]) => n > 0)
          .map(([tierId, quantity]) => ({ tierId, quantity })),
        buyer: { name, email },
        // Sponsored click for this event within the last 7 days (docs/ADS.md §5).
        attributionClickId: attributionFor(event.id),
        // Only when the Meta Pixel is on and the buyer accepted marketing measurement.
        ...marketingFields(),
        // The API fills {ORDER_ID}; Stripe sends the buyer back to these pages after paying or cancelling.
        successUrl: `${origin}/checkout/complete?order={ORDER_ID}`,
        cancelUrl: `${origin}/checkout/cancelled?order={ORDER_ID}`,
      });
      if (o.status === 'pending' && o.checkoutUrl) {
        // Paid order: seats are held while the buyer pays on Stripe's secure page.
        window.location.assign(o.checkoutUrl);
        return; // keep the button busy while the browser navigates away
      }
      setOrder(o);
      setStep('done');
      trackPurchase(o);
      onPurchased?.();
    } catch (err) {
      if (isUnverified(err)) {
        // The session thought the email was confirmed; reload the user so the verify step shows.
        await refresh();
        setBusy(false);
        return;
      }
      if (err instanceof ApiError) {
        const fieldIssues = Object.fromEntries(Object.entries(err.issues).map(([k, v]) => [k.replace(/^buyer\./, ''), v]));
        setIssues(fieldIssues);
        setError(err.message);
      } else setError('Something went wrong. Please try again.');
    }
    setBusy(false);
  }

  const mm = String(Math.floor(left / 60)).padStart(1, '0');
  const ss = String(left % 60).padStart(2, '0');

  const title =
    step === 'done' ? (
      'You’re going!'
    ) : (
      <span className="co-title">
        {step === 'details' && (
          <button
            className="co-back"
            onClick={() => (!user && guestMode !== 'choose' ? setGuestMode('choose') : setStep('tickets'))}
            aria-label={!user && guestMode !== 'choose' ? 'Back to checkout options' : 'Back to tickets'}
          >
            <Icon name="arrowLeft" size={18} />
          </button>
        )}
        <span>
          <span className="co-title__main">
            {step === 'tickets'
              ? free
                ? 'Reserve a spot'
                : 'Select tickets'
              : !user && guestMode === 'choose'
                ? 'How would you like to check out?'
                : !user && guestMode === 'auth'
                  ? 'Sign in or create an account'
                  : 'Contact information'}
          </span>
          <span className="co-title__sub">{formatCardDate(event.startsAt, event.timezone)}</span>
        </span>
      </span>
    );

  // Payment notes, terms and the submit button: shared by the signed-in and guest forms.
  const payment = (
    <>
      {paymentsOff ? (
        <Alert tone="warning">
          <Icon name="shield" size={18} />
          <span>
            <strong>Card payments are temporarily unavailable.</strong> Free tickets can still be reserved. Please try again soon.
          </span>
        </Alert>
      ) : (
        total > 0 && (
          <div className="co-secure">
            <Icon name="shield" size={18} />
            <span>
              You’ll pay on Stripe’s secure checkout. Cards, Apple Pay and Google Pay accepted. Your seats are held while you pay.
            </span>
          </div>
        )
      )}
      {total > 0 && paymentsMode === 'test' && (
        <p className="co-testmode" role="note">
          <strong>Test mode</strong> — use card <code>4242 4242 4242 4242</code>, any future date, any CVC. No real money moves.
        </p>
      )}
      <p className="text-xs muted">
        By placing this order you agree to the organizer’s refund policy and Starticks <Link to="/terms">terms</Link>.
      </p>
      <div className="co-actions">
        <div className="co-actions__total">
          <span className="text-xs muted">Total</span>
          <strong>{total ? formatMoney(total, event.currency) : 'Free'}</strong>
        </div>
        <Button type="submit" size="lg" loading={busy} disabled={paymentsOff}>
          {total ? 'Continue to secure payment' : 'Register'}
          {total > 0 && !busy && <Icon name="arrowRight" size={18} />}
        </Button>
      </div>
    </>
  );

  const summary = (
    <aside className="co-summary">
      <Cover src={event.coverUrl} alt="" seed={event.id} />
      <div className="co-summary__body">
        <h4 className="co-summary__title">{event.title}</h4>
        {totalQty === 0 ? (
          <p className="text-sm muted co-summary__empty">
            <Icon name="ticket" size={18} /> Your selected tickets appear here.
          </p>
        ) : (
          <>
            <div className="co-lines">
              {tiers
                .filter((t) => qty[t.id])
                .map((t) => (
                  <div key={t.id} className="co-line">
                    <span>
                      {qty[t.id]} × {t.name}
                    </span>
                    <span>{formatMoney(qty[t.id]! * t.price, event.currency)}</span>
                  </div>
                ))}
              <div className="co-line muted">
                <span>Subtotal</span>
                <span>{formatMoney(subtotal, event.currency)}</span>
              </div>
              {finance.feePaidBy === 'organizer' ? (
                subtotal > 0 && (
                  <div className="co-line muted">
                    <span>Fees</span>
                    <span>Included</span>
                  </div>
                )
              ) : (
                <div className="co-line muted">
                  <span>Service fee</span>
                  <span>{fees ? formatMoney(fees, event.currency) : 'Free'}</span>
                </div>
              )}
              {tax > 0 && (
                <div className="co-line muted">
                  <span>
                    {finance.taxLabel} ({(finance.taxRateBps / 100).toLocaleString('en-US', { maximumFractionDigits: 3 })}%)
                  </span>
                  <span>{formatMoney(tax, event.currency)}</span>
                </div>
              )}
            </div>
            <div className="co-line co-line--total">
              <span>Total</span>
              <span>{total ? formatMoney(total, event.currency) : 'Free'}</span>
            </div>
          </>
        )}
      </div>
    </aside>
  );

  return (
    <Modal open={open} onClose={onClose} title={title} width={step === 'done' ? 640 : 920}>
      {holding && (
        <div className={`co-timer${left < 60 ? ' co-timer--urgent' : ''}`} role="timer" aria-live="off">
          <Icon name="clock" size={16} />
          {expired ? (
            <span>Your hold expired. Tickets are still available while they last.</span>
          ) : (
            <span>
              Tickets held for <strong>{mm}:{ss}</strong>
            </span>
          )}
        </div>
      )}

      {step === 'tickets' && (
        <div className="co-grid">
          <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
            {tiers.map((t) => {
              const rem = remaining(t);
              const others = totalQty - (qty[t.id] ?? 0);
              const max = Math.min(t.maxPerOrder, rem, MAX_TOTAL - others);
              const n = qty[t.id] ?? 0;
              return (
                <div key={t.id} className={`tier${n ? ' tier--on' : ''}${rem === 0 ? ' tier--out' : ''}`}>
                  <div className="tier__info">
                    <div className="tier__name">{t.name}</div>
                    <div className="tier__price">{formatMoney(t.price, event.currency)}</div>
                    {t.price > 0 && finance.feePaidBy === 'buyer' && (
                      <div className="text-xs muted">+ {formatMoney(ticketFee(t.price, finance), event.currency)} fee</div>
                    )}
                    {t.description && <p className="text-sm muted">{t.description}</p>}
                    {rem === 0 ? (
                      <Badge>Sold out</Badge>
                    ) : rem < 20 ? (
                      <span className="tier__left">Only {rem} left</span>
                    ) : null}
                  </div>
                  {rem > 0 && (
                    <QtyStepper label={t.name} value={n} max={Math.max(n, max)} onChange={(v) => setQty((q) => ({ ...q, [t.id]: v }))} />
                  )}
                </div>
              );
            })}
            {totalQty >= MAX_TOTAL && <p className="text-sm muted">Limit of {MAX_TOTAL} tickets per order.</p>}
            <div className="co-actions">
              <div className="co-actions__total">
                <span className="text-xs muted">Total</span>
                <strong>{totalQty ? (total ? formatMoney(total, event.currency) : 'Free') : '—'}</strong>
              </div>
              <Button size="lg" disabled={totalQty === 0} onClick={() => setStep('details')}>
                {free ? 'Reserve' : 'Check out'}
              </Button>
            </div>
          </div>
          {summary}
        </div>
      )}

      {step === 'details' && (
        <div className="co-grid">
          {!user && guestMode === 'choose' ? (
            <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
              <div className="guest-choice" role="group" aria-label="Checkout options">
                <button type="button" className="guest-choice__opt guest-choice__opt--primary" onClick={() => setGuestMode('guest')}>
                  <span className="guest-choice__icon"><Icon name="ticket" size={22} /></span>
                  <span className="guest-choice__text">
                    <span className="guest-choice__title">Continue as guest</span>
                    <span className="guest-choice__desc">No account needed. We’ll email your tickets.</span>
                  </span>
                  <Icon name="chevronRight" size={20} className="guest-choice__chev" />
                </button>
                <button type="button" className="guest-choice__opt" onClick={() => setGuestMode('auth')}>
                  <span className="guest-choice__icon"><Icon name="user" size={22} /></span>
                  <span className="guest-choice__text">
                    <span className="guest-choice__title">Sign in / create account</span>
                    <span className="guest-choice__desc">Keep all your tickets in one place and check out faster next time.</span>
                  </span>
                  <Icon name="chevronRight" size={20} className="guest-choice__chev" />
                </button>
              </div>
            </div>
          ) : !user && guestMode === 'auth' ? (
            <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
              <p className="text-sm muted">Log in or create an account to keep your tickets in one place.</p>
              <AuthForm onDone={() => {}} />
              <p className="text-sm muted guest-switch">
                Rather not sign in?{' '}
                <button type="button" className="link-btn" onClick={() => setGuestMode('guest')}>
                  Continue as guest
                </button>
              </p>
            </div>
          ) : !user ? (
            <form className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={place} noValidate>
              <p className="text-sm muted guest-switch">
                Checking out as a guest.{' '}
                <button type="button" className="link-btn" onClick={() => setGuestMode('auth')}>
                  Sign in instead
                </button>
              </p>
              {error && <Alert tone="error">{error}</Alert>}
              <div className="guest-fields">
                <Field label="Attendee name" error={issues.name}>
                  {(p) => <Input {...p} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}
                </Field>
                <Field label="Email" error={issues.email}>
                  {(p) => <Input {...p} type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
                </Field>
                <Field label="Confirm email" error={issues.confirmEmail}>
                  {(p) => <Input {...p} type="email" inputMode="email" autoComplete="email" value={confirmEmail} onChange={(e) => setConfirmEmail(e.target.value)} />}
                </Field>
              </div>
              <div className="guest-note">
                <Icon name="mail" size={18} />
                <span>
                  Your tickets are emailed to this address. Create an account later with the same email and they’ll be added to it automatically.
                </span>
              </div>
              {payment}
            </form>
          ) : user.emailVerified === false ? (
            <VerifyEmailCard
              email={user.email}
              title="Confirm your email to continue"
              reason="Your tickets will be sent here."
              initialCooldown={verifyCooldown}
              onVerify={async (code) => {
                await verifyEmail(code);
              }}
              onResend={resendCode}
              onChangeEmail={logout}
              changeLabel="Use a different account"
            />
          ) : (
            <form className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={place} noValidate>
              <p className="text-sm muted">
                Logged in as <strong>{user.email}</strong>. Tickets are sent to the email below.
              </p>
              {error && <Alert tone="error">{error}</Alert>}
              <div className="co-fields">
                <Field label="Attendee name" error={issues.name}>
                  {(p) => <Input {...p} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}
                </Field>
                <Field label="Email" error={issues.email}>
                  {(p) => <Input {...p} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
                </Field>
              </div>
              {payment}
            </form>
          )}
          {summary}
        </div>
      )}

      {step === 'done' && order && (
        <div className="stack co-done" style={{ '--gap': '20px' } as React.CSSProperties}>
          <div className="co-done__hero">
            <div className="co-done__check">
              <Icon name="check" size={28} />
            </div>
            <div>
              <h3>Order #{order.id.slice(0, 8).toUpperCase()} confirmed</h3>
              <p className="text-sm muted">
                {order.tickets.length} ticket{order.tickets.length > 1 ? 's' : ''} for <strong>{order.event.title}</strong> · sent to {order.buyerEmail}
              </p>
            </div>
          </div>
          <div className="qr-row">
            {order.tickets.map((t) => (
              <div key={t.code} className="qr-card">
                <QRCodeSVG value={t.code} size={132} marginSize={0} />
                <div className="qr-card__tier">{t.tierName}</div>
                <code className="qr-card__code">{t.code}</code>
              </div>
            ))}
          </div>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <Link to="/tickets" className={buttonClass('primary', 'lg')} onClick={onClose}>
              View my tickets
            </Link>
            <Button variant="secondary" size="lg" icon="calendar" onClick={() => downloadIcs({ ...event, summary: event.summary })}>
              Add to calendar
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
