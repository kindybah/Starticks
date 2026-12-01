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
import { tr, useT } from '../../src/lib/i18n';
import { LanguageRow } from '../../src/components/LanguagePicker';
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
  const t = useT();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count ? `${label}, ${t('account.unread', { count })}` : detail ? `${label}, ${detail}` : label}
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
  if (!u.avatarUrl) out.push(tr('account.missing.photo'));
  if (!u.phone) out.push(tr('account.missing.phone'));
  if (!u.bio) out.push(tr('account.missing.bio'));
  if (!u.city) out.push(tr('account.missing.city'));
  if (!u.birthday) out.push(tr('account.missing.birthday'));
  if (!u.interests?.length) out.push(tr('account.missing.interests'));
  if (u.emailVerified === false) out.push(tr('account.missing.email'));
  return out;
}

function ProfileHeader({ user }: { user: User }) {
  const t = useT();
  const pct = user.profileCompletion ?? profileCompletion(user);
  return (
    <FadeIn>
      <PressableScale
        onPress={() => router.push('/profile/edit')}
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityLabel={t('account.profileA11y', { name: user.name, pct })}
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
              <Badge label={pct >= 100 ? t('account.profileComplete') : t('account.pctComplete', { pct })} tone={pct >= 100 ? 'teal' : 'yellow'} />
              {user.organizerName ? <Badge label={user.organizerName} tone="neutral" /> : null}
              {user.role === 'admin' ? <Badge label={t('account.admin')} tone="teal" /> : null}
              {user.isDemo ? <Badge label={t('account.demo')} tone="neutral" /> : null}
            </View>
          </View>
          <Ionicons name="create-outline" size={20} color="rgba(255,255,255,0.75)" />
        </View>
      </PressableScale>
    </FadeIn>
  );
}

function CompleteCard({ user }: { user: User }) {
  const t = useT();
  const pct = user.profileCompletion ?? profileCompletion(user);
  if (pct >= 100) return null;
  const todo = missing(user);
  const list = todo.length > 2 ? t('account.andMore', { items: todo.slice(0, 2).join(', '), count: todo.length - 2 }) : todo.join(` ${t('account.and')} `);
  return (
    <FadeIn index={1}>
      <View style={{ marginTop: space(4), padding: space(4), borderRadius: radius.lg, backgroundColor: colors.yellowSoft, borderWidth: 1, borderColor: '#FFE29A', gap: space(3) }}>
        <View style={{ flexDirection: 'row', gap: space(3), alignItems: 'center' }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="sparkles" size={20} color={colors.black} />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="bodyBold">{t('account.completeTitle')}</Text>
            <Text variant="small" color={colors.ink2}>
              {t('account.completeBody', { list })}
            </Text>
          </View>
        </View>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.08)', overflow: 'hidden' }}>
          <View style={{ width: `${pct}%`, height: 6, borderRadius: 3, backgroundColor: colors.black }} />
        </View>
        <Button title={t('account.finishProfile')} kind="primary" size="sm" icon="arrow-forward" onPress={() => router.push('/profile/edit')} style={{ alignSelf: 'flex-start' }} />
      </View>
    </FadeIn>
  );
}

export default function Account() {
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const t = useT();
  const { unread } = useNotifications();
  const { supportUnread } = useRealtime();
  const org = useOrg();
  const r = useResponsive();

  if (!user)
    return (
      <ScrollView contentContainerStyle={{ padding: space(5), paddingTop: insets.top + space(8) }} keyboardShouldPersistTaps="handled">
        <AuthForm />
        <View style={{ marginTop: space(8) }}>
          <Text variant="eyebrow" color={colors.ink3}>
            {t('account.settings')}
          </Text>
          <LanguageRow />
        </View>
      </ScrollView>
    );

  const confirmLogout = () => {
    if (Platform.OS === 'web') return logout();
    Alert.alert(t('account.logoutTitle'), t('account.logoutBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('account.logout'), style: 'destructive', onPress: logout },
    ]);
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.white }}
      contentContainerStyle={{ padding: r.gutter, paddingTop: insets.top + space(3), paddingBottom: space(12), width: '100%', maxWidth: r.readable, alignSelf: 'center' }}
    >
      <Text variant="h1" accessibilityRole="header">
        {t('tabs.account')}
      </Text>
      <View style={{ marginTop: space(4) }}>
        <VerifyBanner />
      </View>
      <ProfileHeader user={user} />
      <CompleteCard user={user} />

      <View style={{ marginTop: space(6) }}>
        <Text variant="eyebrow" color={colors.ink3}>
          {t('account.yourStuff')}
        </Text>
        <Row icon="person-outline" label={t('account.editProfile')} onPress={() => router.push('/profile/edit')} />
        <Divider />
        <Row icon="notifications-outline" label={t('account.notifications')} count={unread} onPress={() => router.push('/notifications')} />
        <Divider />
        <Row icon="people-outline" label={t('account.following')} onPress={() => router.push('/following')} />
        <Divider />
        <Row icon="ticket-outline" label={t('account.myTickets')} onPress={() => router.push('/tickets')} />
        <Divider />
        <Row icon="heart-outline" label={t('account.likedEvents')} onPress={() => router.push('/likes')} />
        <Divider />
        <Row icon="ban-outline" label={t('account.blocked')} onPress={() => router.push('/blocked')} />
      </View>

      {org.current || user.organizerName ? (
        <View style={{ marginTop: space(6) }}>
          <Text variant="eyebrow" color={colors.ink3}>
            {t('account.organizer')}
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
            <Row icon="scan" label={t('account.scanTickets')} detail={t('account.doorCheckin')} tint={colors.yellow} onPress={() => router.push('/organizer')} />
          ) : (
            <>
              <Row icon="scan" label={t('account.organizerTools')} detail={org.can('checkin') ? t('account.checkin') : undefined} tint={colors.yellow} onPress={() => router.push('/organizer')} />
              <Divider />
              <Row icon="open-outline" label={t('account.organizerDashboard')} onPress={() => WebBrowser.openBrowserAsync(SITE.replace('://', '://organizer.'))} />
            </>
          )}
        </View>
      ) : (
        <View style={{ marginTop: space(6) }}>
          <Text variant="eyebrow" color={colors.ink3}>
            {t('account.host')}
          </Text>
          {org.notice ? (
            <View style={{ marginVertical: space(3) }}>
              <Notice tone="warning">{org.notice}</Notice>
            </View>
          ) : null}
          <Row icon="megaphone-outline" label={t('account.hostEvent')} tint={colors.yellow} onPress={() => WebBrowser.openBrowserAsync(SITE.replace('://', '://organizer.'))} />
        </View>
      )}

      <View style={{ marginTop: space(6) }}>
        <Text variant="eyebrow" color={colors.ink3}>
          {t('account.settings')}
        </Text>
        <LanguageRow />
      </View>

      <View style={{ marginTop: space(6) }}>
        <Text variant="eyebrow" color={colors.ink3}>
          {t('account.support')}
        </Text>
        <Row icon="help-buoy-outline" label={t('account.help')} tint={colors.tealSoft} count={supportUnread} onPress={() => router.push('/help')} />
        <Divider />
        <Row icon="globe-outline" label={t('account.web')} onPress={() => WebBrowser.openBrowserAsync(SITE)} />
        <Divider />
        <Row icon="shield-checkmark-outline" label={t('account.privacy')} onPress={() => WebBrowser.openBrowserAsync(`${SITE}/privacy`)} />
        <Divider />
        <Row icon="document-text-outline" label={t('account.terms')} onPress={() => WebBrowser.openBrowserAsync(`${SITE}/terms`)} />
        <Divider />
        <Row icon="log-out-outline" label={t('account.logout')} onPress={confirmLogout} />
        <Divider />
        <Row icon="trash-outline" label={t('account.delete')} tint={colors.danger} onPress={() => router.push('/delete-account')} />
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
