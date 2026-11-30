import { router, Stack, useFocusEffect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AppNotification, NotificationKind } from '@starticks/shared';
import { EmptyState, ErrorState, Ionicons, Skeleton, Text, type IconName } from '../src/components/ui';
import { api } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { useAsync } from '../src/lib/hooks';
import { currentLocale, tr, useT } from '../src/lib/i18n';
import { useNotifications } from '../src/lib/notifications';
import { useRealtimeEvent } from '../src/lib/realtime';
import { colors, space } from '../src/lib/theme';

const KIND: Record<NotificationKind, { icon: IconName; bg: string; fg: string }> = {
  account_verified: { icon: 'shield-checkmark', bg: colors.tealSoft, fg: colors.tealInk },
  order_confirmed: { icon: 'ticket', bg: colors.yellow, fg: colors.black },
  ticket_checked_in: { icon: 'checkmark-circle', bg: colors.successSoft, fg: colors.success },
  new_sale: { icon: 'cash', bg: colors.yellow, fg: colors.black },
  event_published: { icon: 'megaphone', bg: colors.tealSoft, fg: colors.tealInk },
  event_cancelled: { icon: 'close-circle', bg: colors.dangerSoft, fg: colors.danger },
  admin_granted: { icon: 'key', bg: colors.black, fg: colors.yellow },
  order_refunded: { icon: 'return-down-back', bg: colors.tealSoft, fg: colors.tealInk },
  payout_sent: { icon: 'wallet', bg: colors.tealSoft, fg: colors.tealInk },
  verification_submitted: { icon: 'document-text', bg: colors.yellowSoft, fg: colors.black },
  organizer_verified: { icon: 'checkmark-done-circle', bg: colors.tealSoft, fg: colors.tealInk },
  verification_rejected: { icon: 'alert-circle', bg: colors.dangerSoft, fg: colors.danger },
  new_event_followed: { icon: 'sparkles', bg: colors.yellow, fg: colors.black },
  new_follower: { icon: 'person-add', bg: colors.tealSoft, fg: colors.tealInk },
  new_rating: { icon: 'star', bg: colors.yellow, fg: colors.black },
  support_reply: { icon: 'chatbubbles', bg: colors.black, fg: colors.yellow },
  support_ticket: { icon: 'help-buoy', bg: colors.tealSoft, fg: colors.tealInk },
  team_invite: { icon: 'people', bg: colors.tealSoft, fg: colors.tealInk },
  team_joined: { icon: 'people', bg: colors.tealSoft, fg: colors.tealInk },
};

export function timeAgo(iso: string, now = Date.now()) {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return tr('common.justNow');
  const m = Math.round(s / 60);
  if (m < 60) return tr('time.minutesAgo', { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return tr('time.hoursAgo', { n: h });
  const d = Math.round(h / 24);
  if (d < 7) return tr('time.daysAgo', { n: d });
  return new Date(iso).toLocaleDateString(currentLocale(), { month: 'short', day: 'numeric' });
}

/** Last "-"-separated part of a slug path segment ("summer-night-abc123" → "abc123"; a bare id stays as is). */
const idFrom = (seg: string) => seg.slice(seg.lastIndexOf('-') + 1);

/** Where a notification's link goes inside the app (web/organizer paths map to native screens). */
export function openNotificationLink(link: string | undefined, app?: string) {
  link = link ?? '';
  if (/^https?:\/\//.test(link)) return void WebBrowser.openBrowserAsync(link);
  const [path = '', query = ''] = link.split(/[?#]/);
  const seg = path.split('/').filter(Boolean);
  // Team invites (kind team_invite) link to /join?token=… on the organizer app: accept them in the app.
  if (seg[0] === 'join') return router.push({ pathname: '/join', params: { token: decodeURIComponent(/(?:^|&)token=([^&]*)/.exec(query)?.[1] ?? '') } });
  // Support replies link to /support (or /support/:id) on every app.
  if (seg[0] === 'support') return router.push(seg[1] ? `/support/${seg[1]}` : '/support');
  if (seg[0] === 'help') return router.push(seg[1] ? `/help/${seg[1]}` : '/help');
  if (seg[0] === 'o' && seg[1]) return router.push(`/o/${idFrom(seg[1])}`);
  if (seg[0] === 'e' && seg[1]) return router.push(`/event/${idFrom(seg[1])}`);
  if (app === 'organizer' || app === 'admin') return router.push('/organizer');
  if (seg[0] === 'tickets') return router.push('/tickets');
  if (seg[0] === 'search') return router.push('/search');
  if (seg[0] === 'following') return router.push('/following');
  if (seg[0] === 'account' || seg[0] === 'profile') return router.push('/account');
}

const open = (n: AppNotification) => openNotificationLink(n.link, n.app);

function Row({ n, onPress }: { n: AppNotification; onPress: () => void }) {
  const k = KIND[n.kind] ?? KIND.order_confirmed;
  const t = useT();
  const unread = !n.readAt;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${unread ? `${t('notifications.unread')}. ` : ''}${n.title}. ${n.body}. ${timeAgo(n.createdAt)}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        gap: space(3),
        paddingVertical: space(4),
        paddingHorizontal: space(5),
        backgroundColor: pressed ? colors.surface2 : unread ? '#FFFCF2' : colors.white,
      })}
    >
      <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: k.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={k.icon} size={20} color={k.fg} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
          <Text variant="bodyBold" style={{ flex: 1 }} numberOfLines={1}>
            {n.title}
          </Text>
          <Text variant="caption" color={colors.ink3}>
            {timeAgo(n.createdAt)}
          </Text>
        </View>
        <Text variant="small" color={colors.ink2}>
          {n.body}
        </Text>
      </View>
      <View style={{ width: 10, alignItems: 'center', paddingTop: 6 }}>
        {unread ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.teal }} aria-hidden /> : null}
      </View>
    </Pressable>
  );
}

export default function Notifications() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const t = useT();
  const { setUnread } = useNotifications();
  const res = useAsync(async () => {
    const r = await api.notifications(50);
    setUnread(r.unread);
    return r;
  }, [user?.id]);
  useFocusEffect(useCallback(() => void res.refresh(), [])); // eslint-disable-line react-hooks/exhaustive-deps
  useRealtimeEvent((e) => {
    if (e.type === 'notification') void res.refresh();
  });

  const items = res.data?.items ?? [];
  const unread = res.data?.unread ?? 0;

  const markAll = async () => {
    if (!res.data) return;
    res.setData({ items: items.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })), unread: 0 });
    setUnread(0);
    await api.markNotificationsRead().catch(() => res.refresh());
  };
  const tap = (n: AppNotification) => {
    if (!n.readAt && res.data) {
      res.setData({ items: items.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)), unread: Math.max(0, unread - 1) });
      setUnread(Math.max(0, unread - 1));
      api.markNotificationsRead([n.id]).catch(() => {});
    }
    open(n);
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: t('account.notifications'),
          headerRight: () =>
            unread > 0 ? (
              <Pressable onPress={markAll} accessibilityRole="button" hitSlop={8} style={{ paddingHorizontal: space(2), paddingVertical: space(1) }}>
                <Text variant="smallBold" color={colors.tealInk}>
                  {t('notifications.markAll')}
                </Text>
              </Pressable>
            ) : null,
        }}
      />
      {!user ? (
        <EmptyState icon="notifications-outline" title={t('notifications.guestTitle')} body={t('notifications.guestBody')} />
      ) : res.loading && !res.data ? (
        <View style={{ padding: space(5), gap: space(5) }}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={{ flexDirection: 'row', gap: space(3) }}>
              <Skeleton h={42} w={42} r={21} />
              <View style={{ flex: 1, gap: 6 }}>
                <Skeleton h={14} w="55%" />
                <Skeleton h={12} />
              </View>
            </View>
          ))}
        </View>
      ) : res.error && !res.data ? (
        <ErrorState message={res.error.message} onRetry={res.reload} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(n) => n.id}
          renderItem={({ item }) => <Row n={item} onPress={() => tap(item)} />}
          ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: colors.line, marginLeft: space(5) + 42 + space(3) }} />}
          refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={colors.black} />}
          contentContainerStyle={{ paddingBottom: insets.bottom + space(6), flexGrow: 1 }}
          ListEmptyComponent={<EmptyState icon="notifications-outline" title={t('notifications.emptyTitle')} body={t('notifications.emptyBody')} />}
          style={{ backgroundColor: colors.white }}
        />
      )}
    </>
  );
}
