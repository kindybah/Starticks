import { router } from 'expo-router';
import { FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PublicEvent } from '@starticks/shared';
import { EventCard, EventCardSkeleton } from '../../src/components/EventCard';
import { Button, EmptyState, ErrorState, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { useT } from '../../src/lib/i18n';
import { useAsync } from '../../src/lib/hooks';
import { useLikes } from '../../src/lib/likes';
import { colors, space } from '../../src/lib/theme';

export default function Likes() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const t = useT();
  const likes = useLikes();
  const res = useAsync(() => (user ? api.likes().then((r) => r.events) : Promise.resolve([] as PublicEvent[])), [user?.id, likes.version]);
  const events = (res.data ?? []).filter((e) => likes.ids.has(e.id));

  return (
    <FlatList
      style={{ backgroundColor: colors.white }}
      data={res.loading ? [] : events}
      keyExtractor={(e) => e.id}
      contentContainerStyle={{ padding: space(5), paddingTop: insets.top + space(3), gap: space(6), flexGrow: 1 }}
      ListHeaderComponent={
        <Text variant="h1" accessibilityRole="header">
          {t('tabs.likes')}
        </Text>
      }
      renderItem={({ item }) => <EventCard event={item} liked onToggleLike={() => likes.toggle(item.id)} />}
      ListEmptyComponent={
        !user ? (
          <EmptyState icon="heart-outline" title={t('likes.guestTitle')} body={t('likes.guestBody')} action={<Button title={t('auth.login')} onPress={() => router.push('/login')} />} />
        ) : res.loading ? (
          <View style={{ gap: space(6) }}>
            <EventCardSkeleton />
          </View>
        ) : res.error ? (
          <ErrorState message={res.error.message} onRetry={res.reload} />
        ) : (
          <EmptyState icon="heart-outline" title={t('likes.emptyTitle')} body={t('likes.emptyBody')} action={<Button title={t('likes.discover')} kind="secondary" onPress={() => router.push('/')} />} />
        )
      }
      refreshControl={user ? <RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={colors.black} /> : undefined}
    />
  );
}
