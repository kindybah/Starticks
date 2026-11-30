import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, useWindowDimensions, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

/* ------------------------------------------------------------------ Reduced motion */

let reduceMotionCache = false;

/** True when the user asked the OS to reduce motion. Animations become instant or static. */
export function useReduceMotion() {
  const [reduce, setReduce] = useState(reduceMotionCache);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        reduceMotionCache = !!v;
        if (alive) setReduce(!!v);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => {
      reduceMotionCache = !!v;
      setReduce(!!v);
    });
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return reduce;
}

/* ------------------------------------------------------------------ Haptics (no-ops on web) */

const native = Platform.OS !== 'web';
export const haptic = {
  tap: () => native && Haptics.selectionAsync().catch(() => {}),
  light: () => native && Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  medium: () => native && Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}),
  success: () => native && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  warning: () => native && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {}),
  error: () => native && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}),
};

/* ------------------------------------------------------------------ Responsive layout */

/**
 * Breakpoints by window width (so iPad split view and landscape phones adapt too):
 * < 360 small phone · < 600 phone · < 900 large phone landscape / small tablet · ≥ 900 tablet.
 */
export function useResponsive() {
  const { width, height } = useWindowDimensions();
  const isTablet = Math.min(width, height) >= 600;
  const isLandscape = width > height;
  const isSmall = width < 360;
  const columns = width >= 1100 ? 3 : width >= 680 ? 2 : 1;
  const gutter = isSmall ? 16 : width >= 680 ? 28 : 20;
  /** Reading-width column for forms and detail pages. */
  const readable = Math.min(width, 720);
  /** Max width for grids and content on very wide screens. */
  const maxContent = Math.min(width, 1200);
  return { width, height, isTablet, isLandscape, isSmall, columns, gutter, readable, maxContent };
}

/* ------------------------------------------------------------------ Press feedback */

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** A Pressable that springs down slightly while pressed (native driver), with optional haptic feedback. */
export function PressableScale({
  children,
  style,
  scaleTo = 0.97,
  hapticOnPress,
  onPressIn,
  onPressOut,
  onPress,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & { children?: ReactNode; style?: StyleProp<ViewStyle>; scaleTo?: number; hapticOnPress?: keyof typeof haptic }) {
  const reduce = useReduceMotion();
  const s = useRef(new Animated.Value(1)).current;
  const to = (v: number) => Animated.spring(s, { toValue: v, useNativeDriver: true, speed: 40, bounciness: v === 1 ? 6 : 0 }).start();
  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => {
        if (!reduce) to(scaleTo);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        if (!reduce) to(1);
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (hapticOnPress) haptic[hapticOnPress]();
        onPress?.(e);
      }}
      style={[style, { transform: [{ scale: s }] }]}
    >
      {children}
    </AnimatedPressable>
  );
}

/* ------------------------------------------------------------------ Entrance animations */

/** Fades and slides its children in on mount. `index` staggers items in a list (capped so long lists don't lag). */
export function FadeIn({ children, index = 0, delay = 0, from = 14, duration = 420, style }: { children: ReactNode; index?: number; delay?: number; from?: number; duration?: number; style?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) {
      v.setValue(1);
      return;
    }
    const a = Animated.timing(v, { toValue: 1, duration, delay: delay + Math.min(index, 8) * 60, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce]);
  return <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }] }]}>{children}</Animated.View>;
}

/** Scales + fades in (e.g. a QR code being revealed). */
export function PopIn({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) return v.setValue(1);
    const a = Animated.spring(v, { toValue: 1, delay, useNativeDriver: true, speed: 9, bounciness: 9 });
    a.start();
    return () => a.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce]);
  return (
    <Animated.View style={[style, { opacity: v.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] }]}>
      {children}
    </Animated.View>
  );
}
