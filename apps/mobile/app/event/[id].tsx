import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, FlatList, Linking, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { countryFlag, countryName, formatDateRange, type PublicEvent } from '@starticks/shared';
import { EventCard, priceText } from '../../src/components/EventCard';
import { ModerationSheet } from '../../src/components/Moderation';
import { OrganizerRow } from '../../src/components/OrganizerRow';
import { Badge, Button, Cover, Divider, ErrorState, IconButton, Ionicons, Skeleton, Text, type IconName } from '../../src/components/ui';
import { api, API_URL } from '../../src/lib/api';
import { feedKey, saveAttribution, useNestedAdViewability, useSponsored } from '../../src/lib/ads';
import { useBlocks } from '../../src/lib/blocks';
import { useFeatures } from '../../src/lib/features';
import { useAsync } from '../../src/lib/hooks';
import { tr, useT } from '../../src/lib/i18n';
import { useLikes } from '../../src/lib/likes';
import { FadeIn, haptic, useReduceMotion, useResponsive } from '../../src/lib/motion';
import { colors, radius, shadow, space } from '../../src/lib/theme';

const REFUND: Record<string, string> = {
  none: 'refund.none',
  '1_day': 'refund.1day',
  '7_days': 'refund.7days',
  '30_days': 'refund.30days',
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

/** True when an admin switch stops this event's tickets being bought right now (maintenance, or paid sales off). */
function salesPaused(e: PublicEvent, f: { maintenance: boolean; paidTickets: boolean }) {
  return !e.soldOut && (f.maintenance || (!f.paidTickets && e.minPrice > 0));
}

function ticketCta(e: PublicEvent, paused: boolean) {
  if (e.soldOut) return tr('event.soldOut');
  if (paused) return tr('feature.salesPaused');
  return e.maxPrice === 0 ? tr('event.reserve') : tr('event.getTickets');
}

export default function EventScreen() {
  const { id, sc } = useLocalSearchParams<{ id: string; sc?: string }>();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const likes = useLikes();
  const t = useT();
  const features = useFeatures();
  const r = useResponsive();
  const reduce = useReduceMotion();
  const res = useAsync(() => api.event(id!), [id]);
  const scrollY = useRef(new Animated.Value(0)).current;
  const blocks = useBlocks();
  const [menu, setMenu] = useState(false);
  // Hero height: 4:5 photo on phones, capped on tablets / landscape so the details stay in view.
  const H = Math.round(Math.min(r.width / 1.25, r.isTablet ? 460 : r.isLandscape ? r.height * 0.6 : 520));
  const barH = insets.top + 56;

  // Sponsored click landing (in-app navigation or the starticks://event/{id}?sc=… deep link): keep the click id for
  // this event for 7 days, then drop it from the route params.
  useEffect(() => {
    if (!id || !sc) return;
    void saveAttribution(id, sc);
    navigation.setParams({ sc: undefined } as never);
  }, [id, sc, navigation]);

  // Related events + the Related placement (1 sponsored unit at most).
  const related = useSponsored(id ? { placement: 'related', eventId: id } : null, res.data?.related);
  const adView = useNestedAdViewability();
  // Vertical position of the related row inside the scroll content, to know when it's ≥50% on screen.
  const layout = useRef({ sheetY: 0, sectionY: 0, listY: 0, listH: 0 });
  const viewport = useRef({ top: 0, bottom: 0 });
  const updateVertical = useCallback(
    (y: number) => {
      const l = layout.current;
      if (!l.listH) return;
      const top = l.sheetY + l.sectionY + l.listY;
      const visible = Math.min(top + l.listH, y + viewport.current.bottom) - Math.max(top, y + viewport.current.top);
      adView.setVerticallyVisible(visible >= l.listH * 0.5);
    },
    [adView],
  );
  useEffect(() => {
    const sub = scrollY.addListener(({ value }) => updateVertical(value));
    return () => scrollY.removeListener(sub);
  }, [scrollY, updateVertical]);
  // Visible band: below the top bar, above the sticky ticket bar.
  viewport.current = { top: barH, bottom: r.height - (insets.bottom + 76) };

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
          <IconButton icon="chevron-back" onPress={() => router.back()} label={t('common.back')} bg={colors.surface2} />
        </View>
        <ErrorState message={res.error?.message ?? t('event.notFound')} onRetry={res.reload} />
      </View>
    );

  const { event: e } = res.data;
  const liked = likes.ids.has(e.id);
  const share = () => Share.share({ message: `${t('event.shareOn', { title: e.title })} ${API_URL.replace(/\/api$/, '')}/e/${e.slug}-${e.id}` }).catch(() => {});
  // English name on purpose: Hermes has no Intl.DisplayNames (countryName with 'en' never touches it).
  const country = e.country ? `${countryFlag(e.country)} ${countryName(e.country)}` : '';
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
        <View
          style={{ backgroundColor: colors.white, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, marginTop: -space(6) }}
          onLayout={(ev) => {
            layout.current.sheetY = ev.nativeEvent.layout.y;
          }}
        >
          <View style={[{ padding: pad, paddingTop: space(6), gap: space(3) }, readable]}>
            <FadeIn>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                <Badge label={t(`category.${e.category}`)} tone="teal" />
                {e.isDemo ? <Badge label={t('event.demo')} tone="neutral" /> : null}
                {e.soldOut ? <Badge label={t('event.soldOut')} tone="dark" /> : null}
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
              <OrganizerRow organizerId={e.organizerId} organizerName={e.organizerName} />
            </FadeIn>

            <FadeIn index={4}>
              <View style={{ gap: space(5), marginTop: space(4) }}>
                <InfoRow icon="calendar-outline" title={t('event.dateTime')} lines={[formatDateRange(e.startsAt, e.endsAt, e.timezone), e.timezone]} />
                {e.format === 'online' ? (
                  <InfoRow icon="globe-outline" title={t('event.online')} lines={[t('event.onlineLink'), country]} />
                ) : (
                  <InfoRow
                    icon="location-outline"
                    title={e.venue?.name ?? t('event.venue')}
                    lines={[[e.venue?.address, e.venue?.city, country || e.venue?.country].filter(Boolean).join(', ')]}
                    action={{ label: t('event.directions'), onPress: () => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${mapsQuery}`) }}
                  />
                )}
              </View>
            </FadeIn>

            <Divider style={{ marginVertical: space(4) }} />
            <Text variant="h2">{t('event.about')}</Text>
            <Text color={colors.ink2}>{e.description || e.summary}</Text>

            <Text variant="h3" style={{ marginTop: space(4) }}>
              {t('event.refundPolicy')}
            </Text>
            <Text variant="small" color={colors.ink3}>
              {REFUND[e.refundPolicy] ? t(REFUND[e.refundPolicy]!) : ''}
            </Text>

            {e.tags.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: space(3) }}>
                {e.tags.map((tag) => (
                  <View key={tag} style={{ borderWidth: 1, borderColor: colors.line, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6 }}>
                    <Text variant="smallBold" color={colors.ink2}>
                      #{tag}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          {related && related.length > 0 && (
            <View
              style={{ marginTop: space(4) }}
              onLayout={(ev) => {
                layout.current.sectionY = ev.nativeEvent.layout.y;
              }}
            >
              <Text variant="h2" style={[{ paddingHorizontal: pad, marginBottom: space(3) }, readable]}>
                {t('event.moreLikeThis')}
              </Text>
              <FlatList
                horizontal
                data={related}
                keyExtractor={feedKey}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: space(4), paddingHorizontal: pad + Math.max(0, (r.width - r.readable) / 2) }}
                viewabilityConfig={adView.viewabilityConfig}
                onViewableItemsChanged={adView.onViewableItemsChanged}
                onLayout={(ev) => {
                  layout.current.listY = ev.nativeEvent.layout.y;
                  layout.current.listH = ev.nativeEvent.layout.height;
                  updateVertical(0);
                }}
                renderItem={({ item, index: i }) => (
                  <FadeIn index={i} from={0}>
                    <EventCard event={item.event} sponsored={item.unit} width={r.isTablet ? 300 : 260} liked={likes.ids.has(item.event.id)} onToggleLike={() => likes.toggle(item.event.id)} />
                  </FadeIn>
                )}
              />
            </View>
          )}
        </View>
      </Animated.ScrollView>

      {/* Collapsing top bar: transparent over the photo, solid white with the title once scrolled past it. */}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: barH }} pointerEvents="box-none">
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: colors.line, opacity: barOpacity }]} pointerEvents="none" />
        <View style={{ position: 'absolute', top: insets.top + 8, left: space(4), right: space(4), flexDirection: 'row', alignItems: 'center', gap: space(3) }} pointerEvents="box-none">
          <IconButton icon="chevron-back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} label={t('common.back')} />
          <Animated.View style={{ flex: 1, opacity: barOpacity, transform: [{ translateY: titleShift }] }} pointerEvents="none">
            <Text variant="h3" numberOfLines={1}>
              {e.title}
            </Text>
          </Animated.View>
          <IconButton icon="share-outline" onPress={share} label={t('event.share')} />
          <IconButton icon={liked ? 'heart' : 'heart-outline'} color={liked ? colors.like : colors.black} onPress={toggleLike} label={liked ? t('likes.remove') : t('likes.save')} />
          <IconButton icon="ellipsis-horizontal" onPress={() => setMenu(true)} label={t('mod.more')} />
        </View>
      </View>

      <ModerationSheet
        visible={menu}
        onClose={() => setMenu(false)}
        report={{ targetType: 'event', targetId: e.id, label: t('report.event') }}
        block={{ organizerId: e.organizerId, organizerName: e.organizerName, blocked: !!blocks.data?.some((b) => b.id === e.organizerId) }}
        // Blocked: their event is now hidden everywhere else, so leave it (the feeds refresh in the background).
        onBlockChange={(blocked) => {
          if (blocked) router.canGoBack() ? router.back() : router.replace('/');
        }}
      />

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
              {e.soldOut ? t('event.thisEventIs') : salesPaused(e, features) ? (features.maintenance ? t('maint.short') : t('feature.paidShort')) : t('event.ticketsLabel')}
            </Text>
            <Text variant="h3">{e.soldOut ? t('event.soldOut') : priceText(e)}</Text>
          </View>
          <Button title={ticketCta(e, salesPaused(e, features))} size="lg" kind="accent" disabled={e.soldOut || salesPaused(e, features)} onPress={() => router.push(`/checkout/${e.id}`)} style={{ minWidth: r.isSmall ? 140 : 170 }} />
        </View>
      </FadeIn>
    </View>
  );
}
