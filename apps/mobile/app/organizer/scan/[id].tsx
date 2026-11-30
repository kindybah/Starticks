import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '@starticks/client';
import type { ScanRecord, Ticket } from '@starticks/shared';
import { ScanHistoryList, ScanResultPanel, type ScanResult, type Verdict } from '../../../src/components/ScanKit';
import { Button, IconButton, Ionicons, Text } from '../../../src/components/ui';
import { api } from '../../../src/lib/api';
import { useAuth } from '../../../src/lib/auth';
import { tr, useT } from '../../../src/lib/i18n';
import { useReduceMotion } from '../../../src/lib/motion';
import { useOrg } from '../../../src/lib/org';
import { colors, fonts, radius, space } from '../../../src/lib/theme';

/** After "Scan next", the ticket that was just scanned is ignored while it stays in frame (and for this long after). */
const SAME_CODE_MS = 3000;
/** Counter and history refresh: other doors scan too. */
const REFRESH_MS = 10_000;

const native = Platform.OS !== 'web';
/** Distinct feel per result so staff can keep their eyes on the guest. */
function buzz(r: ScanResult) {
  if (!native) return;
  const n = Haptics.NotificationFeedbackType;
  if (r.verdict === 'valid') return void Haptics.notificationAsync(n.Success).catch(() => {});
  if (r.verdict === 'duplicate') return void Haptics.notificationAsync(n.Warning).catch(() => {});
  if (r.reason === 'other_event' || r.reason === 'not_assigned') {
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

/** Turns the API's refusal into what the door needs to know. */
function classify(e: unknown, code: string, id: number): ScanResult {
  const base = { id, code, verdict: 'invalid' as Verdict };
  if (!(e instanceof ApiError)) return { ...base, title: tr('scan.failed'), reason: 'error', message: tr('scan.failedBody') };
  if (e.status === 409 && e.data?.ticket) return { ...base, verdict: 'duplicate', title: tr('scan.already'), ticket: e.data.ticket as Ticket };
  if (e.status === 0) return { ...base, title: tr('scan.offline'), reason: 'offline', message: tr('scan.offlineBody') };
  if (e.status === 400 && e.issues?.event === 'other_event') return { ...base, title: tr('scan.wrongEvent'), reason: 'other_event', message: tr('scan.wrongEventBody', { message: e.message }) };
  if (e.status === 403 && e.issues?.event === 'other_event') return { ...base, title: tr('scan.notYours'), reason: 'not_assigned', message: tr('scan.notYoursBody') };
  if (e.status === 404) {
    const reason = e.issues?.code ?? 'not_found';
    return { ...base, title: reason === 'not_found' ? tr('scan.notFound') : tr('scan.invalid'), reason, message: e.message };
  }
  return { ...base, title: tr('scan.cant'), reason: 'error', message: e.message };
}

interface History {
  scans: ScanRecord[];
  totals: { admitted: number; total: number; physicalAdmitted: number };
  at: number;
}

export default function Scanner() {
  useKeepAwake();
  const { id: eventId } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduce = useReduceMotion();
  const { user } = useAuth();
  const t = useT();
  const org = useOrg();
  const [permission, requestPermission] = useCameraPermissions();
  const [title, setTitle] = useState('');
  const [loadError, setLoadError] = useState<string>();
  const [history, setHistory] = useState<History | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [tab, setTab] = useState<'scan' | 'history'>('scan');
  const [result, setResult] = useState<ScanResult>();
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  const [torch, setTorch] = useState(false);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [focused, setFocused] = useState(true);
  const lastSeen = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  /** One at a time: true from the moment a code is read until "Scan next". */
  const paused = useRef(false);
  paused.current = busy || !!result;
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

  // Scan history (every door) and the admitted counter. Only "not yours to scan" locks the screen: a network blip
  // mustn't stop the door, so keep retrying.
  const loadHistory = useCallback(async () => {
    try {
      const h = await api.organizer.scanHistory(eventId!, 200);
      setHistory({ scans: h.scans, totals: h.totals, at: Date.now() });
      setTitle(h.event.title);
      setLoadError(undefined);
      setHistoryError(false);
    } catch (e) {
      if (lostAccess(e)) return;
      setHistoryError(true);
      if (e instanceof ApiError && (e.status === 404 || e.status === 403)) setLoadError(e.status === 404 ? tr('scan.cantScanEvent') : e.message);
    }
  }, [eventId, lostAccess]);

  useEffect(() => {
    if (!focused) return;
    void loadHistory();
    const timer = setInterval(() => void loadHistory(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [focused, loadHistory]);

  const check = useCallback(
    async (raw: string) => {
      const code = normalize(raw);
      if (!code || paused.current) return;
      paused.current = true;
      setBusy(true);
      const id = ++seq.current;
      let r: ScanResult;
      try {
        const { ticket } = await api.organizer.checkIn(code, eventId);
        r = { id, verdict: 'valid', code, title: tr('scan.valid'), ticket };
      } catch (e) {
        if (lostAccess(e)) {
          setBusy(false);
          return;
        }
        r = classify(e, code, id);
      }
      buzz(r);
      setResult(r);
      setBusy(false);
      void loadHistory();
    },
    [eventId, lostAccess, loadHistory],
  );

  const onScan = (s: BarcodeScanningResult) => {
    const code = normalize(s.data);
    const now = Date.now();
    const last = lastSeen.current;
    if (paused.current) return;
    if (code === last.code && now - last.at < SAME_CODE_MS) {
      last.at = now; // still in frame: keep ignoring until it's been away for a few seconds
      return;
    }
    lastSeen.current = { code, at: now };
    void check(code);
  };

  const submitManual = () => {
    if (!manual.trim() || paused.current) return;
    void check(manual);
    setManual('');
  };

  const next = useCallback(() => {
    // Start the "same ticket still in frame" window now, so the ticket just shown isn't read again.
    if (lastSeen.current.code) lastSeen.current.at = Date.now();
    setResult(undefined);
  }, []);

  const totals = history?.totals;
  const pct = totals?.total ? Math.round((totals.admitted / totals.total) * 100) : 0;
  const cameraOk = native && permission?.granted && !loadError;
  const youOwn = org.current?.role === 'owner';
  const who = (email?: string) => (email ? (email.toLowerCase() === user?.email.toLowerCase() ? t('scan.you') : email) : youOwn ? t('scan.you') : t('scan.theOrganizer'));
  const status = busy ? t('scan.checking') : result ? t('scan.paused') : t('scan.ready');

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.black }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ paddingTop: insets.top + space(2), paddingHorizontal: space(4), paddingBottom: space(3), flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
        <IconButton icon="close" onPress={() => (router.canGoBack() ? router.back() : router.replace('/organizer'))} label={t('scan.close')} bg="rgba(255,255,255,0.12)" color={colors.white} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="caption" color="rgba(255,255,255,0.65)" numberOfLines={1}>
            {org.current ? `${t('account.checkin')} · ${org.current.orgName}` : t('account.checkin')}
          </Text>
          <Text variant="bodyBold" color={colors.white} numberOfLines={1}>
            {title || (loadError ? t('scan.unavailable') : t('scan.eventCheckin'))}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: space(4), paddingBottom: insets.bottom + space(6), gap: space(4) }} keyboardShouldPersistTaps="handled">
        {/* Live counter */}
        <View
          accessible
          accessibilityLabel={totals ? t('scan.counterA11y', { admitted: totals.admitted, total: totals.total, physical: totals.physicalAdmitted }) : t('scan.loadingCount')}
          style={{ backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: radius.lg, padding: space(4), gap: space(3) }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <View>
              <Text variant="eyebrow" color="rgba(255,255,255,0.6)">
                {t('scan.admitted')}
              </Text>
              <Text style={{ fontFamily: fonts.extrabold, fontSize: 38, lineHeight: 42, letterSpacing: -1, color: colors.white }}>
                {totals ? totals.admitted : '–'}
                <Text style={{ fontFamily: fonts.bold, fontSize: 20, color: 'rgba(255,255,255,0.55)' }}> / {totals ? totals.total : '–'}</Text>
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 6 }}>
              <Text variant="h2" color={colors.white}>
                {pct}%
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, paddingHorizontal: 8, borderRadius: 7, backgroundColor: colors.yellow }}>
                <Ionicons name="ticket" size={12} color={colors.black} />
                <Text variant="caption" color={colors.black} style={{ fontFamily: fonts.extrabold }}>
                  {t('scan.physical', { n: totals ? totals.physicalAdmitted : 0 })}
                </Text>
              </View>
            </View>
          </View>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' }}>
            <View style={{ width: `${pct}%`, height: '100%', backgroundColor: colors.teal, borderRadius: 4 }} />
          </View>
        </View>

        {/* Scan | History */}
        <View style={{ flexDirection: 'row', padding: 4, gap: 4, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)' }} accessibilityRole="tablist">
          {(
            [
              ['scan', 'scan', t('scan.tabScan')],
              ['history', 'list', t('scan.tabHistory')],
            ] as const
          ).map(([key, icon, label]) => {
            const on = tab === key;
            return (
              <Pressable
                key={key}
                onPress={() => setTab(key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 42, borderRadius: 10, backgroundColor: on ? colors.white : 'transparent' }}
              >
                <Ionicons name={icon} size={17} color={on ? colors.black : 'rgba(255,255,255,0.75)'} />
                <Text variant="smallBold" color={on ? colors.black : 'rgba(255,255,255,0.75)'}>
                  {label}
                </Text>
                {key === 'history' && history ? (
                  <View style={{ minWidth: 22, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: on ? colors.black : 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' }}>
                    <Text variant="caption" color={colors.white} style={{ fontFamily: fonts.bold }}>
                      {history.scans.length}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>

        {tab === 'scan' ? (
          <>
            {/* Camera */}
            <View style={{ height: Math.min(380, Math.max(260, height * 0.42)), borderRadius: radius.xl, overflow: 'hidden', backgroundColor: '#111' }}>
              {cameraOk ? (
                <CameraView
                  style={{ flex: 1 }}
                  facing={facing}
                  enableTorch={torch && facing === 'back'}
                  active={focused && tab === 'scan'}
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onBarcodeScanned={result || busy ? undefined : onScan}
                />
              ) : (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(6), gap: space(3) }}>
                  <Ionicons name={loadError ? 'lock-closed-outline' : 'camera-outline'} size={36} color={colors.white} />
                  <Text variant="h3" color={colors.white} style={{ textAlign: 'center' }}>
                    {loadError ?? (Platform.OS === 'web' ? t('scan.webCamera') : t('scan.allowCameraBody'))}
                  </Text>
                  {native && !loadError ? (
                    <Button
                      title={permission?.canAskAgain === false ? t('scan.openSettings') : t('scan.allowCamera')}
                      kind="accent"
                      onPress={() => (permission?.canAskAgain === false ? Linking.openSettings().catch(() => {}) : requestPermission())}
                    />
                  ) : null}
                  {!loadError ? (
                    <Text variant="small" color="rgba(255,255,255,0.65)" style={{ textAlign: 'center' }}>
                      {t('scan.typeBelow')}
                    </Text>
                  ) : null}
                </View>
              )}
              {cameraOk ? (
                <>
                  <Viewfinder busy={busy} paused={!!result} reduce={reduce} />
                  <View style={{ position: 'absolute', top: space(3), left: 0, right: 0, alignItems: 'center' }} pointerEvents="none">
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 30, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.6)' }}>
                      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: busy ? colors.white : result ? colors.yellow : '#2BD67B' }} />
                      <Text variant="smallBold" color={colors.white}>
                        {status}
                      </Text>
                    </View>
                  </View>
                  <View style={{ position: 'absolute', left: space(3), right: space(3), bottom: space(3), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <IconButton
                      icon={torch ? 'flashlight' : 'flashlight-outline'}
                      onPress={() => setTorch((on) => !on)}
                      label={torch ? t('scan.torchOff') : t('scan.torchOn')}
                      bg={torch ? colors.yellow : 'rgba(0,0,0,0.55)'}
                      color={torch ? colors.black : colors.white}
                      size={48}
                    />
                    <IconButton
                      icon="camera-reverse-outline"
                      onPress={() => {
                        setFacing((f) => (f === 'back' ? 'front' : 'back'));
                        setTorch(false);
                      }}
                      label={facing === 'back' ? t('scan.frontCamera') : t('scan.backCamera')}
                      bg="rgba(0,0,0,0.55)"
                      color={colors.white}
                      size={48}
                    />
                  </View>
                </>
              ) : null}
            </View>

            {/* Manual entry: same one-at-a-time flow */}
            <View style={{ gap: space(2) }}>
              <Text variant="eyebrow" color="rgba(255,255,255,0.6)">
                {t('scan.typeId')}
              </Text>
              <View style={{ flexDirection: 'row', gap: space(2) }}>
                <TextInput
                  value={manual}
                  onChangeText={(v) => setManual(v.toUpperCase())}
                  placeholder={t('scan.idPlaceholder')}
                  placeholderTextColor="rgba(255,255,255,0.35)"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  accessibilityLabel={t('scan.ticketId')}
                  returnKeyType="done"
                  editable={!loadError && !busy && !result}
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
                  title={t('scan.checkIn')}
                  kind="accent"
                  size="lg"
                  style={{ flexShrink: 0, paddingHorizontal: space(4) }}
                  loading={busy && !result}
                  disabled={!manual.trim() || !!loadError || !!result}
                  onPress={submitManual}
                />
              </View>
            </View>

            <Text variant="small" color="rgba(255,255,255,0.55)">
              {t('scan.legend')}
            </Text>
          </>
        ) : (
          <ScanHistoryList scans={history?.scans ?? []} loaded={!!history} error={historyError} you={user?.email} updatedAt={history?.at} />
        )}
      </ScrollView>

      {result ? <ScanResultPanel key={result.id} result={result} onNext={next} reduce={reduce} who={who} bottom={insets.bottom} minHeight={height * 0.62} /> : null}
    </KeyboardAvoidingView>
  );
}

/** Corner brackets and a sweeping line: where to hold the QR. Turns white while checking and stops while paused. */
function Viewfinder({ busy, paused, reduce }: { busy: boolean; paused: boolean; reduce: boolean }) {
  const sweep = useRef(new Animated.Value(0)).current;
  const running = !busy && !paused && !reduce;
  useEffect(() => {
    if (!running) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(sweep, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
        Animated.timing(sweep, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [running, sweep]);
  const c = busy ? colors.white : paused ? 'rgba(255,255,255,0.4)' : colors.yellow;
  const corner = { position: 'absolute' as const, width: 34, height: 34, borderColor: c };
  return (
    <View pointerEvents="none" style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: '62%', aspectRatio: 1, maxHeight: '70%' }}>
        <View style={[corner, { top: 0, left: 0, borderTopWidth: 5, borderLeftWidth: 5, borderTopLeftRadius: 20 }]} />
        <View style={[corner, { top: 0, right: 0, borderTopWidth: 5, borderRightWidth: 5, borderTopRightRadius: 20 }]} />
        <View style={[corner, { bottom: 0, left: 0, borderBottomWidth: 5, borderLeftWidth: 5, borderBottomLeftRadius: 20 }]} />
        <View style={[corner, { bottom: 0, right: 0, borderBottomWidth: 5, borderRightWidth: 5, borderBottomRightRadius: 20 }]} />
        {running ? (
          <Animated.View
            style={{
              position: 'absolute',
              left: '8%',
              right: '8%',
              height: 2,
              backgroundColor: colors.teal,
              top: sweep.interpolate({ inputRange: [0, 1], outputRange: ['10%', '90%'] }),
            }}
          />
        ) : null}
      </View>
    </View>
  );
}
