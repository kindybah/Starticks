import { router } from 'expo-router';
import { View } from 'react-native';
import { PressableScale } from '../lib/motion';
import { formatCardDate, priceLabel, type PublicEvent } from '@starticks/shared';
import { colors, fonts, radius, space } from '../lib/theme';
import { Badge, Cover, IconButton, Skeleton, Text } from './ui';

export function priceText(e: PublicEvent) {
  return priceLabel(e.minPrice, e.maxPrice, e.currency);
}

export function whereText(e: Pick<PublicEvent, 'format' | 'venue'>) {
  return e.format === 'online' ? 'Online event' : [e.venue?.name, e.venue?.city].filter(Boolean).join(' · ');
}

function almostFull(e: PublicEvent) {
  const cap = e.tiers.reduce((n, t) => n + t.capacity, 0);
  const sold = e.tiers.reduce((n, t) => n + t.sold, 0);
  return !e.soldOut && cap > 0 && sold / cap >= 0.8;
}

/** Vertical card for lists and grids. */
export function EventCard({ event, liked, onToggleLike, width }: { event: PublicEvent; liked?: boolean; onToggleLike?: () => void; width?: number }) {
  return (
    <PressableScale
      onPress={() => router.push(`/event/${event.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${formatCardDate(event.startsAt, event.timezone)}, ${priceText(event)}`}
      scaleTo={0.975}
      style={{ width }}
    >
      <Cover uri={event.coverUrl} seed={event.id}>
        <View style={{ position: 'absolute', top: 10, left: 10, flexDirection: 'row', gap: 6 }}>
          {event.soldOut ? <Badge label="Sold out" tone="dark" /> : almostFull(event) ? <Badge label="Almost full" tone="yellow" /> : null}
        </View>
        {onToggleLike ? (
          <View style={{ position: 'absolute', right: 10, bottom: 10 }}>
            <IconButton icon={liked ? 'heart' : 'heart-outline'} color={liked ? colors.like : colors.black} onPress={onToggleLike} label={liked ? 'Remove from likes' : 'Save to likes'} size={38} />
          </View>
        ) : null}
      </Cover>
      <View style={{ paddingTop: space(3), gap: 3 }}>
        <Text variant="h3" numberOfLines={2}>
          {event.title}
        </Text>
        <Text variant="smallBold" color={colors.tealInk}>
          {formatCardDate(event.startsAt, event.timezone)}
        </Text>
        <Text variant="small" color={colors.ink3} numberOfLines={1}>
          {whereText(event)}
        </Text>
        <Text variant="smallBold" color={priceText(event) === 'Free' ? colors.success : colors.ink}>
          {priceText(event)}
        </Text>
      </View>
    </PressableScale>
  );
}

/** Compact horizontal row for search results and likes. */
export function EventRow({ event }: { event: PublicEvent }) {
  return (
    <PressableScale
      onPress={() => router.push(`/event/${event.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${formatCardDate(event.startsAt, event.timezone)}`}
      scaleTo={0.98}
      style={{ flexDirection: 'row', gap: space(3), paddingVertical: space(3) }}
    >
      <Cover uri={event.coverUrl} seed={event.id} ratio={1} radius={radius.md} style={{ width: 92 }} />
      <View style={{ flex: 1, gap: 3, justifyContent: 'center' }}>
        <Text variant="smallBold" color={colors.tealInk}>
          {formatCardDate(event.startsAt, event.timezone)}
        </Text>
        <Text variant="h3" numberOfLines={2} style={{ fontSize: 16 }}>
          {event.title}
        </Text>
        <Text variant="small" color={colors.ink3} numberOfLines={1}>
          {whereText(event)}
        </Text>
        <Text variant="smallBold" style={{ fontFamily: fonts.bold }}>
          {event.soldOut ? 'Sold out' : priceText(event)}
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
