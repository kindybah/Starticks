import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { ApiError } from '@starticks/client';
import {
  computeTotals,
  feesFor,
  formatCardDate,
  formatMoney,
  ticketFee,
  type OrderWithEvent,
  type PublicEvent,
} from '@starticks/shared';
import { Alert, Badge, Button, Cover, Field, Icon, Input, Modal, QtyStepper, buttonClass, useI18n } from '@starticks/ui';
import { attributionFor, marketingFields, trackPurchase } from '../ads';
import { api } from '../api';
import { useAuth } from '../auth';
import { downloadIcs, remaining } from '../lib';
import { AuthForm } from './AuthForm';
import { featureMessage, useFeatures } from '../features';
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
  const { t, locale, lang } = useI18n();
  const features = useFeatures();
  const tr = t; // `t` is shadowed by ticket tiers in the lists below
  // A code is emailed at sign-up; only allow "resend" once the 60 s cooldown since then has passed.
  const verifyCooldown = user ? resendCooldown(user.createdAt) : 0;
  const [step, setStep] = useState<Step>('tickets');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [order, setOrder] = useState<OrderWithEvent | null>(null);
  const [guestMode, setGuestMode] = useState<GuestMode>('choose');
  const [confirmEmail, setConfirmEmail] = useState('');
  const navigate = useNavigate();

  const site = useSite();
  const finance = financeFrom(site.data?.pricing);
  const paymentsMode = site.data?.payments ?? 'test';
  const tiers = useMemo(() => [...event.tiers].sort((a, b) => a.position - b.position), [event.tiers]);
  /** Admin switches: paid tiers can't be added while card payments are off; nothing can be bought in maintenance. */
  const tierPaused = (tier: { price: number }) => tier.price > 0 && !features.paidTickets;
  const maintenance = features.maintenance;
  const guestAllowed = features.guestCheckout;
  const totalQty = Object.values(qty).reduce((a, b) => a + b, 0);
  // Same maths the API uses (admin-configured fee %, fixed fee, cap, who pays, tax).
  const prices = tiers.flatMap((t) => Array.from({ length: qty[t.id] ?? 0 }, () => t.price));
  const totals = computeTotals(prices, finance, event.currency);
  // Fee rules for this event's currency (fixed fee/cap apply only to USD unless a per-currency fixed fee is set).
  const feeRules = feesFor(finance, event.currency);
  const { subtotal, fees, tax, total } = totals;
  const free = event.maxPrice === 0;
  const paymentsOff = paymentsMode === 'off' && total > 0;
  const blocked = maintenance || tiers.some((tier) => (qty[tier.id] ?? 0) > 0 && tierPaused(tier));

  const holding = open && totalQty > 0 && step !== 'done';
  const left = useCountdown(holding);
  const expired = holding && left === 0;

  useEffect(() => {
    if (open) {
      setStep('tickets');
      setError('');
      setNotice('');
      setIssues({});
      setOrder(null);
      setGuestMode(features.guestCheckout ? 'choose' : 'auth');
      // Preselect one ticket when there's only a single tier: one less tap.
      const only = tiers.length === 1 ? tiers[0] : undefined;
      setQty(only && remaining(only) > 0 && !tierPaused(only) ? { [only.id]: 1 } : {});
    }
    // Reset only when the modal opens; event refreshes after purchase must not wipe the success step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Guest checkout switched off while the modal is open: go straight to sign in.
  useEffect(() => {
    if (!guestAllowed && guestMode !== 'auth') setGuestMode('auth');
  }, [guestAllowed, guestMode]);
  // Paid tickets switched off while the modal is open: drop paid tiers from the selection.
  useEffect(() => {
    if (!features.paidTickets) setQty((q) => Object.fromEntries(Object.entries(q).filter(([id]) => !tierPaused(tiers.find((x) => x.id === id) ?? { price: 0 }))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [features.paidTickets]);

  useEffect(() => {
    if (user) {
      setName((n) => n || user.name);
      setEmail((e) => e || user.email);
    }
  }, [user]);

  function guestIssues() {
    const v: Record<string, string> = {};
    if (name.trim().length < 2) v.name = t('co.errName');
    if (!EMAIL_RE.test(email.trim())) v.email = t('co.errEmail');
    else if (confirmEmail.trim().toLowerCase() !== email.trim().toLowerCase()) v.confirmEmail = t('co.errMatch');
    return v;
  }

  async function place(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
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
      const paused = featureMessage(err, t, lang);
      if (paused) setNotice(paused);
      else if (err instanceof ApiError) {
        const fieldIssues = Object.fromEntries(Object.entries(err.issues).map(([k, v]) => [k.replace(/^buyer\./, ''), v]));
        setIssues(fieldIssues);
        setError(err.message);
      } else setError(t('common.genericError'));
    }
    setBusy(false);
  }

  const mm = String(Math.floor(left / 60)).padStart(1, '0');
  const ss = String(left % 60).padStart(2, '0');

  const title =
    step === 'done' ? (
      t('co.going')
    ) : (
      <span className="co-title">
        {step === 'details' && (
          <button
            className="co-back"
            onClick={() => (!user && guestAllowed && guestMode !== 'choose' ? setGuestMode('choose') : setStep('tickets'))}
            aria-label={!user && guestAllowed && guestMode !== 'choose' ? t('co.backOptions') : t('co.backTickets')}
          >
            <Icon name="arrowLeft" size={18} />
          </button>
        )}
        <span>
          <span className="co-title__main">
            {step === 'tickets'
              ? free
                ? t('event.reserve')
                : t('co.select')
              : !user && guestMode === 'choose'
                ? t('co.how')
                : !user && guestMode === 'auth'
                  ? t('co.signInOrCreate')
                  : t('co.contact')}
          </span>
          <span className="co-title__sub">{formatCardDate(event.startsAt, event.timezone)}</span>
        </span>
      </span>
    );

  // Payment notes, terms and the submit button: shared by the signed-in and guest forms.
  const payment = (
    <>
      {notice && <Alert tone="warning">{notice}</Alert>}
      {maintenance && !notice && <Alert tone="warning">{t('maint.purchases')}</Alert>}
      {paymentsOff ? (
        <Alert tone="warning">
          <Icon name="shield" size={18} />
          <span>
            <strong>{t('co.paymentsOffTitle')}</strong> {t('co.paymentsOffBody')}
          </span>
        </Alert>
      ) : (
        total > 0 && (
          <div className="co-secure">
            <Icon name="shield" size={18} />
            <span>{t('co.stripe')}</span>
          </div>
        )
      )}
      {total > 0 && paymentsMode === 'test' && (
        <p className="co-testmode" role="note">
          <strong>{t('co.testMode')}</strong> — {t('co.testCard1')} <code>4242 4242 4242 4242</code>{t('co.testCard2')}
        </p>
      )}
      <p className="text-xs muted">
        {t('co.agree')} <Link to="/terms">{t('co.terms')}</Link>.
      </p>
      <div className="co-actions">
        <div className="co-actions__total">
          <span className="text-xs muted">{t('co.total')}</span>
          <strong>{total ? formatMoney(total, event.currency) : t('price.free')}</strong>
        </div>
        <Button type="submit" size="lg" loading={busy} disabled={paymentsOff || blocked}>
          {total ? t('co.continuePay') : t('co.register')}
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
            <Icon name="ticket" size={18} /> {t('co.summaryEmpty')}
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
                <span>{t('co.subtotal')}</span>
                <span>{formatMoney(subtotal, event.currency)}</span>
              </div>
              {finance.feePaidBy === 'organizer' ? (
                subtotal > 0 && (
                  <div className="co-line muted">
                    <span>{t('co.fees')}</span>
                    <span>{t('co.included')}</span>
                  </div>
                )
              ) : (
                <div className="co-line muted">
                  <span>{t('co.serviceFee')}</span>
                  <span>{fees ? formatMoney(fees, event.currency) : t('price.free')}</span>
                </div>
              )}
              {tax > 0 && (
                <div className="co-line muted">
                  <span>
                    {finance.taxLabel} ({(finance.taxRateBps / 100).toLocaleString(locale, { maximumFractionDigits: 3 })}%)
                  </span>
                  <span>{formatMoney(tax, event.currency)}</span>
                </div>
              )}
            </div>
            <div className="co-line co-line--total">
              <span>{t('co.total')}</span>
              <span>{total ? formatMoney(total, event.currency) : t('price.free')}</span>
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
            <span>{t('co.holdExpired')}</span>
          ) : (
            <span>
              {t('co.heldFor')} <strong>{mm}:{ss}</strong>
            </span>
          )}
        </div>
      )}

      {step === 'tickets' && (
        <div className="co-grid">
          <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
            {maintenance && <Alert tone="warning">{tr('maint.purchases')}</Alert>}
            {!features.paidTickets && tiers.some((x) => x.price > 0) && <Alert tone="warning">{tr('feature.paidOff')}</Alert>}
            {tiers.map((t) => {
              const rem = remaining(t);
              const paused = tierPaused(t);
              const others = totalQty - (qty[t.id] ?? 0);
              const max = Math.min(t.maxPerOrder, rem, MAX_TOTAL - others);
              const n = qty[t.id] ?? 0;
              return (
                <div key={t.id} className={`tier${n ? ' tier--on' : ''}${rem === 0 || paused ? ' tier--out' : ''}`}>
                  <div className="tier__info">
                    <div className="tier__name">{t.name}</div>
                    <div className="tier__price">{formatMoney(t.price, event.currency)}</div>
                    {t.price > 0 && finance.feePaidBy === 'buyer' && (
                      <div className="text-xs muted">{tr('co.plusFee', { fee: formatMoney(ticketFee(t.price, feeRules), event.currency) })}</div>
                    )}
                    {t.description && <p className="text-sm muted">{t.description}</p>}
                    {paused && rem > 0 ? (
                      <Badge tone="warning">{tr('feature.salesPaused')}</Badge>
                    ) : rem === 0 ? (
                      <Badge>{tr('event.soldOut')}</Badge>
                    ) : rem < 20 ? (
                      <span className="tier__left">{tr('co.onlyLeft', { count: rem })}</span>
                    ) : null}
                  </div>
                  {rem > 0 && !paused && (
                    <QtyStepper label={t.name} value={n} max={Math.max(n, max)} onChange={(v) => setQty((q) => ({ ...q, [t.id]: v }))} />
                  )}
                </div>
              );
            })}
            {totalQty >= MAX_TOTAL && <p className="text-sm muted">{t('co.limit', { n: MAX_TOTAL })}</p>}
            <div className="co-actions">
              <div className="co-actions__total">
                <span className="text-xs muted">{t('co.total')}</span>
                <strong>{totalQty ? (total ? formatMoney(total, event.currency) : t('price.free')) : '—'}</strong>
              </div>
              <Button size="lg" disabled={totalQty === 0 || blocked} onClick={() => setStep('details')}>
                {free ? t('co.reserve') : t('co.checkout')}
              </Button>
            </div>
          </div>
          {summary}
        </div>
      )}

      {step === 'details' && (
        <div className="co-grid">
          {!user && guestMode === 'choose' && guestAllowed ? (
            <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
              <div className="guest-choice" role="group" aria-label={t('co.options')}>
                <button type="button" className="guest-choice__opt guest-choice__opt--primary" onClick={() => setGuestMode('guest')}>
                  <span className="guest-choice__icon"><Icon name="ticket" size={22} /></span>
                  <span className="guest-choice__text">
                    <span className="guest-choice__title">{t('co.guest')}</span>
                    <span className="guest-choice__desc">{t('co.guestDesc')}</span>
                  </span>
                  <Icon name="chevronRight" size={20} className="guest-choice__chev" />
                </button>
                <button type="button" className="guest-choice__opt" onClick={() => setGuestMode('auth')}>
                  <span className="guest-choice__icon"><Icon name="user" size={22} /></span>
                  <span className="guest-choice__text">
                    <span className="guest-choice__title">{t('co.signIn')}</span>
                    <span className="guest-choice__desc">{t('co.signInDesc')}</span>
                  </span>
                  <Icon name="chevronRight" size={20} className="guest-choice__chev" />
                </button>
              </div>
            </div>
          ) : !user && (guestMode === 'auth' || !guestAllowed) ? (
            <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
              <p className="text-sm muted">{t('co.authIntro')}</p>
              <AuthForm onDone={() => {}} />
              {guestAllowed && (
                <p className="text-sm muted guest-switch">
                  {t('co.ratherNot')}{' '}
                  <button type="button" className="link-btn" onClick={() => setGuestMode('guest')}>
                    {t('co.guest')}
                  </button>
                </p>
              )}
            </div>
          ) : !user ? (
            <form className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={place} noValidate>
              <p className="text-sm muted guest-switch">
                {t('co.asGuest')}{' '}
                <button type="button" className="link-btn" onClick={() => setGuestMode('auth')}>
                  {t('co.signInInstead')}
                </button>
              </p>
              {error && <Alert tone="error">{error}</Alert>}
              <div className="guest-fields">
                <Field label={t('co.attendee')} error={issues.name}>
                  {(p) => <Input {...p} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}
                </Field>
                <Field label={t('co.email')} error={issues.email}>
                  {(p) => <Input {...p} type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
                </Field>
                <Field label={t('co.confirmEmail')} error={issues.confirmEmail}>
                  {(p) => <Input {...p} type="email" inputMode="email" autoComplete="email" value={confirmEmail} onChange={(e) => setConfirmEmail(e.target.value)} />}
                </Field>
              </div>
              <div className="guest-note">
                <Icon name="mail" size={18} />
                <span>{t('co.guestNote')}</span>
              </div>
              {payment}
            </form>
          ) : user.emailVerified === false ? (
            <VerifyEmailCard
              email={user.email}
              title={t('co.verifyTitle')}
              reason={t('co.verifyReason')}
              laterLabel={t('verify.later')}
              initialCooldown={verifyCooldown}
              onVerify={async (code) => {
                await verifyEmail(code);
              }}
              onResend={resendCode}
              onChangeEmail={logout}
              changeLabel={t('co.differentAccount')}
            />
          ) : (
            <form className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={place} noValidate>
              <p className="text-sm muted">
                {t('co.loggedInAs')} <strong>{user.email}</strong>. {t('co.sentBelow')}
              </p>
              {error && <Alert tone="error">{error}</Alert>}
              <div className="co-fields">
                <Field label={t('co.attendee')} error={issues.name}>
                  {(p) => <Input {...p} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}
                </Field>
                <Field label={t('co.email')} error={issues.email}>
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
              <h3>{t('co.orderConfirmed', { ref: order.id.slice(0, 8).toUpperCase() })}</h3>
              <p className="text-sm muted">
                {t('co.ticketsFor', { count: order.tickets.length })} <strong>{order.event.title}</strong> · {t('co.sentTo', { email: order.buyerEmail })}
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
              {t('common.viewMyTickets')}
            </Link>
            <Button variant="secondary" size="lg" icon="calendar" onClick={() => downloadIcs({ ...event, summary: event.summary })}>
              {t('common.addToCalendar')}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
