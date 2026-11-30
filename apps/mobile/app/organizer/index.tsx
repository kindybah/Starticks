import { router, Stack } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { formatCardDate, roleLabel, type PublicEvent } from '@starticks/shared';
import { OrgSwitcher } from '../../src/components/OrgSwitcher';
import { Badge, Button, Cover, EmptyState, ErrorState, Ionicons, Notice, Skeleton, Text } from '../../src/components/ui';
import { API_URL, api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { useAsync } from '../../src/lib/hooks';
import { useOrg } from '../../src/lib/org';
import { colors, radius, space } from '../../src/lib/theme';

const DASHBOARD = API_URL.replace(/\/api$/, '').replace('://', '://organizer.');
const sold = (e: PublicEvent) => e.tiers.reduce((n, t) => n + t.sold, 0);
const cap = (e: PublicEvent) => e.tiers.reduce((n, t) => n + t.capacity, 0);

export default function OrganizerTools() {
  const { user } = useAuth();
  const org = useOrg();
  const cur = org.current;
  const door = org.isDoorStaff;
  const canScan = org.can('checkin');
  const canEvents = canScan || org.can('events.read') || org.can('print');
  // Same permissions the API checks for /organizer/stats.
  const canStats = !door && (org.can('events.read') || org.can('orders') || org.can('finance'));

  const res = useAsync(() => (cur && canEvents ? api.organizer.events() : Promise.resolve([] as PublicEvent[])), [user?.id, cur?.orgId, canEvents]);
  const stats = useAsync(() => (cur && canStats ? api.organizer.stats() : Promise.resolve(null)), [user?.id, cur?.orgId, canStats]);

  // Removed from the team while away: clear the organization and say so.
  useEffect(() => {
    if (res.error) org.handleError(res.error);
    else if (stats.error) org.handleError(stats.error);
  }, [res.error, stats.error]); // eslint-disable-line react-hooks/exhaustive-deps

  const title = door ? 'Door check-in' : 'Organizer tools';
  const screen = <Stack.Screen options={{ title }} />;

  if (!org.ready)
    return (
      <View style={{ flex: 1, padding: space(5), gap: space(3), backgroundColor: colors.surface2 }}>
        {screen}
        <Skeleton h={70} r={radius.lg} />
        <Skeleton h={88} r={radius.lg} />
        <Skeleton h={88} r={radius.lg} />
      </View>
    );

  if (!cur)
    return (
      <View style={{ flex: 1, backgroundColor: colors.white }}>
        {screen}
        {org.notice ? (
          <View style={{ padding: space(5), paddingBottom: 0 }}>
            <Notice tone="warning">{org.notice}</Notice>
          </View>
        ) : null}
        <EmptyState
          icon="lock-closed-outline"
          title="Organizer accounts only"
          body="Set up an organizer profile on the web dashboard, or ask an organizer to invite you to their team."
          action={<Button title="Back" kind="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/account'))} />}
        />
      </View>
    );

  const now = Date.now();
  const live = (res.data ?? []).filter((e) => e.status === 'published' && Date.parse(e.endsAt) >= now).sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  const header = (
    <View style={{ gap: space(4), marginBottom: space(2) }}>
      {org.notice ? <Notice tone="warning">{org.notice}</Notice> : null}
      {door ? (
        <View style={{ backgroundColor: colors.black, borderRadius: radius.xl, padding: space(4), gap: space(4) }}>
          <OrgSwitcher dark />
          <View style={{ gap: 4, paddingHorizontal: space(1) }}>
            <Text variant="eyebrow" color={colors.yellow}>
              Door staff
            </Text>
            <Text variant="h2" color={colors.white}>
              Pick an event to start scanning
            </Text>
            <Text variant="small" color="rgba(255,255,255,0.7)">
              {cur.eventIds?.length
                ? `You can check guests in at ${cur.eventIds.length === 1 ? 'one event' : `${cur.eventIds.length} events`} for ${cur.orgName}.`
                : `You can check guests in at any ${cur.orgName} event.`}
            </Text>
          </View>
        </View>
      ) : (
        <>
          <OrgSwitcher />
          {canStats ? (
            <View style={{ flexDirection: 'row', gap: space(3) }}>
              {[
                ['Tickets sold', stats.data ? String(stats.data.ticketsSold) : '—'],
                ['Check-in rate', stats.data ? `${Math.round(stats.data.checkInRate * 100)}%` : '—'],
                ['Live events', stats.data ? String(stats.data.liveEvents) : '—'],
              ].map(([label, value]) => (
                <View key={label} style={{ flex: 1, backgroundColor: colors.black, borderRadius: radius.lg, padding: space(3), gap: 4 }}>
                  <Text variant="caption" color="rgba(255,255,255,0.65)">
                    {label}
                  </Text>
                  <Text variant="h2" color={colors.yellow}>
                    {value}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
          {!canScan && canEvents ? <Notice tone="info">{`Your role (${roleLabel(cur.role)}) doesn’t include check-in. Manage the rest on the organizer dashboard.`}</Notice> : null}
        </>
      )}
      {canEvents ? <Text variant="h3">{canScan ? (door ? 'Your events' : 'Choose an event to check in') : 'Live events'}</Text> : null}
    </View>
  );

  return (
    <>
      {screen}
      <FlatList
        style={{ backgroundColor: colors.surface2 }}
        data={res.loading ? [] : live}
        keyExtractor={(e) => e.id}
        contentContainerStyle={{ padding: space(5), gap: space(3), flexGrow: 1 }}
        ListHeaderComponent={header}
        renderItem={({ item: e }) => {
          const s = sold(e);
          const c = cap(e);
          const body = (
            <>
              <Cover uri={e.coverUrl} seed={e.id} ratio={1} radius={radius.md} style={{ width: 64 }} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text variant="smallBold" color={colors.tealInk}>
                  {formatCardDate(e.startsAt, e.timezone)}
                </Text>
                <Text variant="bodyBold" numberOfLines={2}>
                  {e.title}
                </Text>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surface3, overflow: 'hidden' }}>
                  <View style={{ width: `${c ? Math.min(100, (s / c) * 100) : 0}%`, height: '100%', backgroundColor: colors.teal }} />
                </View>
                <Text variant="caption" color={colors.ink3}>
                  {s} / {c} sold
                </Text>
              </View>
            </>
          );
          const row = { flexDirection: 'row' as const, gap: space(3), padding: space(3), borderRadius: radius.lg, backgroundColor: colors.white, alignItems: 'center' as const };
          if (!canScan) return <View style={row}>{body}</View>;
          return (
            <Pressable
              onPress={() => router.push(`/organizer/scan/${e.id}`)}
              accessibilityRole="button"
              accessibilityLabel={`Check in for ${e.title}`}
              style={({ pressed }) => ({ ...row, opacity: pressed ? 0.85 : 1 })}
            >
              {body}
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="scan" size={22} color={colors.black} />
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          !canEvents ? (
            <EmptyState
              icon="desktop-outline"
              title={`${roleLabel(cur.role)} tools are on the web`}
              body={`Your role at ${cur.orgName} doesn’t include events or check-in in the app.`}
              action={<Button title="Open organizer dashboard" icon="open-outline" kind="secondary" onPress={() => WebBrowser.openBrowserAsync(DASHBOARD)} />}
            />
          ) : res.loading ? (
            <View style={{ gap: space(3) }}>
              <Skeleton h={88} r={radius.lg} />
              <Skeleton h={88} r={radius.lg} />
            </View>
          ) : res.error ? (
            <ErrorState message={res.error.message} onRetry={res.reload} />
          ) : door ? (
            <EmptyState icon="calendar-outline" title="No events to scan right now" body={`When ${cur.orgName} adds you to a live event, it shows up here.`} />
          ) : (
            <EmptyState
              icon="calendar-outline"
              title="No live events"
              body="Publish an event on the organizer dashboard to check guests in here."
              action={
                <View style={{ alignItems: 'center' }}>
                  <Badge label="organizer.starticks.com" tone="teal" />
                </View>
              }
            />
          )
        }
        refreshControl={
          <RefreshControl
            refreshing={res.refreshing}
            onRefresh={() => {
              void org.refresh();
              res.refresh();
              if (canStats) stats.refresh();
            }}
          />
        }
      />
    </>
  );
}
