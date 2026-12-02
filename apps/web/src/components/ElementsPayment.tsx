import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { loadStripe, type Appearance, type StripeExpressCheckoutElementConfirmEvent } from '@stripe/stripe-js';
import { CheckoutElementsProvider, ExpressCheckoutElement, PaymentElement, useCheckoutElements, type StripeCheckoutElementsValue } from '@stripe/react-stripe-js/checkout';
import { ApiError } from '@starticks/client';
import { formatMoney, type CheckoutSessionResult, type PublicEvent } from '@starticks/shared';
import { Alert, Button, Cover, Icon, Skeleton, Spinner, useI18n } from '@starticks/ui';
import { api } from '../api';

export type ElementsSession = Extract<CheckoutSessionResult, { paymentFlow: 'elements' }>;

/** Seconds left until `iso` (0 once it has passed), ticking every second. */
export function useSecondsUntil(iso: string | undefined) {
  const calc = () => (iso ? Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 1000)) : 0);
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    if (!iso) return;
    const t = setInterval(() => setLeft(calc()), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iso]);
  return left;
}

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Stripe.js is loaded once per publishable key + language (loadStripe must not run on every render). */
const stripeCache = new Map<string, ReturnType<typeof loadStripe>>();
function stripeFor(publishableKey: string, lang: string) {
  const key = `${publishableKey}:${lang}`;
  if (!stripeCache.has(key)) stripeCache.set(key, loadStripe(publishableKey, { locale: lang === 'fr' ? 'fr' : 'en' }));
  return stripeCache.get(key)!;
}

/** The Payment Element follows the active Starticks theme (colors read from the CSS tokens). */
function appearanceFromTheme(): Appearance {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const surface = v('--c-surface', '#ffffff');
  const dark = (() => {
    const m = /^#?([0-9a-f]{6})$/i.exec(surface);
    if (!m) return false;
    const n = parseInt(m[1]!, 16);
    return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 < 128;
  })();
  return {
    theme: dark ? 'night' : 'stripe',
    variables: {
      colorPrimary: v('--c-brand-ink', '#00796d'),
      colorBackground: surface,
      colorText: v('--c-ink', '#000000'),
      colorTextSecondary: v('--c-ink-3', '#6b6b73'),
      colorDanger: v('--c-danger', '#c62a37'),
      fontFamily: v('--font', 'system-ui, sans-serif'),
      borderRadius: '12px',
      spacingUnit: '4px',
    },
  };
}

interface Props {
  event: PublicEvent;
  session: ElementsSession;
  /** Payment confirmed by Stripe (or simulated): go to the confirmation page. */
  onPaid: () => void;
  /** Hold expired or the buyer wants to start over: release the seats and go back to ticket selection. */
  onRestart: () => void;
  /** true while Stripe is confirming (the modal must not close then). */
  onProcessing: (busy: boolean) => void;
  testMode: boolean;
}

/**
 * Step 3 of the USD checkout: Stripe's Express Checkout Element (Apple Pay / Google Pay / Link) on top and the
 * Payment Element below, mounted from the Checkout Session client secret (Checkout Sessions with ui_mode elements).
 * Without a publishable key (local dev with FakePayments) a test-mode "Simulate payment" button stands in.
 */
export function ElementsPayment(props: Props) {
  const { session } = props;
  const { t } = useI18n();
  const left = useSecondsUntil(session.expiresAt);
  const expired = left === 0;

  return (
    <div className="pay">
      <div className={`co-timer${left < 120 ? ' co-timer--urgent' : ''}`} role="timer" aria-live="off" aria-label={t('pay.timerLabel', { time: mmss(left) })}>
        <Icon name="clock" size={16} />
        {expired ? (
          <span>{t('pay.holdExpiredShort')}</span>
        ) : (
          <span>
            {t('pay.heldUntil')} <strong>{mmss(left)}</strong>
          </span>
        )}
      </div>
      {/* Screen readers hear the hold warnings once, not every second. */}
      <p className="sr-only" aria-live="polite">
        {left > 0 && left <= 120 ? t('pay.twoMinutes') : ''}
      </p>
      {expired ? (
        <ExpiredHold event={props.event} onRestart={props.onRestart} />
      ) : session.publishableKey && !session.simulated ? (
        <StripePayment {...props} publishableKey={session.publishableKey} />
      ) : (
        <SimulatedPayment {...props} />
      )}
    </div>
  );
}

function ExpiredHold({ event, onRestart }: { event: PublicEvent; onRestart: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="pay-state" role="alert">
      <div className="checkout-result__icon checkout-result__icon--warn">
        <Icon name="clock" size={28} />
      </div>
      <h3 ref={ref} tabIndex={-1}>
        {t('pay.expiredTitle')}
      </h3>
      <p className="muted">{t('pay.expiredBody', { title: event.title })}</p>
      <Button size="lg" onClick={onRestart} icon="arrowLeft">
        {t('pay.startAgain')}
      </Button>
    </div>
  );
}

/* ---------------------------------------------------------------- Order summary */

interface SummaryProps {
  event: PublicEvent;
  session: ElementsSession;
  /** Stripe's tax amount once calculated (formatted by Stripe), or null while it still needs the buyer's address. */
  tax: string | null;
  /** Total from Stripe (formatted), or null before Stripe has loaded. */
  total: string | null;
}

export function PaySummary({ event, session, tax, total }: SummaryProps) {
  const { t } = useI18n();
  const s = session.summary;
  const cur = s.currency;
  return (
    <aside className="co-summary" aria-labelledby="pay-summary-title">
      <Cover src={event.coverUrl} alt="" seed={event.id} />
      <div className="co-summary__body">
        <h4 className="co-summary__title" id="pay-summary-title">
          {t('pay.summary')}
        </h4>
        <div className="co-lines">
          {s.lines.map((l) => (
            <div key={l.tierId} className="co-line">
              <span>
                {l.quantity} × {l.name}
              </span>
              <span>{formatMoney(l.unitAmount * l.quantity, cur)}</span>
            </div>
          ))}
          {s.feePaidBy === 'organizer' ? (
            <div className="co-line muted">
              <span>{t('pay.starticksFee')}</span>
              <span>{t('co.included')}</span>
            </div>
          ) : (
            <div className="co-line muted">
              <span>{t('pay.starticksFee')}</span>
              <span>{s.fees ? formatMoney(s.fees, cur) : t('price.free')}</span>
            </div>
          )}
          <div className="co-line muted" aria-live="polite">
            <span>{t('result.tax')}</span>
            <span>{s.taxCalculatedBy === 'none' ? formatMoney(0, cur) : (tax ?? <em className="pay-pending">{t('pay.taxAtPayment')}</em>)}</span>
          </div>
        </div>
        <div className="co-line co-line--total">
          <span>{tax === null && s.taxCalculatedBy === 'stripe' ? t('pay.totalBeforeTax') : t('co.total')}</span>
          <span>{total ?? formatMoney(s.expectedAmount, cur)}</span>
        </div>
        {s.taxCalculatedBy === 'stripe' && tax === null && <p className="text-xs muted pay-taxnote">{t('pay.taxNote')}</p>}
      </div>
    </aside>
  );
}

/* ---------------------------------------------------------------- Real Stripe */

function StripePayment(props: Props & { publishableKey: string }) {
  const { lang } = useI18n();
  const stripe = stripeFor(props.publishableKey, lang);
  // Options are read once by the provider: keep them stable for the life of this session.
  const options = useMemo(() => ({ clientSecret: props.session.clientSecret, elementsOptions: { appearance: appearanceFromTheme() } }), [props.session.clientSecret]);
  return (
    <CheckoutElementsProvider stripe={stripe} options={options}>
      <StripePaymentForm {...props} />
    </CheckoutElementsProvider>
  );
}

function StripePaymentForm({ event, session, onPaid, onRestart, onProcessing, testMode }: Props) {
  const { t } = useI18n();
  const state = useCheckoutElements();
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [expressShown, setExpressShown] = useState(false);
  const [elementReady, setElementReady] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => onProcessing(processing), [processing, onProcessing]);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  if (state.type === 'loading') return <PayLayout summary={<PaySummary event={event} session={session} tax={null} total={null} />}><PaySkeleton /></PayLayout>;
  if (state.type === 'error')
    return (
      <PayLayout summary={<PaySummary event={event} session={session} tax={null} total={null} />}>
        <Alert tone="error">
          <strong>{t('pay.loadFailed')}</strong> {state.error.message}
        </Alert>
        <Button variant="secondary" onClick={onRestart} icon="arrowLeft">
          {t('pay.startAgain')}
        </Button>
      </PayLayout>
    );

  const checkout = state.checkout;
  // Stripe requires the page to show its total (checkout.total.total.amount) before confirm().
  const total = checkout.total.total.amount;
  const tax = checkout.tax.status === 'ready' ? checkout.total.taxExclusive.amount : null;

  async function confirm(express?: StripeExpressCheckoutElementConfirmEvent) {
    setProcessing(true);
    setError('');
    const r = await confirmWith(checkout, express);
    if (r.type === 'success') {
      onPaid();
      return; // keep the button busy while we navigate
    }
    setError(r.error.message || t('pay.genericDecline'));
    setProcessing(false);
  }

  return (
    <PayLayout summary={<PaySummary event={event} session={session} tax={tax} total={total} />}>
      <form
        className="stack pay-form"
        style={{ '--gap': '16px' } as React.CSSProperties}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (!processing) void confirm();
        }}
        noValidate
        aria-busy={processing}
      >
        <div className={`pay-express${expressShown ? '' : ' pay-express--empty'}`}>
          <ExpressCheckoutElement
            onConfirm={(ev) => void confirm(ev)}
            onAvailablePaymentMethodsChange={({ paymentMethods }) => setExpressShown(!!paymentMethods)}
          />
        </div>
        {expressShown && (
          <div className="pay-or" role="separator">
            <span>{t('pay.orCard')}</span>
          </div>
        )}
        <div className="pay-element">
          {!elementReady && <Skeleton h={180} r={12} />}
          <PaymentElement options={{ layout: { type: 'tabs' } }} onReady={() => setElementReady(true)} />
        </div>
        <div ref={errorRef} tabIndex={-1} className="pay-error-anchor">
          {error && (
            <Alert tone="error">
              <strong>{t('pay.declinedTitle')}</strong> {error} {t('pay.tryAgainOrOther')}
            </Alert>
          )}
        </div>
        <PayFooter testMode={testMode} />
        <div className="co-actions">
          <div className="co-actions__total">
            <span className="text-xs muted">{t('co.total')}</span>
            <strong>{total}</strong>
          </div>
          <Button type="submit" size="lg" loading={processing} disabled={processing}>
            {processing ? t('pay.processing') : t('pay.payNow', { amount: total })}
          </Button>
        </div>
        <p className="sr-only" aria-live="assertive">
          {processing ? t('pay.processing') : ''}
        </p>
      </form>
    </PayLayout>
  );
}

/** checkout.confirm() from useCheckoutElements() is the React form of `(await checkout.loadActions()).actions.confirm()`. */
function confirmWith(checkout: StripeCheckoutElementsValue, express?: StripeExpressCheckoutElementConfirmEvent) {
  // Card payments finish here; only redirect-based methods leave the page (Stripe then returns to the session's return_url).
  return checkout.confirm({ redirect: 'if_required', ...(express ? { expressCheckoutConfirmEvent: express } : {}) });
}

/* ---------------------------------------------------------------- Local simulation */

function SimulatedPayment({ event, session, onPaid, onProcessing }: Props) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Stand-in for Stripe Tax: 8.875% on the tickets (what a New York venue would charge).
  const simTax = session.summary.taxCalculatedBy === 'stripe' ? Math.round(session.summary.subtotal * 0.08875) : 0;
  const cur = session.summary.currency;
  useEffect(() => onProcessing(busy), [busy, onProcessing]);

  async function simulate() {
    setBusy(true);
    setError('');
    try {
      await api.devSimulatePayment(session.orderId, simTax);
      onPaid();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('common.genericError'));
      setBusy(false);
    }
  }

  return (
    <PayLayout summary={<PaySummary event={event} session={session} tax={formatMoney(simTax, cur)} total={formatMoney(session.summary.expectedAmount + simTax, cur)} />}>
      <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
        <div className="pay-sim" role="note">
          <Icon name="spark" size={20} />
          <div>
            <strong>{t('pay.simTitle')}</strong>
            <p className="text-sm">{t('pay.simBody', { tax: formatMoney(simTax, cur) })}</p>
          </div>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <PayFooter testMode={false} />
        <div className="co-actions">
          <div className="co-actions__total">
            <span className="text-xs muted">{t('co.total')}</span>
            <strong>{formatMoney(session.summary.expectedAmount + simTax, cur)}</strong>
          </div>
          <Button size="lg" loading={busy} disabled={busy} onClick={simulate} data-testid="simulate-payment">
            {busy ? t('pay.processing') : t('pay.simulate')}
          </Button>
        </div>
      </div>
    </PayLayout>
  );
}

/* ---------------------------------------------------------------- Layout bits */

function PayLayout({ children, summary }: { children: ReactNode; summary: ReactNode }) {
  return (
    <div className="co-grid pay-grid">
      <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
        {children}
      </div>
      {summary}
    </div>
  );
}

function PaySkeleton() {
  const { t } = useI18n();
  return (
    <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties} aria-busy="true">
      <div className="pay-loading">
        <Spinner label={t('pay.loading')} /> <span className="text-sm muted">{t('pay.loading')}</span>
      </div>
      <Skeleton h={48} r={12} />
      <Skeleton h={180} r={12} />
    </div>
  );
}

function PayFooter({ testMode }: { testMode: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <div className="co-secure">
        <Icon name="shield" size={18} />
        <span>{t('pay.secure')}</span>
      </div>
      {testMode && (
        <p className="co-testmode" role="note">
          <strong>{t('co.testMode')}</strong> — {t('co.testCard1')} <code>4242 4242 4242 4242</code>
          {t('co.testCard2')} {t('pay.testDecline')} <code>4000 0000 0000 0002</code>.
        </p>
      )}
      <p className="text-xs muted">
        {t('co.agree')} <Link to="/terms">{t('co.terms')}</Link>.
      </p>
    </>
  );
}
