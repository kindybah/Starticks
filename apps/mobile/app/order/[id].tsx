import { useKeepAwake } from 'expo-keep-awake';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { Linking, RefreshControl, ScrollView, View } from 'react-native';
import { formatDateRange, formatMoney } from '@starticks/shared';
import { Confetti, SuccessCheck } from '../../src/components/Celebration';
import { whereText } from '../../src/components/EventCard';
import { TicketQR } from '../../src/components/TicketQR';
import { Button, Cover, ErrorState, Notice, Skeleton, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { payOrder } from '../../src/lib/checkout';
import { useAsync } from '../../src/lib/hooks';
import { FadeIn, PopIn, useResponsive } from '../../src/lib/motion';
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
  const { id, celebrate } = useLocalSearchParams<{ id: string; celebrate?: string }>();
  const r = useResponsive();
  const res = useAsync(() => api.order(id!), [id]);
  const [paying, setPaying] = useState(false);
  const [note, setNote] = useState<string>();
  const [justPaid, setJustPaid] = useState(celebrate === '1');

  if (res.loading)
    return (
      <View style={{ padding: space(5), gap: space(4), backgroundColor: colors.black, flex: 1 }}>
        <Skeleton h={140} r={radius.lg} style={{ backgroundColor: '#222' }} />
        <Skeleton h={360} r={radius.xl} style={{ backgroundColor: '#222' }} />
      </View>
    );
  const o = res.data;
  if (res.error || !o) return <ErrorState message={res.error?.message ?? 'We couldn’t find this order.'} onRetry={res.reload} />;
  const e = o.event;
  const pending = o.status === 'pending';
  const refunded = o.status === 'refunded';

  async function complete() {
    if (!o) return;
    setPaying(true);
    setNote(undefined);
    const out = await payOrder(o).catch(() => ({ status: 'cancelled' as const }));
    setPaying(false);
    if (out.status === 'paid') {
      setJustPaid(true);
      res.setData(out.order);
    } else if (out.status === 'pending') setNote('We’re confirming your payment. Pull down to refresh in a moment.');
    else {
      setNote(out.status === 'expired' ? 'The payment window expired and the seats were released.' : 'Payment cancelled — you weren’t charged.');
      res.reload();
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.black }}>
      <ScrollView
        contentContainerStyle={{ padding: r.gutter, gap: space(4), paddingBottom: space(12), width: '100%', maxWidth: 560, alignSelf: 'center' }}
        refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={colors.white} />}
      >
        {justPaid && o.status === 'paid' ? (
          <View style={{ alignItems: 'center', gap: space(1) }}>
            <SuccessCheck size={64} />
            <Text variant="h2" color={colors.white} accessibilityRole="header">
              Payment confirmed
            </Text>
            <Text variant="small" color="rgba(255,255,255,0.7)" style={{ textAlign: 'center' }}>
              Your tickets are ready. See you there!
            </Text>
          </View>
        ) : null}
        <FadeIn>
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
        </FadeIn>
        {note ? <Notice tone="info">{note}</Notice> : null}

        {pending ? (
          <FadeIn index={1}>
            <View style={{ gap: space(3), padding: space(4), borderRadius: radius.lg, backgroundColor: colors.yellow }}>
              <Text variant="h3">Payment not finished</Text>
              <Text variant="small" color={colors.ink2}>
                {formatMoney(o.total, o.currency)} · your seats are held
                {o.expiresAt ? ` until ${new Date(o.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}. Your QR tickets appear here as soon as the payment goes through.
              </Text>
              <Button title="Complete payment" icon="card" loading={paying} onPress={complete} />
            </View>
          </FadeIn>
        ) : o.status === 'expired' ? (
          <Notice tone="warning">This checkout expired before payment, so no tickets were issued and you weren’t charged.</Notice>
        ) : refunded ? (
          <Notice tone="error">
            This order was refunded{o.refundedAmount ? ` (${formatMoney(o.refundedAmount, o.currency)})` : ''}. The tickets below are no longer valid.
          </Notice>
        ) : (
          <>
            {e.format === 'online' && e.onlineUrl ? <Button title="Join online event" kind="accent" icon="videocam" onPress={() => Linking.openURL(e.onlineUrl!)} /> : null}
            <Notice tone="info">Turn up your screen brightness and show one QR code per person at the door.</Notice>
          </>
        )}

        {!pending && o.status !== 'expired'
          ? o.tickets.map((t, i) => (
              <PopIn key={t.code} delay={120 + i * 140}>
                <TicketQR ticket={t} currency={o.currency} index={i} total={o.tickets.length} voided={refunded} />
              </PopIn>
            ))
          : null}
        <Text variant="caption" color="rgba(255,255,255,0.6)" style={{ textAlign: 'center' }}>
          Order {o.id.toUpperCase()} · {o.buyerName} · Total {o.total ? formatMoney(o.total, o.currency) : 'Free'}
          {o.tax ? ` (incl. ${formatMoney(o.tax, o.currency)} tax)` : ''}
        </Text>
        {pending ? <Button title="Back to tickets" kind="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/tickets'))} /> : null}
      </ScrollView>
      {justPaid && o.status === 'paid' ? <Confetti /> : null}
    </View>
  );
}
