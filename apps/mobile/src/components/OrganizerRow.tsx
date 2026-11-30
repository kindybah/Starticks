import { router } from 'expo-router';
import { View } from 'react-native';
import type { PublicOrganizer } from '@starticks/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useT } from '../lib/i18n';
import { useAsync } from '../lib/hooks';
import { PressableScale } from '../lib/motion';
import { colors, radius, space } from '../lib/theme';
import { Avatar, FollowButton, VerifiedBadge, followersText } from './community';
import { Text } from './ui';

/**
 * "Organized by" card on the event page: logo, name, verified badge, rating and a Follow button. Shows the name
 * straight away and fills in the rest when the organizer page loads (it falls back quietly if that fails).
 */
export function OrganizerRow({ organizerId, organizerName }: { organizerId: string; organizerName: string }) {
  const { user } = useAuth();
  const t = useT();
  const res = useAsync<PublicOrganizer | null>(() => api.organizerPage(organizerId).then((p) => p.organizer).catch(() => null), [organizerId, user?.id]);
  const o = res.data;
  const self = user?.id === organizerId;
  const meta = o
    ? [o.rating.count ? `★ ${o.rating.average.toFixed(1)} (${o.rating.count})` : null, followersText(o.followers)].filter(Boolean).join(' · ')
    : t('account.organizer');
  const open = () => router.push(`/o/${organizerId}`);

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3), borderRadius: radius.lg, backgroundColor: colors.surface2, marginTop: space(2) }}>
      <PressableScale onPress={open} scaleTo={0.98} accessibilityRole="link" accessibilityLabel={`${t('org.organizedBy')} ${organizerName}${o?.verified ? `, ${t('org.verifiedLower')}` : ''}. ${meta}. ${t('org.openPage')}`} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 48 }}>
        <Avatar uri={o?.logoUrl} name={organizerName} size={48} square bg={colors.black} fg={colors.yellow} />
        <View style={{ flex: 1, gap: 1 }}>
          <Text variant="caption" color={colors.ink3}>
            {t('org.organizedBy')}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text variant="bodyBold" numberOfLines={1} style={{ flexShrink: 1 }}>
              {organizerName}
            </Text>
            {o?.verified ? <VerifiedBadge size={15} /> : null}
          </View>
          <Text variant="caption" color={colors.ink3} numberOfLines={1}>
            {meta}
          </Text>
        </View>
      </PressableScale>
      {o && !self ? (
        <FollowButton
          size="sm"
          organizerId={organizerId}
          following={!!o.viewer?.following}
          onChange={(f, n) => res.setData((d) => (d ? { ...d, followers: n ?? Math.max(0, d.followers + (f === !!d.viewer?.following ? 0 : f ? 1 : -1)), viewer: { canRate: false, ...d.viewer, following: f } } : d))}
        />
      ) : null}
    </View>
  );
}
