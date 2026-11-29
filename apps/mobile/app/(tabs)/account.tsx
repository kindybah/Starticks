import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Alert, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuthForm } from '../../src/components/AuthForm';
import { LogoMark } from '../../src/components/Logo';
import { VerifyBanner } from '../../src/components/VerifyEmail';
import { useNotifications } from '../../src/lib/notifications';
import { Badge, Divider, Ionicons, Text, type IconName } from '../../src/components/ui';
import { API_URL } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { colors, radius, space } from '../../src/lib/theme';

const SITE = API_URL.replace(/\/api$/, '');

function Row({ icon, label, onPress, detail, tint }: { icon: IconName; label: string; onPress: () => void; detail?: string; tint?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: space(4), opacity: pressed ? 0.6 : 1 })}>
      <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: tint ?? colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={19} color={colors.black} />
      </View>
      <Text variant="bodyBold" style={{ flex: 1 }}>
        {label}
      </Text>
      {detail ? (
        <Text variant="small" color={colors.ink3}>
          {detail}
        </Text>
      ) : null}
      <Ionicons name="chevron-forward" size={18} color={colors.ink3} />
    </Pressable>
  );
}

export default function Account() {
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const { unread } = useNotifications();

  if (!user)
    return (
      <ScrollView contentContainerStyle={{ padding: space(5), paddingTop: insets.top + space(8) }} keyboardShouldPersistTaps="handled">
        <AuthForm />
      </ScrollView>
    );

  const confirmLogout = () => {
    if (Platform.OS === 'web') return logout();
    Alert.alert('Log out?', 'Your tickets stay safe in your account.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: logout },
    ]);
  };

  return (
    <ScrollView style={{ backgroundColor: colors.white }} contentContainerStyle={{ padding: space(5), paddingTop: insets.top + space(3), paddingBottom: space(12) }}>
      <Text variant="h1" accessibilityRole="header">
        Account
      </Text>
      <View style={{ marginTop: space(4) }}>
        <VerifyBanner />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), marginTop: space(5), padding: space(4), borderRadius: radius.lg, backgroundColor: colors.black }}>
        <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="h2">{user.name.slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="h3" color={colors.white} numberOfLines={1}>
            {user.name}
          </Text>
          <Text variant="small" color="rgba(255,255,255,0.7)" numberOfLines={1}>
            {user.email}
          </Text>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
            {user.organizerName ? <Badge label={user.organizerName} tone="yellow" /> : null}
            {user.role === 'admin' ? <Badge label="Admin" tone="teal" /> : null}
            {user.isDemo ? <Badge label="Demo account" tone="neutral" /> : null}
          </View>
        </View>
      </View>

      <View style={{ marginTop: space(6) }}>
        <Text variant="eyebrow" color={colors.ink3}>
          Your stuff
        </Text>
        <Row icon="notifications-outline" label="Notifications" detail={unread ? `${unread} new` : undefined} onPress={() => router.push('/notifications')} />
        <Divider />
        <Row icon="ticket-outline" label="My tickets" onPress={() => router.push('/tickets')} />
        <Divider />
        <Row icon="heart-outline" label="Liked events" onPress={() => router.push('/likes')} />
      </View>

      {user.organizerName ? (
        <View style={{ marginTop: space(6) }}>
          <Text variant="eyebrow" color={colors.ink3}>
            Organizer
          </Text>
          <Row icon="scan" label="Organizer tools" detail="Check-in" tint={colors.yellow} onPress={() => router.push('/organizer')} />
          <Divider />
          <Row icon="open-outline" label="Organizer dashboard" onPress={() => WebBrowser.openBrowserAsync(SITE.replace('://', '://organizer.'))} />
        </View>
      ) : (
        <View style={{ marginTop: space(6) }}>
          <Text variant="eyebrow" color={colors.ink3}>
            Host
          </Text>
          <Row icon="megaphone-outline" label="Host your own event" tint={colors.yellow} onPress={() => WebBrowser.openBrowserAsync(SITE.replace('://', '://organizer.'))} />
        </View>
      )}

      <View style={{ marginTop: space(6) }}>
        <Text variant="eyebrow" color={colors.ink3}>
          Support
        </Text>
        <Row icon="globe-outline" label="Starticks on the web" onPress={() => WebBrowser.openBrowserAsync(SITE)} />
        <Divider />
        <Row icon="shield-checkmark-outline" label="Privacy policy" onPress={() => WebBrowser.openBrowserAsync(`${SITE}/privacy`)} />
        <Divider />
        <Row icon="document-text-outline" label="Terms of service" onPress={() => WebBrowser.openBrowserAsync(`${SITE}/terms`)} />
        <Divider />
        <Row icon="log-out-outline" label="Log out" onPress={confirmLogout} />
        <Divider />
        <Row icon="trash-outline" label="Delete account" tint={colors.danger} onPress={() => router.push('/delete-account')} />
      </View>

      <View style={{ alignItems: 'center', gap: 8, marginTop: space(10) }}>
        <LogoMark size={28} />
        <Text variant="caption" color={colors.ink3}>
          Starticks {Constants.expoConfig?.version ?? ''}
        </Text>
      </View>
    </ScrollView>
  );
}
