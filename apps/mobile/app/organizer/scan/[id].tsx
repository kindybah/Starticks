import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '@starticks/client';
import type { Attendee, Ticket } from '@starticks/shared';
import { groupCode } from '../../../src/components/TicketQR';
import { Button, IconButton, Ionicons, Text, type IconName } from '../../../src/components/ui';
import { api } from '../../../src/lib/api';
import { useAuth } from '../../../src/lib/auth';
import { useReduceMotion } from '../../../src/lib/motion';
import { useOrg } from '../../../src/lib/org';
import { colors, fonts, radius, space } from '../../../src/lib/theme';

type Kind = 'ok' | 'already' | 'wrong_event' | 'not_found' | 'error';
interface Scan {
  id: number;
  kind: Kind;
  code: string;
  ticket?: Ticket;
  message?: string;
  at: number;
}

const ORANGE = '#FF8A1F';
const KIND: Record<Kind, { bg: string; fg: string; sub: string; icon: IconName; title: string; autoMs: number }> = {
  ok: { bg: colors.teal, fg: colors.black, sub: 'rgba(0,0,0,0.68)', icon: 'checkmark', title: 'Checked in', autoMs: 1800 },
  already: { bg: colors.yellow, fg: colors.black, sub: 'rgba(0,0,0,0.68)', icon: 'repeat', title: 'Already checked in', autoMs: 4000 },
  wrong_event: { bg: ORANGE, fg: colors.black, sub: 'rgba(0,0,0,0.7)', icon: 'swap-horizontal', title: 'Wrong event', autoMs: 4000 },
  not_found: { bg: colors.danger, fg: colors.white, sub: 'rgba(255,255,255,0.8)', icon: 'close', title: 'Not found', autoMs: 3500 },
  error: { bg: '#2B2B31', fg: colors.white, sub: 'rgba(255,255,255,0.75)', icon: 'cloud-offline', title: 'Couldn’t check in', autoMs: 4000 },
};
/** Ignore the same code for this long after it was last seen, so a ticket held in frame isn't scanned repeatedly. */
const SAME_CODE_MS = 3000;

const native = Platform.OS !== 'web';
/** Distinct feel per result so staff can keep their eyes on the guest. */
function buzz(kind: Kind) {
  if (!native) return;
  const n = Haptics.NotificationFeedbackType;
  if (kind === 'ok') return void Haptics.notificationAsync(n.Success).catch(() => {});
  if (kind === 'already') return void Haptics.notificationAsync(n.Warning).catch(() => {});
  if (kind === 'wrong_event') {
    // Two heavy thumps: different from both "used" and "invalid".
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {}), 180);
    return;
  }
  Haptics.notificationAsync(n.Error).catch(() => {});
}

/** Ticket codes are letters and digits; QR payloads that are links carry the code as ?code= or the last path segment. */
const normalize = (raw: string) => {
  const s = raw.trim();
  const last = /^https?:\/\//i.test(s) ? (/[?&]code=([^&#]+)/.exec(s)?.[1] ?? s.split(/[?#]/)[0]!.split('/').filter(Boolean).pop() ?? '') : s;
  return last.toUpperCase().replace(/[^A-Z0-9]/g, '');
};
const time = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
const ticketKind = (t: Ticket) => (t.physical ? (t.serial ? `Physical ticket #${String(t.serial).padStart(4, '0')}` : 'Physical ticket') : 'Online ticket');

interface Counts {
  total: number;
  in: number;
  online: { total: number; in: number };
  physical: { total: number; in: number };
}
const EMPTY: Counts = { total: 0, in: 0, online: { total: 0, in: 0 }, physical: { total: 0, in: 0 } };
function countAttendees(list: Attendee[]): Counts {
  const c: Counts = { total: 0, in: 0, online: { total: 0, in: 0 }, physical: { total: 0, in: 0 } };
  for (const a of list) {
    const b = a.physical ? c.physical : c.online;
    c.total++;
    b.total++;
    if (a.checkedInAt) {
      c.in++;
      b.in++;
    }
  }
  return c;
}

function classify(e: unknown): { kind: Kind; message: string; ticket?: Ticket } {
  if (!(e instanceof ApiError)) return { kind: 'error', message: 'Check-in failed. Try again.' };
  if (e.status === 409) return { kind: 'already', message: e.message, ticket: e.data?.ticket as Ticket | undefined };
  if (e.status === 404) return { kind: 'not_found', message: 'No ticket with that code. Check the code or send the guest to the box office.' };
  // 400: ticket for another of the organizer's events · 403: door staff scanning an event they're not assigned to.
  if (e.status === 400 && /ticket is for/i.test(e.message)) return { kind: 'wrong_event', message: e.message };
  if (e.status === 403 && !e.issues?.role && !e.issues?.org) return { kind: 'wrong_event', message: 'This ticket is for an event you’re not scanning.' };
  if (e.status === 0) return { kind: 'error', message: 'No connection. Check Wi‑Fi or data and scan again.' };
  return { kind: 'error', message: e.message };
}

export default function Scanner() {
  useKeepAwake();
  const { id: eventId } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduce = useReduceMotion();
  const { user } = useAuth();
  const org = useOrg();
  const [permission, requestPermission] = useCameraPermissions();
  const [title, setTitle] = useState('');
  const titleRef = useRef(title);
  titleRef.current = title;
  const [loadError, setLoadError] = useState<string>();
  const [counts, setCounts] = useState<Counts>(EMPTY);
  const [sheet, setSheet] = useState<Scan>();
  const [recent, setRecent] = useState<Scan[]>([]);
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  const [torch, setTorch] = useState(false);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [focused, setFocused] = useState(true);
  const lastSeen = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const paused = useRef(false);
  paused.current = busy || !!sheet;
  const seq = useRef(0);

  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light');
      setFocused(true);
      return () => {
        setStatusBarStyle('dark');
        setFocused(false);
        setTorch(false);
      };
    }, []),
  );

  /** Membership removed while scanning: clear the org and go back to the organizer screen, which explains. */
  const lostAccess = useCallback(
    (e: unknown) => {
      if (!org.handleError(e)) return false;
      router.replace('/organizer');
      return true;
    },
    [org],
  );

  const loadCounts = useCallback(async () => {
    try {
      setCounts(countAttendees(await api.organizer.attendees(eventId!)));
    } catch (e) {
      lostAccess(e);
    }
  }, [eventId, lostAccess]);

  // The event name. Only "not yours to scan" locks the screen: a network blip mustn't stop the door, so retry instead.
  const loadEvent = useCallback(async () => {
    try {
      setTitle((await api.organizer.event(eventId!)).title);
      setLoadError(undefined);
    } catch (e) {
      if (lostAccess(e)) return;
      if (e instanceof ApiError && (e.status === 404 || e.status === 403)) setLoadError(e.status === 404 ? 'You can’t scan this event. Ask the account owner to add you to it.' : e.message);
    }
  }, [eventId, lostAccess]);
  useEffect(() => {
    void loadEvent();
  }, [eventId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live counter: refresh while the scanner is open (other doors scan too).
  useEffect(() => {
    if (!focused) return;
    void loadCounts();
    const t = setInterval(() => {
      void loadCounts();
      if (!titleRef.current) void loadEvent();
    }, 15_000);
    return () => clearInterval(t);
  }, [focused, loadCounts, loadEvent]);

  const check = useCallback(
    async (raw: string) => {
      const code = normalize(raw);
      if (!code || paused.current) return;
      setBusy(true);
      let r: Scan;
      try {
        const { ticket } = await api.organizer.checkIn(code, eventId);
        r = { id: ++seq.current, kind: 'ok', code, ticket, at: Date.now() };
        setCounts((c) => {
          const part = ticket.physical ? 'physical' : 'online';
          return { ...c, in: c.in + 1, [part]: { ...c[part], in: c[part].in + 1 } };
        });
      } catch (e) {
        if (lostAccess(e)) {
          setBusy(false);
          return;
        }
        const x = classify(e);
        r = { id: ++seq.current, kind: x.kind, code, ticket: x.ticket, message: x.message, at: Date.now() };
      }
      buzz(r.kind);
      setSheet(r);
      setRecent((list) => [r, ...list].slice(0, 12));
      setBusy(false);
    },
    [eventId, lostAccess],
  );

  const onScan = (s: BarcodeScanningResult) => {
    const code = normalize(s.data);
    const now = Date.now();
    const last = lastSeen.current;
    if (code === last.code && now - last.at < SAME_CODE_MS) {
      last.at = now; // still in frame: keep ignoring until it's been away for 3 s
      return;
    }
    if (paused.current) return;
    lastSeen.current = { code, at: now };
    void check(code);
  };

  const submitManual = () => {
    if (!manual.trim()) return;
    void check(manual);
    setManual('');
  };

  const dismiss = useCallback(() => setSheet(undefined), []);
  const pct = counts.total ? Math.round((counts.in / counts.total) * 100) : 0;
  const cameraOk = native && permission?.granted && !loadError;
  const youOwn = org.current?.role === 'owner';
  const who = (t: Ticket) => (t.checkedInBy ? (t.checkedInBy.toLowerCase() === user?.email.toLowerCase() ? 'you' : t.checkedInBy) : youOwn ? 'you' : 'the organizer');

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.black }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ paddingTop: insets.top + space(2), paddingHorizontal: space(4), paddingBottom: space(3), flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
        <IconButton icon="close" onPress={() => (router.canGoBack() ? router.back() : router.replace('/organizer'))} label="Close scanner" bg="rgba(255,255,255,0.12)" color={colors.white} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="caption" color="rgba(255,255,255,0.65)" numberOfLines={1}>
            {org.current ? `Check-in · ${org.current.orgName}` : 'Check-in'}
          </Text>
          <Text variant="bodyBold" color={colors.white} numberOfLines={1}>
            {title || (loadError ? 'Event unavailable' : 'Event check-in')}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: space(4), paddingBottom: insets.bottom + space(6), gap: space(4) }} keyboardShouldPersistTaps="handled">
        {/* Live counter */}
        <View
          accessible
          accessibilityLabel={`${counts.in} of ${counts.total} checked in. Online ${counts.online.in} of ${counts.online.total}. Physical ${counts.physical.in} of ${counts.physical.total}.`}
          style={{ backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: radius.lg, padding: space(4), gap: space(3) }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <View>
              <Text variant="caption" color="rgba(255,255,255,0.65)">
                Checked in
              </Text>
              <Text style={{ fontFamily: fonts.extrabold, fontSize: 34, lineHeight: 38, letterSpacing: -1, color: colors.yellow }}>
                {counts.in}
                <Text style={{ fontFamily: fonts.bold, fontSize: 20, color: 'rgba(255,255,255,0.6)' }}> / {counts.total}</Text>
              </Text>
            </View>
            <Text variant="h2" color={colors.white}>
              {pct}%
            </Text>
          </View>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' }}>
            <View style={{ width: `${pct}%`, height: '100%', backgroundColor: colors.yellow }} />
          </View>
          <View style={{ flexDirection: 'row', gap: space(2) }}>
            {(
              [
                ['phone-portrait-outline', 'Online', counts.online],
                ['ticket-outline', 'Physical', counts.physical],
              ] as const
            ).map(([icon, label, c]) => (
              <View
                key={label}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 10, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.06)' }}
              >
                <Ionicons name={icon} size={16} color="rgba(255,255,255,0.7)" />
                <Text variant="small" color="rgba(255,255,255,0.7)" style={{ flex: 1 }}>
                  {label}
                </Text>
                <Text variant="smallBold" color={colors.white}>
                  {c.in}/{c.total}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* Camera */}
        <View style={{ height: Math.min(340, Math.max(240, height * 0.36)), borderRadius: radius.xl, overflow: 'hidden', backgroundColor: '#111' }}>
          {cameraOk ? (
            <CameraView style={{ flex: 1 }} facing={facing} enableTorch={torch && facing === 'back'} active={focused} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={onScan} />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(6), gap: space(3) }}>
              <Ionicons name={loadError ? 'lock-closed-outline' : 'camera-outline'} size={36} color={colors.white} />
              <Text variant="h3" color={colors.white} style={{ textAlign: 'center' }}>
                {loadError ?? (Platform.OS === 'web' ? 'Camera scanning works in the iOS and Android app' : 'Allow camera access to scan tickets')}
              </Text>
              {native && !loadError ? (
                <Button
                  title={permission?.canAskAgain === false ? 'Open settings to allow camera' : 'Allow camera'}
                  kind="accent"
                  onPress={() => (permission?.canAskAgain === false ? Linking.openSettings().catch(() => {}) : requestPermission())}
                />
              ) : null}
              {!loadError ? (
                <Text variant="small" color="rgba(255,255,255,0.65)" style={{ textAlign: 'center' }}>
                  You can always type the ticket code below.
                </Text>
              ) : null}
            </View>
          )}
          {cameraOk ? (
            <>
              <View
                pointerEvents="none"
                style={{ position: 'absolute', top: '16%', bottom: '24%', left: '20%', right: '20%', borderWidth: 3, borderColor: busy ? colors.white : colors.yellow, borderRadius: radius.lg }}
              />
              <View style={{ position: 'absolute', left: space(3), right: space(3), bottom: space(3), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <IconButton
                  icon={torch ? 'flashlight' : 'flashlight-outline'}
                  onPress={() => setTorch((t) => !t)}
                  label={torch ? 'Turn torch off' : 'Turn torch on'}
                  bg={torch ? colors.yellow : 'rgba(0,0,0,0.55)'}
                  color={torch ? colors.black : colors.white}
                  size={48}
                />
                <View style={{ paddingHorizontal: 12, height: 30, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center' }}>
                  <Text variant="smallBold" color={colors.white}>
                    {busy ? 'Checking…' : sheet ? 'Paused' : 'Scanning'}
                  </Text>
                </View>
                <IconButton
                  icon="camera-reverse-outline"
                  onPress={() => {
                    setFacing((f) => (f === 'back' ? 'front' : 'back'));
                    setTorch(false);
                  }}
                  label={facing === 'back' ? 'Use front camera' : 'Use back camera'}
                  bg="rgba(0,0,0,0.55)"
                  color={colors.white}
                  size={48}
                />
              </View>
            </>
          ) : null}
        </View>

        {/* Manual entry */}
        <View style={{ gap: space(2) }}>
          <Text variant="eyebrow" color="rgba(255,255,255,0.6)">
            Type a code
          </Text>
          <View style={{ flexDirection: 'row', gap: space(2) }}>
            <TextInput
              value={manual}
              onChangeText={(t) => setManual(t.toUpperCase())}
              placeholder="e.g. 7KQ2-M9XA"
              placeholderTextColor="rgba(255,255,255,0.35)"
              autoCapitalize="characters"
              autoCorrect={false}
              accessibilityLabel="Ticket code"
              returnKeyType="done"
              editable={!loadError}
              onSubmitEditing={submitManual}
              style={{
                flex: 1,
                minWidth: 0,
                height: 54,
                borderRadius: radius.md,
                backgroundColor: 'rgba(255,255,255,0.1)',
                color: colors.white,
                paddingHorizontal: space(4),
                fontFamily: fonts.bold,
                fontSize: 17,
                letterSpacing: 1.5,
              }}
            />
            <Button
              title="Check in"
              kind="accent"
              size="lg"
              style={{ flexShrink: 0, paddingHorizontal: space(4) }}
              loading={busy && !sheet}
              disabled={!manual.trim() || !!loadError}
              onPress={submitManual}
            />
          </View>
        </View>

        {recent.length > 0 ? (
          <View style={{ gap: space(1) }}>
            <Text variant="eyebrow" color="rgba(255,255,255,0.6)">
              Recent scans
            </Text>
            {recent.map((r) => {
              const s = KIND[r.kind];
              const label = r.ticket ? `${r.ticket.holderName} · ${r.ticket.physical ? ticketKind(r.ticket).replace('Physical ticket ', 'Physical ') : r.ticket.tierName}` : groupCode(r.code);
              return (
                <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: s.bg }} />
                  <Text variant="smallBold" color={colors.white} style={{ flex: 1 }} numberOfLines={1}>
                    {label}
                  </Text>
                  <Text variant="caption" color="rgba(255,255,255,0.6)">
                    {s.title} · {new Date(r.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : (
          <Text variant="small" color="rgba(255,255,255,0.55)">
            Results fill the screen: teal checked in, yellow already used, orange wrong event, red not found.
          </Text>
        )}
      </ScrollView>

      {sheet ? <ResultSheet key={sheet.id} scan={sheet} onDone={dismiss} reduce={reduce} who={who} bottom={insets.bottom} minHeight={height * 0.6} /> : null}
    </KeyboardAvoidingView>
  );
}

/** Large, colour-coded result. Auto-dismisses (then scanning resumes); tap anywhere to scan the next ticket sooner. */
function ResultSheet({ scan, onDone, reduce, who, bottom, minHeight }: { scan: Scan; onDone: () => void; reduce: boolean; who: (t: Ticket) => string; bottom: number; minHeight: number }) {
  const s = KIND[scan.kind];
  const enter = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  const timer = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!reduce) Animated.spring(enter, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 4 }).start();
    const t = Animated.timing(timer, { toValue: 0, duration: s.autoMs, easing: Easing.linear, useNativeDriver: false });
    t.start(({ finished }) => finished && onDone());
    return () => t.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const t = scan.ticket;
  return (
    <Pressable
      onPress={onDone}
      accessibilityRole="button"
      accessibilityLabel={`${s.title}. ${t ? `${t.holderName}, ${ticketKind(t)}` : (scan.message ?? '')}. Tap to scan next.`}
      style={{ position: 'absolute', inset: 0, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' }}
    >
      <Animated.View
        accessibilityLiveRegion="assertive"
        style={{
          minHeight,
          backgroundColor: s.bg,
          borderTopLeftRadius: radius.xl + 8,
          borderTopRightRadius: radius.xl + 8,
          paddingHorizontal: space(6),
          paddingTop: space(8),
          paddingBottom: bottom + space(6),
          gap: space(3),
          opacity: enter,
          transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) }],
        }}
      >
        <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: s.fg, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={s.icon} size={50} color={s.bg} />
        </View>
        <Text style={{ fontFamily: fonts.extrabold, fontSize: 40, lineHeight: 44, letterSpacing: -1.2, color: s.fg }}>{s.title}</Text>

        {t ? (
          <View style={{ gap: space(2) }}>
            <Text variant="h2" color={s.fg} numberOfLines={2}>
              {t.holderName}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
              <Pill icon={t.physical ? 'ticket' : 'phone-portrait'} label={ticketKind(t)} fg={s.fg} strong />
              <Pill icon="pricetag" label={t.tierName} fg={s.fg} />
            </View>
            {t.checkedInAt ? (
              <Text variant="bodyBold" color={s.sub}>
                {scan.kind === 'ok' ? `Checked in by ${who(t)} · ${time(t.checkedInAt)}` : `Checked in by ${who(t)} at ${time(t.checkedInAt)}`}
              </Text>
            ) : null}
          </View>
        ) : (
          <Text variant="h3" color={s.fg}>
            {scan.kind === 'already' ? 'This ticket was already used.' : scan.message}
          </Text>
        )}
        <Text variant="smallBold" color={s.sub} style={{ letterSpacing: 1.2 }}>
          {groupCode(scan.code)}
        </Text>

        <View style={{ flex: 1 }} />
        <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.15)', overflow: 'hidden' }}>
          <Animated.View style={{ height: '100%', backgroundColor: s.fg, width: timer.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 54, borderRadius: radius.md, backgroundColor: s.fg }}>
          <Ionicons name="scan" size={20} color={s.bg} />
          <Text variant="bodyBold" color={s.bg} style={{ fontSize: 16 }}>
            Scan next
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

function Pill({ icon, label, fg, strong }: { icon: IconName; label: string; fg: string; strong?: boolean }) {
  const ink = strong ? (fg === colors.white ? colors.black : colors.white) : fg;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 32,
        paddingHorizontal: 12,
        borderRadius: radius.pill,
        backgroundColor: strong ? fg : 'transparent',
        borderWidth: 1.5,
        borderColor: fg,
      }}
    >
      <Ionicons name={icon} size={15} color={ink} />
      <Text variant="smallBold" color={ink}>
        {label}
      </Text>
    </View>
  );
}
