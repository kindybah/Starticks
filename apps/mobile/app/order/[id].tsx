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
import { currentLocale, useT } from '../../src/lib/i18n';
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
  const t = useT();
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
  if (res.error || !o) return <ErrorState message={res.error?.message ?? t('order.notFound')} onRetry={res.reload} />;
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
    } else if (out.status === 'pending') setNote(t('tickets.confirming'));
    else {
      setNote(out.status === 'expired' ? t('tickets.expired') : t('order.cancelled'));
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
              {t('order.paymentConfirmed')}
            </Text>
            <Text variant="small" color="rgba(255,255,255,0.7)" style={{ textAlign: 'center' }}>
              {t('order.ready')}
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
              <Text variant="h3">{t('order.notFinished')}</Text>
              <Text variant="small" color={colors.ink2}>
                {o.expiresAt
                  ? t('order.heldUntil', { amount: formatMoney(o.total, o.currency), time: new Date(o.expiresAt).toLocaleTimeString(currentLocale(), { hour: 'numeric', minute: '2-digit' }) })
                  : t('order.held', { amount: formatMoney(o.total, o.currency) })}
              </Text>
              <Button title={t('tickets.completePayment')} icon="card" loading={paying} onPress={complete} />
            </View>
          </FadeIn>
        ) : o.status === 'expired' ? (
          <Notice tone="warning">{t('order.expired')}</Notice>
        ) : refunded ? (
          <Notice tone="error">
            {o.refundedAmount ? t('order.refundedAmount', { amount: formatMoney(o.refundedAmount, o.currency) }) : t('order.refunded')}
          </Notice>
        ) : (
          <>
            {e.format === 'online' && e.onlineUrl ? <Button title={t('order.joinOnline')} kind="accent" icon="videocam" onPress={() => Linking.openURL(e.onlineUrl!)} /> : null}
            <Notice tone="info">{t('order.brightness')}</Notice>
          </>
        )}

        {!pending && o.status !== 'expired'
          ? o.tickets.map((tk, i) => (
              <PopIn key={tk.code} delay={120 + i * 140}>
                <TicketQR ticket={tk} currency={o.currency} index={i} total={o.tickets.length} voided={refunded} />
              </PopIn>
            ))
          : null}
        <Text variant="caption" color="rgba(255,255,255,0.6)" style={{ textAlign: 'center' }}>
          {t('order.footer', { id: o.id.toUpperCase(), name: o.buyerName, total: o.total ? formatMoney(o.total, o.currency) : t('filter.free') })}
          {o.tax ? ` ${t('order.inclTax', { amount: formatMoney(o.tax, o.currency) })}` : ''}
        </Text>
        {pending ? <Button title={t('order.backToTickets')} kind="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/tickets'))} /> : null}
      </ScrollView>
      {justPaid && o.status === 'paid' ? <Confetti /> : null}
    </View>
  );
}
