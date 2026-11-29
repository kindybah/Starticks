import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '@starticks/client';
import type { Ticket } from '@starticks/shared';
import { groupCode } from '../../../src/components/TicketQR';
import { Button, IconButton, Ionicons, Text, type IconName } from '../../../src/components/ui';
import { api } from '../../../src/lib/api';
import { colors, fonts, radius, space } from '../../../src/lib/theme';

type Result =
  | { kind: 'ok'; ticket: Ticket; at: number }
  | { kind: 'already'; ticket?: Ticket; at: number }
  | { kind: 'error'; message: string; code: string; at: number };

const RESULT_STYLE: Record<Result['kind'], { bg: string; fg: string; icon: IconName; title: string }> = {
  ok: { bg: colors.teal, fg: colors.black, icon: 'checkmark-circle', title: 'Checked in' },
  already: { bg: colors.yellow, fg: colors.black, icon: 'alert-circle', title: 'Already checked in' },
  error: { bg: colors.danger, fg: colors.white, icon: 'close-circle', title: 'Not valid' },
};

const time = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');

export default function Scanner() {
  useKeepAwake();
  const { id: eventId } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [title, setTitle] = useState('');
  const [counts, setCounts] = useState({ checkedIn: 0, sold: 0 });
  const [result, setResult] = useState<Result>();
  const [recent, setRecent] = useState<Result[]>([]);
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  const lastScan = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, []),
  );

  const loadCounts = useCallback(async () => {
    try {
      const [ev, attendees] = await Promise.all([api.organizer.event(eventId!), api.organizer.attendees(eventId!)]);
      setTitle(ev.title);
      setCounts({ checkedIn: attendees.filter((a) => a.checkedInAt).length, sold: attendees.length });
    } catch {
      /* counts are informational */
    }
  }, [eventId]);
  useEffect(() => {
    loadCounts();
  }, [loadCounts]);

  const check = useCallback(
    async (raw: string) => {
      const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!code || busy) return;
      setBusy(true);
      let r: Result;
      try {
        const { ticket } = await api.organizer.checkIn(code, eventId);
        r = { kind: 'ok', ticket, at: Date.now() };
        setCounts((c) => ({ ...c, checkedIn: c.checkedIn + 1 }));
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          r = { kind: 'already', ticket: e.data?.ticket as Ticket | undefined, at: Date.now() };
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        } else {
          r = { kind: 'error', message: e instanceof ApiError ? e.message : 'Check-in failed. Try again.', code, at: Date.now() };
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        }
      }
      setResult(r);
      setRecent((list) => [r, ...list].slice(0, 8));
      setBusy(false);
    },
    [busy, eventId],
  );

  const onScan = (s: BarcodeScanningResult) => {
    const now = Date.now();
    // Ignore the same code for 3s so one ticket held in frame isn't checked repeatedly.
    if (s.data === lastScan.current.code && now - lastScan.current.at < 3000) return;
    lastScan.current = { code: s.data, at: now };
    check(s.data);
  };

  const style = result ? RESULT_STYLE[result.kind] : undefined;
  const pct = counts.sold ? Math.round((counts.checkedIn / counts.sold) * 100) : 0;
  const cameraOk = Platform.OS !== 'web' && permission?.granted;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.black }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ paddingTop: insets.top + space(2), paddingHorizontal: space(4), paddingBottom: space(3), flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
        <IconButton icon="close" onPress={() => router.back()} label="Close scanner" bg="rgba(255,255,255,0.12)" color={colors.white} />
        <View style={{ flex: 1 }}>
          <Text variant="caption" color="rgba(255,255,255,0.65)">
            Check-in
          </Text>
          <Text variant="bodyBold" color={colors.white} numberOfLines={1}>
            {title || 'Loading event…'}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end' }} accessibilityLabel={`${counts.checkedIn} of ${counts.sold} checked in`}>
          <Text variant="h3" color={colors.yellow}>
            {counts.checkedIn}/{counts.sold}
          </Text>
          <Text variant="caption" color="rgba(255,255,255,0.65)">
            {pct}% in
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: space(4), paddingBottom: insets.bottom + space(6), gap: space(4) }} keyboardShouldPersistTaps="handled">
        <View style={{ aspectRatio: 1, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: '#111' }}>
          {cameraOk ? (
            <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={busy ? undefined : onScan} />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(6), gap: space(3) }}>
              <Ionicons name="camera-outline" size={40} color={colors.white} />
              <Text variant="h3" color={colors.white} style={{ textAlign: 'center' }}>
                {Platform.OS === 'web' ? 'Camera scanning works in the iOS and Android app' : 'Allow camera access to scan tickets'}
              </Text>
              {Platform.OS !== 'web' && (
                <Button title={permission?.canAskAgain === false ? 'Open settings to allow camera' : 'Allow camera'} kind="accent" onPress={requestPermission} />
              )}
              <Text variant="small" color="rgba(255,255,255,0.65)" style={{ textAlign: 'center' }}>
                You can always type the ticket code below.
              </Text>
            </View>
          )}
          {cameraOk ? (
            <View pointerEvents="none" style={{ position: 'absolute', inset: '18%', borderWidth: 3, borderColor: colors.yellow, borderRadius: radius.lg }} />
          ) : null}
        </View>

        {result && style ? (
          <View accessibilityLiveRegion="assertive" accessibilityRole="alert" style={{ backgroundColor: style.bg, borderRadius: radius.xl, padding: space(5), gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name={style.icon} size={30} color={style.fg} />
              <Text variant="h1" color={style.fg}>
                {style.title}
              </Text>
            </View>
            {result.kind === 'ok' ? (
              <Text variant="h3" color={style.fg}>
                {result.ticket.holderName} · {result.ticket.tierName}
              </Text>
            ) : result.kind === 'already' ? (
              <Text variant="bodyBold" color={style.fg}>
                {result.ticket ? `${result.ticket.holderName} was checked in at ${time(result.ticket.checkedInAt)}` : 'This ticket was already used.'}
              </Text>
            ) : (
              <Text variant="bodyBold" color={style.fg}>
                {result.message} ({groupCode(result.code)})
              </Text>
            )}
          </View>
        ) : (
          <View style={{ borderRadius: radius.xl, padding: space(5), borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' }}>
            <Text variant="bodyBold" color={colors.white}>
              Point the camera at a ticket QR code
            </Text>
            <Text variant="small" color="rgba(255,255,255,0.65)">
              Results appear here with a vibration: teal is valid, yellow already used, red invalid.
            </Text>
          </View>
        )}

        <View style={{ flexDirection: 'row', gap: space(2) }}>
          <TextInput
            value={manual}
            onChangeText={(t) => setManual(t.toUpperCase())}
            placeholder="Type ticket code"
            placeholderTextColor="rgba(255,255,255,0.4)"
            autoCapitalize="characters"
            autoCorrect={false}
            accessibilityLabel="Ticket code"
            returnKeyType="done"
            onSubmitEditing={() => {
              check(manual);
              setManual('');
            }}
            style={{ flex: 1, minWidth: 0, height: 54, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.1)', color: colors.white, paddingHorizontal: space(4), fontFamily: fonts.bold, fontSize: 17, letterSpacing: 1.5 }}
          />
          <Button
            title="Check in"
            kind="accent"
            size="lg"
            style={{ flexShrink: 0, paddingHorizontal: space(4) }}
            loading={busy}
            disabled={!manual.trim()}
            onPress={() => {
              check(manual);
              setManual('');
            }}
          />
        </View>

        {recent.length > 0 && (
          <View style={{ gap: space(2) }}>
            <Text variant="eyebrow" color="rgba(255,255,255,0.6)">
              Recent scans
            </Text>
            {recent.map((r) => {
              const s = RESULT_STYLE[r.kind];
              const who = r.kind === 'error' ? groupCode(r.code) : r.ticket ? `${r.ticket.holderName} · ${r.ticket.tierName}` : 'Ticket';
              return (
                <View key={r.at} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: s.bg }} />
                  <Text variant="smallBold" color={colors.white} style={{ flex: 1 }} numberOfLines={1}>
                    {who}
                  </Text>
                  <Text variant="caption" color="rgba(255,255,255,0.6)">
                    {s.title} · {new Date(r.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
