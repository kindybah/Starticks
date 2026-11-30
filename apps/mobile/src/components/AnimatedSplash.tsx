import { Image } from 'expo-image';
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { colors, fonts } from '../lib/theme';

/** Same values as the native splash in app.json (expo-splash-screen): black background, 200 pt wide icon. */
const BG = '#000000';
const ICON = 200;
const icon = require('../../assets/splash-icon.png');

function Glow({ color, size, id }: { color: string; size: number; id: string }) {
  return (
    <Svg width={size} height={size}>
      <Defs>
        <RadialGradient id={id} cx="50%" cy="50%" r="50%" fx="50%" fy="50%">
          <Stop offset="0" stopColor={color} stopOpacity={0.7} />
          <Stop offset="0.4" stopColor={color} stopOpacity={0.28} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse cx="50%" cy="50%" rx="50%" ry="50%" fill={`url(#${id})`} />
    </Svg>
  );
}

/**
 * JS hand-off from the native splash. The first frame is pixel-identical to it (same background, same icon at the same
 * size and position), so hiding the native splash underneath is invisible. Then: a teal + yellow aura blooms behind the
 * ticket, the logo breathes in with a glow and the wordmark rises, and the whole layer zooms and fades into the app
 * (~1.4 s). With "Reduce motion" on it simply fades out.
 */
export function AnimatedSplash({ onShown, onDone }: { onShown: () => void; onDone: () => void }) {
  const aura = useRef(new Animated.Value(0)).current;
  const logo = useRef(new Animated.Value(0)).current;
  const word = useRef(new Animated.Value(0)).current;
  const out = useRef(new Animated.Value(0)).current;
  const started = useRef(false);

  const start = async () => {
    if (started.current) return;
    started.current = true;
    // Read the setting directly: the shared hook's cached value isn't known yet this early in the launch.
    const reduce = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
    onShown();
    const finish = () => onDone();
    if (reduce) {
      Animated.timing(out, { toValue: 1, duration: 260, delay: 120, useNativeDriver: true }).start(finish);
      return;
    }
    Animated.sequence([
      Animated.parallel([
        Animated.timing(aura, { toValue: 1, duration: 650, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.sequence([
          Animated.timing(logo, { toValue: 1, duration: 380, easing: Easing.out(Easing.back(2.2)), useNativeDriver: true }),
          Animated.timing(logo, { toValue: 2, duration: 300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
        Animated.timing(word, { toValue: 1, duration: 420, delay: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
      Animated.delay(180),
      Animated.timing(out, { toValue: 1, duration: 420, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
    ]).start(finish);
  };

  // Safety net: never leave the app covered if layout never fires (e.g. a hidden window on web).
  useEffect(() => {
    const t = setTimeout(() => void start(), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const logoScale = logo.interpolate({ inputRange: [0, 1, 2], outputRange: [1, 1.1, 1] });
  const glowOpacity = logo.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 0.55] });
  const zoom = out.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] });

  return (
    <Animated.View
      pointerEvents="none"
      testID="animated-splash"
      onLayout={() => void start()}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { backgroundColor: BG, alignItems: 'center', justifyContent: 'center', opacity: out.interpolate({ inputRange: [0, 0.2, 1], outputRange: [1, 1, 0] }) }]}
    >
      {/* Brand aura */}
      <Animated.View style={{ position: 'absolute', opacity: aura, transform: [{ scale: aura.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }, { scale: zoom }] }}>
        <View style={{ width: 520, height: 520, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ position: 'absolute', left: 20, top: 60 }}>
            <Glow color={colors.teal} size={380} id="splashTeal" />
          </View>
          <View style={{ position: 'absolute', right: 10, bottom: 50 }}>
            <Glow color={colors.yellow} size={360} id="splashYellow" />
          </View>
          <View style={{ position: 'absolute', right: 70, top: 40, opacity: 0.6 }}>
            <Glow color="#8B5CFF" size={240} id="splashViolet" />
          </View>
        </View>
      </Animated.View>

      {/* Logo (identical to the native splash at rest) */}
      <Animated.View style={{ width: ICON, height: ICON, alignItems: 'center', justifyContent: 'center', transform: [{ scale: logoScale }, { scale: zoom }] }}>
        <Animated.View style={{ position: 'absolute', opacity: glowOpacity }}>
          <Glow color={colors.yellow} size={ICON * 1.5} id="splashHalo" />
        </Animated.View>
        <Image source={icon} style={{ width: ICON, height: ICON }} contentFit="contain" />
      </Animated.View>

      {/* Wordmark */}
      <Animated.Text
        style={{
          position: 'absolute',
          top: '50%',
          marginTop: ICON / 2 - 8,
          fontFamily: fonts.extrabold,
          fontSize: 30,
          letterSpacing: -0.8,
          color: colors.white,
          opacity: word,
          transform: [{ translateY: word.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }, { scale: zoom }],
        }}
      >
        starticks
      </Animated.Text>
    </Animated.View>
  );
}
