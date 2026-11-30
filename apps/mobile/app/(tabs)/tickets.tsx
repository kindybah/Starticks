import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatCardDate, formatMoney, type OrderWithEvent } from '@starticks/shared';
import { AuthForm } from '../../src/components/AuthForm';
import { whereText } from '../../src/components/EventCard';
import { VerifyBanner } from '../../src/components/VerifyEmail';
import { Badge, Button, Chip, Cover, EmptyState, ErrorState, Ionicons, Notice, Skeleton, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { useAsync } from '../../src/lib/hooks';
import { payOrder } from '../../src/lib/checkout';
import { FadeIn, PressableScale, haptic, useResponsive } from '../../src/lib/motion';
import { colors, radius, shadow, space } from '../../src/lib/theme';

function OrderCard({ order, onPay, paying }: { order: OrderWithEvent; onPay: (o: OrderWithEvent) => void; paying: boolean }) {
  const e = order.event;
  const n = order.tickets.length;
  const used = order.tickets.filter((t) => t.checkedInAt).length;
  const pending = order.status === 'pending';
  const refunded = order.status === 'refunded';
  const partial = order.status === 'paid' && (order.refundedAmount ?? 0) > 0;
  return (
    <PressableScale
      onPress={() => router.push(`/order/${order.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${e.title}, ${n} ticket${n > 1 ? 's' : ''}, ${formatCardDate(e.startsAt, e.timezone)}${pending ? ', payment pending' : refunded ? ', refunded' : ''}. Open tickets`}
      scaleTo={0.98}
      style={[{ backgroundColor: colors.white, borderRadius: radius.lg, overflow: 'hidden', borderWidth: pending ? 2 : 1, borderColor: pending ? colors.yellow : colors.line }, shadow]}
    >
      <View style={{ opacity: refunded ? 0.55 : 1 }}>
        <Cover uri={e.coverUrl} seed={e.id} ratio={2.6} radius={0} />
      </View>
      <View style={{ padding: space(4), gap: 4 }}>
        <Text variant="smallBold" color={colors.tealInk}>
          {formatCardDate(e.startsAt, e.timezone)}
        </Text>
        <Text variant="h3" numberOfLines={2}>
          {e.title}
        </Text>
        <Text variant="small" color={colors.ink3} numberOfLines={1}>
          {whereText(e)}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space(2), gap: space(2) }}>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', flexShrink: 1 }}>
            {pending ? <Badge label="Payment pending" tone="warning" /> : refunded ? <Badge label="Refunded" tone="danger" /> : <Badge label={`${n} ticket${n > 1 ? 's' : ''}`} tone="yellow" />}
            {partial ? <Badge label={`${formatMoney(order.refundedAmount!, order.currency)} refunded`} tone="neutral" /> : null}
            {used && !refunded ? <Badge label={`${used} checked in`} tone="neutral" /> : null}
          </View>
          {pending ? null : refunded ? (
            <Text variant="smallBold" color={colors.ink3}>
              Tickets void
            </Text>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Ionicons name="qr-code" size={16} color={colors.black} />
              <Text variant="smallBold">Show tickets</Text>
            </View>
          )}
        </View>
        {pending ? (
          <View style={{ marginTop: space(3), gap: space(2) }}>
            <Text variant="small" color={colors.ink2}>
              {formatMoney(order.total, order.currency)} — your seats are held{order.expiresAt ? ` until ${new Date(order.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}. Tickets appear once payment goes through.
            </Text>
            <Button title="Complete payment" icon="card" kind="accent" loading={paying} onPress={() => onPay(order)} />
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
}

export default function Tickets() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const res = useAsync(() => (user ? api.orders() : Promise.resolve([] as OrderWithEvent[])), [user?.id]);
  const r = useResponsive();
  const [payingId, setPayingId] = useState<string>();
  const [notice, setNotice] = useState<string>();

  async function completePayment(o: OrderWithEvent) {
    setPayingId(o.id);
    setNotice(undefined);
    try {
      const latest = await api.order(o.id);
      if (latest.status !== 'pending' || !latest.checkoutUrl) {
        res.refresh();
        return;
      }
      const out = await payOrder(latest);
      if (out.status === 'paid') router.push({ pathname: '/order/[id]', params: { id: o.id, celebrate: '1' } });
      else if (out.status === 'pending') setNotice('We’re confirming your payment. Pull to refresh in a moment.');
      else {
        haptic.warning();
        setNotice(out.status === 'expired' ? 'That payment window expired and the seats were released.' : 'Payment cancelled — you weren’t charged and the seats were released.');
      }
    } catch {
      setNotice('Couldn’t open the payment page. Check your connection and try again.');
    } finally {
      setPayingId(undefined);
      res.refresh();
    }
  }

  // Refresh when returning to the tab (e.g. right after a purchase).
  useFocusEffect(
    useCallback(() => {
      if (user) res.refresh();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id]),
  );

  if (!user)
    return (
      <ScrollView contentContainerStyle={{ padding: space(5), paddingTop: insets.top + space(6) }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', gap: space(2), marginBottom: space(8) }}>
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="ticket" size={30} color={colors.black} />
          </View>
          <Text variant="h2">Your tickets live here</Text>
          <Text color={colors.ink3} style={{ textAlign: 'center' }}>
            Log in to see your QR tickets. They work offline at the door once loaded.
          </Text>
        </View>
        <AuthForm compact />
      </ScrollView>
    );

  const now = Date.now();
  // Expired (abandoned) checkouts are never shown; pending ones stay on top so they can be finished.
  const orders = (res.data ?? [])
    .filter((o) => o.status !== 'expired')
    .filter((o) => (tab === 'upcoming' ? Date.parse(o.event.endsAt) >= now : Date.parse(o.event.endsAt) < now && o.status !== 'pending'));
  if (tab === 'upcoming') orders.sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || a.event.startsAt.localeCompare(b.event.startsAt));
  const cols = r.columns > 1 ? 2 : 1;
  const side = r.gutter + Math.max(0, (r.width - r.maxContent) / 2);
  const colW = cols > 1 ? (Math.min(r.width, r.maxContent) - r.gutter * 2 - space(4)) / 2 : undefined;

  return (
    <FlatList
      key={`cols-${cols}`}
      style={{ backgroundColor: colors.surface2 }}
      data={res.loading ? [] : orders}
      keyExtractor={(o) => o.id}
      numColumns={cols}
      columnWrapperStyle={cols > 1 ? { gap: space(4) } : undefined}
      contentContainerStyle={{ paddingHorizontal: side, paddingBottom: space(8), paddingTop: insets.top + space(3), gap: space(4), flexGrow: 1 }}
      ListHeaderComponent={
        <View style={{ gap: space(4), marginBottom: space(1) }}>
          <Text variant="h1" accessibilityRole="header">
            Tickets
          </Text>
          <VerifyBanner />
          {notice ? <Notice tone="info">{notice}</Notice> : null}
          <View style={{ flexDirection: 'row', gap: space(2) }}>
            <Chip label="Upcoming" active={tab === 'upcoming'} onPress={() => setTab('upcoming')} />
            <Chip label="Past" active={tab === 'past'} onPress={() => setTab('past')} />
          </View>
        </View>
      }
      renderItem={({ item, index }) => (
        <FadeIn index={index} style={colW ? { width: colW } : undefined}>
          <OrderCard order={item} onPay={completePayment} paying={payingId === item.id} />
        </FadeIn>
      )}
      ListEmptyComponent={
        res.loading ? (
          <View style={{ gap: space(4) }}>
            <Skeleton h={220} r={radius.lg} />
            <Skeleton h={220} r={radius.lg} />
          </View>
        ) : res.error ? (
          <ErrorState message={res.error.message} onRetry={res.reload} />
        ) : (
          <EmptyState
            icon="ticket-outline"
            title={tab === 'upcoming' ? 'No upcoming tickets' : 'No past events yet'}
            body={tab === 'upcoming' ? 'When you book an event, your tickets appear here.' : 'Events you attended will show up here.'}
            action={tab === 'upcoming' ? <Button title="Find events" onPress={() => router.push('/')} /> : null}
          />
        )
      }
      refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={colors.black} />}
    />
  );
}
