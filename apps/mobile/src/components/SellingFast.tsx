import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, FlatList, Modal, Pressable, Text as RNText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatCardDate, type PublicEvent, type SponsoredUnit } from '@starticks/shared';
import { api } from '../lib/api';
import { feedKey, openSponsored, useAdViewability, useSponsored, type FeedItem } from '../lib/ads';
import { useFeatures } from '../lib/features';
import { useAsync } from '../lib/hooks';
import { currentLocale, useT } from '../lib/i18n';
import { FadeIn, PressableScale, haptic, useReduceMotion, useResponsive } from '../lib/motion';
import { colors, fonts, radius, space } from '../lib/theme';
import { priceText, SponsoredLabel } from './EventCard';
import { Cover, IconButton, Ionicons, SectionHeader, Text } from './ui';

export type TrendingStats = Record<string, { sold: number; left: number | null }>;
type Trending = { events: PublicEvent[]; stats: TrendingStats };

/** Below this many seats left, the chip switches from "{n} going" to "Only {n} left". */
const LOW_STOCK = 25;

const NONE: Trending = { events: [], stats: {} };

/**
 * Best sellers right now (GET /events/trending, cached 2–5 min server-side). Nothing is fetched while an admin has
 * the "Selling fast" popup and section switched off.
 */
export function useTrending(limit = 8) {
  const { sellingFast } = useFeatures();
  return useAsync<Trending>(() => (sellingFast ? api.trending(limit) : Promise.resolve(NONE)), [limit, sellingFast]);
}

/** "🔥 120 going" or "⏳ Only 8 left", from the trending stats. Null when there's nothing worth saying. */
function useUrgency() {
  const t = useT();
  return (e: PublicEvent, stats?: TrendingStats) => {
    const s = stats?.[e.id];
    if (e.soldOut) return { label: t('event.soldOut'), hot: false };
    if (s?.left != null && s.left > 0 && s.left <= LOW_STOCK) return { label: t('trending.left', { count: s.left }), hot: true };
    if (s?.sold) return { label: t('trending.going', { count: s.sold, n: s.sold.toLocaleString(currentLocale()) }), hot: false };
    return null;
  };
}

function UrgencyChip({ label, hot }: { label: string; hot: boolean }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        alignSelf: 'flex-start',
        paddingHorizontal: 9,
        height: 24,
        borderRadius: radius.pill,
        backgroundColor: hot ? colors.yellow : 'rgba(0,0,0,0.66)',
      }}
    >
      <RNText style={{ fontSize: 11 }}>{hot ? '⏳' : '🔥'}</RNText>
      <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, lineHeight: 14, color: hot ? colors.black : colors.white }}>{label}</Text>
    </View>
  );
}

/* ------------------------------------------------------------------ Inline rail on Home */

/** Always-visible "Selling fast" rail on Discover: rank badge, cover, urgency chip, date and price. */
export function SellingFastRail({ data, side }: { data?: Trending; side: number }) {
  const t = useT();
  const urgency = useUrgency();
  const r = useResponsive();
  const events = data?.events ?? [];
  if (!events.length) return null;
  const w = r.isTablet ? 240 : 196;
  return (
    <View style={{ marginBottom: space(6) }}>
      <View style={{ paddingHorizontal: side - space(5) }}>
        <SectionHeader
          title={t('trending.railTitle')}
          action={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 26, borderRadius: radius.pill, backgroundColor: colors.yellowSoft }}>
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.danger }} />
              <Text variant="caption" style={{ fontFamily: fonts.bold }}>
                {t('trending.live')}
              </Text>
            </View>
          }
        />
      </View>
      <FlatList
        horizontal
        data={events}
        keyExtractor={(e) => e.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: side, gap: space(3) }}
        snapToInterval={w + space(3)}
        decelerationRate="fast"
        renderItem={({ item: e, index }) => {
          const u = urgency(e, data?.stats);
          return (
            <FadeIn index={index} from={0}>
              <PressableScale
                onPress={() => router.push(`/event/${e.id}`)}
                accessibilityRole="button"
                accessibilityLabel={`${t('trending.rank', { n: index + 1 })}. ${e.title}, ${formatCardDate(e.startsAt, e.timezone)}${u ? `, ${u.label}` : ''}`}
                scaleTo={0.97}
                style={{ width: w }}
              >
                <Cover uri={e.coverUrl} seed={e.id} ratio={1.25} radius={radius.lg}>
                  <LinearGradient colors={['transparent', 'rgba(0,0,0,0.55)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '55%' }} />
                  <View style={{ position: 'absolute', top: 8, left: 8, width: 30, height: 30, borderRadius: 15, backgroundColor: colors.black, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.yellow }}>
                    <Text style={{ fontFamily: fonts.extrabold, fontSize: 13, lineHeight: 16, color: colors.yellow }}>{index + 1}</Text>
                  </View>
                  {u ? (
                    <View style={{ position: 'absolute', left: 8, bottom: 8 }}>
                      <UrgencyChip {...u} />
                    </View>
                  ) : null}
                </Cover>
                <View style={{ paddingTop: space(2), gap: 2 }}>
                  <Text variant="bodyBold" numberOfLines={2}>
                    {e.title}
                  </Text>
                  <Text variant="caption" color={colors.tealInk} style={{ fontFamily: fonts.bold }}>
                    {formatCardDate(e.startsAt, e.timezone)}
                  </Text>
                  <Text variant="caption" color={e.maxPrice === 0 ? colors.success : colors.ink2} style={{ fontFamily: fonts.bold }}>
                    {priceText(e)}
                  </Text>
                </View>
              </PressableScale>
            </FadeIn>
          );
        }}
      />
    </View>
  );
}

/* ------------------------------------------------------------------ Popup */

function PopupCard({ item, stats, width, onClose }: { item: FeedItem; stats?: TrendingStats; width: number; onClose: () => void }) {
  const t = useT();
  const urgency = useUrgency();
  const e = item.event;
  const unit: SponsoredUnit | undefined = item.unit;
  const title = unit?.creative.headline || e.title;
  const u = unit ? null : urgency(e, stats);
  const go = (checkout: boolean) => {
    haptic.light();
    onClose();
    // Sponsored taps go through the signed click URL (recorded server-side), which lands on the event page.
    if (unit) return void openSponsored(unit);
    router.push(checkout && !e.soldOut ? `/checkout/${e.id}` : `/event/${e.id}`);
  };
  return (
    <View style={{ width, borderRadius: radius.xl, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
      <PressableScale onPress={() => go(false)} accessibilityRole="button" accessibilityLabel={`${unit ? `${t('ads.sponsored')}. ` : ''}${title}, ${formatCardDate(e.startsAt, e.timezone)}${u ? `, ${u.label}` : ''}`} scaleTo={0.98}>
        <Cover uri={unit?.creative.imageUrl || e.coverUrl} seed={e.id} ratio={1.5} radius={0}>
          <View style={{ position: 'absolute', top: 10, left: 10 }}>{unit ? <SponsoredLabel /> : u ? <UrgencyChip {...u} /> : null}</View>
        </Cover>
        <View style={{ padding: space(3), paddingBottom: 0, gap: 3 }}>
          <Text variant="h3" color={colors.white} numberOfLines={2} style={{ minHeight: 44 }}>
            {title}
          </Text>
          <Text variant="small" color={colors.yellow} style={{ fontFamily: fonts.bold }} numberOfLines={1}>
            {formatCardDate(e.startsAt, e.timezone)}
          </Text>
          <Text variant="smallBold" color="rgba(255,255,255,0.8)" numberOfLines={1}>
            {e.soldOut ? t('event.soldOut') : priceText(e)}
          </Text>
        </View>
      </PressableScale>
      <View style={{ padding: space(3) }}>
        <PressableScale
          onPress={() => go(true)}
          accessibilityRole="button"
          accessibilityLabel={`${t('event.getTickets')}: ${title}`}
          scaleTo={0.96}
          style={{ height: 42, borderRadius: radius.pill, backgroundColor: colors.yellow, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}
        >
          <Ionicons name="ticket" size={15} color={colors.black} />
          <Text variant="smallBold">{t('event.getTickets')}</Text>
        </PressableScale>
      </View>
    </View>
  );
}

/**
 * "🔥 Selling fast right now — Join the vibes" bottom sheet: the best sellers in a swipeable carousel, with one
 * Starticks Ads discovery unit (when served) first, labelled "Sponsored" and reported once it's ≥50% visible for 1 s.
 */
export function SellingFastSheet({ visible, data, onClose }: { visible: boolean; data?: Trending; onClose: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const reduce = useReduceMotion();
  const [mounted, setMounted] = useState(visible);
  const v = useRef(new Animated.Value(0)).current;
  const glow = useRef(new Animated.Value(0)).current;

  // Discovery placement, served only once the sheet opens (sponsored first, then the organic best sellers).
  const served = useSponsored(mounted ? { placement: 'discovery' } : null, data?.events);
  const items = useMemo(() => {
    const list = served ?? (data?.events ?? []).map((event) => ({ event }) as FeedItem);
    return [...list.filter((i) => i.unit), ...list.filter((i) => !i.unit)];
  }, [served, data?.events]);
  const openRef = useRef(visible);
  openRef.current = visible;
  const viewability = useAdViewability(() => openRef.current);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      haptic.light();
      if (reduce) v.setValue(1);
      else Animated.spring(v, { toValue: 1, useNativeDriver: true, speed: 13, bounciness: 6 }).start();
    } else if (mounted) {
      if (reduce) {
        v.setValue(0);
        setMounted(false);
      } else Animated.timing(v, { toValue: 0, duration: 200, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => setMounted(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reduce]);

  // Slow breathing glow behind the title.
  useEffect(() => {
    if (!mounted || reduce) return glow.setValue(0.5);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [mounted, reduce, glow]);

  if (!mounted) return null;
  const floating = r.isTablet;
  const cardW = Math.min(r.width * 0.68, 280);

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent supportedOrientations={['portrait', 'landscape']}>
      <Animated.View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)', opacity: v }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
      </Animated.View>
      <View style={{ flex: 1, justifyContent: floating ? 'center' : 'flex-end', alignItems: 'center' }} pointerEvents="box-none">
        <Animated.View
          accessibilityViewIsModal
          style={{
            width: '100%',
            maxWidth: floating ? 640 : undefined,
            backgroundColor: colors.black,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            borderBottomLeftRadius: floating ? 28 : 0,
            borderBottomRightRadius: floating ? 28 : 0,
            paddingBottom: floating ? space(5) : insets.bottom + space(4),
            overflow: 'hidden',
            opacity: reduce ? v : 1,
            transform: reduce ? [] : [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [floating ? 60 : 520, 0] }) }],
          }}
        >
          {/* Brand aura */}
          <Animated.View pointerEvents="none" style={{ position: 'absolute', top: -80, left: -40, right: -40, height: 260, opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) }}>
            <LinearGradient colors={['rgba(255,195,44,0.38)', 'rgba(255,77,141,0.14)', 'transparent']} start={{ x: 0.15, y: 0 }} end={{ x: 0.6, y: 1 }} style={{ position: 'absolute', inset: 0 }} />
            <LinearGradient colors={['rgba(0,217,197,0.32)', 'transparent']} start={{ x: 1, y: 0 }} end={{ x: 0.4, y: 0.8 }} style={{ position: 'absolute', inset: 0 }} />
          </Animated.View>
          {!floating ? <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', marginTop: 8 }} /> : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: space(5), paddingTop: space(4), gap: space(3) }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="h1" color={colors.white} accessibilityRole="header">
                {t('trending.popupTitle')}
              </Text>
              <Text variant="bodyBold" color={colors.yellow}>
                {t('trending.popupSubtitle')}
              </Text>
            </View>
            <IconButton icon="close" onPress={onClose} label={t('common.close')} bg="rgba(255,255,255,0.12)" color={colors.white} size={36} />
          </View>
          <FlatList
            horizontal
            data={items}
            keyExtractor={feedKey}
            showsHorizontalScrollIndicator={false}
            snapToInterval={cardW + space(3)}
            decelerationRate="fast"
            viewabilityConfig={viewability.viewabilityConfig}
            onViewableItemsChanged={viewability.onViewableItemsChanged}
            contentContainerStyle={{ paddingHorizontal: space(5), paddingTop: space(4), paddingBottom: space(2), gap: space(3) }}
            renderItem={({ item, index }) => (
              <FadeIn index={index} from={24} delay={reduce ? 0 : 120}>
                <PopupCard item={item} stats={data?.stats} width={cardW} onClose={onClose} />
              </FadeIn>
            )}
          />
          <Pressable onPress={onClose} accessibilityRole="button" style={{ alignSelf: 'center', paddingVertical: space(3), paddingHorizontal: space(4) }}>
            <Text variant="smallBold" color="rgba(255,255,255,0.6)">
              {t('trending.maybeLater')}
            </Text>
          </Pressable>
        </Animated.View>
      </View>
    </Modal>
  );
}
