import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useT } from '../lib/i18n';
import { haptic, useReduceMotion } from '../lib/motion';
import { colors } from '../lib/theme';
import { Ionicons } from './ui';

const CONFETTI = [colors.yellow, colors.teal, colors.black, '#FF5A7A', colors.yellow, colors.teal];

/** Payment-confirmed moment: a springy check mark with a pulse ring, and a confetti burst (skipped under reduced motion). */
export function SuccessCheck({ size = 76 }: { size?: number }) {
  const t = useT();
  const reduce = useReduceMotion();
  const pop = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  const ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    haptic.success();
    if (reduce) return;
    Animated.parallel([
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 8, bounciness: 14 }),
      Animated.timing(ring, { toValue: 1, duration: 900, delay: 120, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
  }, [pop, ring, reduce]);
  return (
    <View style={{ width: size * 1.8, height: size * 1.8, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={t('order.paymentConfirmed')} accessible>
      {!reduce ? (
        <Animated.View
          style={{
            position: 'absolute',
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: 3,
            borderColor: colors.teal,
            opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }),
            transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.75] }) }],
          }}
        />
      ) : null}
      <Animated.View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colors.teal,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ scale: pop }, { rotate: pop.interpolate({ inputRange: [0, 1], outputRange: ['-30deg', '0deg'] }) }],
        }}
      >
        <Ionicons name="checkmark" size={size * 0.55} color={colors.black} />
      </Animated.View>
    </View>
  );
}

/** Full-screen confetti that bursts from the top and drifts down once. Non-interactive overlay. */
export function Confetti({ count = 36 }: { count?: number }) {
  const reduce = useReduceMotion();
  const { width, height } = useWindowDimensions();
  const t = useRef(new Animated.Value(0)).current;
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const rnd = (n: number) => {
          const x = Math.sin((i + 1) * 9301 + n * 49297) * 233280;
          return x - Math.floor(x);
        };
        return {
          x0: width / 2 + (rnd(1) - 0.5) * 60,
          x1: rnd(2) * width,
          y1: height * (0.55 + rnd(3) * 0.5),
          rot: (rnd(4) - 0.5) * 1440,
          w: 6 + rnd(5) * 6,
          h: 10 + rnd(6) * 8,
          color: CONFETTI[i % CONFETTI.length]!,
          delay: rnd(7) * 0.15,
          round: rnd(8) > 0.7,
        };
      }),
    [count, width, height],
  );
  useEffect(() => {
    if (reduce) return;
    Animated.timing(t, { toValue: 1, duration: 2600, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [t, reduce]);
  if (reduce) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" aria-hidden>
      {pieces.map((p, i) => {
        const start = p.delay;
        const range = [0, start, Math.min(start + 0.25, 0.99), 1];
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: p.w,
              height: p.round ? p.w : p.h,
              borderRadius: p.round ? p.w / 2 : 2,
              backgroundColor: p.color,
              opacity: t.interpolate({ inputRange: [0, start, 0.8, 1], outputRange: [0, 1, 1, 0] }),
              transform: [
                { translateX: t.interpolate({ inputRange: range, outputRange: [p.x0, p.x0, (p.x0 + p.x1) / 2, p.x1] }) },
                { translateY: t.interpolate({ inputRange: range, outputRange: [height * 0.18, height * 0.18, height * 0.05, p.y1] }) },
                { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.rot}deg`] }) },
              ],
            }}
          />
        );
      })}
    </View>
  );
}
