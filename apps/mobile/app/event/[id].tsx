import { router, useLocalSearchParams } from 'expo-router';
import { useRef } from 'react';
import { Animated, Linking, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { categoryLabel, formatDateRange, type PublicEvent } from '@starticks/shared';
import { EventCard, priceText } from '../../src/components/EventCard';
import { Badge, Button, Cover, Divider, ErrorState, IconButton, Ionicons, Skeleton, Text, type IconName } from '../../src/components/ui';
import { api, API_URL } from '../../src/lib/api';
import { useAsync } from '../../src/lib/hooks';
import { useLikes } from '../../src/lib/likes';
import { FadeIn, haptic, useReduceMotion, useResponsive } from '../../src/lib/motion';
import { colors, radius, shadow, space } from '../../src/lib/theme';

const REFUND: Record<string, string> = {
  none: 'No refunds.',
  '1_day': 'Refunds available up to 1 day before the event.',
  '7_days': 'Refunds available up to 7 days before the event.',
  '30_days': 'Refunds available up to 30 days before the event.',
};

function InfoRow({ icon, title, lines, action }: { icon: IconName; title: string; lines: string[]; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={{ flexDirection: 'row', gap: space(3) }}>
      <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={20} color={colors.black} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyBold">{title}</Text>
        {lines.filter(Boolean).map((l) => (
          <Text key={l} variant="small" color={colors.ink3}>
            {l}
          </Text>
        ))}
        {action ? (
          <Text variant="smallBold" color={colors.tealInk} onPress={action.onPress} accessibilityRole="link" style={{ marginTop: 4 }}>
            {action.label}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function ticketCta(e: PublicEvent) {
  if (e.soldOut) return 'Sold out';
  return e.maxPrice === 0 ? 'Reserve a spot' : 'Get tickets';
}

export default function EventScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const likes = useLikes();
  const r = useResponsive();
  const reduce = useReduceMotion();
  const res = useAsync(() => api.event(id!), [id]);
  const scrollY = useRef(new Animated.Value(0)).current;
  // Hero height: 4:5 photo on phones, capped on tablets / landscape so the details stay in view.
  const H = Math.round(Math.min(r.width / 1.25, r.isTablet ? 460 : r.isLandscape ? r.height * 0.6 : 520));
  const barH = insets.top + 56;

  if (res.loading)
    return (
      <View style={{ flex: 1, backgroundColor: colors.white }}>
        <Skeleton h={H} r={0} />
        <View style={{ padding: space(5), gap: space(3) }}>
          <Skeleton h={14} w="40%" />
          <Skeleton h={28} w="90%" />
          <Skeleton h={16} w="70%" />
        </View>
      </View>
    );
  if (res.error || !res.data)
    return (
      <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: colors.white }}>
        <View style={{ padding: space(4) }}>
          <IconButton icon="chevron-back" onPress={() => router.back()} label="Back" bg={colors.surface2} />
        </View>
        <ErrorState message={res.error?.message ?? 'Event not found'} onRetry={res.reload} />
      </View>
    );

  const { event: e, related } = res.data;
  const liked = likes.ids.has(e.id);
  const share = () => Share.share({ message: `${e.title} on Starticks: ${API_URL.replace(/\/api$/, '')}/e/${e.slug}-${e.id}` }).catch(() => {});
  const mapsQuery = encodeURIComponent([e.venue?.name, e.venue?.address, e.venue?.city].filter(Boolean).join(', '));
  const toggleLike = () => {
    haptic[liked ? 'tap' : 'success']();
    likes.toggle(e.id);
  };

  // Parallax: the photo scrolls at half speed and stretches on pull-down; the solid bar fades in as it leaves.
  const coverStyle = reduce
    ? undefined
    : {
        transform: [
          { translateY: scrollY.interpolate({ inputRange: [-H, 0, H], outputRange: [-H / 2, 0, H * 0.5], extrapolateRight: 'clamp' as const }) },
          { scale: scrollY.interpolate({ inputRange: [-H, 0, 1], outputRange: [2, 1, 1] }) },
        ],
      };
  const fadeStart = H - barH - 60;
  const barOpacity = scrollY.interpolate({ inputRange: [fadeStart, fadeStart + 60], outputRange: [0, 1], extrapolate: 'clamp' });
  const titleShift = scrollY.interpolate({ inputRange: [fadeStart, fadeStart + 60], outputRange: [8, 0], extrapolate: 'clamp' });
  const pad = r.gutter;
  const readable = { width: '100%' as const, maxWidth: r.readable, alignSelf: 'center' as const };

  return (
    <View style={{ flex: 1, backgroundColor: colors.white }}>
      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: H }, coverStyle]}>
        <Cover uri={e.coverUrl} seed={e.id} radius={0} style={{ width: '100%', height: H }} ratio={r.width / H} />
      </Animated.View>

      <Animated.ScrollView
        contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
      >
        <View style={{ height: H }} />
        <View style={{ backgroundColor: colors.white, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, marginTop: -space(6) }}>
          <View style={[{ padding: pad, paddingTop: space(6), gap: space(3) }, readable]}>
            <FadeIn>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                <Badge label={categoryLabel(e.category)} tone="teal" />
                {e.isDemo ? <Badge label="Demo event" tone="neutral" /> : null}
                {e.soldOut ? <Badge label="Sold out" tone="dark" /> : null}
              </View>
            </FadeIn>
            <FadeIn index={1}>
              <Text variant="h1" accessibilityRole="header" style={r.isTablet ? { fontSize: 32, lineHeight: 38 } : undefined}>
                {e.title}
              </Text>
            </FadeIn>
            {e.summary ? (
              <FadeIn index={2}>
                <Text color={colors.ink2}>{e.summary}</Text>
              </FadeIn>
            ) : null}

            <FadeIn index={3}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3), borderRadius: radius.md, backgroundColor: colors.surface2, marginTop: space(2) }}>
                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.black, alignItems: 'center', justifyContent: 'center' }}>
                  <Text variant="smallBold" color={colors.yellow}>
                    {e.organizerName.slice(0, 2).toUpperCase()}
                  </Text>
                </View>
                <View>
                  <Text variant="caption" color={colors.ink3}>
                    Organized by
                  </Text>
                  <Text variant="bodyBold">{e.organizerName}</Text>
                </View>
              </View>
            </FadeIn>

            <FadeIn index={4}>
              <View style={{ gap: space(5), marginTop: space(4) }}>
                <InfoRow icon="calendar-outline" title="Date and time" lines={[formatDateRange(e.startsAt, e.endsAt, e.timezone), e.timezone]} />
                {e.format === 'online' ? (
                  <InfoRow icon="globe-outline" title="Online event" lines={['The link is shared with ticket holders.']} />
                ) : (
                  <InfoRow
                    icon="location-outline"
                    title={e.venue?.name ?? 'Venue'}
                    lines={[[e.venue?.address, e.venue?.city, e.venue?.country].filter(Boolean).join(', ')]}
                    action={{ label: 'Get directions', onPress: () => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${mapsQuery}`) }}
                  />
                )}
              </View>
            </FadeIn>

            <Divider style={{ marginVertical: space(4) }} />
            <Text variant="h2">About this event</Text>
            <Text color={colors.ink2}>{e.description || e.summary}</Text>

            <Text variant="h3" style={{ marginTop: space(4) }}>
              Refund policy
            </Text>
            <Text variant="small" color={colors.ink3}>
              {REFUND[e.refundPolicy] ?? ''}
            </Text>

            {e.tags.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: space(3) }}>
                {e.tags.map((t) => (
                  <View key={t} style={{ borderWidth: 1, borderColor: colors.line, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6 }}>
                    <Text variant="smallBold" color={colors.ink2}>
                      #{t}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          {related.length > 0 && (
            <View style={{ marginTop: space(4) }}>
              <Text variant="h2" style={[{ paddingHorizontal: pad, marginBottom: space(3) }, readable]}>
                More like this
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(4), paddingHorizontal: pad + Math.max(0, (r.width - r.readable) / 2) }}>
                {related.map((rel, i) => (
                  <FadeIn key={rel.id} index={i} from={0}>
                    <EventCard event={rel} width={r.isTablet ? 300 : 260} liked={likes.ids.has(rel.id)} onToggleLike={() => likes.toggle(rel.id)} />
                  </FadeIn>
                ))}
              </ScrollView>
            </View>
          )}
        </View>
      </Animated.ScrollView>

      {/* Collapsing top bar: transparent over the photo, solid white with the title once scrolled past it. */}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: barH }} pointerEvents="box-none">
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: colors.line, opacity: barOpacity }]} pointerEvents="none" />
        <View style={{ position: 'absolute', top: insets.top + 8, left: space(4), right: space(4), flexDirection: 'row', alignItems: 'center', gap: space(3) }} pointerEvents="box-none">
          <IconButton icon="chevron-back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} label="Back" />
          <Animated.View style={{ flex: 1, opacity: barOpacity, transform: [{ translateY: titleShift }] }} pointerEvents="none">
            <Text variant="h3" numberOfLines={1}>
              {e.title}
            </Text>
          </Animated.View>
          <IconButton icon="share-outline" onPress={share} label="Share event" />
          <IconButton icon={liked ? 'heart' : 'heart-outline'} color={liked ? colors.like : colors.black} onPress={toggleLike} label={liked ? 'Remove from likes' : 'Save to likes'} />
        </View>
      </View>

      {/* Sticky ticket bar */}
      <FadeIn delay={250} from={40} style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
        <View
          style={[
            {
              paddingHorizontal: pad + Math.max(0, (r.width - r.readable) / 2),
              paddingTop: space(3),
              paddingBottom: insets.bottom + space(3),
              backgroundColor: colors.white,
              borderTopWidth: 1,
              borderTopColor: colors.line,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space(4),
            },
            shadow,
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text variant="caption" color={colors.ink3}>
              {e.soldOut ? 'This event is' : 'Tickets'}
            </Text>
            <Text variant="h3">{e.soldOut ? 'Sold out' : priceText(e)}</Text>
          </View>
          <Button title={ticketCta(e)} size="lg" kind="accent" disabled={e.soldOut} onPress={() => router.push(`/checkout/${e.id}`)} style={{ minWidth: r.isSmall ? 140 : 170 }} />
        </View>
      </FadeIn>
    </View>
  );
}
