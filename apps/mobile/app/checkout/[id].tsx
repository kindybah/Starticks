import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '@starticks/client';
import { formatCardDate, formatMoney, serviceFee, type OrderWithEvent, type PublicEvent } from '@starticks/shared';
import { AuthForm } from '../../src/components/AuthForm';
import { VerifyEmailPanel } from '../../src/components/VerifyEmail';
import { TicketQR } from '../../src/components/TicketQR';
import { Button, Divider, ErrorState, Field, Ionicons, Notice, QtyStepper, Skeleton, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { useAsync } from '../../src/lib/hooks';
import { colors, radius, space } from '../../src/lib/theme';

const HOLD_SECONDS = 10 * 60;
const MAX_PER_ORDER = 10;

function useCountdown(active: boolean) {
  const [left, setLeft] = useState(HOLD_SECONDS);
  useEffect(() => {
    if (!active) return setLeft(HOLD_SECONDS);
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [active]);
  return left;
}

function Summary({ e, qty }: { e: PublicEvent; qty: Record<string, number> }) {
  const lines = e.tiers.filter((t) => (qty[t.id] ?? 0) > 0);
  const subtotal = lines.reduce((s, t) => s + t.price * qty[t.id]!, 0);
  const fees = lines.reduce((s, t) => s + serviceFee(t.price) * qty[t.id]!, 0);
  return (
    <View style={{ gap: 8, padding: space(4), borderRadius: radius.lg, backgroundColor: colors.surface2 }}>
      {lines.map((t) => (
        <View key={t.id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text variant="small">
            {qty[t.id]} × {t.name}
          </Text>
          <Text variant="smallBold">{formatMoney(t.price * qty[t.id]!, e.currency)}</Text>
        </View>
      ))}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text variant="small" color={colors.ink3}>
          Service fee
        </Text>
        <Text variant="small" color={colors.ink3}>
          {fees ? formatMoney(fees, e.currency) : 'Free'}
        </Text>
      </View>
      <Divider />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text variant="h3">Total</Text>
        <Text variant="h3">{subtotal + fees ? formatMoney(subtotal + fees, e.currency) : 'Free'}</Text>
      </View>
    </View>
  );
}

export default function Checkout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { user, refresh } = useAuth();
  const res = useAsync(() => api.event(id!), [id]);
  const [step, setStep] = useState<'select' | 'details' | 'done'>('select');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [order, setOrder] = useState<OrderWithEvent>();

  const total = Object.values(qty).reduce((a, b) => a + b, 0);
  const left = useCountdown(total > 0 && step !== 'done');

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
      setStep('select');
      setError('Your 10-minute hold expired. Choose your tickets again.');
    }
  }, [left, step]);

  const e = res.data?.event;
  const subtotal = useMemo(() => (e ? e.tiers.reduce((s, t) => s + t.price * (qty[t.id] ?? 0), 0) : 0), [e, qty]);

  if (res.loading)
    return (
      <View style={{ padding: space(5), gap: space(4) }}>
        <Skeleton h={24} w="70%" />
        <Skeleton h={96} r={radius.lg} />
        <Skeleton h={96} r={radius.lg} />
      </View>
    );
  if (res.error || !e) return <ErrorState message={res.error?.message ?? 'Event not found'} onRetry={res.reload} />;

  async function placeOrder() {
    setBusy(true);
    setError(undefined);
    setIssues({});
    try {
      const o = await api.createOrder({
        eventId: e!.id,
        items: Object.entries(qty)
          .filter(([, n]) => n > 0)
          .map(([tierId, quantity]) => ({ tierId, quantity })),
        buyer: { name: name.trim(), email: email.trim() },
      });
      setOrder(o);
      setStep('done');
    } catch (err) {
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

  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.white }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {total > 0 && step !== 'done' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: space(5), paddingVertical: 10, backgroundColor: colors.yellowSoft }} accessibilityLiveRegion="polite">
          <Ionicons name="time-outline" size={16} color={colors.black} />
          <Text variant="smallBold">Tickets held for {mmss}</Text>
        </View>
      ) : null}
      <ScrollView contentContainerStyle={{ padding: space(5), gap: space(4), paddingBottom: space(8) }} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 2 }}>
          <Text variant="h2" numberOfLines={2}>
            {e.title}
          </Text>
          <Text variant="smallBold" color={colors.tealInk}>
            {formatCardDate(e.startsAt, e.timezone)}
          </Text>
        </View>
        {error ? <Notice tone="error">{error}</Notice> : null}

        {step === 'select' && (
          <>
            {e.tiers.map((t) => {
              const remaining = Math.max(0, t.capacity - t.sold);
              const n = qty[t.id] ?? 0;
              const max = Math.min(t.maxPerOrder, remaining, n + (MAX_PER_ORDER - total));
              return (
                <View
                  key={t.id}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(4), borderRadius: radius.lg, borderWidth: n ? 2 : 1, borderColor: n ? colors.black : colors.line }}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="h3">{t.name}</Text>
                    <Text variant="bodyBold">{formatMoney(t.price, e.currency)}</Text>
                    {t.price > 0 ? (
                      <Text variant="caption" color={colors.ink3}>
                        + {formatMoney(serviceFee(t.price), e.currency)} fee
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
              );
            })}
            {total > 0 ? <Summary e={e} qty={qty} /> : null}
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
            <View style={{ gap: space(4) }}>
              <Text variant="h3">Contact information</Text>
              <Field label="Attendee name" value={name} onChangeText={setName} autoComplete="name" error={issues.name} />
              <Field label="Email for tickets" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" error={issues.email} />
              <Summary e={e} qty={qty} />
              <Notice tone="warning">Payments are simulated — no card is charged in this preview.</Notice>
            </View>
          ))}

        {step === 'done' && order && (
          <View style={{ gap: space(4) }}>
            <View style={{ alignItems: 'center', gap: space(2), paddingVertical: space(4) }}>
              <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.teal, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="checkmark" size={34} color={colors.black} />
              </View>
              <Text variant="h1" accessibilityRole="header">
                You’re going!
              </Text>
              <Text color={colors.ink3} style={{ textAlign: 'center' }}>
                Order {order.id.toUpperCase()} · {order.tickets.length} ticket{order.tickets.length > 1 ? 's' : ''}. Show these QR codes at the door.
              </Text>
            </View>
            {order.tickets.map((t, i) => (
              <TicketQR key={t.code} ticket={t} currency={order.currency} index={i} total={order.tickets.length} />
            ))}
          </View>
        )}
      </ScrollView>

      <View style={{ padding: space(5), paddingBottom: insets.bottom + space(4), borderTopWidth: 1, borderTopColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
        {step !== 'done' ? (
          <>
            <View style={{ flex: 1 }}>
              <Text variant="caption" color={colors.ink3}>
                {total} ticket{total === 1 ? '' : 's'}
              </Text>
              <Text variant="h3">{subtotal ? formatMoney(subtotal + e.tiers.reduce((s, t) => s + serviceFee(t.price) * (qty[t.id] ?? 0), 0), e.currency) : total ? 'Free' : '—'}</Text>
            </View>
            {step === 'select' ? (
              <Button title="Continue" size="lg" disabled={!total} onPress={() => setStep('details')} style={{ minWidth: 160 }} />
            ) : (
              <>
                <Button kind="secondary" size="lg" icon="chevron-back" accessibilityLabel="Back to ticket selection" onPress={() => setStep('select')} />
                <Button title="Place order" size="lg" kind="accent" loading={busy} disabled={!user || user.emailVerified === false} onPress={placeOrder} style={{ minWidth: 150 }} />
              </>
            )}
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
    </KeyboardAvoidingView>
  );
}
