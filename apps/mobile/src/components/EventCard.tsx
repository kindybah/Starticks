import { router } from 'expo-router';
import { View } from 'react-native';
import { PressableScale } from '../lib/motion';
import { formatCardDate, priceLabel, type PublicEvent, type SponsoredUnit } from '@starticks/shared';
import { openSponsored } from '../lib/ads';
import { tr, useT } from '../lib/i18n';
import { colors, fonts, radius, space } from '../lib/theme';
import { Badge, Cover, IconButton, Skeleton, Text } from './ui';

export function priceText(e: PublicEvent) {
  return priceLabel(e.minPrice, e.maxPrice, e.currency);
}

export function whereText(e: Pick<PublicEvent, 'format' | 'venue'>) {
  return e.format === 'online' ? tr('event.online') : [e.venue?.name, e.venue?.city].filter(Boolean).join(' · ');
}

function almostFull(e: PublicEvent) {
  const cap = e.tiers.reduce((n, t) => n + t.capacity, 0);
  const sold = e.tiers.reduce((n, t) => n + t.sold, 0);
  return !e.soldOut && cap > 0 && sold / cap >= 0.8;
}

/** Always-visible "Sponsored" label shown next to a sponsored card's title (docs/ADS.md §1.1). */
export function SponsoredLabel() {
  useT();
  return (
    <View
      style={{ alignSelf: 'flex-start', marginTop: 1, paddingHorizontal: 8, height: 20, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.yellow, backgroundColor: colors.yellowSoft, justifyContent: 'center' }}
    >
      <Text style={{ fontFamily: fonts.bold, fontSize: 12, lineHeight: 16, color: colors.ink }}>{tr('ads.sponsored')}</Text>
    </View>
  );
}

/**
 * Title with the "Sponsored" label beside it (sponsored cards only). Creative headlines are ≤40 characters, so three
 * lines always fit the whole headline next to the label in narrow rows.
 */
function Title({ title, sponsored, size }: { title: string; sponsored: boolean; size?: number }) {
  const text = (
    <Text variant="h3" numberOfLines={sponsored ? 3 : 2} style={[size ? { fontSize: size } : null, sponsored ? { flex: 1 } : null]}>
      {title}
    </Text>
  );
  if (!sponsored) return text;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
      {text}
      <SponsoredLabel />
    </View>
  );
}

/** Screen-reader text: sponsored cards start with "Sponsored". */
const a11y = (title: string, e: PublicEvent, sponsored?: SponsoredUnit) =>
  `${sponsored ? `${tr('ads.sponsored')}. ` : ''}${title}, ${formatCardDate(e.startsAt, e.timezone)}, ${e.soldOut ? tr('event.soldOut') : priceText(e)}`;

/**
 * Vertical card for lists and grids. With `sponsored`, the tap goes through the signed click URL (recorded server-side)
 * and the approved creative's headline/image are used.
 */
export function EventCard({ event, liked, onToggleLike, width, sponsored }: { event: PublicEvent; liked?: boolean; onToggleLike?: () => void; width?: number; sponsored?: SponsoredUnit }) {
  const t = useT();
  const title = sponsored?.creative.headline || event.title;
  return (
    <PressableScale
      onPress={() => (sponsored ? void openSponsored(sponsored) : router.push(`/event/${event.id}`))}
      accessibilityRole="button"
      accessibilityLabel={a11y(title, event, sponsored)}
      scaleTo={0.975}
      style={{ width }}
    >
      <Cover uri={sponsored?.creative.imageUrl || event.coverUrl} seed={event.id}>
        <View style={{ position: 'absolute', top: 10, left: 10, flexDirection: 'row', gap: 6 }}>
          {event.soldOut ? <Badge label={t('event.soldOut')} tone="dark" /> : almostFull(event) ? <Badge label={t('event.almostFull')} tone="yellow" /> : null}
        </View>
        {onToggleLike ? (
          <View style={{ position: 'absolute', right: 10, bottom: 10 }}>
            <IconButton icon={liked ? 'heart' : 'heart-outline'} color={liked ? colors.like : colors.black} onPress={onToggleLike} label={liked ? t('likes.remove') : t('likes.save')} size={38} />
          </View>
        ) : null}
      </Cover>
      <View style={{ paddingTop: space(3), gap: 3 }}>
        <Title title={title} sponsored={!!sponsored} />
        <Text variant="smallBold" color={colors.tealInk}>
          {formatCardDate(event.startsAt, event.timezone)}
        </Text>
        <Text variant="small" color={colors.ink3} numberOfLines={1}>
          {whereText(event)}
        </Text>
        <Text variant="smallBold" color={event.maxPrice === 0 ? colors.success : colors.ink}>
          {priceText(event)}
        </Text>
      </View>
    </PressableScale>
  );
}

/** Compact horizontal row for search results and likes. */
export function EventRow({ event, sponsored }: { event: PublicEvent; sponsored?: SponsoredUnit }) {
  const t = useT();
  const title = sponsored?.creative.headline || event.title;
  return (
    <PressableScale
      onPress={() => (sponsored ? void openSponsored(sponsored) : router.push(`/event/${event.id}`))}
      accessibilityRole="button"
      accessibilityLabel={sponsored ? a11y(title, event, sponsored) : `${event.title}, ${formatCardDate(event.startsAt, event.timezone)}`}
      scaleTo={0.98}
      style={{ flexDirection: 'row', gap: space(3), paddingVertical: space(3) }}
    >
      <Cover uri={sponsored?.creative.imageUrl || event.coverUrl} seed={event.id} ratio={1} radius={radius.md} style={{ width: 92 }} />
      <View style={{ flex: 1, gap: 3, justifyContent: 'center' }}>
        <Text variant="smallBold" color={colors.tealInk}>
          {formatCardDate(event.startsAt, event.timezone)}
        </Text>
        <Title title={title} sponsored={!!sponsored} size={16} />
        <Text variant="small" color={colors.ink3} numberOfLines={1}>
          {whereText(event)}
        </Text>
        <Text variant="smallBold" style={{ fontFamily: fonts.bold }}>
          {event.soldOut ? t('event.soldOut') : priceText(event)}
        </Text>
      </View>
    </PressableScale>
  );
}

export function EventCardSkeleton({ width }: { width?: number }) {
  return (
    <View style={{ width, gap: 8 }}>
      <View style={{ aspectRatio: 2, borderRadius: radius.lg, backgroundColor: colors.surface3 }} />
      <Skeleton h={18} w="80%" />
      <Skeleton h={14} w="50%" />
      <Skeleton h={14} w="60%" />
    </View>
  );
}

export function EventRowSkeleton() {
  return (
    <View style={{ flexDirection: 'row', gap: space(3), paddingVertical: space(3) }}>
      <Skeleton h={92} w={92} r={radius.md} />
      <View style={{ flex: 1, gap: 8, justifyContent: 'center' }}>
        <Skeleton h={12} w="40%" />
        <Skeleton h={16} w="85%" />
        <Skeleton h={12} w="55%" />
      </View>
    </View>
  );
}
