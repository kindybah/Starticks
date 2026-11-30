import { useEffect, useRef } from 'react';
import { Animated, Easing, View, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { CATEGORIES } from '@starticks/shared';
import { useReduceMotion } from '../lib/motion';

/** Premium 3D category icons (Fluent 3D emoji, MIT licence), bundled with the app. */
const SOURCES: Record<string, number> = {
  music: require('../../assets/categories/music.webp'),
  nightlife: require('../../assets/categories/nightlife.webp'),
  'performing-arts': require('../../assets/categories/performing-arts.webp'),
  'food-drink': require('../../assets/categories/food-drink.webp'),
  business: require('../../assets/categories/business.webp'),
  hobbies: require('../../assets/categories/hobbies.webp'),
  'sports-fitness': require('../../assets/categories/sports-fitness.webp'),
  community: require('../../assets/categories/community.webp'),
  tech: require('../../assets/categories/tech.webp'),
  family: require('../../assets/categories/family.webp'),
};

/** Per-category tint for the glass tile behind the icon. */
export const CATEGORY_GLOW: Record<string, string> = {
  music: '#7C5CFF',
  nightlife: '#00D9C5',
  'performing-arts': '#FF8A3D',
  'food-drink': '#FFC32C',
  business: '#B07A55',
  hobbies: '#FF6FA8',
  'sports-fitness': '#8B7CFF',
  community: '#FFB020',
  tech: '#2FB5FF',
  family: '#FF4D6D',
};

/**
 * 3D category icon. `animated`: gentle float + sway (staggered per category) with a breathing contact shadow.
 * Respects the system "Reduce motion" setting.
 */
export function CategoryIcon({ id, size = 40, animated = false, style }: { id: string; size?: number; animated?: boolean; style?: ViewStyle }) {
  const reduce = useReduceMotion();
  const t = useRef(new Animated.Value(0)).current;
  const index = CATEGORIES.findIndex((c) => c.id === id);
  useEffect(() => {
    if (!animated || reduce) {
      t.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, { toValue: 1, duration: 2100, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(t, { toValue: 0, duration: 2100, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    // Stagger so a row of icons doesn't move in lockstep.
    const start = setTimeout(() => loop.start(), (index % 5) * 380);
    return () => {
      clearTimeout(start);
      loop.stop();
    };
  }, [animated, reduce, index, t]);

  const src = SOURCES[id];
  if (!src) return null;
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.07] });
  const rotate = t.interpolate({ inputRange: [0, 1], outputRange: ['-3deg', '3deg'] });
  const shadowScale = t.interpolate({ inputRange: [0, 1], outputRange: [1, 0.78] });
  const shadowOpacity = t.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.18] });
  return (
    <View style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {animated && (
        <Animated.View
          style={{
            position: 'absolute',
            bottom: -size * 0.04,
            width: size * 0.56,
            height: size * 0.1,
            borderRadius: size,
            backgroundColor: CATEGORY_GLOW[id] ?? '#000',
            opacity: shadowOpacity,
            transform: [{ scaleX: shadowScale }],
          }}
        />
      )}
      <Animated.View style={{ transform: [{ translateY }, { rotate }] }}>
        <Image source={src} style={{ width: size, height: size }} contentFit="contain" transition={120} />
      </Animated.View>
    </View>
  );
}
