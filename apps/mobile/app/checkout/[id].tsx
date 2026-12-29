import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, AppState, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '@starticks/client';
import { type CheckoutSessionResult, computeTotals, DEFAULT_FINANCE, feesFor, formatCardDate, formatMoney, ticketFee, type FinanceSettings, type OrderTotals, type OrderWithEvent, type PublicEvent } from '@starticks/shared';
import { AuthForm } from '../../src/components/AuthForm';
import { Confetti, SuccessCheck } from '../../src/components/Celebration';
import { VerifyEmailPanel } from '../../src/components/VerifyEmail';
import { TicketQR } from '../../src/components/TicketQR';
import { Button, Divider, ErrorState, Field, Ionicons, Notice, QtyStepper, Skeleton, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { attributionFor } from '../../src/lib/ads';
import { useAuth } from '../../src/lib/auth';
import { featureMessage, useFeatures } from '../../src/lib/features';
import { CANCEL_URL, payOrder, SUCCESS_URL } from '../../src/lib/checkout';
import { paymentSheetAvailable, presentSheet } from '../../src/lib/paymentSheet';
import { useAsync } from '../../src/lib/hooks';
import { useT } from '../../src/lib/i18n';
import { FadeIn, haptic, PopIn, useResponsive } from '../../src/lib/motion';
import { colors, radius, space } from '../../src/lib/theme';

const HOLD_SECONDS = 10 * 60;
const SHEET_NATIVE = paymentSheetAvailable();
const MAX_PER_ORDER = 10;
type Step = 'select' | 'details' | 'paying' | 'done';

function useCountdown(active: boolean, until?: string) {
  const calc = () => (until ? Math.max(0, Math.round((Date.parse(until) - Date.now()) / 1000)) : HOLD_SECONDS);
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    if (!active) return setLeft(calc());
    setLeft(calc());
    const t = setInterval(() => setLeft((s) => (until ? calc() : Math.max(0, s - 1))), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, until]);
  return left;
}

function Row({ label, value, muted, strong }: { label: string; value: string; muted?: boolean; strong?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space(3) }}>
      <Text variant={strong ? 'h3' : 'small'} color={muted ? colors.ink3 : colors.ink} style={{ flexShrink: 1 }}>
        {label}
      </Text>
      <Text variant={strong ? 'h3' : muted ? 'small' : 'smallBold'} color={muted ? colors.ink3 : colors.ink}>
        {value}
      </Text>
    </View>
  );
}

function Summary({ e, qty, totals, finance }: { e: PublicEvent; qty: Record<string, number>; totals: OrderTotals; finance: FinanceSettings }) {
  const t = useT();
  const lines = e.tiers.filter((tier) => (qty[tier.id] ?? 0) > 0);
  const money = (n: number) => formatMoney(n, e.currency);
  return (
    <View style={{ gap: 8, padding: space(4), borderRadius: radius.lg, backgroundColor: colors.surface2 }} accessibilityLabel={t('checkout.totalA11y', { total: totals.total ? money(totals.total) : t('filter.free') })}>
      {lines.map((tier) => (
        <Row key={tier.id} label={`${qty[tier.id]} × ${tier.name}`} value={money(tier.price * qty[tier.id]!)} />
      ))}
      {finance.feePaidBy === 'buyer' ? <Row label={t('checkout.serviceFee')} value={totals.fees ? money(totals.fees) : t('filter.free')} muted /> : <Row label={t('checkout.serviceFee')} value={t('checkout.included')} muted />}
      {finance.taxRateBps > 0 ? <Row label={`${finance.taxLabel} (${(finance.taxRateBps / 100).toFixed(finance.taxRateBps % 100 ? 2 : 0)}%)`} value={money(totals.tax)} muted /> : null}
      <Divider />
      <Row label={t('checkout.total')} value={totals.total ? money(totals.total) : t('filter.free')} strong />
    </View>
  );
}

export default function Checkout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const { user, refresh } = useAuth();
  const t = useT();
  const res = useAsync(() => api.event(id!), [id]);
  const pricing = useAsync(() => api.pricing(), []);
  const [step, setStep] = useState<Step>('select');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [info, setInfo] = useState<string>();
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [order, setOrder] = useState<OrderWithEvent>();
  const features = useFeatures();

  const count = Object.values(qty).reduce((a, b) => a + b, 0);
  const left = useCountdown(count > 0 && step !== 'done', step === 'paying' ? order?.expiresAt : undefined);

  useEffect(() => {
    if (user) {
      setName((n) => n || user.name);
      setEmail((m) => m || user.email);
    }
  }, [user]);

  // The hold expired: start over so stale availability isn't presented as reserved.
  useEffect(() => {
    if (left === 0 && step !== 'done') {
      setQty({});
      setOrder(undefined);
      setStep('select');
      setError(t('checkout.holdExpired'));
      res.reload();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, step]);

  // Coming back to the app while paying: re-check right away (the in-app browser may have been closed elsewhere).
  useEffect(() => {
    if (step !== 'paying' || !order) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      api
        .order(order.id)
        .then((o) => {
          if (o.status === 'paid') finish(o);
        })
        .catch(() => {});
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, order?.id]);

  const e = res.data?.event;
  const finance: FinanceSettings = useMemo(() => ({ ...DEFAULT_FINANCE, ...(pricing.data ?? {}) }), [pricing.data]);
  const payments = pricing.data?.payments ?? 'test';
  const prices = useMemo(() => (e ? e.tiers.flatMap((t) => Array.from({ length: qty[t.id] ?? 0 }, () => t.price)) : []), [e, qty]);
  // Event currency decides the fee rules (USD fixed fee/cap, or the per-currency fixed fee, or percentage only).
  const totals = useMemo(() => computeTotals(prices, finance, e?.currency), [prices, finance, e?.currency]);
  const feeRules = useMemo(() => feesFor(finance, e?.currency), [finance, e?.currency]);
  const paid = totals.total > 0;
  const paymentsOff = paid && payments === 'off';
  // Native Payment Sheet (Apple Pay / card) in builds that include it, for USD events while Stripe Tax is off; otherwise
  // hosted Checkout. The server makes the final call and can still answer with hosted Checkout.
  const sheetReady = paid && SHEET_NATIVE && e?.currency.toUpperCase() === 'USD' && !finance.automaticTax;
  // Admin switches: with paid tickets off only free tiers can be picked; maintenance pauses every purchase.
  const tierPaused = (price: number) => price > 0 && !features.paidTickets;
  const maint = features.maintenance;
  const blocked = maint || (!features.paidTickets && paid);

  if (res.loading)
    return (
      <View style={{ padding: space(5), gap: space(4) }}>
        <Skeleton h={24} w="70%" />
        <Skeleton h={96} r={radius.lg} />
        <Skeleton h={96} r={radius.lg} />
      </View>
    );
  if (res.error || !e) return <ErrorState message={res.error?.message ?? t('event.notFound')} onRetry={res.reload} />;

  function finish(o: OrderWithEvent) {
    setOrder(o);
    setError(undefined);
    setInfo(undefined);
    setStep('done');
  }

  async function pay(o: OrderWithEvent) {
    setOrder(o);
    setStep('paying');
    setError(undefined);
    setInfo(undefined);
    const out = await payOrder(o);
    if (out.status === 'paid') return finish(out.order);
    if (out.status === 'pending') {
      setInfo(t('checkout.confirming'));
      return;
    }
    haptic.warning();
    setOrder(undefined);
    setStep('details');
    res.reload();
    if (out.status === 'expired') setError(t('checkout.expired'));
    else setInfo(t('checkout.cancelled'));
  }

  /**
   * Native Stripe Payment Sheet (Apple Pay / card). The seats are already held; the sheet confirms the PaymentIntent on the
   * device and Stripe's webhook issues the tickets, so after the sheet closes we wait for the order to turn paid.
   */
  async function paySheet(r: Extract<CheckoutSessionResult, { paymentFlow: 'payment_intent' }>) {
    const held = await api.order(r.orderId).catch(() => undefined);
    if (held) setOrder(held);
    setStep('paying');
    let failure: string | undefined;
    if (r.simulated) await api.devSimulatePayment(r.orderId).catch(() => undefined);
    else if (!r.publishableKey) failure = t('checkout.startFailed');
    else {
      const out = await presentSheet({ orderId: r.orderId, publishableKey: r.publishableKey, paymentIntentClientSecret: r.paymentIntentClientSecret, merchantCountry: r.merchantCountry, currency: r.summary.currency, buyer: { name: name.trim(), email: email.trim() } });
      if (out.status === 'failed') failure = out.message;
      else if (out.status === 'cancelled') failure = '';
    }
    if (failure === undefined) {
      // Paid on the device: the status endpoint also asks Stripe directly if the webhook is late.
      const deadline = Date.now() + 25_000;
      while (Date.now() < deadline) {
        const st = await api.orderStatus(r.orderId).catch(() => undefined);
        if (st && st.status !== 'pending') break;
        await new Promise((ok) => setTimeout(ok, 1500));
      }
      const o = await api.order(r.orderId).catch(() => undefined);
      if (o?.status === 'paid') {
        haptic.success();
        return finish(o);
      }
      if (!o || o.status === 'pending') return setInfo(t('checkout.confirming')); // never cancel a possibly-paid order
    } else {
      // Closed or failed before paying: release the seats (the API keeps an order paid if a payment raced this).
      await api.cancelOrder(r.orderId).catch(() => undefined);
      const o = await api.order(r.orderId).catch(() => undefined);
      if (o?.status === 'paid') return finish(o);
    }
    haptic.warning();
    setOrder(undefined);
    setStep('details');
    res.reload();
    if (failure) setError(failure);
    else if (failure === '') setInfo(t('checkout.cancelled'));
    else setError(t('checkout.expired'));
  }

  async function placeOrder() {
    setBusy(true);
    setError(undefined);
    setInfo(undefined);
    setIssues({});
    try {
      if (paid && sheetReady) {
        const r = await api.createPaymentSheet({
          eventId: e!.id,
          items: Object.entries(qty)
            .filter(([, n]) => n > 0)
            .map(([tierId, quantity]) => ({ tierId, quantity })),
          buyer: { name: name.trim(), email: email.trim() },
          attributionClickId: await attributionFor(e!.id),
          // Used only when the event can't use the sheet (non-USD, or Stripe Tax on) and falls back to hosted Checkout.
          successUrl: SUCCESS_URL,
          cancelUrl: CANCEL_URL,
        });
        if (r.paymentFlow === 'payment_intent') return await paySheet(r);
        const o = await api.order(r.orderId);
        if (o.status === 'paid') finish(o);
        else if (o.status === 'pending' && o.checkoutUrl) await pay(o);
        else setError(t('checkout.startFailed'));
        return;
      }
      const o = await api.createOrder({
        eventId: e!.id,
        items: Object.entries(qty)
          .filter(([, n]) => n > 0)
          .map(([tierId, quantity]) => ({ tierId, quantity })),
        buyer: { name: name.trim(), email: email.trim() },
        // Sponsored click for this event within the last 7 days (docs/ADS.md §5).
        attributionClickId: await attributionFor(e!.id),
        successUrl: SUCCESS_URL,
        cancelUrl: CANCEL_URL,
      });
      if (o.status === 'paid') finish(o);
      else if (o.status === 'pending' && o.checkoutUrl) await pay(o);
      else setError(t('checkout.startFailed'));
    } catch (err) {
      haptic.error();
      const paused = featureMessage(err);
      if (paused) {
        setError(undefined);
        setInfo(paused);
      } else if (err instanceof ApiError && err.issues.email === 'unverified') {
        await refresh(); // shows the code entry inline
        setError(undefined);
      } else if (err instanceof ApiError) {
        const fieldIssues = Object.fromEntries(Object.entries(err.issues).map(([k, v]) => [k.replace('buyer.', ''), v]));
        setIssues(fieldIssues);
        setError(err.message);
        if (err.status === 409) res.reload(); // availability changed
      } else setError(t('common.genericError'));
    } finally {
      setBusy(false);
    }
  }

  async function cancelPending() {
    if (!order) return;
    setBusy(true);
    await api.cancelOrder(order.id).catch(() => {});
    const o = await api.order(order.id).catch(() => undefined);
    setBusy(false);
    if (o?.status === 'paid') return finish(o);
    setOrder(undefined);
    setStep('details');
    setInfo(t('checkout.orderCancelled'));
    res.reload();
  }

  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const money = (n: number) => formatMoney(n, e.currency);
  const col = { width: '100%' as const, maxWidth: r.readable, alignSelf: 'center' as const };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.white }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {count > 0 && step !== 'done' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: space(5), paddingVertical: 10, backgroundColor: colors.yellowSoft }} accessibilityLiveRegion="polite">
          <Ionicons name="time-outline" size={16} color={colors.black} />
          <Text variant="smallBold">{step === 'paying' ? t('checkout.seatsReserved', { time: mmss }) : t('checkout.ticketsHeld', { time: mmss })}</Text>
        </View>
      ) : null}
      <ScrollView contentContainerStyle={[{ padding: r.gutter, gap: space(4), paddingBottom: space(8) }, col]} keyboardShouldPersistTaps="handled">
        {step !== 'done' ? (
          <View style={{ gap: 2 }}>
            <Text variant="h2" numberOfLines={2}>
              {e.title}
            </Text>
            <Text variant="smallBold" color={colors.tealInk}>
              {formatCardDate(e.startsAt, e.timezone)}
            </Text>
          </View>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        {info ? <Notice tone="info">{info}</Notice> : null}

        {step === 'select' || step === 'details' ? (
          maint ? (
            <Notice tone="warning">{t('maint.purchases')}</Notice>
          ) : !features.paidTickets && e.tiers.some((x) => x.price > 0) ? (
            <Notice tone="warning">{t('feature.paidOff')}</Notice>
          ) : null
        ) : null}

        {step === 'select' && (
          <>
            {e.tiers.map((tier, i) => {
              const remaining = Math.max(0, tier.capacity - tier.sold);
              const paused = tierPaused(tier.price);
              const n = qty[tier.id] ?? 0;
              const max = Math.min(tier.maxPerOrder, remaining, n + (MAX_PER_ORDER - count));
              const fee = finance.feePaidBy === 'buyer' ? ticketFee(tier.price, feeRules) : 0;
              return (
                <FadeIn key={tier.id} index={i}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(4), borderRadius: radius.lg, borderWidth: n ? 2 : 1, borderColor: n ? colors.black : colors.line, backgroundColor: n ? colors.yellowSoft : colors.white }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="h3">{tier.name}</Text>
                      <Text variant="bodyBold">{tier.price ? money(tier.price) : t('filter.free')}</Text>
                      {fee ? (
                        <Text variant="caption" color={colors.ink3}>
                          {t('checkout.plusFee', { fee: money(fee) })}{finance.taxRateBps > 0 ? ` + ${finance.taxLabel.toLowerCase()}` : ''}
                        </Text>
                      ) : null}
                      {tier.description ? (
                        <Text variant="small" color={colors.ink3}>
                          {tier.description}
                        </Text>
                      ) : null}
                      {paused && remaining > 0 ? (
                        <Text variant="smallBold" color={colors.warning}>
                          {t('feature.salesPaused')}
                        </Text>
                      ) : remaining === 0 ? (
                        <Text variant="smallBold" color={colors.danger}>
                          {t('event.soldOut')}
                        </Text>
                      ) : remaining < 20 ? (
                        <Text variant="smallBold" color={colors.warning}>
                          {t('checkout.onlyLeft', { count: remaining })}
                        </Text>
                      ) : null}
                    </View>
                    {remaining > 0 && !paused ? <QtyStepper label={tier.name} value={n} max={max} onChange={(v) => setQty({ ...qty, [tier.id]: Math.max(0, v) })} /> : null}
                  </View>
                </FadeIn>
              );
            })}
            {count > 0 ? (
              <FadeIn>
                <Summary e={e} qty={qty} totals={totals} finance={finance} />
              </FadeIn>
            ) : null}
            {paymentsOff ? <Notice tone="warning">{t('checkout.paymentsPaused')}</Notice> : null}
          </>
        )}

        {step === 'details' &&
          (!user ? (
            <View style={{ gap: space(3) }}>
              <Notice tone="info">{t('checkout.loginNotice')}</Notice>
              <AuthForm compact verifyInline />
            </View>
          ) : user.emailVerified === false ? (
            <View style={{ gap: space(3) }}>
              <Text variant="h3">{t('checkout.confirmEmail')}</Text>
              <VerifyEmailPanel compact />
            </View>
          ) : (
            <FadeIn>
              <View style={{ gap: space(4) }}>
                <Text variant="h3">{t('checkout.contact')}</Text>
                <Field label={t('checkout.attendeeName')} value={name} onChangeText={setName} autoComplete="name" error={issues.name} />
                <Field label={t('checkout.ticketEmail')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" error={issues.email} />
                <Summary e={e} qty={qty} totals={totals} finance={finance} />
                {paymentsOff ? (
                  <Notice tone="warning">{t('checkout.paymentsPausedLater')}</Notice>
                ) : paid ? (
                  <>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Ionicons name="lock-closed" size={14} color={colors.ink3} />
                      <Text variant="caption" color={colors.ink3} style={{ flex: 1 }}>
                        {sheetReady ? t(Platform.OS === 'ios' ? 'checkout.sheetIos' : 'checkout.sheet') : t('checkout.stripe')}
                      </Text>
                    </View>
                    {payments === 'test' ? (
                      <Notice tone="warning">{t('checkout.testMode')}</Notice>
                    ) : null}
                  </>
                ) : null}
              </View>
            </FadeIn>
          ))}

        {step === 'paying' && order ? (
          <FadeIn>
            <View style={{ alignItems: 'center', gap: space(3), paddingVertical: space(8) }} accessibilityLiveRegion="polite">
              <ActivityIndicator size="large" color={colors.black} />
              <Text variant="h2" style={{ textAlign: 'center' }}>
                {t('checkout.waiting')}
              </Text>
              <Text color={colors.ink3} style={{ textAlign: 'center' }}>
                {t(sheetReady ? 'checkout.finishPayingSheet' : 'checkout.finishPaying', { amount: money(order.total) })}
              </Text>
              {payments === 'test' ? (
                <Text variant="caption" color={colors.ink3} style={{ textAlign: 'center' }}>
                  {t('checkout.testModeShort')}
                </Text>
              ) : null}
            </View>
          </FadeIn>
        ) : null}

        {step === 'done' && order && (
          <View style={{ gap: space(4) }}>
            <View style={{ alignItems: 'center', gap: space(1), paddingTop: space(2), paddingBottom: space(2) }}>
              <SuccessCheck />
              <FadeIn delay={250}>
                <Text variant="h1" accessibilityRole="header" style={{ textAlign: 'center' }}>
                  {order.total ? t('checkout.paymentConfirmed') : t('checkout.youreGoing')}
                </Text>
              </FadeIn>
              <FadeIn delay={350}>
                <Text color={colors.ink3} style={{ textAlign: 'center' }}>
                  {t('checkout.orderLine', { id: order.id.toUpperCase(), tickets: t('tickets.count', { count: order.tickets.length }) })}
                  {order.total ? ` · ${t('checkout.paid', { amount: money(order.total) })}` : ''}. {t('checkout.showAtDoor')}
                </Text>
              </FadeIn>
            </View>
            {order.tickets.map((tk, i) => (
              <PopIn key={tk.code} delay={450 + i * 140}>
                <TicketQR ticket={tk} currency={order.currency} index={i} total={order.tickets.length} />
              </PopIn>
            ))}
          </View>
        )}
      </ScrollView>

      <View style={{ paddingHorizontal: r.gutter, paddingTop: space(4), paddingBottom: insets.bottom + space(4), borderTopWidth: 1, borderTopColor: colors.line }}>
        <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space(3) }, col]}>
          {step === 'select' || step === 'details' ? (
            <>
              <View style={{ flex: 1 }}>
                <Text variant="caption" color={colors.ink3}>
                  {t('tickets.count', { count })}
                  {totals.tax ? ` · ${t('checkout.inclTax')}` : ''}
                </Text>
                <Text variant="h3">{paid ? money(totals.total) : count ? t('filter.free') : '—'}</Text>
              </View>
              {step === 'select' ? (
                <Button title={t('common.continue')} size="lg" disabled={!count || paymentsOff || blocked} onPress={() => setStep('details')} style={{ minWidth: r.isSmall ? 130 : 160 }} />
              ) : (
                <>
                  <Button kind="secondary" size="lg" icon="chevron-back" accessibilityLabel={t('checkout.backToSelection')} onPress={() => setStep('select')} />
                  <Button
                    title={paid ? t('checkout.payNow') : t('checkout.reserve')}
                    icon={paid ? 'lock-closed' : undefined}
                    size="lg"
                    kind="accent"
                    loading={busy}
                    disabled={!user || user.emailVerified === false || paymentsOff || blocked}
                    onPress={placeOrder}
                    style={{ minWidth: r.isSmall ? 120 : 150 }}
                  />
                </>
              )}
            </>
          ) : step === 'paying' && order ? (
            <>
              <Button title={t('checkout.cancelOrder')} kind="secondary" size="lg" loading={busy} onPress={cancelPending} style={{ flex: 1 }} />
              <Button title={t('checkout.openPayment')} icon="card" size="lg" kind="accent" disabled={busy} onPress={() => pay(order)} style={{ flex: 1 }} />
            </>
          ) : (
            <>
              <Button title={t('common.done')} kind="secondary" size="lg" onPress={() => router.back()} style={{ flex: 1 }} />
              <Button
                title={t('account.myTickets')}
                size="lg"
                onPress={() => {
                  router.dismissAll();
                  router.push('/tickets');
                }}
                style={{ flex: 1 }}
              />
            </>
          )}
        </View>
      </View>
      {step === 'done' ? <Confetti /> : null}
    </KeyboardAvoidingView>
  );
}
