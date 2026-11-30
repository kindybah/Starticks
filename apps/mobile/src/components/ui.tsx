import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  Text as RNText,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useT } from '../lib/i18n';
import { PressableScale, haptic, useReduceMotion } from '../lib/motion';
import { colors, fonts, radius, space } from '../lib/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];
export { Ionicons };

/* ------------------------------------------------------------------ Text */
type Variant = 'display' | 'h1' | 'h2' | 'h3' | 'body' | 'bodyBold' | 'small' | 'smallBold' | 'caption' | 'eyebrow';
const VARIANTS: Record<Variant, TextStyle> = {
  display: { fontFamily: fonts.extrabold, fontSize: 32, lineHeight: 36, letterSpacing: -1 },
  h1: { fontFamily: fonts.extrabold, fontSize: 26, lineHeight: 31, letterSpacing: -0.6 },
  h2: { fontFamily: fonts.extrabold, fontSize: 20, lineHeight: 25, letterSpacing: -0.4 },
  h3: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 22, letterSpacing: -0.2 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  bodyBold: { fontFamily: fonts.bold, fontSize: 15, lineHeight: 22 },
  small: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  smallBold: { fontFamily: fonts.bold, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  eyebrow: { fontFamily: fonts.extrabold, fontSize: 11, lineHeight: 14, letterSpacing: 1.2, textTransform: 'uppercase' },
};

export function Text({ variant = 'body', color = colors.ink, style, ...rest }: TextProps & { variant?: Variant; color?: string }) {
  return <RNText {...rest} style={[VARIANTS[variant], { color }, style]} />;
}

/* ------------------------------------------------------------------ Button */
type BtnKind = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger';
const BTN: Record<BtnKind, { bg: string; fg: string; border?: string }> = {
  primary: { bg: colors.black, fg: colors.white },
  accent: { bg: colors.yellow, fg: colors.black },
  secondary: { bg: colors.white, fg: colors.black, border: colors.line },
  ghost: { bg: 'transparent', fg: colors.black },
  danger: { bg: colors.white, fg: colors.danger, border: colors.danger },
};

export function Button({
  title,
  onPress,
  kind = 'primary',
  icon,
  loading,
  disabled,
  size = 'md',
  style,
  accessibilityLabel,
}: {
  title?: string;
  onPress?: () => void;
  kind?: BtnKind;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const c = BTN[kind];
  const h = size === 'lg' ? 54 : size === 'sm' ? 38 : 48;
  const off = disabled || loading;
  return (
    <PressableScale
      onPress={onPress}
      disabled={off}
      hapticOnPress={kind === 'accent' || kind === 'primary' ? 'light' : 'tap'}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      style={[
        {
          height: h,
          paddingHorizontal: title ? space(5) : 0,
          width: title ? undefined : h,
          borderRadius: radius.md,
          backgroundColor: c.bg,
          borderWidth: c.border ? 1 : 0,
          borderColor: c.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          opacity: off ? 0.5 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={c.fg} /> : icon ? <Ionicons name={icon} size={size === 'sm' ? 16 : 19} color={c.fg} /> : null}
      {!!title && (
        <Text variant={size === 'lg' ? 'bodyBold' : 'smallBold'} color={c.fg} style={size === 'lg' ? { fontSize: 16 } : undefined}>
          {title}
        </Text>
      )}
    </PressableScale>
  );
}

export function IconButton({ icon, onPress, label, color = colors.black, bg = colors.white, size = 40 }: { icon: IconName; onPress: () => void; label: string; color?: string; bg?: string; size?: number }) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      scaleTo={0.88}
      hapticOnPress="tap"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}
    >
      <Ionicons name={icon} size={size * 0.5} color={color} />
    </PressableScale>
  );
}

/* ------------------------------------------------------------------ Chip / Badge */
export function Chip({ label, active, onPress, icon }: { label: string; active?: boolean; onPress: () => void; icon?: string }) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      scaleTo={0.94}
      hapticOnPress="tap"
      style={{
        height: 38,
        paddingHorizontal: 14,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: active ? colors.black : colors.line,
        backgroundColor: active ? colors.black : colors.white,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
      }}
    >
      {icon ? <RNText style={{ fontSize: 15 }}>{icon}</RNText> : null}
      <Text variant="smallBold" color={active ? colors.white : colors.ink2}>
        {label}
      </Text>
    </PressableScale>
  );
}

const TONES = {
  neutral: { bg: colors.surface3, fg: colors.ink2 },
  yellow: { bg: colors.yellow, fg: colors.black },
  teal: { bg: colors.tealSoft, fg: colors.tealInk },
  success: { bg: colors.successSoft, fg: colors.success },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  dark: { bg: colors.black, fg: colors.white },
};
export function Badge({ label, tone = 'neutral' }: { label: string; tone?: keyof typeof TONES }) {
  const t = TONES[tone];
  return (
    <View style={{ alignSelf: 'flex-start', backgroundColor: t.bg, borderRadius: radius.pill, paddingHorizontal: 10, height: 24, justifyContent: 'center' }}>
      <Text variant="caption" color={t.fg} style={{ fontFamily: fonts.bold }}>
        {label}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ Cover */
const GRADIENTS: [string, string][] = [
  ['#000000', '#2B2B31'],
  ['#FFC32C', '#FF9F1C'],
  ['#00D9C5', '#00897B'],
  ['#000000', '#00A896'],
  ['#1D1D22', '#FFC32C'],
  ['#00BFAE', '#FFC32C'],
];
function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Event cover with a deterministic brand-gradient fallback when the image is missing or fails. */
export function Cover({ uri, seed, ratio = 2, radius: r = radius.lg, style, children }: { uri?: string; seed: string; ratio?: number; radius?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  const g = GRADIENTS[hash(seed) % GRADIENTS.length]!;
  return (
    <View style={[{ aspectRatio: ratio, borderRadius: r, overflow: 'hidden', backgroundColor: colors.surface3 }, style]}>
      <LinearGradient colors={g} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="ticket" size={34} color="rgba(255,255,255,0.55)" />
      </LinearGradient>
      {uri && !failed ? (
        <Image source={{ uri }} style={{ position: 'absolute', inset: 0 }} contentFit="cover" transition={200} onError={() => setFailed(true)} accessibilityIgnoresInvertColors />
      ) : null}
      {children}
    </View>
  );
}

/* ------------------------------------------------------------------ States */
/** Loading placeholder with a soft shimmer sweep (a gentle pulse when reduced motion is on). */
export function Skeleton({ h = 16, w = '100%', r = 8, style }: { h?: number; w?: number | `${number}%`; r?: number; style?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion();
  const a = useRef(new Animated.Value(0)).current;
  const [bw, setBw] = useState(0);
  useEffect(() => {
    a.setValue(0);
    const loop = reduce
      ? Animated.loop(
          Animated.sequence([
            Animated.timing(a, { toValue: 1, duration: 800, useNativeDriver: true }),
            Animated.timing(a, { toValue: 0, duration: 800, useNativeDriver: true }),
          ]),
        )
      : Animated.loop(Animated.timing(a, { toValue: 1, duration: 1300, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [a, reduce]);
  const sweep = Math.max(bw, 80);
  return (
    <View
      onLayout={(e) => setBw(e.nativeEvent.layout.width)}
      aria-hidden
      style={[{ height: h, width: w, borderRadius: r, backgroundColor: colors.surface3, overflow: 'hidden' }, style]}
    >
      {reduce ? (
        <Animated.View style={{ ...StyleSheetFill, backgroundColor: colors.surface2, opacity: a }} />
      ) : (
        <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, width: sweep, transform: [{ translateX: a.interpolate({ inputRange: [0, 1], outputRange: [-sweep, sweep] }) }] }}>
          <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.65)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1 }} />
        </Animated.View>
      )}
    </View>
  );
}
const StyleSheetFill = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };

export function EmptyState({ icon = 'sparkles', title, body, action }: { icon?: IconName; title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: space(14), paddingHorizontal: space(8), gap: space(3) }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.yellowSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={28} color={colors.black} />
      </View>
      <Text variant="h3" style={{ textAlign: 'center' }}>
        {title}
      </Text>
      {body ? (
        <Text variant="body" color={colors.ink3} style={{ textAlign: 'center' }}>
          {body}
        </Text>
      ) : null}
      {action}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const t = useT();
  return <EmptyState icon="cloud-offline-outline" title={t('common.errorTitle')} body={message} action={onRetry ? <Button title={t('common.tryAgain')} kind="secondary" onPress={onRetry} /> : null} />;
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'warning' | 'success'; children: ReactNode }) {
  const map = {
    info: { bg: colors.tealSoft, fg: colors.tealInk, icon: 'information-circle' as IconName },
    error: { bg: colors.dangerSoft, fg: colors.danger, icon: 'alert-circle' as IconName },
    warning: { bg: colors.warningSoft, fg: colors.warning, icon: 'warning' as IconName },
    success: { bg: colors.successSoft, fg: colors.success, icon: 'checkmark-circle' as IconName },
  }[tone];
  return (
    <View accessibilityRole={tone === 'error' ? 'alert' : undefined} style={{ flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.md, backgroundColor: map.bg, alignItems: 'flex-start' }}>
      <Ionicons name={map.icon} size={18} color={map.fg} style={{ marginTop: 1 }} />
      <Text variant="small" color={map.fg} style={{ flex: 1, fontFamily: fonts.semibold }}>
        {children}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ Form */
export function Field({ label, error, hint, ref, ...input }: TextInputProps & { label: string; error?: string; hint?: string; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text variant="smallBold">{label}</Text>
      <TextInput
        ref={ref}
        placeholderTextColor="#9A9AA3"
        accessibilityLabel={label}
        {...input}
        onFocus={(e) => {
          setFocus(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocus(false);
          input.onBlur?.(e);
        }}
        style={[
          {
            minHeight: 50,
            borderWidth: focus ? 2 : 1,
            borderColor: error ? colors.danger : focus ? colors.teal : colors.line,
            borderRadius: radius.md,
            paddingHorizontal: focus ? 13 : 14,
            fontFamily: fonts.medium,
            fontSize: 16,
            color: colors.ink,
            backgroundColor: colors.white,
          },
          input.style,
        ]}
      />
      {error ? (
        <Text variant="caption" color={colors.danger} style={{ fontFamily: fonts.bold }}>
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" color={colors.ink3}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export function QtyStepper({ value, max, onChange, label }: { value: number; max: number; onChange: (n: number) => void; label: string }) {
  const t = useT();
  const btn = (icon: IconName, delta: number, disabled: boolean, a11y: string) => (
    <Pressable
      onPress={() => {
        haptic.tap();
        onChange(value + delta);
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      hitSlop={6}
      style={({ pressed }) => ({
        width: 38,
        height: 38,
        borderRadius: 19,
        borderWidth: 1,
        borderColor: disabled ? colors.line : colors.black,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.35 : pressed ? 0.7 : 1,
      })}
    >
      <Ionicons name={icon} size={18} color={colors.black} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessibilityLabel={`${label}: ${value}`}>
      {btn('remove', -1, value <= 0, t('qty.fewer', { label }))}
      <Text variant="h3" style={{ minWidth: 22, textAlign: 'center' }}>
        {value}
      </Text>
      {btn('add', 1, value >= max, t('qty.more', { label }))}
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[{ height: 1, backgroundColor: colors.line }, style]} />;
}

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space(5), marginBottom: space(3) }}>
      <Text variant="h2">{title}</Text>
      {action}
    </View>
  );
}
