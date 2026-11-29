import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { View } from 'react-native';
import { Text } from './ui';
import { colors, fonts } from '../lib/theme';

/** The Starticks mark (black squircle, yellow ticket, black spark, teal check-in light). */
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityElementsHidden importantForAccessibility="no">
      <Rect width="64" height="64" rx="16" fill="#000" />
      <Path d="M17 18h30a5 5 0 0 1 5 5v5a4 4 0 0 0 0 8v5a5 5 0 0 1-5 5H17a5 5 0 0 1-5-5v-5a4 4 0 0 0 0-8v-5a5 5 0 0 1 5-5Z" fill="#FFC32C" />
      <Path d="M40 21.5v21" stroke="#000" strokeWidth={2} strokeLinecap="round" strokeDasharray="0.5 4.2" />
      <Path d="M26 22.5c.9 5.2 3.8 8.6 9 9.5-5.2.9-8.1 4.3-9 9.5-.9-5.2-3.8-8.6-9-9.5 5.2-.9 8.1-4.3 9-9.5Z" fill="#000" />
      <Circle cx="44.5" cy="32" r="2.6" fill="#00D9C5" stroke="#000" strokeWidth={1.5} />
    </Svg>
  );
}

export function Logo({ size = 28, onDark }: { size?: number; onDark?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: size * 0.3 }} accessibilityRole="header" accessibilityLabel="Starticks">
      <LogoMark size={size} />
      <Text style={{ fontFamily: fonts.extrabold, fontSize: size * 0.72, letterSpacing: -size * 0.03, color: onDark ? colors.white : colors.black }}>starticks</Text>
    </View>
  );
}
