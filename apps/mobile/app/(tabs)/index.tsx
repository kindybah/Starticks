import { router, useFocusEffect } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CATEGORIES, type PublicEvent } from '@starticks/shared';
import { EventCard, EventCardSkeleton } from '../../src/components/EventCard';
import { Logo } from '../../src/components/Logo';
import { NotificationBell } from '../../src/components/NotificationBell';
import { Chip, EmptyState, ErrorState, Ionicons, SectionHeader, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { useAsync } from '../../src/lib/hooks';
import { useLikes } from '../../src/lib/likes';
import { colors, fonts, radius, space } from '../../src/lib/theme';

const FILTERS: { key: string; label: string; q: Record<string, string> }[] = [
  { key: 'all', label: 'All', q: {} },
  { key: 'today', label: 'Today', q: { when: 'today' } },
  { key: 'weekend', label: 'This weekend', q: { when: 'weekend' } },
  { key: 'free', label: 'Free', q: { price: 'free' } },
  { key: 'online', label: 'Online', q: { format: 'online' } },
  { key: 'music', label: 'Music', q: { category: 'music' } },
  { key: 'food', label: 'Food & drink', q: { category: 'food-drink' } },
];

function HeroHeader() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { data } = useAsync(() => api.site(), []);
  const hero = data?.settings.hero;
  const title = hero?.title ?? 'Find the nights you’ll talk about for years.';
  const accent = hero?.accent && title.includes(hero.accent) ? hero.accent : '';
  const [before, after] = accent ? title.split(accent) : [title, ''];
  const announcement = data?.settings.announcement;

  return (
    <View style={{ backgroundColor: colors.black, paddingTop: insets.top + space(3), paddingBottom: space(6), paddingHorizontal: space(5), overflow: 'hidden' }}>
      {/* Stage-light glow in the brand colours */}
      <LinearGradient colors={['rgba(0,217,197,0.32)', 'transparent']} start={{ x: 1, y: 0 }} end={{ x: 0.45, y: 0.6 }} style={{ position: 'absolute', inset: 0 }} />
      <LinearGradient colors={['transparent', 'rgba(255,195,44,0.18)']} start={{ x: 0.5, y: 0.5 }} end={{ x: 0, y: 1 }} style={{ position: 'absolute', inset: 0 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Logo onDark size={28} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
        {user ? <NotificationBell /> : null}
        <Pressable onPress={() => router.push(user ? '/account' : '/login')} accessibilityRole="button" accessibilityLabel={user ? 'Account' : 'Log in'} hitSlop={8}>
          {user ? (
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
              <Text variant="smallBold">{user.name.slice(0, 1).toUpperCase()}</Text>
            </View>
          ) : (
            <Text variant="smallBold" color={colors.white}>
              Log in
            </Text>
          )}
        </Pressable>
        </View>
      </View>
      {announcement?.enabled && announcement.text ? (
        <View style={{ marginTop: space(4), backgroundColor: announcement.tone === 'warning' ? colors.yellow : 'rgba(255,255,255,0.12)', borderRadius: radius.md, padding: 10 }}>
          <Text variant="smallBold" color={announcement.tone === 'warning' ? colors.black : colors.white}>
            {announcement.text}
          </Text>
        </View>
      ) : null}
      <Text variant="display" color={colors.white} style={{ marginTop: space(6) }} accessibilityRole="header">
        {before}
        {accent ? <Text variant="display" color={colors.yellow}>{accent}</Text> : null}
        {after}
      </Text>
      <Pressable
        onPress={() => router.push('/search')}
        accessibilityRole="search"
        accessibilityLabel="Search events"
        style={({ pressed }) => ({
          marginTop: space(5),
          height: 52,
          borderRadius: radius.pill,
          backgroundColor: colors.white,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: space(4),
          gap: 10,
          opacity: pressed ? 0.9 : 1,
        })}
      >
        <Ionicons name="search" size={20} color={colors.ink3} />
        <Text color={colors.ink3} style={{ flex: 1, fontFamily: fonts.medium }}>
          Search events, artists, venues
        </Text>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.black, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="arrow-forward" size={18} color={colors.white} />
        </View>
      </Pressable>
    </View>
  );
}

export default function Discover() {
  const { width } = useWindowDimensions();
  const likes = useLikes();
  const [filter, setFilter] = useState(FILTERS[0]!);
  const site = useAsync(() => api.site(), []);
  const list = useAsync(() => api.events({ ...filter.q, limit: 30 }), [filter.key]);

  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, []),
  );

  const featured = site.data?.featured ?? [];
  const hidden = new Set(site.data?.settings.hiddenCategories ?? []);
  const cats = CATEGORIES.filter((c) => !hidden.has(c.id));
  const cardW = Math.min(width * 0.72, 320);

  const header = useMemo(
    () => (
      <View>
        <HeroHeader />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(3), padding: space(5) }}>
          {cats.map((c) => (
            <Pressable
              key={c.id}
              onPress={() => router.push({ pathname: '/search', params: { category: c.id } })}
              accessibilityRole="button"
              accessibilityLabel={c.label}
              style={({ pressed }) => ({ alignItems: 'center', width: 76, gap: 6, opacity: pressed ? 0.7 : 1 })}
            >
              <View style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 26 }}>{c.icon}</Text>
              </View>
              <Text variant="caption" numberOfLines={2} style={{ textAlign: 'center', fontFamily: fonts.bold }}>
                {c.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {featured.length > 0 && (
          <View style={{ marginBottom: space(6) }}>
            <SectionHeader title="Featured" />
            <FlatList
              horizontal
              data={featured}
              keyExtractor={(e) => e.id}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: space(5), gap: space(4) }}
              snapToInterval={cardW + space(4)}
              decelerationRate="fast"
              renderItem={({ item }) => <EventCard event={item} width={cardW} liked={likes.ids.has(item.id)} onToggleLike={() => likes.toggle(item.id)} />}
            />
          </View>
        )}

        <SectionHeader title="Browse events" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2), paddingHorizontal: space(5), paddingBottom: space(4) }}>
          {FILTERS.map((f) => (
            <Chip key={f.key} label={f.label} active={f.key === filter.key} onPress={() => setFilter(f)} />
          ))}
        </ScrollView>
      </View>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [featured, filter.key, likes.ids, cardW, cats.length],
  );

  const events: PublicEvent[] = list.data?.events ?? [];
  return (
    <FlatList
      style={{ backgroundColor: colors.white }}
      data={list.loading ? [] : events}
      keyExtractor={(e) => e.id}
      ListHeaderComponent={header}
      contentContainerStyle={{ paddingBottom: space(10) }}
      ItemSeparatorComponent={() => <View style={{ height: space(6) }} />}
      renderItem={({ item }) => (
        <View style={{ paddingHorizontal: space(5) }}>
          <EventCard event={item} liked={likes.ids.has(item.id)} onToggleLike={() => likes.toggle(item.id)} />
        </View>
      )}
      ListEmptyComponent={
        list.loading ? (
          <View style={{ paddingHorizontal: space(5), gap: space(6) }}>
            <EventCardSkeleton />
            <EventCardSkeleton />
          </View>
        ) : list.error ? (
          <ErrorState message={list.error.message} onRetry={list.reload} />
        ) : (
          <EmptyState icon="calendar-outline" title="Nothing here yet" body="Try another filter, or check back soon. New events are added every day." />
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={list.refreshing}
          onRefresh={() => {
            list.refresh();
            site.reload();
          }}
          tintColor={colors.black}
        />
      }
    />
  );
}
