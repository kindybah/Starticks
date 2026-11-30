import { router } from 'expo-router';
import { View } from 'react-native';
import type { OrgMembership } from '@starticks/shared';
import { roleName, useT } from '../lib/i18n';
import { PressableScale } from '../lib/motion';
import { useOrg } from '../lib/org';
import { colors, radius, space } from '../lib/theme';
import { Avatar } from './community';
import { Ionicons, Text } from './ui';

/** Logo, name and the user's role in an organizer account. */
export function OrgIdentity({ org, dark, size = 44 }: { org: OrgMembership; dark?: boolean; size?: number }) {
  const t = useT();
  const scoped = org.role === 'box_office' && org.eventIds?.length;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space(3),
        flex: 1,
        minWidth: 0,
      }}
    >
      <Avatar uri={org.logoUrl} name={org.orgName} size={size} square bg={dark ? colors.yellow : colors.black} fg={dark ? colors.black : colors.yellow} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="bodyBold" color={dark ? colors.white : colors.ink} numberOfLines={1}>
          {org.orgName}
        </Text>
        <Text variant="caption" color={dark ? 'rgba(255,255,255,0.7)' : colors.ink3} numberOfLines={1}>
          {org.role === 'owner' ? t('orgs.ownerLine') : roleName(org.role)}
          {scoped ? ` · ${t('search.events', { count: org.eventIds!.length })}` : ''}
        </Text>
      </View>
    </View>
  );
}

/** The current organizer account; opens the switcher when the user can act for more than one. */
export function OrgSwitcher({ dark }: { dark?: boolean }) {
  const { current, orgs } = useOrg();
  const t = useT();
  if (!current) return null;
  const many = orgs.length > 1;
  return (
    <PressableScale
      onPress={many ? () => router.push('/organizer/switch') : undefined}
      disabled={!many}
      scaleTo={0.98}
      hapticOnPress="tap"
      accessibilityRole={many ? 'button' : undefined}
      accessibilityLabel={`${t('orgs.actingFor', { name: current.orgName, role: roleName(current.role) })}${many ? `. ${t('orgs.switchA11y')}` : ''}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space(2),
        padding: space(3),
        borderRadius: radius.lg,
        backgroundColor: dark ? 'rgba(255,255,255,0.08)' : colors.white,
        borderWidth: dark ? 0 : 1,
        borderColor: colors.line,
      }}
    >
      <OrgIdentity org={current} dark={dark} />
      {many ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 10,
            height: 30,
            borderRadius: radius.pill,
            backgroundColor: dark ? colors.yellow : colors.surface2,
          }}
        >
          <Ionicons name="swap-horizontal" size={14} color={colors.black} />
          <Text variant="smallBold">{t('orgs.switch')}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
}
