import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, View } from 'react-native';
import { ApiError } from '@starticks/client';
import type { OrgMembership } from '@starticks/shared';
import { OrgIdentity } from '../../src/components/OrgSwitcher';
import { EmptyState, Ionicons, Notice, Text } from '../../src/components/ui';
import { haptic } from '../../src/lib/motion';
import { useOrg } from '../../src/lib/org';
import { colors, radius, space } from '../../src/lib/theme';

/** Picks which organizer account the organizer screens act for. Remembered on this device. */
export default function SwitchOrg() {
  const { orgs, current, switchOrg, leave, ready } = useOrg();
  const [error, setError] = useState<string>();

  const pick = async (o: OrgMembership) => {
    haptic.light();
    await switchOrg(o.orgId);
    if (router.canGoBack()) router.back();
    else router.replace('/organizer');
  };

  const confirmLeave = (o: OrgMembership) => {
    const go = async () => {
      setError(undefined);
      try {
        await leave(o.orgId);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Couldn’t leave the team. Try again.');
      }
    };
    if (Platform.OS === 'web') return void go();
    Alert.alert(`Leave ${o.orgName}?`, 'You’ll lose access to its organizer tools until you’re invited again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Leave team', style: 'destructive', onPress: go },
    ]);
  };

  if (ready && !orgs.length) return <EmptyState icon="people-outline" title="No organizer accounts" body="When someone invites you to their team, it shows up here." />;

  return (
    <ScrollView style={{ backgroundColor: colors.surface2 }} contentContainerStyle={{ padding: space(5), gap: space(3) }}>
      <Text variant="small" color={colors.ink3}>
        Choose which organizer account to work in. Your choice is remembered on this device.
      </Text>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {orgs.map((o) => {
        const active = o.orgId === current?.orgId;
        return (
          <View
            key={o.orgId}
            style={{
              borderRadius: radius.lg,
              backgroundColor: colors.white,
              borderWidth: 2,
              borderColor: active ? colors.black : 'transparent',
              overflow: 'hidden',
            }}
          >
            <Pressable
              onPress={() => pick(o)}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={`${o.orgName}, ${o.role === 'owner' ? 'your account' : o.role}`}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: space(3),
                padding: space(4),
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <OrgIdentity org={o} size={48} />
              <Ionicons name={active ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={active ? colors.black : colors.ink3} />
            </Pressable>
            {o.role !== 'owner' ? (
              <Pressable
                onPress={() => confirmLeave(o)}
                accessibilityRole="button"
                accessibilityLabel={`Leave ${o.orgName}`}
                style={({ pressed }) => ({
                  borderTopWidth: 1,
                  borderTopColor: colors.line,
                  paddingVertical: space(3),
                  paddingHorizontal: space(4),
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Text variant="smallBold" color={colors.danger}>
                  Leave team
                </Text>
              </Pressable>
            ) : null}
          </View>
        );
      })}
    </ScrollView>
  );
}
