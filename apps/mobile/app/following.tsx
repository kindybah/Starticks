import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { OrganizerCard } from '@starticks/shared';
import { Avatar, FollowButton, Stars, VerifiedBadge, followersText } from '../src/components/community';
import { Button, EmptyState, ErrorState, Skeleton, Text } from '../src/components/ui';
import { api } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { useAsync } from '../src/lib/hooks';
import { FadeIn, PressableScale, useResponsive } from '../src/lib/motion';
import { colors, radius, shadow, space } from '../src/lib/theme';

function Card({ c, index }: { c: OrganizerCard; index: number }) {
  const upcoming = c.upcomingEvents === 1 ? '1 upcoming event' : c.upcomingEvents ? `${c.upcomingEvents} upcoming events` : 'No upcoming events';
  return (
    <FadeIn index={index} style={{ flex: 1 }}>
      <View style={[{ backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space(4), gap: space(3) }, shadow]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
          <PressableScale
            onPress={() => router.push(`/o/${c.id}`)}
            scaleTo={0.98}
            accessibilityRole="link"
            accessibilityLabel={`${c.name}${c.verified ? ', verified' : ''}. ${upcoming}. Open organizer page`}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 56 }}
          >
            <Avatar uri={c.logoUrl} name={c.name} size={56} square bg={colors.black} fg={colors.yellow} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text variant="h3" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {c.name}
                </Text>
                {c.verified ? <VerifiedBadge size={16} /> : null}
              </View>
              <Text variant="small" color={colors.ink3} numberOfLines={1}>
                {[c.city, followersText(c.followers)].filter(Boolean).join(' · ')}
              </Text>
              {c.rating.count ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Stars value={c.rating.average} size={12} />
                  <Text variant="caption" color={colors.ink3}>
                    {c.rating.average.toFixed(1)} ({c.rating.count})
                  </Text>
                </View>
              ) : null}
            </View>
          </PressableScale>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space(3) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.upcomingEvents ? colors.teal : colors.surface3 }} />
            <Text variant="smallBold" color={c.upcomingEvents ? colors.ink : colors.ink3} numberOfLines={1}>
              {upcoming}
            </Text>
          </View>
          <FollowButton organizerId={c.id} following size="sm" />
        </View>
      </View>
    </FadeIn>
  );
}

export default function Following() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const r = useResponsive();
  const res = useAsync(() => (user ? api.following() : Promise.resolve([] as OrganizerCard[])), [user?.id]);
  // Re-sync when coming back (e.g. after unfollowing from an organizer page). Unfollows made here stay listed
  // until then, so an accidental tap is easy to undo.
  useFocusEffect(useCallback(() => void res.refresh(), [])); // eslint-disable-line react-hooks/exhaustive-deps
  const cols = r.width >= 680 ? 2 : 1;

  return (
    <>
      <Stack.Screen options={{ title: 'Following' }} />
      {!user ? (
        <EmptyState icon="people-outline" title="Log in to see who you follow" action={<Button title="Log in" onPress={() => router.push('/login')} />} />
      ) : res.loading && !res.data ? (
        <View style={{ padding: r.gutter, gap: space(4) }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} h={130} r={radius.lg} />
          ))}
        </View>
      ) : res.error && !res.data ? (
        <ErrorState message={res.error.message} onRetry={res.reload} />
      ) : (
        <FlatList
          key={cols}
          data={res.data ?? []}
          numColumns={cols}
          keyExtractor={(c) => c.id}
          renderItem={({ item, index }) => <Card c={item} index={index} />}
          columnWrapperStyle={cols > 1 ? { gap: space(4) } : undefined}
          ItemSeparatorComponent={() => <View style={{ height: space(4) }} />}
          ListHeaderComponent={
            res.data?.length ? (
              <Text variant="small" color={colors.ink3} style={{ marginBottom: space(4) }}>
                You’ll get a notification when these organizers announce a new event.
              </Text>
            ) : undefined
          }
          refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={colors.black} />}
          contentContainerStyle={{ padding: r.gutter, paddingBottom: insets.bottom + space(8), flexGrow: 1, width: '100%', maxWidth: r.maxContent, alignSelf: 'center' }}
          ListEmptyComponent={
            <EmptyState
              icon="people-outline"
              title="You’re not following anyone yet"
              body="Follow organizers from their page or an event to hear about new events first."
              action={<Button title="Discover events" kind="accent" onPress={() => router.push('/')} />}
            />
          }
          style={{ backgroundColor: colors.white }}
        />
      )}
    </>
  );
}
