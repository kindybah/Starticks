import { router, useLocalSearchParams } from 'expo-router';
import { Linking, ScrollView, Share, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { categoryLabel, formatDateRange, type PublicEvent } from '@starticks/shared';
import { EventCard, priceText } from '../../src/components/EventCard';
import { Badge, Button, Cover, Divider, ErrorState, IconButton, Ionicons, Skeleton, Text, type IconName } from '../../src/components/ui';
import { api, API_URL } from '../../src/lib/api';
import { useAsync } from '../../src/lib/hooks';
import { useLikes } from '../../src/lib/likes';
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
  const res = useAsync(() => api.event(id!), [id]);

  if (res.loading)
    return (
      <View style={{ flex: 1, backgroundColor: colors.white }}>
        <Skeleton h={300} r={0} />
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

  return (
    <View style={{ flex: 1, backgroundColor: colors.white }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}>
        <Cover uri={e.coverUrl} seed={e.id} ratio={1.25} radius={0}>
          <View style={{ position: 'absolute', top: insets.top + space(2), left: space(4), right: space(4), flexDirection: 'row', justifyContent: 'space-between' }}>
            <IconButton icon="chevron-back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} label="Back" />
            <View style={{ flexDirection: 'row', gap: space(2) }}>
              <IconButton icon="share-outline" onPress={share} label="Share event" />
              <IconButton icon={liked ? 'heart' : 'heart-outline'} color={liked ? colors.like : colors.black} onPress={() => likes.toggle(e.id)} label={liked ? 'Remove from likes' : 'Save to likes'} />
            </View>
          </View>
        </Cover>

        <View style={{ padding: space(5), gap: space(3) }}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Badge label={categoryLabel(e.category)} tone="teal" />
            {e.isDemo ? <Badge label="Demo event" tone="neutral" /> : null}
            {e.soldOut ? <Badge label="Sold out" tone="dark" /> : null}
          </View>
          <Text variant="h1" accessibilityRole="header">
            {e.title}
          </Text>
          {e.summary ? <Text color={colors.ink2}>{e.summary}</Text> : null}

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
            <Text variant="h2" style={{ paddingHorizontal: space(5), marginBottom: space(3) }}>
              More like this
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(4), paddingHorizontal: space(5) }}>
              {related.map((r) => (
                <EventCard key={r.id} event={r} width={260} liked={likes.ids.has(r.id)} onToggleLike={() => likes.toggle(r.id)} />
              ))}
            </ScrollView>
          </View>
        )}
      </ScrollView>

      {/* Sticky ticket bar */}
      <View
        style={[
          {
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            paddingHorizontal: space(5),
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
        <Button title={ticketCta(e)} size="lg" kind="accent" disabled={e.soldOut} onPress={() => router.push(`/checkout/${e.id}`)} style={{ minWidth: 170 }} />
      </View>
    </View>
  );
}
