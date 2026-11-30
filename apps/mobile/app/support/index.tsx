import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SupportTicket } from '@starticks/shared';
import { Button, EmptyState, ErrorState, IconButton, Ionicons, Skeleton, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { useAsync } from '../../src/lib/hooks';
import { useT } from '../../src/lib/i18n';
import { FadeIn, PressableScale, useResponsive } from '../../src/lib/motion';
import { useOnForeground, useRealtimeEvent } from '../../src/lib/realtime';
import { StatusChip } from '../../src/components/StatusChip';
import { CATEGORY_ICON, STATUS, categoryName, shortTime } from '../../src/lib/support';
import { colors, fonts, radius, space } from '../../src/lib/theme';

function TicketRow({ t: ticket, index }: { t: SupportTicket; index: number }) {
  const t = useT();
  const unread = ticket.unreadByUser > 0;
  return (
    <FadeIn index={index}>
      <PressableScale
        onPress={() => router.push(`/support/${ticket.id}`)}
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityLabel={`${unread ? `${t('account.unread', { count: ticket.unreadByUser })}. ` : ''}${ticket.subject}. ${STATUS[ticket.status].label}. ${ticket.lastMessagePreview}`}
        style={{ flexDirection: 'row', gap: space(3), padding: space(4), borderRadius: radius.lg, backgroundColor: unread ? '#FFFCF2' : colors.white, borderWidth: 1, borderColor: unread ? '#FFE29A' : colors.line }}
      >
        <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={CATEGORY_ICON[ticket.category] ?? 'chatbubble-outline'} size={20} color={colors.black} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
            <Text variant="bodyBold" numberOfLines={1} style={{ flex: 1 }}>
              {ticket.subject}
            </Text>
            <Text variant="caption" color={unread ? colors.ink : colors.ink3} style={unread ? { fontFamily: fonts.bold } : undefined}>
              {shortTime(ticket.lastMessageAt)}
            </Text>
          </View>
          <Text variant="small" color={unread ? colors.ink : colors.ink3} numberOfLines={2} style={unread ? { fontFamily: fonts.semibold } : undefined}>
            {ticket.lastMessageBy === 'agent' ? 'Starticks: ' : `${t('support.you')}: `}
            {ticket.lastMessagePreview}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), marginTop: 2 }}>
            <StatusChip status={ticket.status} />
            <Text variant="caption" color={colors.ink3} numberOfLines={1} style={{ flex: 1 }}>
              {ticket.ref} · {categoryName(ticket.category)}
            </Text>
            {unread ? (
              <View style={{ minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, lineHeight: 14 }}>{ticket.unreadByUser}</Text>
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
  const t = useT();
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
          title: t('support.myRequests'),
          headerRight: () => (user ? <IconButton icon="add" onPress={() => router.push('/support/new')} label={t('support.newRequest')} bg={colors.yellow} size={36} /> : null),
        }}
      />
      {!user ? (
        <EmptyState icon="chatbubbles-outline" title={t('support.guestTitle')} action={<Button title={t('auth.login')} onPress={() => router.push('/login')} />} />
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
          keyExtractor={(x) => x.id}
          renderItem={({ item, index }) => <TicketRow t={item} index={index} />}
          ItemSeparatorComponent={() => <View style={{ height: space(3) }} />}
          refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={colors.black} />}
          contentContainerStyle={{ padding: r.gutter, paddingBottom: insets.bottom + space(8), flexGrow: 1, width: '100%', maxWidth: r.readable, alignSelf: 'center' }}
          ListEmptyComponent={
            <EmptyState
              icon="chatbubbles-outline"
              title={t('support.emptyTitle')}
              body={t('support.emptyBody')}
              action={<Button title={t('help.contact')} kind="accent" icon="create-outline" onPress={() => router.push('/support/new')} />}
            />
          }
          style={{ backgroundColor: colors.white }}
        />
      )}
    </>
  );
}
