import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { currentLocale, tr } from '../lib/i18n';
import type { RatingSummary } from '@starticks/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { PressableScale, haptic, useReduceMotion } from '../lib/motion';
import { colors, fonts, radius, space } from '../lib/theme';
import { Ionicons, Text } from './ui';

/* ------------------------------------------------------------------ Avatar */
/** Round photo with an initials fallback (also used when the image fails to load). */
export function Avatar({ uri, name, size = 56, bg = colors.yellow, fg = colors.black, square, style }: { uri?: string; name: string; size?: number; bg?: string; fg?: string; square?: boolean; style?: StyleProp<ViewStyle> }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || '?';
  const r = square ? Math.round(size * 0.28) : size / 2;
  return (
    <View
      aria-hidden
      style={[{ width: size, height: size, borderRadius: r, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, style]}
    >
      <Text style={{ fontFamily: fonts.extrabold, fontSize: size * 0.36, lineHeight: size * 0.44, color: fg }}>{initials}</Text>
      {uri && !failed ? (
        <Image source={{ uri }} style={{ position: 'absolute', inset: 0 }} contentFit="cover" transition={150} onError={() => setFailed(true)} accessibilityIgnoresInvertColors />
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------ Completion ring */
/** Circular progress (0–100) that animates up from zero on mount and between values. */
export function ProgressRing({ value, size = 76, stroke = 6, color = colors.yellow, track = 'rgba(255,255,255,0.16)', children }: { value: number; size?: number; stroke?: number; color?: string; track?: string; children?: React.ReactNode }) {
  const reduce = useReduceMotion();
  const anim = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState(reduce ? value : 0);
  useEffect(() => {
    const id = anim.addListener(({ value: v }) => setShown(v));
    return () => anim.removeListener(id);
  }, [anim]);
  useEffect(() => {
    if (reduce) {
      anim.setValue(value);
      return;
    }
    const a = Animated.timing(anim, { toValue: value, duration: 900, delay: 150, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    a.start();
    return () => a.stop();
  }, [value, reduce, anim]);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(value) }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - Math.max(0, Math.min(100, shown)) / 100)} />
      </Svg>
      {children}
    </View>
  );
}

/* ------------------------------------------------------------------ Verified */
export function VerifiedBadge({ size = 16, label = false, dark }: { size?: number; label?: boolean; dark?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} accessibilityLabel={tr('org.verifiedOrganizer')} accessible>
      <Ionicons name="checkmark-circle" size={size} color={dark ? colors.teal : colors.tealInk} />
      {label ? (
        <Text variant="caption" color={dark ? colors.teal : colors.tealInk} style={{ fontFamily: fonts.bold }}>
          {tr('org.verified')}
        </Text>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------ Stars */
export function Stars({ value, size = 14, color = colors.yellow, empty = colors.surface3 }: { value: number; size?: number; color?: string; empty?: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 1 }} accessibilityLabel={tr('org.starsA11y', { value })} accessible>
      {[1, 2, 3, 4, 5].map((i) => {
        const name = value >= i ? 'star' : value >= i - 0.5 ? 'star-half' : 'star';
        return <Ionicons key={i} name={name} size={size} color={value >= i - 0.5 ? color : empty} />;
      })}
    </View>
  );
}

function StarButton({ i, on, onPress, size }: { i: number; on: boolean; onPress: () => void; size: number }) {
  const reduce = useReduceMotion();
  const s = useRef(new Animated.Value(1)).current;
  const prev = useRef(on);
  useEffect(() => {
    if (on && !prev.current && !reduce) {
      s.setValue(0.6);
      Animated.spring(s, { toValue: 1, delay: (i - 1) * 45, useNativeDriver: true, speed: 14, bounciness: 16 }).start();
    }
    prev.current = on;
  }, [on, reduce, s, i]);
  return (
    <PressableScale onPress={onPress} scaleTo={0.85} accessibilityRole="button" accessibilityLabel={tr('org.stars', { count: i })} accessibilityState={{ selected: on }} hitSlop={4} style={{ padding: 4 }}>
      <Animated.View style={{ transform: [{ scale: s }] }}>
        <Ionicons name={on ? 'star' : 'star-outline'} size={size} color={on ? colors.yellow : colors.ink3} />
      </Animated.View>
    </PressableScale>
  );
}

const STAR_WORDS = ['', 'org.star1', 'org.star2', 'org.star3', 'org.star4', 'org.star5'];
/** Five big tappable stars that pop in sequence. */
export function StarInput({ value, onChange, size = 40 }: { value: number; onChange: (n: number) => void; size?: number }) {
  return (
    <View style={{ alignItems: 'center', gap: space(1) }}>
      <View style={{ flexDirection: 'row', gap: space(1) }} accessibilityRole="radiogroup" accessibilityLabel={tr('org.yourRating')}>
        {[1, 2, 3, 4, 5].map((i) => (
          <StarButton
            key={i}
            i={i}
            size={size}
            on={value >= i}
            onPress={() => {
              haptic.tap();
              onChange(i);
            }}
          />
        ))}
      </View>
      <Text variant="smallBold" color={value ? colors.ink : colors.ink3}>
        {value ? tr(STAR_WORDS[value]!) : tr('org.tapToRate')}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ Rating summary */
function Bar({ share, index }: { share: number; index: number }) {
  const reduce = useReduceMotion();
  const w = useRef(new Animated.Value(reduce ? share : 0)).current;
  useEffect(() => {
    if (reduce) return w.setValue(share);
    Animated.timing(w, { toValue: share, duration: 700, delay: 120 + index * 70, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [share, reduce, w, index]);
  return (
    <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.surface3, overflow: 'hidden' }}>
      <Animated.View style={{ height: 8, borderRadius: 4, backgroundColor: colors.yellow, width: w.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
    </View>
  );
}

export function RatingBreakdown({ summary }: { summary: RatingSummary }) {
  const max = Math.max(1, summary.count);
  return (
    <View style={{ flexDirection: 'row', gap: space(5), alignItems: 'center' }}>
      <View style={{ alignItems: 'center', gap: 4, minWidth: 92 }}>
        <Text style={{ fontFamily: fonts.extrabold, fontSize: 44, lineHeight: 48, letterSpacing: -1.5 }}>{summary.count ? summary.average.toFixed(1) : '–'}</Text>
        <Stars value={summary.average} size={15} />
        <Text variant="caption" color={colors.ink3}>
          {tr('org.ratings', { count: summary.count })}
        </Text>
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        {[5, 4, 3, 2, 1].map((star, i) => {
          const n = summary.distribution[star - 1] ?? 0;
          return (
            <View key={star} style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }} accessible accessibilityLabel={`${tr('org.stars', { count: star })}: ${n}`}>
              <Text variant="caption" color={colors.ink3} style={{ width: 10, textAlign: 'right' }}>
                {star}
              </Text>
              <Bar share={n / max} index={i} />
              <Text variant="caption" color={colors.ink3} style={{ width: 22 }}>
                {n}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ Follow */
/**
 * Follow / Following toggle: optimistic, with a haptic, a spring pop and a colour change. Signed-out users go to
 * the login sheet first.
 */
export function FollowButton({
  organizerId,
  following: initial,
  onChange,
  size = 'md',
  dark,
}: {
  organizerId: string;
  following: boolean;
  onChange?: (following: boolean, followers?: number) => void;
  size?: 'sm' | 'md';
  /** On a dark background. */
  dark?: boolean;
}) {
  const { user } = useAuth();
  const reduce = useReduceMotion();
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const pop = useRef(new Animated.Value(1)).current;
  useEffect(() => setOn(initial), [initial]);

  const toggle = async () => {
    if (!user) return router.push('/login');
    if (busy) return;
    const next = !on;
    setOn(next);
    onChange?.(next);
    if (next) haptic.success();
    else haptic.tap();
    if (!reduce) {
      pop.setValue(0.88);
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 14 }).start();
    }
    setBusy(true);
    try {
      const r = next ? await api.follow(organizerId) : await api.unfollow(organizerId);
      onChange?.(r.following, r.followers);
    } catch {
      setOn(!next);
      onChange?.(!next);
      haptic.error();
    } finally {
      setBusy(false);
    }
  };

  const h = size === 'sm' ? 34 : 42;
  const bg = on ? (dark ? 'rgba(255,255,255,0.14)' : colors.white) : colors.yellow;
  const fg = on ? (dark ? colors.white : colors.black) : colors.black;
  return (
    <Animated.View style={{ transform: [{ scale: pop }] }}>
      <PressableScale
        onPress={toggle}
        scaleTo={0.94}
        accessibilityRole="button"
        accessibilityLabel={on ? tr('org.followingA11y') : tr('org.follow')}
        accessibilityState={{ selected: on, busy }}
        hitSlop={6}
        style={{
          height: h,
          minWidth: size === 'sm' ? 0 : 112,
          paddingHorizontal: size === 'sm' ? space(3) : space(4),
          borderRadius: radius.pill,
          backgroundColor: bg,
          borderWidth: on ? 1 : 0,
          borderColor: dark ? 'rgba(255,255,255,0.3)' : colors.line,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
        }}
      >
        <Ionicons name={on ? 'checkmark' : 'add'} size={size === 'sm' ? 15 : 18} color={fg} />
        <Text variant="smallBold" color={fg}>
          {on ? tr('org.following') : tr('org.follow')}
        </Text>
      </PressableScale>
    </Animated.View>
  );
}

export const followersText = (n: number) => tr('org.followers', { count: n, n: n.toLocaleString(currentLocale()) });
