import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, AppState, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '@starticks/client';
import { computeTotals, DEFAULT_FINANCE, formatCardDate, formatMoney, ticketFee, type FinanceSettings, type OrderTotals, type OrderWithEvent, type PublicEvent } from '@starticks/shared';
import { AuthForm } from '../../src/components/AuthForm';
import { Confetti, SuccessCheck } from '../../src/components/Celebration';
import { VerifyEmailPanel } from '../../src/components/VerifyEmail';
import { TicketQR } from '../../src/components/TicketQR';
import { Button, Divider, ErrorState, Field, Ionicons, Notice, QtyStepper, Skeleton, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { attributionFor } from '../../src/lib/ads';
import { useAuth } from '../../src/lib/auth';
import { CANCEL_URL, payOrder, SUCCESS_URL } from '../../src/lib/checkout';
import { useAsync } from '../../src/lib/hooks';
import { FadeIn, haptic, PopIn, useResponsive } from '../../src/lib/motion';
import { colors, radius, space } from '../../src/lib/theme';

const HOLD_SECONDS = 10 * 60;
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
  const lines = e.tiers.filter((t) => (qty[t.id] ?? 0) > 0);
  const money = (n: number) => formatMoney(n, e.currency);
  return (
    <View style={{ gap: 8, padding: space(4), borderRadius: radius.lg, backgroundColor: colors.surface2 }} accessibilityLabel={`Order total ${totals.total ? money(totals.total) : 'free'}`}>
      {lines.map((t) => (
        <Row key={t.id} label={`${qty[t.id]} × ${t.name}`} value={money(t.price * qty[t.id]!)} />
      ))}
      {finance.feePaidBy === 'buyer' ? <Row label="Service fee" value={totals.fees ? money(totals.fees) : 'Free'} muted /> : <Row label="Service fee" value="Included" muted />}
      {finance.taxRateBps > 0 ? <Row label={`${finance.taxLabel} (${(finance.taxRateBps / 100).toFixed(finance.taxRateBps % 100 ? 2 : 0)}%)`} value={money(totals.tax)} muted /> : null}
      <Divider />
      <Row label="Total" value={totals.total ? money(totals.total) : 'Free'} strong />
    </View>
  );
}

export default function Checkout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const { user, refresh } = useAuth();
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
      setError('Your 10-minute hold expired. Choose your tickets again.');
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
  const totals = useMemo(() => computeTotals(prices, finance), [prices, finance]);
  const paid = totals.total > 0;
  const paymentsOff = paid && payments === 'off';

  if (res.loading)
    return (
      <View style={{ padding: space(5), gap: space(4) }}>
        <Skeleton h={24} w="70%" />
        <Skeleton h={96} r={radius.lg} />
        <Skeleton h={96} r={radius.lg} />
      </View>
    );
  if (res.error || !e) return <ErrorState message={res.error?.message ?? 'Event not found'} onRetry={res.reload} />;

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
      setInfo('We’re confirming your payment. This usually takes a few seconds — your tickets will appear in Tickets.');
      return;
    }
    haptic.warning();
    setOrder(undefined);
    setStep('details');
    res.reload();
    if (out.status === 'expired') setError('The payment window expired and your seats were released. Please try again.');
    else setInfo('Payment cancelled. You weren’t charged and your seats were released.');
  }

  async function placeOrder() {
    setBusy(true);
    setError(undefined);
    setInfo(undefined);
    setIssues({});
    try {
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
      else setError('We couldn’t start the payment. Please try again.');
    } catch (err) {
      haptic.error();
      if (err instanceof ApiError && err.issues.email === 'unverified') {
        await refresh(); // shows the code entry inline
        setError(undefined);
      } else if (err instanceof ApiError) {
        const fieldIssues = Object.fromEntries(Object.entries(err.issues).map(([k, v]) => [k.replace('buyer.', ''), v]));
        setIssues(fieldIssues);
        setError(err.message);
        if (err.status === 409) res.reload(); // availability changed
      } else setError('Something went wrong. Please try again.');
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
    setInfo('Order cancelled. Your seats were released.');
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
          <Text variant="smallBold">{step === 'paying' ? `Seats reserved for ${mmss}` : `Tickets held for ${mmss}`}</Text>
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

        {step === 'select' && (
          <>
            {e.tiers.map((t, i) => {
              const remaining = Math.max(0, t.capacity - t.sold);
              const n = qty[t.id] ?? 0;
              const max = Math.min(t.maxPerOrder, remaining, n + (MAX_PER_ORDER - count));
              const fee = finance.feePaidBy === 'buyer' ? ticketFee(t.price, finance) : 0;
              return (
                <FadeIn key={t.id} index={i}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(4), borderRadius: radius.lg, borderWidth: n ? 2 : 1, borderColor: n ? colors.black : colors.line, backgroundColor: n ? colors.yellowSoft : colors.white }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="h3">{t.name}</Text>
                      <Text variant="bodyBold">{t.price ? money(t.price) : 'Free'}</Text>
                      {fee ? (
                        <Text variant="caption" color={colors.ink3}>
                          + {money(fee)} fee{finance.taxRateBps > 0 ? ` + ${finance.taxLabel.toLowerCase()}` : ''}
                        </Text>
                      ) : null}
                      {t.description ? (
                        <Text variant="small" color={colors.ink3}>
                          {t.description}
                        </Text>
                      ) : null}
                      {remaining === 0 ? (
                        <Text variant="smallBold" color={colors.danger}>
                          Sold out
                        </Text>
                      ) : remaining < 20 ? (
                        <Text variant="smallBold" color={colors.warning}>
                          Only {remaining} left
                        </Text>
                      ) : null}
                    </View>
                    {remaining > 0 ? <QtyStepper label={t.name} value={n} max={max} onChange={(v) => setQty({ ...qty, [t.id]: Math.max(0, v) })} /> : null}
                  </View>
                </FadeIn>
              );
            })}
            {count > 0 ? (
              <FadeIn>
                <Summary e={e} qty={qty} totals={totals} finance={finance} />
              </FadeIn>
            ) : null}
            {paymentsOff ? <Notice tone="warning">Card payments are paused right now, so paid tickets can’t be bought in the app. Free tickets still work.</Notice> : null}
          </>
        )}

        {step === 'details' &&
          (!user ? (
            <View style={{ gap: space(3) }}>
              <Notice tone="info">Log in or create an account to keep your tickets safe in the app.</Notice>
              <AuthForm compact verifyInline />
            </View>
          ) : user.emailVerified === false ? (
            <View style={{ gap: space(3) }}>
              <Text variant="h3">Confirm your email to continue</Text>
              <VerifyEmailPanel compact />
            </View>
          ) : (
            <FadeIn>
              <View style={{ gap: space(4) }}>
                <Text variant="h3">Contact information</Text>
                <Field label="Attendee name" value={name} onChangeText={setName} autoComplete="name" error={issues.name} />
                <Field label="Email for tickets" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" error={issues.email} />
                <Summary e={e} qty={qty} totals={totals} finance={finance} />
                {paymentsOff ? (
                  <Notice tone="warning">Card payments are paused right now. Paid tickets can’t be bought at the moment — please try again later.</Notice>
                ) : paid ? (
                  <>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Ionicons name="lock-closed" size={14} color={colors.ink3} />
                      <Text variant="caption" color={colors.ink3} style={{ flex: 1 }}>
                        You’ll pay securely on Stripe. Starticks never sees your card details.
                      </Text>
                    </View>
                    {payments === 'test' ? (
                      <Notice tone="warning">Test mode — card 4242 4242 4242 4242, any future date and any CVC. No real money moves.</Notice>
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
                Waiting for payment
              </Text>
              <Text color={colors.ink3} style={{ textAlign: 'center' }}>
                Finish paying {money(order.total)} in the secure Stripe window. Your seats stay reserved until the timer runs out.
              </Text>
              {payments === 'test' ? (
                <Text variant="caption" color={colors.ink3} style={{ textAlign: 'center' }}>
                  Test mode — card 4242 4242 4242 4242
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
                  {order.total ? 'Payment confirmed!' : 'You’re going!'}
                </Text>
              </FadeIn>
              <FadeIn delay={350}>
                <Text color={colors.ink3} style={{ textAlign: 'center' }}>
                  Order {order.id.toUpperCase()} · {order.tickets.length} ticket{order.tickets.length > 1 ? 's' : ''}
                  {order.total ? ` · ${money(order.total)} paid` : ''}. Show these QR codes at the door — they’re also in Tickets.
                </Text>
              </FadeIn>
            </View>
            {order.tickets.map((t, i) => (
              <PopIn key={t.code} delay={450 + i * 140}>
                <TicketQR ticket={t} currency={order.currency} index={i} total={order.tickets.length} />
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
                  {count} ticket{count === 1 ? '' : 's'}
                  {totals.tax ? ' · incl. tax' : ''}
                </Text>
                <Text variant="h3">{paid ? money(totals.total) : count ? 'Free' : '—'}</Text>
              </View>
              {step === 'select' ? (
                <Button title="Continue" size="lg" disabled={!count || paymentsOff} onPress={() => setStep('details')} style={{ minWidth: r.isSmall ? 130 : 160 }} />
              ) : (
                <>
                  <Button kind="secondary" size="lg" icon="chevron-back" accessibilityLabel="Back to ticket selection" onPress={() => setStep('select')} />
                  <Button
                    title={paid ? 'Pay now' : 'Reserve'}
                    icon={paid ? 'lock-closed' : undefined}
                    size="lg"
                    kind="accent"
                    loading={busy}
                    disabled={!user || user.emailVerified === false || paymentsOff}
                    onPress={placeOrder}
                    style={{ minWidth: r.isSmall ? 120 : 150 }}
                  />
                </>
              )}
            </>
          ) : step === 'paying' && order ? (
            <>
              <Button title="Cancel order" kind="secondary" size="lg" loading={busy} onPress={cancelPending} style={{ flex: 1 }} />
              <Button title="Open payment" icon="card" size="lg" kind="accent" disabled={busy} onPress={() => pay(order)} style={{ flex: 1 }} />
            </>
          ) : (
            <>
              <Button title="Done" kind="secondary" size="lg" onPress={() => router.back()} style={{ flex: 1 }} />
              <Button
                title="My tickets"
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
