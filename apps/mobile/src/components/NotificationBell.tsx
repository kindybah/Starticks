import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useT } from '../lib/i18n';
import { useNotifications } from '../lib/notifications';
import { colors, fonts } from '../lib/theme';
import { Ionicons, Text } from './ui';

/** Bell with unread badge; opens the notifications screen. */
export function NotificationBell({ color = colors.white }: { color?: string }) {
  const { unread } = useNotifications();
  const t = useT();
  const label = unread ? `${t('account.notifications')}, ${t('account.unread', { count: unread })}` : t('account.notifications');
  return (
    <Pressable
      onPress={() => router.push('/notifications')}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
    >
      <Ionicons name={unread ? 'notifications' : 'notifications-outline'} size={24} color={color} />
      {unread > 0 && (
        <View
          style={{
            position: 'absolute',
            top: 2,
            right: 0,
            minWidth: 18,
            height: 18,
            paddingHorizontal: 4,
            borderRadius: 9,
            backgroundColor: colors.yellow,
            borderWidth: 2,
            borderColor: colors.black,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontFamily: fonts.extrabold, fontSize: 10, lineHeight: 12, color: colors.black }}>{unread > 99 ? '99+' : unread}</Text>
        </View>
      )}
    </Pressable>
  );
}
