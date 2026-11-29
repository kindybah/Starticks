import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatCardDate, type OrderWithEvent } from '@starticks/shared';
import { AuthForm } from '../../src/components/AuthForm';
import { whereText } from '../../src/components/EventCard';
import { VerifyBanner } from '../../src/components/VerifyEmail';
import { Badge, Button, Chip, Cover, EmptyState, ErrorState, Ionicons, Skeleton, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { useAsync } from '../../src/lib/hooks';
import { colors, radius, shadow, space } from '../../src/lib/theme';

function OrderCard({ order }: { order: OrderWithEvent }) {
  const e = order.event;
  const n = order.tickets.length;
  const used = order.tickets.filter((t) => t.checkedInAt).length;
  return (
    <Pressable
      onPress={() => router.push(`/order/${order.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${e.title}, ${n} ticket${n > 1 ? 's' : ''}, ${formatCardDate(e.startsAt, e.timezone)}. Open tickets`}
      style={({ pressed }) => [{ backgroundColor: colors.white, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: colors.line, opacity: pressed ? 0.9 : 1 }, shadow]}
    >
      <Cover uri={e.coverUrl} seed={e.id} ratio={2.6} radius={0} />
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
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space(2) }}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Badge label={`${n} ticket${n > 1 ? 's' : ''}`} tone="yellow" />
            {used ? <Badge label={`${used} checked in`} tone="neutral" /> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Ionicons name="qr-code" size={16} color={colors.black} />
            <Text variant="smallBold">Show tickets</Text>
          </View>
        </View>
      </View>
    </Pressable>
  );
}

export default function Tickets() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const res = useAsync(() => (user ? api.orders() : Promise.resolve([] as OrderWithEvent[])), [user?.id]);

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
  const orders = (res.data ?? []).filter((o) => (tab === 'upcoming' ? Date.parse(o.event.endsAt) >= now : Date.parse(o.event.endsAt) < now));
  if (tab === 'upcoming') orders.sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt));

  return (
    <FlatList
      style={{ backgroundColor: colors.surface2 }}
      data={res.loading ? [] : orders}
      keyExtractor={(o) => o.id}
      contentContainerStyle={{ padding: space(5), paddingTop: insets.top + space(3), gap: space(4), flexGrow: 1 }}
      ListHeaderComponent={
        <View style={{ gap: space(4), marginBottom: space(1) }}>
          <Text variant="h1" accessibilityRole="header">
            Tickets
          </Text>
          <VerifyBanner />
          <View style={{ flexDirection: 'row', gap: space(2) }}>
            <Chip label="Upcoming" active={tab === 'upcoming'} onPress={() => setTab('upcoming')} />
            <Chip label="Past" active={tab === 'past'} onPress={() => setTab('past')} />
          </View>
        </View>
      }
      renderItem={({ item }) => <OrderCard order={item} />}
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
