import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, View, type ColorValue } from 'react-native';
import { useT } from '../../src/lib/i18n';
import { haptic, useReduceMotion, useResponsive } from '../../src/lib/motion';
import { colors, fonts } from '../../src/lib/theme';

type Name = React.ComponentProps<typeof Ionicons>['name'];

/** Tab icon that springs up when selected, with a yellow indicator pill sliding in underneath. */
function TabIcon({ on, off, color, focused, compact }: { on: Name; off: Name; color: ColorValue; focused: boolean; compact?: boolean }) {
  const w = compact ? 40 : 52;
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(focused ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) return v.setValue(focused ? 1 : 0);
    Animated.spring(v, { toValue: focused ? 1 : 0, useNativeDriver: true, speed: 14, bounciness: 12 }).start();
  }, [focused, reduce, v]);
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', width: w + 4, height: 30 }}>
      <Animated.View
        style={{
          position: 'absolute',
          width: w,
          height: 30,
          borderRadius: 15,
          backgroundColor: colors.yellow,
          opacity: v,
          transform: [{ scaleX: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
        }}
      />
      <Animated.View style={{ transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }, { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -1] }) }] }}>
        <Ionicons name={focused ? on : off} size={22} color={color as string} />
      </Animated.View>
    </View>
  );
}

let compactTabs = false;
const icon = (on: Name, off: Name) =>
  function Icon({ color, focused }: { color: ColorValue; focused: boolean }) {
    return <TabIcon on={on} off={off} color={color} focused={focused} compact={compactTabs} />;
  };

export default function TabsLayout() {
  const r = useResponsive();
  const reduce = useReduceMotion();
  const t = useT();
  compactTabs = r.isTablet || r.isLandscape;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.black,
        tabBarInactiveTintColor: '#9A9AA3',
        tabBarLabelStyle: { fontFamily: fonts.bold, fontSize: 11, marginTop: 2, marginLeft: compactTabs ? 10 : 0 },
        tabBarStyle: { borderTopColor: colors.line, backgroundColor: colors.white, paddingTop: 6 },
        // Tablets / landscape: icon beside the label so the bar stays compact.
        tabBarLabelPosition: r.isTablet || r.isLandscape ? 'beside-icon' : 'below-icon',
        animation: reduce ? 'none' : 'shift',
      }}
      screenListeners={{ tabPress: () => haptic.tap() }}
    >
      <Tabs.Screen name="index" options={{ title: t('tabs.discover'), tabBarIcon: icon('compass', 'compass-outline') }} />
      <Tabs.Screen name="search" options={{ title: t('tabs.search'), tabBarIcon: icon('search', 'search-outline') }} />
      <Tabs.Screen name="tickets" options={{ title: t('tabs.tickets'), tabBarIcon: icon('ticket', 'ticket-outline') }} />
      <Tabs.Screen name="likes" options={{ title: t('tabs.likes'), tabBarIcon: icon('heart', 'heart-outline') }} />
      <Tabs.Screen name="account" options={{ title: t('tabs.account'), tabBarIcon: icon('person-circle', 'person-circle-outline') }} />
    </Tabs>
  );
}
