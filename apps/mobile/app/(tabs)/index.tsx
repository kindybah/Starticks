import { router, useFocusEffect } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CATEGORIES, DEFAULT_SITE_SETTINGS } from '@starticks/shared';
import { CATEGORY_GLOW, CategoryIcon } from '../../src/components/CategoryIcon';
import { EventCard, EventCardSkeleton } from '../../src/components/EventCard';
import { HeroCarousel, heroSlidesFrom } from '../../src/components/HeroCarousel';
import { SearchAura } from '../../src/components/SearchAura';
import { SellingFastRail, SellingFastSheet, useTrending } from '../../src/components/SellingFast';
import { Logo } from '../../src/components/Logo';
import { NotificationBell } from '../../src/components/NotificationBell';
import { Chip, EmptyState, ErrorState, Ionicons, SectionHeader, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { feedKey, filterAccept, useAdViewability, useSponsored, type FeedItem } from '../../src/lib/ads';
import { useAuth } from '../../src/lib/auth';
import { useOnBlocksChange } from '../../src/lib/blocks';
import { useAsync } from '../../src/lib/hooks';
import { useT } from '../../src/lib/i18n';
import { useFeatures } from '../../src/lib/features';
import { launchState, markSellingFastShown, sellingFastCheckedThisSession, shouldShowSellingFast, useLaunchState } from '../../src/lib/launch';
import { useLikes } from '../../src/lib/likes';
import { FadeIn, PressableScale, useResponsive } from '../../src/lib/motion';
import { colors, fonts, radius, space } from '../../src/lib/theme';

/** `label` is a message key. */
const FILTERS: { key: string; label: string; q: Record<string, string> }[] = [
  { key: 'all', label: 'filter.all', q: {} },
  { key: 'today', label: 'when.today', q: { when: 'today' } },
  { key: 'weekend', label: 'when.weekend', q: { when: 'weekend' } },
  { key: 'free', label: 'filter.free', q: { price: 'free' } },
  { key: 'online', label: 'filter.online', q: { format: 'online' } },
  { key: 'music', label: 'category.music', q: { category: 'music' } },
  { key: 'food', label: 'category.food-drink', q: { category: 'food-drink' } },
];

/** The "Selling fast" popup appears this long after Discover is first shown in a session. */
const POPUP_DELAY_MS = 6000;

type Site = Awaited<ReturnType<typeof api.site>>;

function HeroHeader({ site, visible }: { site?: Site; visible: boolean }) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const t = useT();
  const r = useResponsive();
  // The stock CMS headline is translated; a custom one set by an admin is content and shown as written.
  const stock = !site?.settings.hero || site.settings.hero.title === DEFAULT_SITE_SETTINGS.hero.title;
  const hero = stock ? { title: t('home.heroTitle'), accent: t('home.heroAccent') } : site.settings.hero;
  const title = hero.title;
  const accent = hero.accent && title.includes(hero.accent) ? hero.accent : '';
  const [before, after] = accent ? title.split(accent) : [title, ''];
  const announcement = site?.settings.announcement;
  const slides = heroSlidesFrom(site?.settings, site?.featured);
  const big = r.isTablet ? 46 : r.isSmall ? 28 : 34;

  return (
    <HeroCarousel
      slides={slides}
      interval={site?.settings.heroInterval ?? 6}
      visible={visible}
      inset={r.gutter + Math.max(0, (r.width - r.maxContent) / 2)}
      style={{ paddingTop: insets.top + space(3), paddingBottom: slides.length ? space(12) : space(6), paddingHorizontal: r.gutter, minHeight: slides.length ? (r.isTablet ? 480 : r.isLandscape ? 300 : 440) : undefined }}
    >
      {!slides.length ? (
        <>
          {/* Stage-light glow in the brand colours (no photos yet) */}
          <LinearGradient colors={['rgba(0,217,197,0.32)', 'transparent']} start={{ x: 1, y: 0 }} end={{ x: 0.45, y: 0.6 }} style={{ position: 'absolute', inset: 0 }} />
          <LinearGradient colors={['transparent', 'rgba(255,195,44,0.18)']} start={{ x: 0.5, y: 0.5 }} end={{ x: 0, y: 1 }} style={{ position: 'absolute', inset: 0 }} />
        </>
      ) : null}
      <View style={{ width: '100%', maxWidth: r.maxContent, alignSelf: 'center', flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Logo onDark size={28} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
            {user ? <NotificationBell /> : null}
            <PressableScale onPress={() => router.push(user ? '/account' : '/login')} accessibilityRole="button" accessibilityLabel={user ? t('tabs.account') : t('auth.login')} hitSlop={8} scaleTo={0.9}>
              {user ? (
                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
                  <Text variant="smallBold">{user.name.slice(0, 1).toUpperCase()}</Text>
                </View>
              ) : (
                <View style={{ paddingHorizontal: 14, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.16)', justifyContent: 'center' }}>
                  <Text variant="smallBold" color={colors.white}>
                    {t('auth.login')}
                  </Text>
                </View>
              )}
            </PressableScale>
          </View>
        </View>
        {announcement?.enabled && announcement.text ? (
          <FadeIn delay={100}>
            <View style={{ marginTop: space(4), backgroundColor: announcement.tone === 'warning' ? colors.yellow : 'rgba(255,255,255,0.14)', borderRadius: radius.md, padding: 10 }}>
              <Text variant="smallBold" color={announcement.tone === 'warning' ? colors.black : colors.white}>
                {announcement.text}
              </Text>
            </View>
          </FadeIn>
        ) : null}
        <View style={{ flex: 1, justifyContent: 'flex-end', maxWidth: r.isTablet ? 640 : undefined }}>
          <FadeIn delay={150} from={20}>
            <Text variant="display" color={colors.white} style={{ marginTop: space(8), fontSize: big, lineHeight: big * 1.1 }} accessibilityRole="header">
              {before}
              {accent ? (
                <Text variant="display" color={colors.yellow} style={{ fontSize: big, lineHeight: big * 1.1 }}>
                  {accent}
                </Text>
              ) : null}
              {after}
            </Text>
          </FadeIn>
          <FadeIn delay={260}>
            <SearchAura style={{ marginTop: space(5), maxWidth: 560 }}>
              <PressableScale
                onPress={() => router.push('/search')}
                accessibilityRole="search"
                accessibilityLabel={t('search.a11y')}
                scaleTo={0.98}
                hapticOnPress="tap"
                style={{ height: 54, borderRadius: radius.pill, backgroundColor: colors.white, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(4), gap: 10 }}
              >
                <Ionicons name="search" size={20} color={colors.ink3} />
                <Text color={colors.ink3} style={{ flex: 1, fontFamily: fonts.medium }} numberOfLines={1}>
                  {t('home.searchPlaceholder')}
                </Text>
                <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.black, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="arrow-forward" size={18} color={colors.white} />
                </View>
              </PressableScale>
            </SearchAura>
          </FadeIn>
        </View>
      </View>
    </HeroCarousel>
  );
}

export default function Discover() {
  const r = useResponsive();
  const likes = useLikes();
  const t = useT();
  const [filter, setFilter] = useState(FILTERS[0]!);
  const trending = useTrending(8);
  const { sellingFast } = useFeatures();
  const launch = useLaunchState();
  const [popup, setPopup] = useState(false);
  const [focused, setFocused] = useState(false);
  const popupTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const site = useAsync(() => api.site(), []);
  const list = useAsync(() => api.events({ ...filter.q, limit: 30 }), [filter.key]);
  const [heroVisible, setHeroVisible] = useState(true);
  // Blocking / unblocking an organizer changes what every feed may show: refresh in the background.
  useOnBlocksChange(() => {
    void list.refresh();
    void site.refresh();
    void trending.refresh();
  });
  const heroH = r.isTablet ? 480 : 440;

  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light');
      setFocused(true);
      return () => {
        setStatusBarStyle('dark');
        setFocused(false);
      };
    }, []),
  );

  // "Selling fast" popup: ~6 s after Discover is first on screen in a session (splash gone, not during onboarding,
  // nothing stacked on top), at most once a day. Leaving Discover before then cancels it until the next visit.
  const hasTrending = !!trending.data?.events.length;
  useEffect(() => {
    if (!focused || !launch.splashDone || launch.onboarding || !hasTrending || sellingFastCheckedThisSession()) return;
    popupTimer.current = setTimeout(async () => {
      const s = launchState();
      if (s.onboarding || !s.splashDone || !(await shouldShowSellingFast())) return;
      await markSellingFastShown();
      setPopup(true);
    }, POPUP_DELAY_MS);
    return () => clearTimeout(popupTimer.current);
  }, [focused, launch.splashDone, launch.onboarding, hasTrending]);
  // Another screen pushed over Discover (event, checkout, login…) closes the popup.
  useEffect(() => {
    if (!focused) setPopup(false);
  }, [focused]);

  const featured = site.data?.featured ?? [];
  const hidden = new Set(site.data?.settings.hiddenCategories ?? []);
  const cats = CATEGORIES.filter((c) => !hidden.has(c.id));
  const cardW = r.isTablet ? 340 : Math.min(r.width * 0.72, 320);
  // Centre content on wide screens; grids get 2–3 columns on tablets / landscape.
  const side = r.gutter + Math.max(0, (r.width - r.maxContent) / 2);
  const cols = r.columns;
  const colGap = space(5);

  const header = useMemo(
    () => (
      <View>
        <HeroHeader site={site.data} visible={heroVisible} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(3), paddingVertical: space(5), paddingHorizontal: side }}>
          {cats.map((c, i) => (
            <FadeIn key={c.id} index={i} from={10}>
              <PressableScale
                onPress={() => router.push({ pathname: '/search', params: { category: c.id } })}
                accessibilityRole="button"
                accessibilityLabel={t(`category.${c.id}`)}
                scaleTo={0.92}
                hapticOnPress="tap"
                style={{ alignItems: 'center', width: 84, gap: 6 }}
              >
                <View
                  style={{
                    width: 66,
                    height: 66,
                    borderRadius: 22,
                    borderWidth: 1,
                    borderColor: colors.line,
                    backgroundColor: colors.white,
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    shadowColor: CATEGORY_GLOW[c.id],
                    shadowOpacity: 0.18,
                    shadowRadius: 10,
                    shadowOffset: { width: 0, height: 6 },
                  }}
                >
                  {/* Soft tint of the category colour, like the glass tiles on the website. */}
                  <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 34, backgroundColor: CATEGORY_GLOW[c.id], opacity: 0.1 }} />
                  <CategoryIcon id={c.id} size={44} animated />
                </View>
                <Text variant="caption" numberOfLines={2} style={{ textAlign: 'center', fontFamily: fonts.bold }}>
                  {t(`category.${c.id}`)}
                </Text>
              </PressableScale>
            </FadeIn>
          ))}
        </ScrollView>

        <SellingFastRail data={trending.data} side={side} />

        {featured.length > 0 && (
          <View style={{ marginBottom: space(6) }}>
            <View style={{ paddingHorizontal: side - space(5) }}>
              <SectionHeader title={t('home.featured')} />
            </View>
            <FlatList
              horizontal
              data={featured}
              keyExtractor={(e) => e.id}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: side, gap: space(4) }}
              snapToInterval={cardW + space(4)}
              decelerationRate="fast"
              renderItem={({ item, index }) => (
                <FadeIn index={index} from={0}>
                  <EventCard event={item} width={cardW} liked={likes.ids.has(item.id)} onToggleLike={() => likes.toggle(item.id)} />
                </FadeIn>
              )}
            />
          </View>
        )}

        <View style={{ paddingHorizontal: side - space(5) }}>
          <SectionHeader title={t('home.browse')} />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2), paddingHorizontal: side, paddingBottom: space(4) }}>
          {FILTERS.map((f) => (
            <Chip key={f.key} label={t(f.label)} active={f.key === filter.key} onPress={() => setFilter(f)} />
          ))}
        </ScrollView>
      </View>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [site.data, heroVisible, featured, filter.key, likes.ids, cardW, cats.length, side, t, trending.data],
  );

  // Discovery placement; a category chip makes it the Category placement. Sponsored units are inserted at their
  // positions with the organic duplicate removed.
  const adQuery = filter.q.category ? { placement: 'category' as const, category: filter.q.category } : { placement: 'discovery' as const };
  const feed: FeedItem[] = useSponsored(adQuery, list.data?.events, filterAccept(filter.q)) ?? [];
  const viewability = useAdViewability();
  const itemW = cols > 1 ? (Math.min(r.width, r.maxContent) - r.gutter * 2 - colGap * (cols - 1)) / cols : undefined;
  return (
    <>
    <FlatList
      key={`cols-${cols}`}
      style={{ backgroundColor: colors.white }}
      data={list.loading ? [] : feed}
      keyExtractor={feedKey}
      viewabilityConfig={viewability.viewabilityConfig}
      onViewableItemsChanged={viewability.onViewableItemsChanged}
      numColumns={cols}
      columnWrapperStyle={cols > 1 ? { gap: colGap, paddingHorizontal: side } : undefined}
      ListHeaderComponent={header}
      contentContainerStyle={{ paddingBottom: space(10) }}
      ItemSeparatorComponent={() => <View style={{ height: space(6) }} />}
      scrollEventThrottle={64}
      onScroll={(ev) => {
        const v = ev.nativeEvent.contentOffset.y < heroH;
        if (v !== heroVisible) setHeroVisible(v);
      }}
      renderItem={({ item, index }) => (
        <FadeIn index={index % 6} style={cols > 1 ? { width: itemW } : { paddingHorizontal: side }}>
          <EventCard event={item.event} sponsored={item.unit} liked={likes.ids.has(item.event.id)} onToggleLike={() => likes.toggle(item.event.id)} />
        </FadeIn>
      )}
      ListEmptyComponent={
        list.loading ? (
          <View style={{ paddingHorizontal: side, gap: space(6), flexDirection: cols > 1 ? 'row' : 'column' }}>
            {Array.from({ length: Math.max(2, cols) }, (_, i) => (
              <View key={i} style={cols > 1 ? { width: itemW } : undefined}>
                <EventCardSkeleton />
              </View>
            ))}
          </View>
        ) : list.error ? (
          <ErrorState message={list.error.message} onRetry={list.reload} />
        ) : (
          <EmptyState icon="calendar-outline" title={t('home.emptyTitle')} body={t('home.emptyBody')} />
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={list.refreshing}
          onRefresh={() => {
            list.refresh();
            site.reload();
            trending.refresh();
          }}
          tintColor={colors.black}
          colors={[colors.black]}
          progressBackgroundColor={colors.yellow}
        />
      }
    />
    <SellingFastSheet visible={popup && sellingFast} data={trending.data} onClose={() => setPopup(false)} />
    </>
  );
}
