/** Starticks brand tokens: black #000000 · white #FFFFFF · yellow #FFC32C · teal #00D9C5. */
export const colors = {
  black: '#000000',
  white: '#FFFFFF',
  yellow: '#FFC32C',
  yellowSoft: '#FFF4D6',
  teal: '#00D9C5',
  tealSoft: '#E0FAF7',
  /** Accessible teal for small text on white (AA). */
  tealInk: '#00796D',
  ink: '#000000',
  ink2: '#3D3D42',
  ink3: '#6B6B73',
  line: '#E7E7EA',
  surface: '#FFFFFF',
  surface2: '#F6F6F7',
  surface3: '#EDEDF0',
  danger: '#C62A37',
  dangerSoft: '#FDE8EA',
  success: '#0A7F4F',
  successSoft: '#E2F6EC',
  warning: '#8A5A00',
  warningSoft: '#FFF4D6',
  like: '#E8456B',
};

export const fonts = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  extrabold: 'PlusJakartaSans_800ExtraBold',
};

export const radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 };
export const space = (n: number) => n * 4;

export const shadow = {
  shadowColor: '#000',
  shadowOpacity: 0.08,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 3,
};
