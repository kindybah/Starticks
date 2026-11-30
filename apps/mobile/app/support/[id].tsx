import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Animated, Easing, FlatList, KeyboardAvoidingView, Platform, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SupportMessage, SupportThread, SupportTicket } from '@starticks/shared';
import { Avatar } from '../../src/components/community';
import { StatusChip } from '../../src/components/StatusChip';
import { ErrorState, IconButton, Ionicons, Skeleton, Text } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { currentLocale, tr, useT } from '../../src/lib/i18n';
import { FadeIn, PopIn, PressableScale, haptic, useReduceMotion, useResponsive } from '../../src/lib/motion';
import { useOnForeground, useRealtime, useRealtimeEvent, type RealtimeStatus } from '../../src/lib/realtime';
import { categoryName } from '../../src/lib/support';
import { colors, fonts, radius, space } from '../../src/lib/theme';

/** A message as shown: server messages plus optimistic ones still sending (or failed). */
type Msg = SupportMessage & { localState?: 'sending' | 'failed' };

const POLL_MS = 10_000;
/** The composer draws its own field; drop the browser focus ring on web. */
const webNoOutline = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as object;
const TYPING_MS = 5_000;

const byTime = (a: Msg, b: Msg) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** Adds/replaces messages by id, keeping order by time. */
function merge(list: Msg[], incoming: Msg[]) {
  const map = new Map(list.map((m) => [m.id, m]));
  for (const m of incoming) map.set(m.id, m);
  return [...map.values()].sort(byTime);
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString(currentLocale(), { hour: 'numeric', minute: '2-digit' });
function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return tr('when.today');
  if (d.toDateString() === y.toDateString()) return tr('support.yesterday');
  return d.toLocaleDateString(currentLocale(), { weekday: 'short', month: 'short', day: 'numeric' });
}

/* ------------------------------------------------------------------ Live pill */
function LivePill({ status }: { status: RealtimeStatus }) {
  const reduce = useReduceMotion();
  const pulse = useRef(new Animated.Value(1)).current;
  const live = status === 'live';
  useEffect(() => {
    if (!live || reduce) return pulse.setValue(1);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.35, duration: 900, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [live, reduce, pulse]);
  if (status === 'off') return null;
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={live ? tr('support.live') : tr('support.reconnecting')}
      accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 24, paddingHorizontal: 9, borderRadius: radius.pill, backgroundColor: live ? 'rgba(0,217,197,0.16)' : 'rgba(255,195,44,0.16)' }}
    >
      <Animated.View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: live ? colors.teal : colors.yellow, opacity: pulse }} />
      <Text variant="caption" color={live ? colors.teal : colors.yellow} style={{ fontFamily: fonts.bold }}>
        {live ? tr('support.live') : `${tr('support.reconnecting')}…`}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ Typing dots */
function TypingDots() {
  const reduce = useReduceMotion();
  const dots = [useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current];
  useEffect(() => {
    if (reduce) return;
    const loops = dots.map((d, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 150),
          Animated.timing(d, { toValue: 1, duration: 300, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(d, { toValue: 0, duration: 300, easing: Easing.in(Easing.quad), useNativeDriver: true }),
          Animated.delay((2 - i) * 150 + 200),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space(2), paddingHorizontal: space(4), paddingVertical: space(1) }} accessibilityLiveRegion="polite" accessibilityLabel={tr('support.typing')}>
      <Avatar name="Starticks" size={28} bg={colors.black} fg={colors.yellow} />
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', gap: 4, paddingHorizontal: 14, height: 36, alignItems: 'center', borderRadius: 18, borderBottomLeftRadius: 6, backgroundColor: colors.surface2 }}>
          {dots.map((d, i) => (
            <Animated.View
              key={i}
              style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.ink3, opacity: reduce ? 0.6 : d.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }), transform: [{ translateY: d.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }) }] }}
            />
          ))}
        </View>
        <Text variant="caption" color={colors.ink3}>
          {tr('support.typing')}…
        </Text>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ Bubbles */
function Bubble({ m, first, last, onRetry, maxW }: { m: Msg; first: boolean; last: boolean; onRetry: (m: Msg) => void; maxW: number }) {
  if (m.role === 'system')
    return (
      <View style={{ alignItems: 'center', paddingVertical: space(2), paddingHorizontal: space(6) }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.surface2 }}>
          <Ionicons name="information-circle-outline" size={14} color={colors.ink3} />
          <Text variant="caption" color={colors.ink3} style={{ textAlign: 'center', flexShrink: 1 }}>
            {m.body}
          </Text>
        </View>
      </View>
    );
  const mine = m.role === 'user';
  const failed = m.localState === 'failed';
  const corner = 20;
  return (
    <View style={{ flexDirection: 'row', justifyContent: mine ? 'flex-end' : 'flex-start', alignItems: 'flex-end', gap: space(2), paddingHorizontal: space(4), marginTop: first ? space(3) : 3 }}>
      {!mine ? <View style={{ width: 28 }}>{last ? <Avatar uri={m.authorAvatarUrl} name={m.authorName} size={28} bg={colors.black} fg={colors.yellow} /> : null}</View> : null}
      <View style={{ maxWidth: maxW, alignItems: mine ? 'flex-end' : 'flex-start', gap: 3 }}>
        {!mine && first ? (
          <Text variant="caption" color={colors.ink3} style={{ marginLeft: 4 }}>
            {m.authorName} · {tr('support.team')}
          </Text>
        ) : null}
        <PressableScale
          disabled={!failed}
          onPress={() => onRetry(m)}
          accessibilityRole={failed ? 'button' : 'text'}
          accessibilityLabel={`${mine ? tr('support.you') : m.authorName}: ${m.body}. ${failed ? tr('support.notSent') : m.localState === 'sending' ? tr('support.sending') : clock(m.createdAt)}`}
          style={{
            paddingHorizontal: 14,
            paddingVertical: 10,
            backgroundColor: mine ? (failed ? colors.dangerSoft : colors.black) : colors.surface2,
            borderRadius: corner,
            borderBottomRightRadius: mine && last ? 6 : corner,
            borderBottomLeftRadius: !mine && last ? 6 : corner,
            borderTopRightRadius: mine && !first ? 8 : corner,
            borderTopLeftRadius: !mine && !first ? 8 : corner,
            opacity: m.localState === 'sending' ? 0.7 : 1,
          }}
        >
          <Text color={mine ? (failed ? colors.danger : colors.white) : colors.ink} style={{ fontSize: 15, lineHeight: 21 }} selectable>
            {m.body}
          </Text>
        </PressableScale>
        {last || failed ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginHorizontal: 4 }}>
            {failed ? (
              <>
                <Ionicons name="alert-circle" size={13} color={colors.danger} />
                <Text variant="caption" color={colors.danger} style={{ fontFamily: fonts.bold }}>
                  {tr('support.notSent')}
                </Text>
              </>
            ) : m.localState === 'sending' ? (
              <Text variant="caption" color={colors.ink3}>
                {tr('support.sending')}…
              </Text>
            ) : (
              <>
                <Text variant="caption" color={colors.ink3}>
                  {clock(m.createdAt)}
                </Text>
                {mine ? <Ionicons name="checkmark-done" size={13} color={colors.tealInk} /> : null}
              </>
            )}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function DaySeparator({ iso }: { iso: string }) {
  return (
    <View style={{ alignItems: 'center', paddingTop: space(4), paddingBottom: space(1) }}>
      <Text variant="caption" color={colors.ink3} style={{ fontFamily: fonts.bold }}>
        {dayLabel(iso)}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ Satisfaction */
function Satisfaction({ ticket, onRated }: { ticket: SupportTicket; onRated: (t: SupportTicket) => void }) {
  const [busy, setBusy] = useState<'good' | 'bad' | null>(null);
  const rate = async (rating: 'good' | 'bad') => {
    setBusy(rating);
    haptic[rating === 'good' ? 'success' : 'tap']();
    try {
      onRated(await api.rateSupport(ticket.id, rating));
    } catch {
      setBusy(null);
    }
  };
  if (ticket.satisfaction)
    return (
      <PopIn style={{ marginHorizontal: space(4), marginVertical: space(3) }}>
        <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center', padding: space(3), borderRadius: radius.lg, backgroundColor: colors.successSoft }} accessibilityLiveRegion="polite">
          <Ionicons name="heart" size={18} color={colors.success} />
          <Text variant="smallBold" color={colors.success} style={{ flex: 1 }}>
            {tr('support.thanksFeedback')}
          </Text>
        </View>
      </PopIn>
    );
  return (
    <FadeIn style={{ marginHorizontal: space(4), marginVertical: space(3) }}>
      <View style={{ padding: space(4), borderRadius: radius.lg, backgroundColor: colors.black, gap: space(3) }}>
        <View style={{ gap: 2 }}>
          <Text variant="bodyBold" color={colors.white}>
            {tr('support.howDidWeDo')}
          </Text>
          <Text variant="small" color="rgba(255,255,255,0.7)">
            {tr('support.resolvedRate')}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: space(3) }}>
          {(['good', 'bad'] as const).map((k) => (
            <PressableScale
              key={k}
              onPress={() => rate(k)}
              disabled={!!busy}
              scaleTo={0.92}
              accessibilityRole="button"
              accessibilityLabel={k === 'good' ? tr('support.good') : tr('support.notGreat')}
              style={{ flex: 1, height: 48, borderRadius: radius.md, backgroundColor: k === 'good' ? colors.yellow : 'rgba(255,255,255,0.12)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}
            >
              {busy === k ? <ActivityIndicator color={k === 'good' ? colors.black : colors.white} /> : <Ionicons name={k === 'good' ? 'thumbs-up' : 'thumbs-down'} size={18} color={k === 'good' ? colors.black : colors.white} />}
              <Text variant="smallBold" color={k === 'good' ? colors.black : colors.white}>
                {k === 'good' ? tr('support.good') : tr('support.notGreat')}
              </Text>
            </PressableScale>
          ))}
        </View>
      </View>
    </FadeIn>
  );
}

/* ------------------------------------------------------------------ Screen */
type Row = { kind: 'msg'; m: Msg; first: boolean; last: boolean } | { kind: 'day'; iso: string; key: string };

export default function SupportChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const { user } = useAuth();
  const t = useT();
  const { status, typing, refreshSupportUnread } = useRealtime();
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loadError, setLoadError] = useState<string>();
  const [draft, setDraft] = useState('');
  const [agentTyping, setAgentTyping] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const focused = useRef(false);
  const seq = useRef(0);
  const loaded = useRef(false);

  const markRead = useCallback(() => {
    if (!id || !focused.current) return;
    api.markSupportRead(id).then(refreshSupportUnread, () => {});
    setTicket((t) => (t ? { ...t, unreadByUser: 0 } : t));
  }, [id, refreshSupportUnread]);

  /** Fetches the thread (initial load, polling, foreground). Keeps optimistic messages that are still pending. */
  const load = useCallback(async () => {
    if (!id) return;
    try {
      const th: SupportThread = await api.supportTicket(id);
      loaded.current = true;
      setTicket(th.ticket);
      setMessages((prev) => {
        const serverIds = new Set(th.messages.map((m) => m.id));
        const pending = prev.filter((m) => m.localState && !serverIds.has(m.id));
        return merge(th.messages, pending);
      });
      setLoadError(undefined);
      if (th.ticket.unreadByUser > 0) markRead();
    } catch (e) {
      // Once the thread is on screen, a failed poll stays silent (the next one catches up).
      if (!loaded.current) setLoadError(e instanceof Error ? e.message : t('support.loadFailed'));
    }
  }, [id, markRead]);

  useEffect(() => {
    void load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      markRead();
      return () => {
        focused.current = false;
      };
    }, [markRead]),
  );

  // Fallback polling every 10 s while the socket isn't live (and the app is in the foreground).
  // Depends on the boolean, not the status: reconnect attempts flip connecting/offline and mustn't reset the timer.
  const live = status === 'live';
  useEffect(() => {
    if (live) return;
    const t = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [live, load]);
  // Catch up when the socket (re)connects or the app comes back.
  useEffect(() => {
    if (live) void load();
  }, [live, load]);
  useOnForeground(() => void load());

  useRealtimeEvent((e) => {
    if (e.type === 'support.message' && e.ticketId === id) {
      setTicket(e.ticket);
      setMessages((prev) => merge(prev, [e.message]));
      if (e.message.role === 'agent') {
        setAgentTyping(false);
        haptic.light();
        markRead();
      }
    } else if (e.type === 'support.ticket' && e.ticket.id === id) {
      setTicket(e.ticket);
    } else if (e.type === 'support.typing' && e.ticketId === id && e.role === 'agent') {
      setAgentTyping(true);
      clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setAgentTyping(false), TYPING_MS);
    }
  });
  useEffect(() => () => clearTimeout(typingTimer.current), []);

  const sendBody = async (body: string, localId: string) => {
    try {
      const res = await api.sendSupportMessage(id!, body);
      setTicket(res.ticket);
      // Drop the optimistic copy; the real message may already have arrived over the socket (same id → no dupe).
      setMessages((prev) => merge(prev.filter((m) => m.id !== localId), [res.message]));
    } catch {
      haptic.error();
      setMessages((prev) => prev.map((m) => (m.id === localId ? { ...m, localState: 'failed' } : m)));
    }
  };

  const send = () => {
    const body = draft.trim();
    if (!body || !user || !id) return;
    haptic.light();
    const localId = `local-${Date.now()}-${seq.current++}`;
    const optimistic: Msg = { id: localId, ticketId: id, authorId: user.id, authorName: user.name, authorAvatarUrl: user.avatarUrl, role: 'user', body, createdAt: new Date().toISOString(), localState: 'sending' };
    setMessages((prev) => merge(prev, [optimistic]));
    setDraft('');
    void sendBody(body, localId);
  };

  const retry = (m: Msg) => {
    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, localState: 'sending', createdAt: new Date().toISOString() } : x)));
    void sendBody(m.body, m.id);
  };

  // Rows for the inverted list (newest first), with grouping and day separators.
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    messages.forEach((m, i) => {
      const prev = messages[i - 1];
      const next = messages[i + 1];
      const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
      if (newDay) out.push({ kind: 'day', iso: m.createdAt, key: `day-${m.createdAt.slice(0, 10)}` });
      const gap = (a?: Msg, b?: Msg) => !a || !b || a.role !== b.role || a.authorId !== b.authorId || Math.abs(Date.parse(b.createdAt) - Date.parse(a.createdAt)) > 5 * 60_000;
      out.push({ kind: 'msg', m, first: newDay || gap(prev, m), last: gap(m, next) || (!!next && new Date(next.createdAt).toDateString() !== new Date(m.createdAt).toDateString()) });
    });
    return out.reverse();
  }, [messages]);

  const maxW = Math.min(r.width * 0.78, 520);
  const resolved = ticket?.status === 'resolved';

  const header = (
    <View style={{ backgroundColor: colors.black, paddingTop: insets.top + space(1), paddingBottom: space(3) }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space(3), paddingHorizontal: space(3), width: '100%', maxWidth: r.maxContent, alignSelf: 'center' }}>
        <IconButton icon="chevron-back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/support'))} label={t('common.back')} bg="rgba(255,255,255,0.12)" color={colors.white} />
        <View style={{ flex: 1, gap: 6, paddingTop: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
            <Text variant="h3" color={colors.white} numberOfLines={1} accessibilityRole="header" style={{ flex: 1 }}>
              {ticket?.subject ?? t('account.support')}
            </Text>
            <LivePill status={status} />
          </View>
          {ticket ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
              <StatusChip status={ticket.status} />
              <Text variant="caption" color="rgba(255,255,255,0.65)" numberOfLines={1} style={{ flex: 1 }}>
                {ticket.ref} · {categoryName(ticket.category)}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );

  if (!ticket)
    return (
      <View style={{ flex: 1, backgroundColor: colors.white }}>
        <Stack.Screen options={{ headerShown: false }} />
        {header}
        {loadError ? (
          <ErrorState message={loadError} onRetry={load} />
        ) : (
          <View style={{ padding: space(4), gap: space(3) }}>
            <Skeleton h={56} w="70%" r={20} />
            <Skeleton h={44} w="55%" r={20} style={{ alignSelf: 'flex-end' }} />
            <Skeleton h={72} w="75%" r={20} />
          </View>
        )}
      </View>
    );

  return (
    <View style={{ flex: 1, backgroundColor: colors.white }}>
      <Stack.Screen options={{ headerShown: false }} />
      {header}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          inverted
          data={rows}
          keyExtractor={(row) => (row.kind === 'msg' ? row.m.id : row.key)}
          renderItem={({ item }) =>
            item.kind === 'day' ? (
              <DaySeparator iso={item.iso} />
            ) : (
              <FadeIn from={10} duration={260}>
                <Bubble m={item.m} first={item.first} last={item.last} onRetry={retry} maxW={maxW} />
              </FadeIn>
            )
          }
          ListHeaderComponent={
            <View style={{ paddingBottom: space(2) }}>
              {agentTyping ? <TypingDots /> : null}
              {resolved ? <Satisfaction ticket={ticket} onRated={setTicket} /> : null}
            </View>
          }
          ListFooterComponent={
            <View style={{ alignItems: 'center', paddingTop: space(5), paddingHorizontal: space(8), gap: space(2) }}>
              <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.yellowSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="chatbubbles" size={22} color={colors.black} />
              </View>
              <Text variant="small" color={colors.ink3} style={{ textAlign: 'center' }}>
                {t('support.intro')}
              </Text>
            </View>
          }
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={{ paddingVertical: space(2), width: '100%', maxWidth: r.maxContent, alignSelf: 'center' }}
          style={{ flex: 1 }}
        />

        <View style={{ borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.white, paddingTop: space(2), paddingBottom: Math.max(insets.bottom, space(2)) + space(1), paddingHorizontal: space(3) }}>
          {resolved ? (
            <Text variant="caption" color={colors.ink3} style={{ textAlign: 'center', marginBottom: space(2) }}>
              {t('support.resolvedReopen')}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space(2), width: '100%', maxWidth: r.maxContent, alignSelf: 'center' }}>
            <TextInput
              value={draft}
              onChangeText={(v) => {
                setDraft(v);
                if (v.trim()) typing(id!);
              }}
              placeholder={t('support.writeMessage')}
              placeholderTextColor="#9A9AA3"
              multiline
              maxLength={5000}
              accessibilityLabel={t('support.message')}
              onKeyPress={(e) => {
                // Web / hardware keyboards: Enter sends, Shift+Enter adds a line.
                const ne = e.nativeEvent as { key: string; shiftKey?: boolean };
                if (Platform.OS === 'web' && ne.key === 'Enter' && !ne.shiftKey) {
                  (e as unknown as { preventDefault?: () => void }).preventDefault?.();
                  send();
                }
              }}
              style={{ ...webNoOutline, flex: 1, minHeight: 46, maxHeight: 140, borderRadius: 23, backgroundColor: colors.surface2, paddingHorizontal: space(4), paddingTop: 12, paddingBottom: 12, fontFamily: fonts.medium, fontSize: 16, color: colors.ink }}
            />
            <SendButton disabled={!draft.trim()} onPress={send} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

function SendButton({ disabled, onPress }: { disabled: boolean; onPress: () => void }) {
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(disabled ? 0 : 1)).current;
  useEffect(() => {
    if (reduce) return v.setValue(disabled ? 0 : 1);
    Animated.spring(v, { toValue: disabled ? 0 : 1, useNativeDriver: true, speed: 18, bounciness: 10 }).start();
  }, [disabled, reduce, v]);
  return (
    <PressableScale onPress={onPress} disabled={disabled} scaleTo={0.88} accessibilityRole="button" accessibilityLabel={tr('support.send')} accessibilityState={{ disabled }}>
      <Animated.View
        style={{
          width: 46,
          height: 46,
          borderRadius: 23,
          backgroundColor: colors.yellow,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }),
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }, { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['-20deg', '0deg'] }) }],
        }}
      >
        <Ionicons name="arrow-up" size={22} color={colors.black} />
      </Animated.View>
    </PressableScale>
  );
}

