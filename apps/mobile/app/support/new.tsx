import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '@starticks/client';
import { CreateSupportTicketInput, SUPPORT_CATEGORIES, formatCardDate, type OrderWithEvent, type SupportCategory } from '@starticks/shared';
import { Sheet } from '../../src/components/Sheet';
import { Button, Cover, EmptyState, Field, Ionicons, Notice, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { useAsync } from '../../src/lib/hooks';
import { FadeIn, PressableScale, haptic, useResponsive } from '../../src/lib/motion';
import { useRealtime } from '../../src/lib/realtime';
import { CATEGORY_ICON } from '../../src/lib/support';
import { colors, fonts, radius, space } from '../../src/lib/theme';

const ORGANIZER_ONLY: SupportCategory[] = ['events', 'payouts', 'verification'];

function CategoryCard({ id, label, on, onPress, width }: { id: SupportCategory; label: string; on: boolean; onPress: () => void; width: number | `${number}%` }) {
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.95}
      hapticOnPress="tap"
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      style={{ width, minHeight: 84, padding: space(3), borderRadius: radius.lg, borderWidth: on ? 2 : 1, borderColor: on ? colors.black : colors.line, backgroundColor: on ? colors.yellowSoft : colors.white, gap: space(2), justifyContent: 'space-between' }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Ionicons name={CATEGORY_ICON[id]} size={22} color={colors.black} />
        {on ? <Ionicons name="checkmark-circle" size={20} color={colors.black} /> : null}
      </View>
      <Text variant="smallBold">{label}</Text>
    </PressableScale>
  );
}

export default function NewRequest() {
  const params = useLocalSearchParams<{ orderId?: string; category?: string; eventId?: string }>();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const { refreshSupportUnread } = useRealtime();
  const [category, setCategory] = useState<SupportCategory | null>((SUPPORT_CATEGORIES.find((c) => c.id === params.category)?.id as SupportCategory) ?? (params.orderId ? 'orders' : null));
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [orderId, setOrderId] = useState<string | undefined>(params.orderId);
  const [orderSheet, setOrderSheet] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const messageRef = useRef<ComponentRef<typeof TextInput>>(null);
  const orders = useAsync(() => (user ? api.orders() : Promise.resolve([] as OrderWithEvent[])), [user?.id]);

  if (!user) return <EmptyState icon="chatbubbles-outline" title="Log in to contact support" action={<Button title="Log in" onPress={() => router.push('/login')} />} />;

  const cats = SUPPORT_CATEGORIES.filter((c) => user.organizerName || !ORGANIZER_ONLY.includes(c.id));
  const order = orders.data?.find((o) => o.id === orderId);
  const cols = r.width >= 680 ? 3 : 2;
  const cardW = (Math.min(r.width, r.readable) - r.gutter * 2 - space(3) * (cols - 1)) / cols;
  const clear = (k: string) => errors[k] && setErrors(({ [k]: _d, ...rest }) => rest);

  const submit = async () => {
    setError(undefined);
    const parsed = CreateSupportTicketInput.safeParse({ subject, message, category: category ?? undefined, orderId, eventId: order?.eventId ?? params.eventId, app: 'mobile' });
    if (!parsed.success) {
      const map: Record<string, string> = {};
      for (const i of parsed.error.issues) {
        const k = String(i.path[0] ?? '');
        if (k && !map[k]) map[k] = k === 'category' ? 'Pick what it’s about' : i.message;
      }
      setErrors(map);
      haptic.error();
      return;
    }
    setSending(true);
    try {
      const thread = await api.createSupportTicket(parsed.data);
      haptic.success();
      refreshSupportUnread();
      router.replace(`/support/${thread.ticket.id}`);
    } catch (e) {
      haptic.error();
      if (e instanceof ApiError && Object.keys(e.issues).length) setErrors(e.issues);
      else setError(e instanceof Error ? e.message : 'Couldn’t send your request.');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: 'New request' }} />
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.white }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={{ padding: r.gutter, paddingBottom: space(8), gap: space(6), width: '100%', maxWidth: r.readable, alignSelf: 'center' }}>
          <FadeIn style={{ gap: space(1) }}>
            <Text variant="h2">What do you need help with?</Text>
            <Text color={colors.ink3}>We usually reply within a day. You’ll get a notification when we do.</Text>
          </FadeIn>

          <FadeIn index={1} style={{ gap: space(2) }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(3) }} accessibilityRole="radiogroup" accessibilityLabel="Topic">
              {cats.map((c) => (
                <CategoryCard
                  key={c.id}
                  id={c.id}
                  label={c.label}
                  width={cardW}
                  on={category === c.id}
                  onPress={() => {
                    setCategory(c.id);
                    clear('category');
                  }}
                />
              ))}
            </View>
            {errors.category ? (
              <Text variant="caption" color={colors.danger} style={{ fontFamily: fonts.bold }}>
                {errors.category}
              </Text>
            ) : null}
          </FadeIn>

          <FadeIn index={2} style={{ gap: space(2) }}>
            <Text variant="smallBold">Order (optional)</Text>
            <PressableScale
              onPress={() => setOrderSheet(true)}
              scaleTo={0.985}
              accessibilityRole="button"
              accessibilityLabel={order ? `Order: ${order.event.title}. Change` : 'Choose an order'}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 56, padding: space(3), borderRadius: radius.md, borderWidth: 1, borderColor: colors.line }}
            >
              {order ? <Cover uri={order.event.coverUrl} seed={order.event.id} ratio={1} radius={8} style={{ width: 40 }} /> : <Ionicons name="receipt-outline" size={20} color={colors.ink3} />}
              <View style={{ flex: 1 }}>
                <Text variant="bodyBold" numberOfLines={1} color={order ? colors.ink : colors.ink3}>
                  {order ? order.event.title : 'Choose an order'}
                </Text>
                {order ? (
                  <Text variant="caption" color={colors.ink3}>
                    {formatCardDate(order.event.startsAt, order.event.timezone)} · {order.tickets.length} ticket{order.tickets.length === 1 ? '' : 's'}
                  </Text>
                ) : null}
              </View>
              <Ionicons name="chevron-down" size={18} color={colors.ink3} />
            </PressableScale>
          </FadeIn>

          <FadeIn index={3} style={{ gap: space(4) }}>
            <Field
              label="Subject"
              value={subject}
              onChangeText={(v) => (setSubject(v), clear('subject'))}
              error={errors.subject}
              placeholder="e.g. I can’t find my tickets"
              maxLength={120}
              returnKeyType="next"
              onSubmitEditing={() => messageRef.current?.focus()}
            />
            <Field
              ref={messageRef}
              label="Message"
              value={message}
              onChangeText={(v) => (setMessage(v), clear('message'))}
              error={errors.message}
              hint="Tell us what happened and what you expected. Include order numbers if you have them."
              placeholder="Describe the problem"
              multiline
              maxLength={5000}
              style={{ minHeight: 140, paddingTop: 13, paddingBottom: 13, textAlignVertical: 'top' }}
            />
          </FadeIn>
          {error ? <Notice tone="error">{error}</Notice> : null}
        </ScrollView>
        <View style={{ borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space(3), paddingBottom: insets.bottom + space(3), paddingHorizontal: r.gutter }}>
          <Button title="Send request" icon="send" kind="accent" size="lg" loading={sending} onPress={submit} style={{ width: '100%', maxWidth: r.readable - r.gutter * 2, alignSelf: 'center' }} />
        </View>
      </KeyboardAvoidingView>

      <Sheet visible={orderSheet} onClose={() => setOrderSheet(false)} title="Which order?">
        <View style={{ gap: space(2), paddingTop: space(1) }}>
          <PressableScale
            onPress={() => (setOrderId(undefined), setOrderSheet(false))}
            accessibilityRole="button"
            accessibilityLabel="No order"
            style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 52, padding: space(3), borderRadius: radius.md, backgroundColor: !orderId ? colors.yellowSoft : colors.surface2 }}
          >
            <Ionicons name="remove-circle-outline" size={20} color={colors.black} />
            <Text variant="bodyBold" style={{ flex: 1 }}>
              Not about an order
            </Text>
            {!orderId ? <Ionicons name="checkmark" size={18} color={colors.black} /> : null}
          </PressableScale>
          {(orders.data ?? []).map((o) => (
            <PressableScale
              key={o.id}
              onPress={() => {
                setOrderId(o.id);
                if (!category) setCategory('orders');
                setOrderSheet(false);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${o.event.title}, ${formatCardDate(o.event.startsAt, o.event.timezone)}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 60, padding: space(3), borderRadius: radius.md, backgroundColor: orderId === o.id ? colors.yellowSoft : colors.white, borderWidth: 1, borderColor: orderId === o.id ? colors.black : colors.line }}
            >
              <Cover uri={o.event.coverUrl} seed={o.event.id} ratio={1} radius={8} style={{ width: 44 }} />
              <View style={{ flex: 1 }}>
                <Text variant="bodyBold" numberOfLines={1}>
                  {o.event.title}
                </Text>
                <Text variant="caption" color={colors.ink3}>
                  {formatCardDate(o.event.startsAt, o.event.timezone)} · #{o.id.slice(0, 8).toUpperCase()}
                </Text>
              </View>
              {orderId === o.id ? <Ionicons name="checkmark" size={18} color={colors.black} /> : null}
            </PressableScale>
          ))}
          {orders.data && !orders.data.length ? (
            <Text color={colors.ink3} style={{ paddingVertical: space(3) }}>
              You don’t have any orders yet.
            </Text>
          ) : null}
        </View>
      </Sheet>
    </>
  );
}
