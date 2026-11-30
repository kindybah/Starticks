import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, TextInput, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { ScanRecord, Ticket } from '@starticks/shared';
import { currentLocale, tr } from '../lib/i18n';
import { colors, fonts, radius, space } from '../lib/theme';
import { groupCode } from './TicketQR';
import { Sheet } from './Sheet';
import { Ionicons, Text, type IconName } from './ui';

/** What the door sees for one scan: admit, already in, or stop. */
export type Verdict = 'valid' | 'duplicate' | 'invalid';

export interface ScanResult {
  id: number;
  verdict: Verdict;
  code: string;
  title: string;
  ticket?: Ticket;
  reason?: string;
  message?: string;
}

/** Valid scans move on by themselves after this long; duplicates and invalid ones wait for a tap. */
export const AUTO_NEXT_MS = 2500;

const REASONS = ['not_found', 'unpaid', 'refunded', 'voided', 'other_organizer', 'other_event', 'not_assigned', 'offline'];
export const reasonLabel = (r?: string) => (r ? (REASONS.includes(r) ? tr(`scan.reason.${r}`) : r.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())) : '');
export const serialLabel = (n?: number) => (n ? `#${String(n).padStart(4, '0')}` : '');
export const shortOrder = (id?: string) => (id ? `#${id.slice(-6).toUpperCase()}` : '');
const clock = (iso: string | number) => new Date(iso).toLocaleTimeString(currentLocale(), { hour: 'numeric', minute: '2-digit', second: '2-digit' });
export const ago = (iso: string) => {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 60) return tr('common.justNow').toLowerCase();
  if (s < 3600) return tr('time.minutesAgo', { n: Math.floor(s / 60) });
  if (s < 86_400) return tr('time.hoursAgo', { n: Math.floor(s / 3600) });
  return tr('time.daysAgo', { n: Math.floor(s / 86_400) });
};

export const TONE: Record<Verdict, { bg: string; fg: string; sub: string; icon: IconName; eyebrow: string }> = {
  valid: { bg: colors.success, fg: colors.white, sub: 'rgba(255,255,255,0.78)', icon: 'checkmark', get eyebrow() { return tr('scan.admit'); } },
  duplicate: { bg: colors.yellow, fg: colors.black, sub: 'rgba(0,0,0,0.68)', icon: 'time', get eyebrow() { return tr('scan.dontAdmitTwice'); } },
  invalid: { bg: colors.danger, fg: colors.white, sub: 'rgba(255,255,255,0.8)', icon: 'close', get eyebrow() { return tr('scan.dontAdmit'); } },
};
/** Dots and chips on the dark scanner screen. */
const DOT: Record<Verdict, string> = { valid: '#2BD67B', duplicate: colors.yellow, invalid: '#FF5A67' };

/* ================================================================ Result panel */

/**
 * Big, colour-coded result that covers the scanner. Nothing else is scanned until "Scan next": valid tickets move on
 * by themselves after a short countdown, duplicates and invalid ones wait for a tap.
 */
export function ScanResultPanel({
  result,
  onNext,
  reduce,
  who,
  bottom,
  minHeight,
}: {
  result: ScanResult;
  onNext: () => void;
  reduce: boolean;
  who: (email?: string) => string;
  bottom: number;
  minHeight: number;
}) {
  const s = TONE[result.verdict];
  const t = result.ticket;
  const auto = result.verdict === 'valid';
  const enter = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  const [left, setLeft] = useState(AUTO_NEXT_MS);
  const nextRef = useRef(onNext);
  nextRef.current = onNext;

  useEffect(() => {
    if (!reduce) Animated.spring(enter, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 4 }).start();
    if (!auto) return;
    const end = Date.now() + AUTO_NEXT_MS;
    const tick = setInterval(() => {
      const ms = end - Date.now();
      if (ms <= 0) {
        clearInterval(tick);
        nextRef.current();
      } else setLeft(ms);
    }, 100);
    return () => clearInterval(tick);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const title = result.verdict === 'valid' ? tr('scan.valid') : result.title;
  return (
    <View style={{ position: 'absolute', inset: 0, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' }}>
      <Animated.View
        accessibilityLiveRegion="assertive"
        accessibilityLabel={`${title}. ${tr('scan.ticket')} ${result.code}.${t ? ` ${t.holderName}, ${t.tierName}.` : ''}${result.message ? ` ${result.message}` : ''}`}
        style={{
          minHeight,
          maxHeight: '94%',
          backgroundColor: s.bg,
          borderTopLeftRadius: radius.xl + 8,
          borderTopRightRadius: radius.xl + 8,
          opacity: enter,
          transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) }],
        }}
      >
        <ScrollView bounces={false} contentContainerStyle={{ paddingHorizontal: space(6), paddingTop: space(7), paddingBottom: space(4), gap: space(4) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
            <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: s.fg, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={s.icon} size={46} color={s.bg} />
            </View>
            <View style={{ flex: 1, gap: 4, alignItems: 'flex-start' }}>
              <Text variant="eyebrow" color={s.sub}>
                {s.eyebrow}
              </Text>
              <Text style={{ fontFamily: fonts.extrabold, fontSize: 30, lineHeight: 34, letterSpacing: -0.8, color: s.fg }}>{title}</Text>
              {result.verdict === 'invalid' && result.reason ? <Pill label={reasonLabel(result.reason)} fg={s.fg} strong /> : null}
              {t ? <Pill icon={t.physical ? 'ticket' : 'phone-portrait'} label={t.physical ? `${tr('scan.physicalTicket')} ${serialLabel(t.serial)}`.trim() : tr('scan.onlineTicket')} fg={s.fg} strong={!!t.physical} /> : null}
            </View>
          </View>

          {result.verdict === 'invalid' && result.message ? (
            <Text variant="bodyBold" color={s.fg} style={{ fontSize: 16, lineHeight: 23 }}>
              {result.message}
            </Text>
          ) : null}
          {result.verdict === 'duplicate' && t?.checkedInAt ? (
            <Text variant="bodyBold" color={s.fg} style={{ fontSize: 16, lineHeight: 23 }}>
              {tr('scan.firstCheckedIn', { time: clock(t.checkedInAt), ago: ago(t.checkedInAt), who: who(t.checkedInBy) })}
            </Text>
          ) : null}

          <View style={{ gap: 2 }}>
            <Text variant="eyebrow" color={s.sub}>
              {tr('scan.ticketId')}
            </Text>
            <Text selectable style={{ fontFamily: fonts.extrabold, fontSize: 32, lineHeight: 38, letterSpacing: 2, color: s.fg }}>
              {groupCode(result.code)}
            </Text>
          </View>

          {t ? (
            <View style={{ borderRadius: radius.lg, backgroundColor: 'rgba(0,0,0,0.12)', overflow: 'hidden' }}>
              <Fact label={tr('ticket.holder')} value={t.holderName} fg={s.fg} sub={s.sub} big />
              <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: 'rgba(0,0,0,0.1)' }}>
                <Fact label={tr('scan.tier')} value={t.tierName} fg={s.fg} sub={s.sub} />
                <View style={{ width: 1, backgroundColor: 'rgba(0,0,0,0.1)' }} />
                <Fact label={tr('scan.order')} value={shortOrder(t.orderId)} fg={s.fg} sub={s.sub} />
              </View>
            </View>
          ) : null}
        </ScrollView>

        <View style={{ paddingHorizontal: space(6), paddingBottom: bottom + space(5), paddingTop: space(2) }}>
          <Pressable
            onPress={onNext}
            accessibilityRole="button"
            accessibilityLabel={auto ? tr('scan.nextA11y', { s: Math.ceil(left / 1000) }) : tr('scan.next')}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              height: 58,
              borderRadius: radius.lg,
              backgroundColor: s.fg,
              opacity: pressed ? 0.85 : 1,
              transform: [{ scale: pressed ? 0.98 : 1 }],
            })}
          >
            {auto ? <CountdownRing ms={left} total={AUTO_NEXT_MS} color={s.bg} /> : <Ionicons name="scan" size={20} color={s.bg} />}
            <Text variant="bodyBold" color={s.bg} style={{ fontSize: 17 }}>
              {auto ? `${tr('scan.next')} · ${Math.ceil(left / 1000)} s` : tr('scan.next')}
            </Text>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

export function CountdownRing({ ms, total, color, size = 26 }: { ms: number; total: number; color: string; size?: number }) {
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeOpacity={0.25} strokeWidth={3} fill="none" />
      <Circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke={color}
        strokeWidth={3}
        fill="none"
        strokeLinecap="round"
        strokeDasharray={`${c} ${c}`}
        strokeDashoffset={c * (1 - ms / total)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </Svg>
  );
}

function Fact({ label, value, fg, sub, big }: { label: string; value: string; fg: string; sub: string; big?: boolean }) {
  return (
    <View style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 14, gap: 2 }}>
      <Text variant="eyebrow" color={sub}>
        {label}
      </Text>
      <Text variant={big ? 'h2' : 'bodyBold'} color={fg} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function Pill({ icon, label, fg, strong }: { icon?: IconName; label: string; fg: string; strong?: boolean }) {
  const ink = strong ? (fg === colors.white ? colors.black : colors.white) : fg;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 28,
        paddingHorizontal: 10,
        borderRadius: radius.pill,
        backgroundColor: strong ? fg : 'transparent',
        borderWidth: 1.5,
        borderColor: fg,
      }}
    >
      {icon ? <Ionicons name={icon} size={14} color={ink} /> : null}
      <Text variant="smallBold" color={ink}>
        {label}
      </Text>
    </View>
  );
}

/* ================================================================ History */

const RESULT_CHIP: Record<ScanRecord['result'], { label: string; verdict: Verdict }> = {
  valid: { get label() { return tr('scan.chip.valid'); }, verdict: 'valid' },
  duplicate: { get label() { return tr('scan.chip.duplicate'); }, verdict: 'duplicate' },
  invalid: { get label() { return tr('scan.chip.invalid'); }, verdict: 'invalid' },
  wrong_event: { get label() { return tr('scan.wrongEvent'); }, verdict: 'invalid' },
};
const chipOf = (s: ScanRecord) => RESULT_CHIP[s.result] ?? RESULT_CHIP.invalid;
type Filter = 'all' | Verdict;

/** Every attempt at the door (all staff), newest first, with filters, search and details. Dark, for the scanner screen. */
export function ScanHistoryList({ scans, loaded, error, you, updatedAt }: { scans: ScanRecord[]; loaded: boolean; error: boolean; you?: string; updatedAt?: number }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<ScanRecord | null>(null);
  const counts = useMemo(() => {
    const c = { all: scans.length, valid: 0, duplicate: 0, invalid: 0 };
    for (const s of scans) c[chipOf(s).verdict]++;
    return c;
  }, [scans]);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    const nc = n.replace(/[^a-z0-9]/g, '');
    return scans.filter(
      (s) => (filter === 'all' || chipOf(s).verdict === filter) && (!n || (nc && s.code.toLowerCase().includes(nc)) || (s.holderName ?? '').toLowerCase().includes(n) || s.scannedBy.toLowerCase().includes(n)),
    );
  }, [scans, filter, q]);
  const who = (email: string) => (you && email.toLowerCase() === you.toLowerCase() ? tr('support.you') : email);

  return (
    <View style={{ gap: space(3) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: error ? DOT.invalid : DOT.valid }} />
        <Text variant="caption" color="rgba(255,255,255,0.6)">
          {error ? tr('scan.offlineRetrying') : updatedAt ? tr('scan.liveUpdated', { ago: ago(new Date(updatedAt).toISOString()) }) : tr('common.loading')}
        </Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
        {(['all', 'valid', 'duplicate', 'invalid'] as const).map((f) => {
          const on = filter === f;
          return (
            <Pressable
              key={f}
              onPress={() => setFilter(f)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: on ? colors.white : 'rgba(255,255,255,0.1)' }}
            >
              {f !== 'all' ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: DOT[f] }} /> : null}
              <Text variant="smallBold" color={on ? colors.black : colors.white}>
                {f === 'all' ? tr('filter.all') : RESULT_CHIP[f].label}
              </Text>
              <Text variant="caption" color={on ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.55)'}>
                {counts[f]}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.1)' }}>
        <Ionicons name="search" size={18} color="rgba(255,255,255,0.6)" />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={tr('scan.searchPlaceholder')}
          placeholderTextColor="rgba(255,255,255,0.4)"
          autoCorrect={false}
          autoCapitalize="none"
          accessibilityLabel={tr('scan.searchA11y')}
          style={{ flex: 1, color: colors.white, fontFamily: fonts.medium, fontSize: 15 }}
        />
      </View>

      {!loaded ? (
        <Text variant="small" color="rgba(255,255,255,0.6)" style={{ textAlign: 'center', paddingVertical: space(6) }}>
          {error ? tr('scan.historyFailed') : tr('scan.loadingScans')}
        </Text>
      ) : shown.length === 0 ? (
        <Text variant="small" color="rgba(255,255,255,0.6)" style={{ textAlign: 'center', paddingVertical: space(6) }}>
          {scans.length ? tr('scan.noMatch') : tr('scan.noScans')}
        </Text>
      ) : (
        <View>
          {shown.map((s, i) => {
            const chip = chipOf(s);
            return (
              <Pressable
                key={s.id}
                onPress={() => setOpen(s)}
                accessibilityRole="button"
                accessibilityLabel={`${chip.label}, ${s.code}${s.holderName ? `, ${s.holderName}` : ''}, ${clock(s.scannedAt)}. ${tr('scan.showDetails')}`}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  gap: 12,
                  paddingVertical: 12,
                  paddingHorizontal: 4,
                  borderTopWidth: i ? 1 : 0,
                  borderTopColor: 'rgba(255,255,255,0.08)',
                  backgroundColor: pressed ? 'rgba(255,255,255,0.06)' : 'transparent',
                })}
              >
                <View style={{ width: 3, borderRadius: 2, backgroundColor: DOT[chip.verdict] }} />
                <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Chip verdict={chip.verdict} label={chip.label} />
                    <Text variant="smallBold" color={colors.white} style={{ letterSpacing: 1 }}>
                      {groupCode(s.code)}
                    </Text>
                    {s.physical ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 20, paddingHorizontal: 6, borderRadius: 6, backgroundColor: colors.yellow }}>
                        <Ionicons name="ticket" size={11} color={colors.black} />
                        <Text variant="caption" color={colors.black} style={{ fontFamily: fonts.extrabold }}>
                          {s.serial ? serialLabel(s.serial) : tr('scan.physicalShort')}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text variant="small" color="rgba(255,255,255,0.8)" numberOfLines={1}>
                    {s.holderName ? `${s.holderName}${s.tierName ? ` · ${s.tierName}` : ''}` : ''}
                    {chip.verdict === 'invalid' && s.reason ? (
                      <Text variant="smallBold" color={DOT.invalid}>
                        {s.holderName ? ' · ' : ''}
                        {reasonLabel(s.reason)}
                      </Text>
                    ) : null}
                  </Text>
                  <Text variant="caption" color="rgba(255,255,255,0.5)" numberOfLines={1}>
                    {clock(s.scannedAt)} · by {who(s.scannedBy)}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" style={{ alignSelf: 'center' }} />
              </Pressable>
            );
          })}
        </View>
      )}

      <Sheet visible={!!open} onClose={() => setOpen(null)} title={tr('scan.details')}>
        {open ? <ScanDetails s={open} who={who} /> : null}
      </Sheet>
    </View>
  );
}

function Chip({ verdict, label }: { verdict: Verdict; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 22, paddingHorizontal: 8, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.1)' }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: DOT[verdict] }} />
      <Text variant="caption" color={colors.white} style={{ fontFamily: fonts.bold }}>
        {label}
      </Text>
    </View>
  );
}

function ScanDetails({ s, who }: { s: ScanRecord; who: (e: string) => string }) {
  const chip = chipOf(s);
  const rows: [string, string][] = [
    [tr('scan.result'), chip.label],
    ...(s.reason ? ([[tr('scan.reason'), reasonLabel(s.reason)]] as [string, string][]) : []),
    ...(s.message && s.result !== 'valid' ? ([[tr('support.message'), s.message]] as [string, string][]) : []),
    [tr('scan.ticketId'), groupCode(s.code)],
    ...(s.holderName ? ([[tr('ticket.holder'), s.holderName]] as [string, string][]) : []),
    ...(s.tierName ? ([[tr('scan.tier'), s.tierName]] as [string, string][]) : []),
    ...(s.orderId ? ([[tr('scan.order'), `${shortOrder(s.orderId)} (${s.orderId})`]] as [string, string][]) : []),
    ...(s.holderName ? ([[tr('scan.type'), s.physical ? `${tr('scan.physicalTicket')} ${serialLabel(s.serial)}`.trim() : tr('scan.onlineTicket')]] as [string, string][]) : []),
    ...(s.firstCheckedInAt ? ([[tr('scan.firstCheckedInLabel'), `${new Date(s.firstCheckedInAt).toLocaleString(currentLocale())} (${ago(s.firstCheckedInAt)})`]] as [string, string][]) : []),
    [tr('scan.scannedAt'), new Date(s.scannedAt).toLocaleString(currentLocale())],
    [tr('scan.scannedBy'), who(s.scannedBy)],
  ];
  const tone = TONE[chip.verdict];
  return (
    <View style={{ gap: 0 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: space(3), borderRadius: radius.md, backgroundColor: chip.verdict === 'valid' ? colors.successSoft : chip.verdict === 'duplicate' ? colors.warningSoft : colors.dangerSoft, marginBottom: space(2) }}>
        <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: tone.bg, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={tone.icon} size={18} color={tone.fg} />
        </View>
        <Text variant="h3" color={chip.verdict === 'valid' ? colors.success : chip.verdict === 'duplicate' ? colors.warning : colors.danger}>
          {chip.label}
          {s.reason ? ` · ${reasonLabel(s.reason)}` : ''}
        </Text>
      </View>
      {rows.slice(1).map(([k, v], i) => (
        <View key={k} style={{ flexDirection: 'row', gap: space(3), paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
          <Text variant="small" color={colors.ink3} style={{ width: 118 }}>
            {k}
          </Text>
          <Text variant="smallBold" style={{ flex: 1 }} selectable>
            {v}
          </Text>
        </View>
      ))}
    </View>
  );
}
