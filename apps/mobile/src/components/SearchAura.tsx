import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { useReduceMotion } from '../lib/motion';

/** Brand-coloured light blobs that drift behind the search bar. */
const BLOBS = [
  { color: '#00D9C5', size: 150, x: [-40, 60], y: [-30, 10], dur: 7000 },
  { color: '#FFC32C', size: 130, x: [180, 90], y: [-20, 20], dur: 8200 },
  { color: '#8B5CFF', size: 140, x: [60, 230], y: [10, -25], dur: 9400 },
  { color: '#FF4D8D', size: 110, x: [260, 140], y: [20, -10], dur: 7600 },
] as const;

function useLoop(duration: number, run: boolean, delay = 0) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!run) {
      v.setValue(0.5);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const t = setTimeout(() => loop.start(), delay);
    return () => {
      clearTimeout(t);
      loop.stop();
    };
  }, [duration, run, delay, v]);
  return v;
}

function Blob({ b, run, i }: { b: (typeof BLOBS)[number]; run: boolean; i: number }) {
  const t = useLoop(b.dur, run, i * 450);
  const translateX = t.interpolate({ inputRange: [0, 1], outputRange: [b.x[0], b.x[1]] });
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [b.y[0], b.y[1]] });
  const scale = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.85, 1.15, 0.9] });
  const opacity = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.55, 0.9, 0.6] });
  const gid = `aura${i}`;
  return (
    <Animated.View style={{ position: 'absolute', top: 0, left: 0, width: b.size * 1.6, height: b.size, opacity, transform: [{ translateX }, { translateY }, { scale }] }}>
      {/* Soft radial falloff (no hard disc edges). */}
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id={gid} cx="50%" cy="50%" r="50%" fx="50%" fy="50%">
            <Stop offset="0" stopColor={b.color} stopOpacity={0.75} />
            <Stop offset="0.45" stopColor={b.color} stopOpacity={0.3} />
            <Stop offset="1" stopColor={b.color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx="50%" cy="50%" rx="50%" ry="50%" fill={`url(#${gid})`} />
      </Svg>
    </Animated.View>
  );
}

/**
 * Wraps the home search bar: drifting brand-colour aura behind it, a slowly rotating
 * gradient rim around it, and a shimmer sweep. Respects "Reduce motion" (static glow).
 */
export function SearchAura({ children, height = 54, style }: { children: ReactNode; height?: number; style?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion();
  const run = !reduce;
  const spin = useLoop(4200, run);
  const shimmer = useLoop(2600, run, 800);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] });
  const sweep = shimmer.interpolate({ inputRange: [0, 1], outputRange: [-160, 520] });
  const rim = 2;

  return (
    <View style={[{ position: 'relative' }, style]}>
      {/* Aura */}
      <View pointerEvents="none" style={{ position: 'absolute', left: -24, right: -24, top: -36, bottom: -36, overflow: 'visible' }}>
        {BLOBS.map((b, i) => (
          <Blob key={b.color} b={b} run={run} i={i} />
        ))}
      </View>
      {/* Rotating gradient rim: an oversized spinning gradient clipped to the pill. */}
      <View style={{ borderRadius: 999, overflow: 'hidden', padding: rim, height: height + rim * 2 }}>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Animated.View style={{ width: 900, height: 900, transform: [{ rotate }] }}>
            <LinearGradient colors={['#00D9C5', '#8B5CFF', '#FF4D8D', '#FFC32C', '#00D9C5']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          </Animated.View>
        </View>
        <View style={{ borderRadius: 999, overflow: 'hidden', flex: 1 }}>
          {children}
          {run ? (
            <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: 90, transform: [{ translateX: sweep }, { skewX: '-20deg' }] }}>
              <LinearGradient colors={['rgba(0,217,197,0)', 'rgba(0,217,197,0.16)', 'rgba(0,217,197,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
            </Animated.View>
          ) : null}
        </View>
      </View>
    </View>
  );
}
