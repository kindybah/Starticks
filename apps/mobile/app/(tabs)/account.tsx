import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Alert, Platform, Pressable, ScrollView, View } from 'react-native';
import { profileCompletion, type User } from '@starticks/shared';
import { Avatar, ProgressRing } from '../../src/components/community';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuthForm } from '../../src/components/AuthForm';
import { LogoMark } from '../../src/components/Logo';
import { VerifyBanner } from '../../src/components/VerifyEmail';
import { useNotifications } from '../../src/lib/notifications';
import { Badge, Button, Divider, Ionicons, Notice, Text, type IconName } from '../../src/components/ui';
import { FadeIn, PressableScale, useResponsive } from '../../src/lib/motion';
import { useRealtime } from '../../src/lib/realtime';
import { API_URL } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { useOrg } from '../../src/lib/org';
import { OrgSwitcher } from '../../src/components/OrgSwitcher';
import { colors, fonts, radius, space } from '../../src/lib/theme';

const SITE = API_URL.replace(/\/api$/, '');

function CountBadge({ n }: { n: number }) {
  return (
    <View style={{ minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, lineHeight: 14, color: colors.black }}>{n > 99 ? '99+' : n}</Text>
    </View>
  );
}

function Row({ icon, label, onPress, detail, tint, count }: { icon: IconName; label: string; onPress: () => void; detail?: string; tint?: string; count?: number }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count ? `${label}, ${count} unread` : detail ? `${label}, ${detail}` : label}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 60, paddingVertical: space(3), opacity: pressed ? 0.6 : 1 })}
    >
      <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: tint ?? colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={19} color={tint === colors.danger ? colors.white : colors.black} />
      </View>
      <Text variant="bodyBold" style={{ flex: 1 }}>
        {label}
      </Text>
      {count ? <CountBadge n={count} /> : null}
      {detail ? (
        <Text variant="small" color={colors.ink3}>
          {detail}
        </Text>
      ) : null}
      <Ionicons name="chevron-forward" size={18} color={colors.ink3} />
    </Pressable>
  );
}

/** What's still missing from the profile, in the same order as profileCompletion(). */
function missing(u: User) {
  const out: string[] = [];
  if (!u.avatarUrl) out.push('a photo');
  if (!u.phone) out.push('your phone');
  if (!u.bio) out.push('a short bio');
  if (!u.city) out.push('your city');
  if (!u.birthday) out.push('your birthday');
  if (!u.interests?.length) out.push('your interests');
  if (u.emailVerified === false) out.push('a confirmed email');
  return out;
}

function ProfileHeader({ user }: { user: User }) {
  const pct = user.profileCompletion ?? profileCompletion(user);
  return (
    <FadeIn>
      <PressableScale
        onPress={() => router.push('/profile/edit')}
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityLabel={`${user.name}, profile ${pct}% complete. Edit profile`}
        style={{ marginTop: space(4), padding: space(5), borderRadius: radius.xl, backgroundColor: colors.black, overflow: 'hidden' }}
      >
        <View style={{ position: 'absolute', right: -46, top: -46, width: 150, height: 150, borderRadius: 75, borderWidth: 22, borderColor: colors.yellow, opacity: 0.16 }} />
        <View style={{ position: 'absolute', right: 70, bottom: -34, width: 64, height: 64, borderRadius: 32, backgroundColor: colors.teal, opacity: 0.22 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
          <ProgressRing value={pct} size={84} stroke={5} color={pct >= 100 ? colors.teal : colors.yellow}>
            <Avatar uri={user.avatarUrl} name={user.name} size={66} />
          </ProgressRing>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="h2" color={colors.white} numberOfLines={1}>
              {user.name}
            </Text>
            <Text variant="small" color="rgba(255,255,255,0.7)" numberOfLines={1}>
              {user.email}
            </Text>
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
              <Badge label={pct >= 100 ? 'Profile complete' : `${pct}% complete`} tone={pct >= 100 ? 'teal' : 'yellow'} />
              {user.organizerName ? <Badge label={user.organizerName} tone="neutral" /> : null}
              {user.role === 'admin' ? <Badge label="Admin" tone="teal" /> : null}
              {user.isDemo ? <Badge label="Demo account" tone="neutral" /> : null}
            </View>
          </View>
          <Ionicons name="create-outline" size={20} color="rgba(255,255,255,0.75)" />
        </View>
      </PressableScale>
    </FadeIn>
  );
}

function CompleteCard({ user }: { user: User }) {
  const pct = user.profileCompletion ?? profileCompletion(user);
  if (pct >= 100) return null;
  const todo = missing(user);
  const list = todo.length > 2 ? `${todo.slice(0, 2).join(', ')} and ${todo.length - 2} more` : todo.join(' and ');
  return (
    <FadeIn index={1}>
      <View style={{ marginTop: space(4), padding: space(4), borderRadius: radius.lg, backgroundColor: colors.yellowSoft, borderWidth: 1, borderColor: '#FFE29A', gap: space(3) }}>
        <View style={{ flexDirection: 'row', gap: space(3), alignItems: 'center' }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="sparkles" size={20} color={colors.black} />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="bodyBold">Complete your profile</Text>
            <Text variant="small" color={colors.ink2}>
              Add {list} to get picks that fit you.
            </Text>
          </View>
        </View>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.08)', overflow: 'hidden' }}>
          <View style={{ width: `${pct}%`, height: 6, borderRadius: 3, backgroundColor: colors.black }} />
        </View>
        <Button title="Finish profile" kind="primary" size="sm" icon="arrow-forward" onPress={() => router.push('/profile/edit')} style={{ alignSelf: 'flex-start' }} />
      </View>
    </FadeIn>
  );
}

export default function Account() {
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const { unread } = useNotifications();
  const { supportUnread } = useRealtime();
  const org = useOrg();
  const r = useResponsive();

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
    <ScrollView
      style={{ backgroundColor: colors.white }}
      contentContainerStyle={{ padding: r.gutter, paddingTop: insets.top + space(3), paddingBottom: space(12), width: '100%', maxWidth: r.readable, alignSelf: 'center' }}
    >
      <Text variant="h1" accessibilityRole="header">
        Account
      </Text>
      <View style={{ marginTop: space(4) }}>
        <VerifyBanner />
      </View>
      <ProfileHeader user={user} />
      <CompleteCard user={user} />

      <View style={{ marginTop: space(6) }}>
        <Text variant="eyebrow" color={colors.ink3}>
          Your stuff
        </Text>
        <Row icon="person-outline" label="Edit profile" onPress={() => router.push('/profile/edit')} />
        <Divider />
        <Row icon="notifications-outline" label="Notifications" count={unread} onPress={() => router.push('/notifications')} />
        <Divider />
        <Row icon="people-outline" label="Following" onPress={() => router.push('/following')} />
        <Divider />
        <Row icon="ticket-outline" label="My tickets" onPress={() => router.push('/tickets')} />
        <Divider />
        <Row icon="heart-outline" label="Liked events" onPress={() => router.push('/likes')} />
      </View>

      {org.current || user.organizerName ? (
        <View style={{ marginTop: space(6) }}>
          <Text variant="eyebrow" color={colors.ink3}>
            Organizer
          </Text>
          {org.notice ? (
            <View style={{ marginTop: space(3) }}>
              <Notice tone="warning">{org.notice}</Notice>
            </View>
          ) : null}
          {org.current && (org.orgs.length > 1 || org.current.role !== 'owner') ? (
            <View style={{ marginTop: space(3) }}>
              <OrgSwitcher />
            </View>
          ) : null}
          {org.isDoorStaff ? (
            <Row icon="scan" label="Scan tickets" detail="Door check-in" tint={colors.yellow} onPress={() => router.push('/organizer')} />
          ) : (
            <>
              <Row icon="scan" label="Organizer tools" detail={org.can('checkin') ? 'Check-in' : undefined} tint={colors.yellow} onPress={() => router.push('/organizer')} />
              <Divider />
              <Row icon="open-outline" label="Organizer dashboard" onPress={() => WebBrowser.openBrowserAsync(SITE.replace('://', '://organizer.'))} />
            </>
          )}
        </View>
      ) : (
        <View style={{ marginTop: space(6) }}>
          <Text variant="eyebrow" color={colors.ink3}>
            Host
          </Text>
          {org.notice ? (
            <View style={{ marginVertical: space(3) }}>
              <Notice tone="warning">{org.notice}</Notice>
            </View>
          ) : null}
          <Row icon="megaphone-outline" label="Host your own event" tint={colors.yellow} onPress={() => WebBrowser.openBrowserAsync(SITE.replace('://', '://organizer.'))} />
        </View>
      )}

      <View style={{ marginTop: space(6) }}>
        <Text variant="eyebrow" color={colors.ink3}>
          Support
        </Text>
        <Row icon="help-buoy-outline" label="Help & support" tint={colors.tealSoft} count={supportUnread} onPress={() => router.push('/help')} />
        <Divider />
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
