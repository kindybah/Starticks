import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, ScrollView, SectionList, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CATEGORIES } from '@starticks/shared';
import { CATEGORY_GLOW, CategoryIcon } from '../../src/components/CategoryIcon';
import { EventRow, EventRowSkeleton } from '../../src/components/EventCard';
import { Chip, Divider, EmptyState, ErrorState, IconButton, Ionicons, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { feedKey, filterAccept, useAdViewability, useSponsored, type FeedItem } from '../../src/lib/ads';
import { useT } from '../../src/lib/i18n';
import { PressableScale } from '../../src/lib/motion';
import { useOnBlocksChange } from '../../src/lib/blocks';
import { useAsync } from '../../src/lib/hooks';
import { colors, fonts, radius, space } from '../../src/lib/theme';

const WHEN = [
  ['', 'search.anyDate'],
  ['today', 'when.today'],
  ['tomorrow', 'when.tomorrow'],
  ['weekend', 'when.weekend'],
  ['week', 'when.week'],
  ['month', 'when.month'],
] as const;
/** Price and format share one row; picking one clears the other. */
const KIND = [
  ['', 'search.anyType'],
  ['free', 'filter.free'],
  ['paid', 'filter.paid'],
  ['in_person', 'filter.inPerson'],
  ['online', 'filter.online'],
] as const;

/** Events shown per category before "See all". */
const GROUP_PREVIEW = 3;

/** Category filter pill with the 3D icon and a tint of the category colour when selected. */
function CategoryPill({ id, label, active, onPress }: { id: string; label: string; active: boolean; onPress: () => void }) {
  const glow = id ? CATEGORY_GLOW[id] : undefined;
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
      scaleTo={0.94}
      hapticOnPress="tap"
      style={{
        height: 40,
        paddingLeft: id ? 6 : 14,
        paddingRight: 14,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: active ? (glow ?? colors.black) : colors.line,
        backgroundColor: active ? (glow ? `${glow}22` : colors.black) : colors.white,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
      }}
    >
      {id ? <CategoryIcon id={id} size={28} animated={active} /> : <Ionicons name="apps" size={15} color={active ? colors.white : colors.ink2} />}
      <Text variant="smallBold" color={active && !glow ? colors.white : active ? colors.ink : colors.ink2}>
        {label}
      </Text>
    </PressableScale>
  );
}

type Group = { key: string; id: string; label: string; total: number; data: FeedItem[] };

export default function Search() {
  const insets = useSafeAreaInsets();
  const t = useT();
  const params = useLocalSearchParams<{ category?: string; q?: string }>();
  const [text, setText] = useState(params.q ?? '');
  const [q, setQ] = useState(params.q ?? '');
  const [category, setCategory] = useState(params.category ?? '');
  const [when, setWhen] = useState('');
  const [price, setPrice] = useState('');
  const [format, setFormat] = useState('');
  /** Group results by category (when no single category is picked). */
  const [grouped, setGrouped] = useState(true);

  // Deep links from Discover (category chips) update the filters.
  useEffect(() => {
    if (params.category !== undefined) setCategory(params.category);
  }, [params.category]);

  // Debounce typing so we don't query on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);

  const res = useAsync(() => api.events({ q, category, when, price, format, limit: 50 }), [q, category, when, price, format]);
  useOnBlocksChange(() => void res.refresh());
  const active = [category, when, price, format].filter(Boolean).length;
  // Search placement (q + category); browsing a category without a keyword is the Category placement.
  const adQuery = !q && category ? { placement: 'category' as const, category } : { placement: 'search' as const, q: q || undefined, category: category || undefined };
  const feed = useSponsored(adQuery, res.data?.events, filterAccept({ price, format })) ?? [];
  const viewability = useAdViewability();
  const showGroups = grouped && !category;
  const groups = useMemo<Group[]>(() => {
    if (!showGroups) return [];
    const by = new Map<string, FeedItem[]>();
    for (const it of feed) by.set(it.event.category, [...(by.get(it.event.category) ?? []), it]);
    return CATEGORIES.filter((c) => by.has(c.id)).map((c) => {
      const items = by.get(c.id)!;
      return { key: c.id, id: c.id, label: t(`category.${c.id}`), total: items.length, data: items.slice(0, GROUP_PREVIEW) };
    });
  }, [feed, showGroups, t]);

  const row = (items: readonly (readonly [string, string])[], value: string, set: (v: string) => void) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2), paddingHorizontal: space(5) }}>
      {items.map(([v, label]) => (
        <Chip key={v || label} label={t(label)} active={value === v} onPress={() => set(v)} />
      ))}
    </ScrollView>
  );

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: space(3) }}>
      <Text variant="smallBold" color={colors.ink3}>
        {t('search.events', { count: res.data?.total ?? 0 })}
        {active ? ` · ${t('search.filters', { count: active })}` : ''}
      </Text>
      {!category ? (
        <View style={{ flexDirection: 'row', backgroundColor: colors.surface2, borderRadius: radius.pill, padding: 3 }} accessibilityRole="radiogroup">
          {(
            [
              [true, 'grid', t('search.byCategory')],
              [false, 'list', t('search.list')],
            ] as const
          ).map(([v, icon, label]) => (
            <PressableScale
              key={label}
              onPress={() => setGrouped(v)}
              accessibilityRole="radio"
              accessibilityState={{ selected: grouped === v }}
              accessibilityLabel={label}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, height: 28, borderRadius: radius.pill, backgroundColor: grouped === v ? colors.white : 'transparent' }}
            >
              <Ionicons name={icon} size={13} color={grouped === v ? colors.ink : colors.ink3} />
              <Text variant="smallBold" color={grouped === v ? colors.ink : colors.ink3} style={{ fontSize: 12 }}>
                {label}
              </Text>
            </PressableScale>
          ))}
        </View>
      ) : null}
    </View>
  );
  const empty = res.loading ? (
    <View>
      {[0, 1, 2, 3].map((i) => (
        <EventRowSkeleton key={i} />
      ))}
    </View>
  ) : res.error ? (
    <ErrorState message={res.error.message} onRetry={res.reload} />
  ) : (
    <EmptyState
      icon="search"
      title={t('search.noMatch')}
      body={t('search.noMatchBody')}
      action={
        active || q ? (
          <Chip
            label={t('search.clearFilters')}
            onPress={() => {
              setText('');
              setCategory('');
              setWhen('');
              setPrice('');
              setFormat('');
            }}
          />
        ) : null
      }
    />
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.white, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: space(5), paddingTop: space(3), paddingBottom: space(3), gap: space(3) }}>
        <Text variant="h1" accessibilityRole="header">
          {t('tabs.search')}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, borderRadius: radius.pill, backgroundColor: colors.surface2, paddingHorizontal: space(4) }}>
          <Ionicons name="search" size={20} color={colors.ink3} />
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={t('search.placeholder')}
            placeholderTextColor="#9A9AA3"
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel={t('search.a11y')}
            style={{ flex: 1, fontFamily: fonts.medium, fontSize: 16, color: colors.ink }}
          />
          {text ? <IconButton icon="close-circle" onPress={() => setText('')} label={t('search.clear')} bg="transparent" color={colors.ink3} size={32} /> : null}
        </View>
      </View>
      <View style={{ gap: space(2), paddingBottom: space(3) }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2), paddingHorizontal: space(5) }}>
          {[{ id: '', label: t('search.allCategories') }, ...CATEGORIES.map((c) => ({ id: c.id, label: t(`category.${c.id}`) }))].map((c) => (
            <CategoryPill key={c.id || 'all'} id={c.id} label={c.label} active={category === c.id} onPress={() => setCategory(c.id)} />
          ))}
        </ScrollView>
        {row(WHEN, when, setWhen)}
        {row(KIND, price || format, (v) => {
          if (v === 'free' || v === 'paid') {
            setPrice(v);
            setFormat('');
          } else if (v === 'in_person' || v === 'online') {
            setFormat(v);
            setPrice('');
          } else {
            setPrice('');
            setFormat('');
          }
        })}
      </View>
      <Divider />
      {showGroups && !res.loading && groups.length ? (
        <SectionList
          sections={groups}
          keyExtractor={(it: FeedItem | undefined, i: number) => (it?.event ? feedKey(it) : `row-${i}`)}
          stickySectionHeadersEnabled={false}
          viewabilityConfig={viewability.viewabilityConfig}
          onViewableItemsChanged={viewability.onViewableItemsChanged}
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: space(5), paddingBottom: space(10) }}
          ListHeaderComponent={header}
          ItemSeparatorComponent={Divider}
          renderSectionHeader={({ section }) => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: space(5), paddingBottom: space(2) }}>
              <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: `${CATEGORY_GLOW[section.id] ?? '#000000'}1F`, alignItems: 'center', justifyContent: 'center' }}>
                <CategoryIcon id={section.id} size={34} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="h3" accessibilityRole="header">
                  {section.label}
                </Text>
                <Text variant="small" color={colors.ink3}>
                  {t('search.events', { count: section.total })}
                </Text>
              </View>
              {section.total > section.data.length ? (
                <PressableScale
                  onPress={() => setCategory(section.id)}
                  accessibilityRole="button"
                  accessibilityLabel={t('search.seeAllA11y', { count: section.total, category: section.label })}
                  hitSlop={8}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
                >
                  <Text variant="smallBold">{t('search.seeAllN', { count: section.total })}</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.ink} />
                </PressableScale>
              ) : null}
            </View>
          )}
          renderItem={({ item }) => <EventRow event={item.event} sponsored={item.unit} />}
        />
      ) : (
        <FlatList
          data={res.loading ? [] : feed}
          keyExtractor={feedKey}
          viewabilityConfig={viewability.viewabilityConfig}
          onViewableItemsChanged={viewability.onViewableItemsChanged}
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: space(5), paddingBottom: space(10) }}
          ListHeaderComponent={!res.loading && res.data ? header : undefined}
          ItemSeparatorComponent={Divider}
          renderItem={({ item }) => <EventRow event={item.event} sponsored={item.unit} />}
          ListEmptyComponent={empty}
        />
      )}
    </View>
  );
}
