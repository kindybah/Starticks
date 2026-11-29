import { useKeepAwake } from 'expo-keep-awake';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useCallback } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { formatDateRange, formatMoney } from '@starticks/shared';
import { whereText } from '../../src/components/EventCard';
import { TicketQR } from '../../src/components/TicketQR';
import { Button, Cover, ErrorState, Notice, Skeleton, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useAsync } from '../../src/lib/hooks';
import { colors, radius, space } from '../../src/lib/theme';

export default function OrderScreen() {
  // Keep the screen on while a ticket is being shown at the door.
  useKeepAwake();
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, []),
  );
  const { id } = useLocalSearchParams<{ id: string }>();
  const res = useAsync(() => api.orders().then((all) => all.find((o) => o.id === id) ?? null), [id]);

  if (res.loading)
    return (
      <View style={{ padding: space(5), gap: space(4) }}>
        <Skeleton h={140} r={radius.lg} />
        <Skeleton h={360} r={radius.xl} />
      </View>
    );
  const o = res.data;
  if (res.error || !o) return <ErrorState message={res.error?.message ?? 'We couldn’t find this order.'} onRetry={res.reload} />;
  const e = o.event;

  return (
    <ScrollView style={{ backgroundColor: colors.black }} contentContainerStyle={{ padding: space(5), gap: space(4), paddingBottom: space(12) }}>
      <View style={{ flexDirection: 'row', gap: space(3), alignItems: 'center' }}>
        <Cover uri={e.coverUrl} seed={e.id} ratio={1} radius={radius.md} style={{ width: 72 }} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="h3" color={colors.white} numberOfLines={2}>
            {e.title}
          </Text>
          <Text variant="small" color={colors.yellow}>
            {formatDateRange(e.startsAt, e.endsAt, e.timezone)}
          </Text>
          <Text variant="small" color="rgba(255,255,255,0.7)" numberOfLines={1}>
            {whereText(e)}
          </Text>
        </View>
      </View>
      {e.format === 'online' && e.onlineUrl ? <Button title="Join online event" kind="accent" icon="videocam" onPress={() => Linking.openURL(e.onlineUrl!)} /> : null}
      <Notice tone="info">Turn up your screen brightness and show one QR code per person at the door.</Notice>
      {o.tickets.map((t, i) => (
        <TicketQR key={t.code} ticket={t} currency={o.currency} index={i} total={o.tickets.length} />
      ))}
      <Text variant="caption" color="rgba(255,255,255,0.6)" style={{ textAlign: 'center' }}>
        Order {o.id.toUpperCase()} · {o.buyerName} · Total {o.total ? formatMoney(o.total, o.currency) : 'Free'}
      </Text>
    </ScrollView>
  );
}
