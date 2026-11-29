import { router } from 'expo-router';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { formatCardDate, type PublicEvent } from '@starticks/shared';
import { Badge, Button, Cover, EmptyState, ErrorState, Ionicons, Skeleton, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { useAsync } from '../../src/lib/hooks';
import { colors, radius, space } from '../../src/lib/theme';

const sold = (e: PublicEvent) => e.tiers.reduce((n, t) => n + t.sold, 0);
const cap = (e: PublicEvent) => e.tiers.reduce((n, t) => n + t.capacity, 0);

export default function OrganizerTools() {
  const { user } = useAuth();
  const res = useAsync(() => (user?.organizerName ? api.organizer.events() : Promise.resolve([] as PublicEvent[])), [user?.id]);
  const stats = useAsync(() => (user?.organizerName ? api.organizer.stats() : Promise.resolve(null)), [user?.id]);

  if (!user?.organizerName)
    return <EmptyState icon="lock-closed-outline" title="Organizer accounts only" body="Set up an organizer profile on the web dashboard to use check-in." action={<Button title="Back" kind="secondary" onPress={() => router.back()} />} />;

  const now = Date.now();
  const live = (res.data ?? []).filter((e) => e.status === 'published' && Date.parse(e.endsAt) >= now).sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  return (
    <FlatList
      style={{ backgroundColor: colors.surface2 }}
      data={res.loading ? [] : live}
      keyExtractor={(e) => e.id}
      contentContainerStyle={{ padding: space(5), gap: space(3), flexGrow: 1 }}
      ListHeaderComponent={
        <View style={{ gap: space(4), marginBottom: space(2) }}>
          <View style={{ flexDirection: 'row', gap: space(3) }}>
            {[
              ['Tickets sold', stats.data ? String(stats.data.ticketsSold) : '—'],
              ['Check-in rate', stats.data ? `${Math.round(stats.data.checkInRate * 100)}%` : '—'],
              ['Live events', stats.data ? String(stats.data.liveEvents) : '—'],
            ].map(([label, value]) => (
              <View key={label} style={{ flex: 1, backgroundColor: colors.black, borderRadius: radius.lg, padding: space(3), gap: 4 }}>
                <Text variant="caption" color="rgba(255,255,255,0.65)">
                  {label}
                </Text>
                <Text variant="h2" color={colors.yellow}>
                  {value}
                </Text>
              </View>
            ))}
          </View>
          <Text variant="h3">Choose an event to check in</Text>
        </View>
      }
      renderItem={({ item: e }) => {
        const s = sold(e);
        const c = cap(e);
        return (
          <Pressable
            onPress={() => router.push(`/organizer/scan/${e.id}`)}
            accessibilityRole="button"
            accessibilityLabel={`Check in for ${e.title}`}
            style={({ pressed }) => ({ flexDirection: 'row', gap: space(3), padding: space(3), borderRadius: radius.lg, backgroundColor: colors.white, alignItems: 'center', opacity: pressed ? 0.85 : 1 })}
          >
            <Cover uri={e.coverUrl} seed={e.id} ratio={1} radius={radius.md} style={{ width: 64 }} />
            <View style={{ flex: 1, gap: 3 }}>
              <Text variant="smallBold" color={colors.tealInk}>
                {formatCardDate(e.startsAt, e.timezone)}
              </Text>
              <Text variant="bodyBold" numberOfLines={2}>
                {e.title}
              </Text>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surface3, overflow: 'hidden' }}>
                <View style={{ width: `${c ? Math.min(100, (s / c) * 100) : 0}%`, height: '100%', backgroundColor: colors.teal }} />
              </View>
              <Text variant="caption" color={colors.ink3}>
                {s} / {c} sold
              </Text>
            </View>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="scan" size={22} color={colors.black} />
            </View>
          </Pressable>
        );
      }}
      ListEmptyComponent={
        res.loading ? (
          <View style={{ gap: space(3) }}>
            <Skeleton h={88} r={radius.lg} />
            <Skeleton h={88} r={radius.lg} />
          </View>
        ) : res.error ? (
          <ErrorState message={res.error.message} onRetry={res.reload} />
        ) : (
          <EmptyState icon="calendar-outline" title="No live events" body="Publish an event on the organizer dashboard to check guests in here." action={<Badge label="organizer.starticks.com" tone="teal" />} />
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={res.refreshing}
          onRefresh={() => {
            res.refresh();
            stats.refresh();
          }}
        />
      }
    />
  );
}
