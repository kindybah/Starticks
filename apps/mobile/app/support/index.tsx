import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SupportTicket } from '@starticks/shared';
import { Button, EmptyState, ErrorState, IconButton, Ionicons, Skeleton, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { useAsync } from '../../src/lib/hooks';
import { FadeIn, PressableScale, useResponsive } from '../../src/lib/motion';
import { useOnForeground, useRealtimeEvent } from '../../src/lib/realtime';
import { StatusChip } from '../../src/components/StatusChip';
import { CATEGORY_ICON, STATUS, categoryName, shortTime } from '../../src/lib/support';
import { colors, fonts, radius, space } from '../../src/lib/theme';

function TicketRow({ t, index }: { t: SupportTicket; index: number }) {
  const unread = t.unreadByUser > 0;
  return (
    <FadeIn index={index}>
      <PressableScale
        onPress={() => router.push(`/support/${t.id}`)}
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityLabel={`${unread ? `${t.unreadByUser} unread. ` : ''}${t.subject}. ${STATUS[t.status].label}. ${t.lastMessagePreview}`}
        style={{ flexDirection: 'row', gap: space(3), padding: space(4), borderRadius: radius.lg, backgroundColor: unread ? '#FFFCF2' : colors.white, borderWidth: 1, borderColor: unread ? '#FFE29A' : colors.line }}
      >
        <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={CATEGORY_ICON[t.category] ?? 'chatbubble-outline'} size={20} color={colors.black} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
            <Text variant="bodyBold" numberOfLines={1} style={{ flex: 1 }}>
              {t.subject}
            </Text>
            <Text variant="caption" color={unread ? colors.ink : colors.ink3} style={unread ? { fontFamily: fonts.bold } : undefined}>
              {shortTime(t.lastMessageAt)}
            </Text>
          </View>
          <Text variant="small" color={unread ? colors.ink : colors.ink3} numberOfLines={2} style={unread ? { fontFamily: fonts.semibold } : undefined}>
            {t.lastMessageBy === 'agent' ? 'Starticks: ' : 'You: '}
            {t.lastMessagePreview}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), marginTop: 2 }}>
            <StatusChip status={t.status} />
            <Text variant="caption" color={colors.ink3} numberOfLines={1} style={{ flex: 1 }}>
              {t.ref} · {categoryName(t.category)}
            </Text>
            {unread ? (
              <View style={{ minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, lineHeight: 14 }}>{t.unreadByUser}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </PressableScale>
    </FadeIn>
  );
}

export default function MyRequests() {
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const { user } = useAuth();
  const res = useAsync(() => (user ? api.supportTickets() : Promise.resolve([] as SupportTicket[])), [user?.id]);
  useFocusEffect(useCallback(() => void res.refresh(), [])); // eslint-disable-line react-hooks/exhaustive-deps
  useOnForeground(() => void res.refresh());
  useRealtimeEvent((e) => {
    if (e.type !== 'support.message' && e.type !== 'support.ticket') return;
    res.setData((list) => {
      if (!list) return list;
      const rest = list.filter((x) => x.id !== e.ticket.id);
      return [e.ticket, ...rest].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
    });
  });

  return (
    <>
      <Stack.Screen
        options={{
          title: 'My requests',
          headerRight: () => (user ? <IconButton icon="add" onPress={() => router.push('/support/new')} label="New request" bg={colors.yellow} size={36} /> : null),
        }}
      />
      {!user ? (
        <EmptyState icon="chatbubbles-outline" title="Log in to see your requests" action={<Button title="Log in" onPress={() => router.push('/login')} />} />
      ) : res.loading && !res.data ? (
        <View style={{ padding: r.gutter, gap: space(3) }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} h={110} r={radius.lg} />
          ))}
        </View>
      ) : res.error && !res.data ? (
        <ErrorState message={res.error.message} onRetry={res.reload} />
      ) : (
        <FlatList
          data={res.data ?? []}
          keyExtractor={(t) => t.id}
          renderItem={({ item, index }) => <TicketRow t={item} index={index} />}
          ItemSeparatorComponent={() => <View style={{ height: space(3) }} />}
          refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={colors.black} />}
          contentContainerStyle={{ padding: r.gutter, paddingBottom: insets.bottom + space(8), flexGrow: 1, width: '100%', maxWidth: r.readable, alignSelf: 'center' }}
          ListEmptyComponent={
            <EmptyState
              icon="chatbubbles-outline"
              title="No requests yet"
              body="If something’s not right with an order or your account, send us a message."
              action={<Button title="Contact support" kind="accent" icon="create-outline" onPress={() => router.push('/support/new')} />}
            />
          }
          style={{ backgroundColor: colors.white }}
        />
      )}
    </>
  );
}
