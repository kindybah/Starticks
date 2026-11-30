import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CATEGORIES } from '@starticks/shared';
import { EventRow, EventRowSkeleton } from '../../src/components/EventCard';
import { Chip, Divider, EmptyState, ErrorState, IconButton, Ionicons, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { feedKey, filterAccept, useAdViewability, useSponsored } from '../../src/lib/ads';
import { useAsync } from '../../src/lib/hooks';
import { colors, fonts, radius, space } from '../../src/lib/theme';

const WHEN = [
  ['', 'Any date'],
  ['today', 'Today'],
  ['tomorrow', 'Tomorrow'],
  ['weekend', 'This weekend'],
  ['week', 'This week'],
  ['month', 'This month'],
] as const;
/** Price and format share one row; picking one clears the other. */
const KIND = [
  ['', 'Any type'],
  ['free', 'Free'],
  ['paid', 'Paid'],
  ['in_person', 'In person'],
  ['online', 'Online'],
] as const;

export default function Search() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ category?: string; q?: string }>();
  const [text, setText] = useState(params.q ?? '');
  const [q, setQ] = useState(params.q ?? '');
  const [category, setCategory] = useState(params.category ?? '');
  const [when, setWhen] = useState('');
  const [price, setPrice] = useState('');
  const [format, setFormat] = useState('');

  // Deep links from Discover (category chips) update the filters.
  useEffect(() => {
    if (params.category !== undefined) setCategory(params.category);
  }, [params.category]);

  // Debounce typing so we don't query on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);

  const res = useAsync(() => api.events({ q, category, when, price, format, limit: 50 }), [q, category, when, price, format]);
  const active = [category, when, price, format].filter(Boolean).length;
  // Search placement (q + category); browsing a category without a keyword is the Category placement.
  const adQuery = !q && category ? { placement: 'category' as const, category } : { placement: 'search' as const, q: q || undefined, category: category || undefined };
  const feed = useSponsored(adQuery, res.data?.events, filterAccept({ price, format })) ?? [];
  const viewability = useAdViewability();

  const row = (items: readonly (readonly [string, string])[], value: string, set: (v: string) => void) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2), paddingHorizontal: space(5) }}>
      {items.map(([v, label]) => (
        <Chip key={v || label} label={label} active={value === v} onPress={() => set(v)} />
      ))}
    </ScrollView>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.white, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: space(5), paddingTop: space(3), paddingBottom: space(3), gap: space(3) }}>
        <Text variant="h1" accessibilityRole="header">
          Search
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, borderRadius: radius.pill, backgroundColor: colors.surface2, paddingHorizontal: space(4) }}>
          <Ionicons name="search" size={20} color={colors.ink3} />
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Events, artists, venues, cities"
            placeholderTextColor="#9A9AA3"
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel="Search events"
            style={{ flex: 1, fontFamily: fonts.medium, fontSize: 16, color: colors.ink }}
          />
          {text ? <IconButton icon="close-circle" onPress={() => setText('')} label="Clear search" bg="transparent" color={colors.ink3} size={32} /> : null}
        </View>
      </View>
      <View style={{ gap: space(2), paddingBottom: space(3) }}>
        {row([['', 'All categories'], ...CATEGORIES.map((c) => [c.id, `${c.icon} ${c.label}`] as const)], category, setCategory)}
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
      <FlatList
        data={res.loading ? [] : feed}
        keyExtractor={feedKey}
        viewabilityConfig={viewability.viewabilityConfig}
        onViewableItemsChanged={viewability.onViewableItemsChanged}
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: space(5), paddingBottom: space(10) }}
        ListHeaderComponent={
          !res.loading && res.data ? (
            <Text variant="smallBold" color={colors.ink3} style={{ paddingTop: space(3) }}>
              {res.data.total} {res.data.total === 1 ? 'event' : 'events'}
              {active ? ` · ${active} filter${active > 1 ? 's' : ''}` : ''}
            </Text>
          ) : undefined
        }
        ItemSeparatorComponent={Divider}
        renderItem={({ item }) => <EventRow event={item.event} sponsored={item.unit} />}
        ListEmptyComponent={
          res.loading ? (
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
              title="No events match"
              body="Try a different keyword or clear some filters."
              action={
                active || q ? (
                  <Chip
                    label="Clear filters"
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
          )
        }
      />
    </View>
  );
}
