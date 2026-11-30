import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, AppState, Easing, PanResponder, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { PublicEvent, SiteSettings } from '@starticks/shared';
import { useT } from '../lib/i18n';
import { haptic, useReduceMotion } from '../lib/motion';
import { colors, radius, space } from '../lib/theme';
import { Ionicons, Text } from './ui';

export interface HeroSlide {
  imageUrl: string;
  caption?: string;
  eventId?: string;
}

/** CMS slides when the admin set some, otherwise the featured events' covers. */
export function heroSlidesFrom(settings: SiteSettings | undefined, featured: PublicEvent[] | undefined): HeroSlide[] {
  const cms = settings?.heroSlides ?? [];
  if (cms.length) return cms.map((s) => ({ imageUrl: s.imageUrl, caption: s.caption, eventId: s.eventId }));
  return (featured ?? []).filter((e) => !!e.coverUrl).slice(0, 6).map((e) => ({ imageUrl: e.coverUrl!, caption: e.title, eventId: e.id }));
}

const FADE_MS = 900;
const ZOOM_TO = 1.12;

/**
 * Full-bleed rotating hero background: crossfade + slow "Ken Burns" zoom, swipeable, with page dots.
 * Pauses while the screen is unfocused, scrolled out of view (`visible`) or the app is backgrounded,
 * and stays on one still image when the OS asks to reduce motion.
 */
export function HeroCarousel({ slides, interval = 6, visible = true, inset = space(5), style, children }: { slides: HeroSlide[]; interval?: number; visible?: boolean; inset?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const reduce = useReduceMotion();
  const t = useT();
  const [index, setIndex] = useState(0);
  const [focused, setFocused] = useState(true);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active' || AppState.currentState == null);
  const n = slides.length;

  // One opacity + one zoom value per slide (recreated only when the slide list changes).
  const key = slides.map((s) => s.imageUrl).join('|');
  const anims = useMemo(() => slides.map((_, i) => ({ o: new Animated.Value(i === 0 ? 1 : 0), z: new Animated.Value(1) })), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const zoomRef = useRef<Animated.CompositeAnimation | null>(null);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setAppActive(s === 'active'));
    return () => sub.remove();
  }, []);
  useEffect(() => setIndex(0), [key]);

  const playing = n > 1 && focused && appActive && visible && !reduce;

  // Crossfade to the current slide and start its slow zoom.
  useEffect(() => {
    if (!n) return;
    const cur = anims[index % n];
    if (!cur) return;
    if (reduce) {
      anims.forEach((a, i) => {
        a.o.setValue(i === index % n ? 1 : 0);
        a.z.setValue(1);
      });
      return;
    }
    const fades = anims.map((a, i) => Animated.timing(a.o, { toValue: i === index % n ? 1 : 0, duration: FADE_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    Animated.parallel(fades).start();
    cur.z.setValue(1);
  }, [index, n, anims, reduce]);

  // Zoom runs only while playing, so a paused carousel is truly still (no work off-screen / in background).
  useEffect(() => {
    zoomRef.current?.stop();
    const cur = anims[index % Math.max(n, 1)];
    if (!cur || !playing) return;
    const remaining = interval * 1000 + FADE_MS;
    zoomRef.current = Animated.timing(cur.z, { toValue: ZOOM_TO, duration: remaining, easing: Easing.linear, useNativeDriver: true });
    zoomRef.current.start();
    const t = setTimeout(() => setIndex((i) => (i + 1) % n), interval * 1000);
    return () => {
      clearTimeout(t);
      zoomRef.current?.stop();
    };
  }, [index, playing, interval, n, anims]);

  const go = useCallback(
    (delta: number) => {
      if (n < 2) return;
      haptic.tap();
      setIndex((i) => (i + delta + n) % n);
    },
    [n],
  );

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.6,
        onPanResponderRelease: (_, g) => {
          if (g.dx < -40 || g.vx < -0.4) go(1);
          else if (g.dx > 40 || g.vx > 0.4) go(-1);
        },
        onPanResponderTerminationRequest: () => true,
      }),
    [go],
  );

  const current = slides[index % Math.max(n, 1)];
  return (
    <View style={[{ overflow: 'hidden', backgroundColor: colors.black }, style]} {...(n > 1 ? pan.panHandlers : {})}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none" aria-hidden>
        {slides.map((s, i) => (
          <Animated.View key={s.imageUrl + i} style={[StyleSheet.absoluteFill, { opacity: anims[i]?.o ?? 0, transform: [{ scale: anims[i]?.z ?? 1 }] }]}>
            <Image source={{ uri: s.imageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} cachePolicy="memory-disk" />
          </Animated.View>
        ))}
        {/* Scrim keeps the headline readable on any photo. */}
        <LinearGradient colors={['rgba(0,0,0,0.55)', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.88)']} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
        <LinearGradient colors={['rgba(0,217,197,0.22)', 'transparent']} start={{ x: 1, y: 0 }} end={{ x: 0.4, y: 0.6 }} style={StyleSheet.absoluteFill} />
      </View>
      {children}
      {n > 0 ? (
        <View style={{ position: 'absolute', left: inset, right: inset, bottom: space(3), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space(3) }} pointerEvents="box-none">
          {current?.caption ? (
            <Pressable
              onPress={current.eventId ? () => router.push(`/event/${current.eventId}`) : undefined}
              disabled={!current.eventId}
              accessibilityRole={current.eventId ? 'link' : 'text'}
              accessibilityLabel={current.eventId ? t('hero.featuredA11y', { caption: current.caption }) : current.caption}
              hitSlop={6}
              style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.45)' }}
            >
              <Text variant="caption" color={colors.white} numberOfLines={1} style={{ flexShrink: 1 }}>
                {current.caption}
              </Text>
              {current.eventId ? <Ionicons name="chevron-forward" size={12} color={colors.yellow} /> : null}
            </Pressable>
          ) : (
            <View />
          )}
          {n > 1 ? (
            <View style={{ flexDirection: 'row', gap: 6 }} accessibilityRole="adjustable" accessibilityLabel={t('hero.slide', { n: (index % n) + 1, total: n })}>
              {slides.map((s, i) => (
                <Pressable key={s.imageUrl + i} onPress={() => setIndex(i)} hitSlop={6} accessibilityLabel={t('hero.showSlide', { n: i + 1 })}>
                  <View style={{ height: 6, width: i === index % n ? 18 : 6, borderRadius: 3, backgroundColor: i === index % n ? colors.yellow : 'rgba(255,255,255,0.55)' }} />
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
