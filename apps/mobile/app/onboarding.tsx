import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, FlatList, Pressable, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CATEGORY_GLOW, CategoryIcon } from '../src/components/CategoryIcon';
import { LanguageCards } from '../src/components/LanguagePicker';
import { LogoMark } from '../src/components/Logo';
import { Ionicons, Text, type IconName } from '../src/components/ui';
import { useAuth } from '../src/lib/auth';
import { useI18n } from '../src/lib/i18n';
import { completeOnboarding, setOnboardingVisible, type Intent } from '../src/lib/launch';
import { FadeIn, PressableScale, haptic, useReduceMotion, useResponsive } from '../src/lib/motion';
import { useOrg } from '../src/lib/org';
import { colors, fonts, radius, space } from '../src/lib/theme';

type Step = 'welcome' | 'language' | 'intent' | 'finish';
const STEPS: Step[] = ['welcome', 'language', 'intent', 'finish'];

/* ------------------------------------------------------------------ Visuals */

/** A 3D category icon on a glass tile that floats in orbit (static under reduced motion). */
function Orb({ id, size, x, y, delay }: { id: string; size: number; x: number; y: number; delay: number }) {
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) return v.setValue(1);
    Animated.spring(v, { toValue: 1, delay, useNativeDriver: true, speed: 7, bounciness: 10 }).start();
  }, [reduce, delay, v]);
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width: size,
        height: size,
        borderRadius: size * 0.32,
        backgroundColor: 'rgba(255,255,255,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.14)',
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: CATEGORY_GLOW[id],
        shadowOpacity: 0.5,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 8 },
        opacity: v,
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
      }}
    >
      <LinearGradient colors={['transparent', `${CATEGORY_GLOW[id] ?? '#FFFFFF'}55`]} style={{ position: 'absolute', inset: 0, borderRadius: size * 0.32 }} />
      <CategoryIcon id={id} size={size * 0.68} animated />
    </Animated.View>
  );
}

/** Stage for each welcome slide: brand gradient, soft aura and the slide's illustration. */
function Stage({ tint, children }: { tint: [string, string]; children: ReactNode }) {
  return (
    <View style={{ width: '100%', aspectRatio: 1.05, maxHeight: 400, borderRadius: 36, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      <LinearGradient colors={tint} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', inset: 0 }} />
      <LinearGradient colors={['rgba(255,255,255,0.14)', 'transparent']} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 0.6 }} style={{ position: 'absolute', inset: 0 }} />
      <View style={{ position: 'absolute', width: '70%', aspectRatio: 1, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }} />
      <View style={{ position: 'absolute', width: '100%', aspectRatio: 1, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)' }} />
      {children}
    </View>
  );
}

function DiscoverArt({ w }: { w: number }) {
  const s = w / 320;
  return (
    <Stage tint={['#2A1B5E', '#0B3B3A']}>
      <View style={{ width: 320 * s, height: 300 * s }}>
        <Orb id="music" size={96 * s} x={112 * s} y={96 * s} delay={80} />
        <Orb id="nightlife" size={70 * s} x={22 * s} y={40 * s} delay={180} />
        <Orb id="food-drink" size={66 * s} x={232 * s} y={30 * s} delay={260} />
        <Orb id="performing-arts" size={72 * s} x={30 * s} y={196 * s} delay={340} />
        <Orb id="sports-fitness" size={62 * s} x={236 * s} y={190 * s} delay={420} />
        <Orb id="tech" size={48 * s} x={140 * s} y={10 * s} delay={500} />
        <Orb id="family" size={48 * s} x={150 * s} y={236 * s} delay={560} />
      </View>
    </Stage>
  );
}

function TicketArt({ w }: { w: number }) {
  const s = w / 320;
  const reduce = useReduceMotion();
  const tilt = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) return tilt.setValue(1);
    Animated.spring(tilt, { toValue: 1, useNativeDriver: true, speed: 6, bounciness: 8, delay: 120 }).start();
  }, [reduce, tilt]);
  return (
    <Stage tint={['#3A2A00', '#111114']}>
      <Animated.View
        style={{
          width: 210 * s,
          borderRadius: 22,
          backgroundColor: colors.white,
          padding: 16 * s,
          gap: 10 * s,
          shadowColor: colors.yellow,
          shadowOpacity: 0.45,
          shadowRadius: 30,
          shadowOffset: { width: 0, height: 12 },
          transform: [{ rotate: tilt.interpolate({ inputRange: [0, 1], outputRange: ['-14deg', '-6deg'] }) }, { translateY: tilt.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }],
          opacity: tilt,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <LogoMark size={26 * s} />
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ height: 8 * s, width: '80%', borderRadius: 4, backgroundColor: colors.black }} />
            <View style={{ height: 6 * s, width: '55%', borderRadius: 3, backgroundColor: colors.tealInk }} />
          </View>
        </View>
        <View style={{ aspectRatio: 1, borderRadius: 14, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="qr-code" size={120 * s} color={colors.black} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontFamily: fonts.extrabold, fontSize: 13 * s, letterSpacing: 1.5 }}>7KQ2-M9XA-PL</Text>
          <View style={{ paddingHorizontal: 8, height: 20 * s, borderRadius: 10, backgroundColor: colors.successSoft, justifyContent: 'center' }}>
            <Ionicons name="checkmark" size={12 * s} color={colors.success} />
          </View>
        </View>
      </Animated.View>
      <View style={{ position: 'absolute', right: 18 * s, top: 26 * s, width: 58 * s, height: 58 * s }}>
        <Orb id="nightlife" size={58 * s} x={0} y={0} delay={380} />
      </View>
      <View style={{ position: 'absolute', left: 18 * s, bottom: 40 * s, width: 54 * s, height: 54 * s }}>
        <Orb id="music" size={54 * s} x={0} y={0} delay={460} />
      </View>
    </Stage>
  );
}

function ScanArt({ w }: { w: number }) {
  const s = w / 320;
  const reduce = useReduceMotion();
  const sweep = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(sweep, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(sweep, { toValue: 0, duration: 1200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduce, sweep]);
  const { t } = useI18n();
  const box = 170 * s;
  const corner = { position: 'absolute' as const, width: 34 * s, height: 34 * s, borderColor: colors.yellow };
  return (
    <Stage tint={['#003C37', '#101014']}>
      <View style={{ width: box, height: box }}>
        <View style={[corner, { top: 0, left: 0, borderTopWidth: 5, borderLeftWidth: 5, borderTopLeftRadius: 20 }]} />
        <View style={[corner, { top: 0, right: 0, borderTopWidth: 5, borderRightWidth: 5, borderTopRightRadius: 20 }]} />
        <View style={[corner, { bottom: 0, left: 0, borderBottomWidth: 5, borderLeftWidth: 5, borderBottomLeftRadius: 20 }]} />
        <View style={[corner, { bottom: 0, right: 0, borderBottomWidth: 5, borderRightWidth: 5, borderBottomRightRadius: 20 }]} />
        <View style={{ position: 'absolute', inset: 22 * s, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="qr-code-outline" size={100 * s} color="rgba(255,255,255,0.85)" />
        </View>
        <Animated.View
          style={{
            position: 'absolute',
            left: 14 * s,
            right: 14 * s,
            height: 3,
            borderRadius: 2,
            backgroundColor: colors.teal,
            top: 0,
            transform: [{ translateY: sweep.interpolate({ inputRange: [0, 1], outputRange: [18 * s, box - 18 * s] }) }],
          }}
        />
      </View>
      <View style={{ position: 'absolute', bottom: 22 * s, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: colors.success }}>
        <Ionicons name="checkmark-circle" size={18} color={colors.white} />
        <Text variant="smallBold" color={colors.white}>
          {t('scan.admit')}
        </Text>
      </View>
      <View style={{ position: 'absolute', left: 18 * s, top: 22 * s, width: 56 * s, height: 56 * s }}>
        <Orb id="business" size={56 * s} x={0} y={0} delay={300} />
      </View>
      <View style={{ position: 'absolute', right: 18 * s, top: 40 * s, width: 50 * s, height: 50 * s }}>
        <Orb id="tech" size={50 * s} x={0} y={0} delay={380} />
      </View>
    </Stage>
  );
}

/* ------------------------------------------------------------------ Pieces */

function Progress({ index }: { index: number }) {
  // Three visible steps (the finish screen counts as the end of "intent").
  const at = Math.min(index, 2);
  return (
    <View style={{ flexDirection: 'row', gap: 6, flex: 1 }} accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: 3, now: at + 1 }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= at ? colors.yellow : 'rgba(255,255,255,0.18)' }} />
      ))}
    </View>
  );
}

function PrimaryButton({ title, onPress, icon = 'arrow-forward', kind = 'accent' }: { title: string; onPress: () => void; icon?: IconName | null; kind?: 'accent' | 'light' | 'ghost' }) {
  const bg = kind === 'accent' ? colors.yellow : kind === 'light' ? 'rgba(255,255,255,0.1)' : 'transparent';
  const fg = kind === 'accent' ? colors.black : colors.white;
  return (
    <PressableScale
      onPress={onPress}
      hapticOnPress={kind === 'accent' ? 'light' : 'tap'}
      accessibilityRole="button"
      accessibilityLabel={title}
      scaleTo={0.97}
      style={{ height: 56, borderRadius: radius.lg, backgroundColor: bg, borderWidth: kind === 'light' ? 1 : 0, borderColor: 'rgba(255,255,255,0.18)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}
    >
      <Text variant="bodyBold" color={fg} style={{ fontSize: 16 }}>
        {title}
      </Text>
      {icon ? <Ionicons name={icon} size={18} color={fg} /> : null}
    </PressableScale>
  );
}

function ChoiceCard({ on, onPress, title, body, icons, emoji }: { on: boolean; onPress: () => void; title: string; body: string; icons: string[]; emoji: IconName }) {
  return (
    <PressableScale
      onPress={() => {
        haptic.medium();
        onPress();
      }}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={`${title}. ${body}`}
      scaleTo={0.97}
      style={{
        borderRadius: radius.xl,
        borderWidth: 2,
        borderColor: on ? colors.yellow : 'rgba(255,255,255,0.14)',
        backgroundColor: on ? 'rgba(255,195,44,0.12)' : 'rgba(255,255,255,0.06)',
        padding: space(4),
        gap: space(3),
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
        <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: on ? colors.yellow : 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={emoji} size={26} color={on ? colors.black : colors.white} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="h3" color={colors.white}>
            {title}
          </Text>
          <Text variant="small" color="rgba(255,255,255,0.65)">
            {body}
          </Text>
        </View>
        <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: on ? colors.yellow : 'rgba(255,255,255,0.3)', backgroundColor: on ? colors.yellow : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          {on ? <Ionicons name="checkmark" size={16} color={colors.black} /> : null}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: space(2) }}>
        {icons.map((id) => (
          <View key={id} style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.07)', alignItems: 'center', justifyContent: 'center' }}>
            <CategoryIcon id={id} size={32} animated={on} />
          </View>
        ))}
      </View>
    </PressableScale>
  );
}

function Tip({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: space(3), alignItems: 'flex-start' }}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: 'rgba(255,195,44,0.16)', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={20} color={colors.yellow} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyBold" color={colors.white}>
          {title}
        </Text>
        <Text variant="small" color="rgba(255,255,255,0.65)">
          {body}
        </Text>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ Screen */

/**
 * First-launch onboarding: welcome slides → language (applies instantly) → attendee or organizer → a tailored finish
 * (sign up / sign in / browse as guest, or where the organizer tools and the door scanner live). Skippable at any
 * point; the "done" flag is kept in SecureStore so it only shows once.
 */
export default function Onboarding() {
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const { t } = useI18n();
  const { user } = useAuth();
  const org = useOrg();
  const [step, setStep] = useState<Step>('welcome');
  const [slide, setSlide] = useState(0);
  const [intent, setIntent] = useState<Intent>('attendee');
  const list = useRef<FlatList<number>>(null);
  const index = STEPS.indexOf(step);
  const contentW = Math.min(r.width, 520);
  const pad = r.gutter;
  const artW = Math.min(contentW - pad * 2, 360);

  useEffect(() => {
    setOnboardingVisible(true);
    setStatusBarStyle('light');
    return () => {
      setOnboardingVisible(false);
      setStatusBarStyle('dark');
    };
  }, []);

  const finish = async (to: 'home' | 'signup' | 'login' | 'organizer') => {
    haptic.success();
    await completeOnboarding(intent);
    router.replace('/');
    if (to === 'signup' || to === 'login') router.push({ pathname: '/login', params: { mode: to, intent } });
    else if (to === 'organizer') router.push('/organizer');
  };

  const go = (s: Step) => {
    haptic.tap();
    setStep(s);
  };

  const slides = [
    { art: <DiscoverArt w={artW} />, title: t('onboarding.slide1Title'), body: t('onboarding.slide1Body') },
    { art: <TicketArt w={artW} />, title: t('onboarding.slide2Title'), body: t('onboarding.slide2Body') },
    { art: <ScanArt w={artW} />, title: t('onboarding.slide3Title'), body: t('onboarding.slide3Body') },
  ];
  const onSlide = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / r.width);
    if (i !== slide) {
      setSlide(i);
      haptic.tap();
    }
  };
  const nextSlide = () => {
    if (slide < slides.length - 1) {
      list.current?.scrollToIndex({ index: slide + 1, animated: true });
      setSlide(slide + 1);
    } else go('language');
  };

  const isOrganizer = !!(org.current || user?.organizerName);

  return (
    <View style={{ flex: 1, backgroundColor: colors.black }}>
      {/* Ambient brand light */}
      <LinearGradient colors={['rgba(0,217,197,0.22)', 'transparent']} start={{ x: 1, y: 0 }} end={{ x: 0.3, y: 0.5 }} style={{ position: 'absolute', inset: 0 }} />
      <LinearGradient colors={['transparent', 'rgba(255,195,44,0.14)']} start={{ x: 0.5, y: 0.5 }} end={{ x: 0, y: 1 }} style={{ position: 'absolute', inset: 0 }} />

      {/* Top bar: back · progress · skip */}
      <View style={{ paddingTop: insets.top + space(2), paddingHorizontal: pad, flexDirection: 'row', alignItems: 'center', gap: space(3), width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        {index > 0 ? (
          <Pressable onPress={() => go(STEPS[index - 1]!)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.back')}>
            <Ionicons name="chevron-back" size={24} color={colors.white} />
          </Pressable>
        ) : (
          <LogoMark size={26} />
        )}
        <Progress index={index} />
        {step !== 'finish' ? (
          <Pressable onPress={() => finish('home')} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('onboarding.skipA11y')}>
            <Text variant="smallBold" color="rgba(255,255,255,0.7)">
              {t('common.skip')}
            </Text>
          </Pressable>
        ) : (
          <View style={{ width: 24 }} />
        )}
      </View>

      {step === 'welcome' ? (
        <View style={{ flex: 1 }}>
          <FlatList
            ref={list}
            data={slides.map((_, i) => i)}
            keyExtractor={(i) => String(i)}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onSlide}
            onScroll={onSlide}
            scrollEventThrottle={64}
            getItemLayout={(_, i) => ({ length: r.width, offset: r.width * i, index: i })}
            renderItem={({ item: i }) => (
              <View style={{ width: r.width, paddingHorizontal: pad, paddingTop: space(6), alignItems: 'center' }}>
                <View style={{ width: '100%', maxWidth: contentW - pad * 2, gap: space(6), alignItems: 'center' }}>
                  <FadeIn from={20} style={{ width: artW }}>
                    {slides[i]!.art}
                  </FadeIn>
                  <FadeIn index={1} style={{ gap: space(2), alignSelf: 'stretch' }}>
                    <Text variant="display" color={colors.white} accessibilityRole="header" style={{ fontSize: r.isSmall ? 28 : 32, lineHeight: r.isSmall ? 32 : 37 }}>
                      {slides[i]!.title}
                    </Text>
                    <Text color="rgba(255,255,255,0.7)" style={{ fontSize: 16, lineHeight: 23 }}>
                      {slides[i]!.body}
                    </Text>
                  </FadeIn>
                </View>
              </View>
            )}
          />
          <View style={{ paddingHorizontal: pad, paddingBottom: insets.bottom + space(4), gap: space(5), width: '100%', maxWidth: 560, alignSelf: 'center' }}>
            <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'center' }} accessibilityLabel={t('hero.slide', { n: slide + 1, total: slides.length })}>
              {slides.map((_, i) => (
                <View key={i} style={{ height: 8, width: i === slide ? 24 : 8, borderRadius: 4, backgroundColor: i === slide ? colors.yellow : 'rgba(255,255,255,0.3)' }} />
              ))}
            </View>
            <PrimaryButton title={slide < slides.length - 1 ? t('onboarding.next') : t('onboarding.getStarted')} onPress={nextSlide} />
          </View>
        </View>
      ) : (
        <View style={{ flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: pad }}>
          <View key={step} style={{ flex: 1, paddingTop: space(8), gap: space(6) }}>
            {step === 'language' ? (
              <>
                <FadeIn style={{ gap: space(2) }}>
                  <Text variant="eyebrow" color={colors.yellow}>
                    🌍 Language · Langue
                  </Text>
                  <Text variant="display" color={colors.white} accessibilityRole="header">
                    Choose your language
                  </Text>
                  <Text variant="h2" color="rgba(255,255,255,0.6)">
                    Choisissez votre langue
                  </Text>
                </FadeIn>
                <FadeIn index={1}>
                  <LanguageCards dark />
                </FadeIn>
                <FadeIn index={2}>
                  <Text variant="small" color="rgba(255,255,255,0.55)">
                    {t('onboarding.languageHint')}
                  </Text>
                </FadeIn>
              </>
            ) : step === 'intent' ? (
              <>
                <FadeIn style={{ gap: space(2) }}>
                  <Text variant="display" color={colors.white} accessibilityRole="header">
                    {t('onboarding.intentTitle')}
                  </Text>
                  <Text color="rgba(255,255,255,0.65)" style={{ fontSize: 16 }}>
                    {t('onboarding.intentBody')}
                  </Text>
                </FadeIn>
                <View style={{ gap: space(3) }} accessibilityRole="radiogroup">
                  <FadeIn index={1}>
                    <ChoiceCard on={intent === 'attendee'} onPress={() => setIntent('attendee')} title={t('onboarding.attendee')} body={t('onboarding.attendeeBody')} icons={['music', 'nightlife', 'food-drink', 'performing-arts']} emoji="ticket" />
                  </FadeIn>
                  <FadeIn index={2}>
                    <ChoiceCard on={intent === 'organizer'} onPress={() => setIntent('organizer')} title={t('onboarding.organizer')} body={t('onboarding.organizerBody')} icons={['business', 'tech', 'community', 'hobbies']} emoji="megaphone" />
                  </FadeIn>
                </View>
              </>
            ) : intent === 'organizer' ? (
              <>
                <FadeIn style={{ gap: space(2) }}>
                  <Text variant="eyebrow" color={colors.yellow}>
                    {t('onboarding.organizerEyebrow')}
                  </Text>
                  <Text variant="display" color={colors.white} accessibilityRole="header">
                    {t('onboarding.organizerTitle')}
                  </Text>
                </FadeIn>
                <FadeIn index={1} style={{ gap: space(4), padding: space(4), borderRadius: radius.xl, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' }}>
                  <Tip icon="scan" title={t('onboarding.tipScanTitle')} body={t('onboarding.tipScanBody')} />
                  <Tip icon="stats-chart" title={t('onboarding.tipStatsTitle')} body={t('onboarding.tipStatsBody')} />
                  <Tip icon="desktop-outline" title={t('onboarding.tipWebTitle')} body={t('onboarding.tipWebBody')} />
                </FadeIn>
              </>
            ) : (
              <>
                <FadeIn style={{ gap: space(2) }}>
                  <Text variant="eyebrow" color={colors.yellow}>
                    {t('onboarding.readyEyebrow')}
                  </Text>
                  <Text variant="display" color={colors.white} accessibilityRole="header">
                    {t('onboarding.readyTitle')}
                  </Text>
                  <Text color="rgba(255,255,255,0.65)" style={{ fontSize: 16 }}>
                    {t('onboarding.readyBody')}
                  </Text>
                </FadeIn>
                <FadeIn index={1} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
                  {['music', 'nightlife', 'food-drink', 'performing-arts', 'sports-fitness', 'family'].map((id) => (
                    <View key={id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 6, paddingRight: 12, height: 40, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.14)' }}>
                      <CategoryIcon id={id} size={28} />
                      <Text variant="smallBold" color={colors.white}>
                        {t(`category.${id}`)}
                      </Text>
                    </View>
                  ))}
                </FadeIn>
              </>
            )}
          </View>

          <View style={{ paddingBottom: insets.bottom + space(4), gap: space(2) }}>
            {step === 'language' ? (
              <PrimaryButton title={t('common.continue')} onPress={() => go('intent')} />
            ) : step === 'intent' ? (
              <PrimaryButton title={t('common.continue')} onPress={() => go('finish')} />
            ) : user ? (
              <PrimaryButton
                title={intent === 'organizer' && isOrganizer ? t('onboarding.openTools') : t('common.continue')}
                onPress={() => finish(intent === 'organizer' && isOrganizer ? 'organizer' : 'home')}
              />
            ) : (
              <>
                <PrimaryButton title={intent === 'organizer' ? t('onboarding.createOrganizer') : t('onboarding.createAccount')} onPress={() => finish('signup')} />
                <PrimaryButton title={t('onboarding.signIn')} kind="light" icon={null} onPress={() => finish('login')} />
                <PrimaryButton title={t('onboarding.guest')} kind="ghost" icon={null} onPress={() => finish('home')} />
              </>
            )}
          </View>
        </View>
      )}
    </View>
  );
}
