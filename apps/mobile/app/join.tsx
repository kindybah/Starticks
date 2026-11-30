import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '@starticks/client';
import { ORG_ROLES, type OrgMembership } from '@starticks/shared';
import { AuthForm } from '../src/components/AuthForm';
import { Avatar } from '../src/components/community';
import { OrgIdentity } from '../src/components/OrgSwitcher';
import { Button, EmptyState, Ionicons, Notice, Skeleton, Text } from '../src/components/ui';
import { VerifyEmailPanel } from '../src/components/VerifyEmail';
import { api } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { useAsync } from '../src/lib/hooks';
import { FadeIn, PopIn, haptic, useResponsive } from '../src/lib/motion';
import { useOrg } from '../src/lib/org';
import { colors, radius, space } from '../src/lib/theme';

/**
 * Accept an organizer team invite. Opened by starticks://join?token=…, /join?token=… links and team_invite
 * notifications: preview → sign in / sign up with the invited email → confirm email → accept → switch to that org.
 */
export default function JoinTeam() {
  const { token: raw } = useLocalSearchParams<{ token?: string | string[] }>();
  const token = (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? '';
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const { user, logout } = useAuth();
  const org = useOrg();
  const invite = useAsync(() => (token ? api.invitePreview(token) : Promise.reject(new ApiError(404, 'missing'))), [token]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [expiredOnAccept, setExpiredOnAccept] = useState(false);
  const [joined, setJoined] = useState<OrgMembership>();

  const wrap = (children: React.ReactNode) => (
    <ScrollView
      style={{ backgroundColor: colors.surface2 }}
      contentContainerStyle={{
        padding: r.gutter,
        paddingBottom: insets.bottom + space(10),
        gap: space(4),
        width: '100%',
        maxWidth: 560,
        alignSelf: 'center',
      }}
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title: 'Join a team' }} />
      {children}
    </ScrollView>
  );

  if (!token || (invite.error && !invite.data))
    return wrap(
      <EmptyState
        icon="link-outline"
        title="This invite isn’t valid any more"
        body={
          !token
            ? 'The link is missing its invite code. Open the link from your invite email again.'
            : invite.error instanceof ApiError && invite.error.status === 404
              ? 'It may have been used already or withdrawn. Ask the person who invited you for a new one.'
              : (invite.error?.message ?? '')
        }
        action={
          invite.error instanceof ApiError && invite.error.status === 0 ? (
            <Button title="Try again" kind="secondary" onPress={invite.reload} />
          ) : (
            <Button title="Go home" kind="secondary" onPress={() => router.replace('/')} />
          )
        }
      />,
    );

  if (invite.loading || !invite.data)
    return wrap(
      <>
        <Skeleton h={220} r={radius.xl} />
        <Skeleton h={160} r={radius.xl} />
      </>,
    );

  const inv = invite.data;
  const role = ORG_ROLES.find((x) => x.id === inv.role);
  const expired = inv.expired || expiredOnAccept;
  const emailMatches = !!user && user.email.toLowerCase() === inv.email.toLowerCase();

  const accept = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const m = await api.acceptInvite(token);
      haptic.success();
      await org.refresh(m.orgId);
      setJoined(m);
    } catch (e) {
      haptic.error();
      if (e instanceof ApiError && e.status === 410) setExpiredOnAccept(true);
      else setError(e instanceof ApiError ? e.message : 'Couldn’t accept the invite. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (joined)
    return wrap(
      <PopIn>
        <View
          style={{
            backgroundColor: colors.white,
            borderRadius: radius.xl,
            padding: space(6),
            gap: space(4),
            alignItems: 'center',
          }}
        >
          <View
            style={{
              width: 72,
              height: 72,
              borderRadius: 36,
              backgroundColor: colors.teal,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="checkmark" size={40} color={colors.black} />
          </View>
          <Text variant="h1" style={{ textAlign: 'center' }}>
            You’re on the team
          </Text>
          <View
            style={{
              alignSelf: 'stretch',
              padding: space(3),
              borderRadius: radius.lg,
              backgroundColor: colors.surface2,
            }}
          >
            <OrgIdentity org={joined} />
          </View>
          <Text color={colors.ink3} style={{ textAlign: 'center' }}>
            {joined.role === 'box_office' ? 'Open the scanner to check guests in at the door.' : 'You can now work in this organizer account. Switch accounts any time from your Account tab.'}
          </Text>
          <Button
            title={joined.role === 'box_office' ? 'Start scanning' : 'Open organizer tools'}
            icon={joined.role === 'box_office' ? 'scan' : 'arrow-forward'}
            kind="accent"
            size="lg"
            style={{ alignSelf: 'stretch' }}
            onPress={() => router.replace('/organizer')}
          />
        </View>
      </PopIn>,
    );

  return wrap(
    <>
      <FadeIn>
        <View
          style={{
            backgroundColor: colors.black,
            borderRadius: radius.xl,
            padding: space(5),
            gap: space(4),
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              position: 'absolute',
              right: -50,
              top: -50,
              width: 160,
              height: 160,
              borderRadius: 80,
              borderWidth: 24,
              borderColor: colors.yellow,
              opacity: 0.16,
            }}
          />
          <Avatar uri={inv.orgLogoUrl} name={inv.orgName} size={64} square bg={colors.yellow} fg={colors.black} />
          <View style={{ gap: 4 }}>
            <Text variant="eyebrow" color={colors.yellow}>
              Team invite
            </Text>
            <Text variant="h1" color={colors.white}>
              Join {inv.orgName}
            </Text>
            <Text variant="small" color="rgba(255,255,255,0.72)">
              Invited by {inv.invitedBy}{'\n'}Sent to {inv.email}
            </Text>
          </View>
          <View
            style={{
              padding: space(3),
              borderRadius: radius.lg,
              backgroundColor: 'rgba(255,255,255,0.08)',
              gap: 4,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name={inv.role === 'box_office' ? 'scan' : 'people'} size={16} color={colors.yellow} />
              <Text variant="bodyBold" color={colors.white}>
                {inv.roleLabel}
              </Text>
            </View>
            {role ? (
              <Text variant="small" color="rgba(255,255,255,0.72)">
                {role.description}
              </Text>
            ) : null}
          </View>
        </View>
      </FadeIn>

      <FadeIn index={1}>
        <View
          style={{
            backgroundColor: colors.white,
            borderRadius: radius.xl,
            padding: space(5),
            gap: space(4),
          }}
        >
          {expired ? (
            <>
              <Notice tone="error">This invite has expired. Ask {inv.invitedBy} to send you a new one.</Notice>
              <Button title="Go home" kind="secondary" onPress={() => router.replace('/')} />
            </>
          ) : !user ? (
            <>
              <View style={{ gap: 4 }}>
                <Text variant="h3">Sign in to accept</Text>
                <Text variant="small" color={colors.ink3}>
                  Use {inv.email}, the address this invite was sent to. New to Starticks? Create an account with it.
                </Text>
              </View>
              <AuthForm compact verifyInline initialEmail={inv.email} initialMode="signup" />
            </>
          ) : !emailMatches ? (
            <>
              <Notice tone="warning">
                This invite is for {inv.email}, but you’re signed in as {user.email}. Log out and sign in with {inv.email} to accept.
              </Notice>
              <Button title="Log out and switch account" accessibilityLabel={`Log out and sign in as ${inv.email}`} icon="log-out-outline" kind="primary" size="lg" onPress={logout} />
            </>
          ) : user.emailVerified === false ? (
            <>
              <Text variant="small" color={colors.ink3}>
                Confirm your email first, then accept the invite.
              </Text>
              <VerifyEmailPanel compact />
            </>
          ) : (
            <>
              <View style={{ gap: 4 }}>
                <Text variant="h3">Ready to join</Text>
                <Text variant="small" color={colors.ink3}>
                  Signed in as {user.email}.
                </Text>
              </View>
              {error ? <Notice tone="error">{error}</Notice> : null}
              <Button title="Accept invite" accessibilityLabel={`Accept invite and join ${inv.orgName}`} kind="accent" size="lg" icon="checkmark" loading={busy} onPress={accept} />
              <Button title="Not now" kind="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
            </>
          )}
        </View>
      </FadeIn>
    </>,
  );
}
