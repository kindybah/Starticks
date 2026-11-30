import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { router, Stack, useRootNavigationState, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AnimatedSplash } from '../src/components/AnimatedSplash';
import { AuthProvider, useAuth } from '../src/lib/auth';
import { I18nProvider, useI18n } from '../src/lib/i18n';
import { isOnboarded, setSplashDone } from '../src/lib/launch';
import { LikesProvider } from '../src/lib/likes';
import { NotificationsProvider } from '../src/lib/notifications';
import { OrgProvider } from '../src/lib/org';
import { RealtimeProvider } from '../src/lib/realtime';
import { colors, fonts } from '../src/lib/theme';

// The native splash (app.json) stays up until fonts, the saved session, the language and the onboarding flag are
// ready; then the JS splash takes over from an identical first frame and animates into the app.
SplashScreen.preventAutoHideAsync().catch(() => {});

/** First launch: send a cold start on Discover to onboarding (deep links to other screens are left alone). */
function OnboardingGate({ onboarded }: { onboarded: boolean }) {
  const nav = useRootNavigationState();
  const pathname = usePathname();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || onboarded || !nav?.key) return;
    done.current = true;
    if (pathname === '/' || pathname === '') router.replace('/onboarding');
  }, [nav?.key, onboarded, pathname]);
  return null;
}

function Root() {
  const { ready } = useAuth();
  const { ready: langReady, t } = useI18n();
  const [fontsLoaded] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  const [splash, setSplash] = useState(true);
  useEffect(() => {
    isOnboarded().then(setOnboarded);
  }, []);
  const done = ready && fontsLoaded && langReady && onboarded !== null;
  if (!done) return null;

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerTitleStyle: { fontFamily: fonts.bold, fontSize: 17 },
          headerTintColor: colors.black,
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: colors.white },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false, animation: 'fade', gestureEnabled: false, contentStyle: { backgroundColor: colors.black } }} />
        <Stack.Screen name="event/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="e/[param]" options={{ headerShown: false, animation: 'none' }} />
        <Stack.Screen name="checkout/[id]" options={{ presentation: 'modal', title: t('checkout.title') }} />
        <Stack.Screen name="checkout/complete" options={{ headerShown: false, animation: 'none', presentation: 'transparentModal' }} />
        <Stack.Screen name="checkout/cancelled" options={{ headerShown: false, animation: 'none', presentation: 'transparentModal' }} />
        <Stack.Screen name="forgot-password" options={{ presentation: 'modal', title: t('forgot.screenTitle') }} />
        <Stack.Screen
          name="order/[id]"
          options={{ title: t('order.title'), headerStyle: { backgroundColor: colors.black }, headerTintColor: colors.white, contentStyle: { backgroundColor: colors.black } }}
        />
        <Stack.Screen name="login" options={{ presentation: 'modal', title: '' }} />
        <Stack.Screen name="delete-account" options={{ title: t('account.delete') }} />
        <Stack.Screen name="verify-email" options={{ presentation: 'modal', title: t('verify.title') }} />
        <Stack.Screen name="notifications" options={{ title: t('account.notifications') }} />
        <Stack.Screen name="organizer/index" options={{ title: t('account.organizerTools') }} />
        <Stack.Screen name="organizer/scan/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="organizer/switch" options={{ presentation: 'modal', title: t('orgs.title') }} />
        <Stack.Screen name="join" options={{ title: t('join.title') }} />
        <Stack.Screen name="profile/edit" options={{ title: t('account.editProfile') }} />
        <Stack.Screen name="o/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="following" options={{ title: t('account.following') }} />
        <Stack.Screen name="help/index" options={{ headerShown: false }} />
        <Stack.Screen name="help/[slug]" options={{ title: '' }} />
        <Stack.Screen name="support/index" options={{ title: t('support.myRequests') }} />
        <Stack.Screen name="support/new" options={{ title: t('support.newRequest'), presentation: 'modal' }} />
        <Stack.Screen name="support/[id]" options={{ headerShown: false }} />
      </Stack>
      <OnboardingGate onboarded={onboarded} />
      {splash ? (
        <AnimatedSplash
          onShown={() => SplashScreen.hideAsync().catch(() => {})}
          onDone={() => {
            setSplash(false);
            setSplashDone();
          }}
        />
      ) : null}
    </>
  );
}

export default function Layout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <I18nProvider>
          <OrgProvider>
            <LikesProvider>
              <NotificationsProvider>
                <RealtimeProvider>
                  <Root />
                </RealtimeProvider>
              </NotificationsProvider>
            </LikesProvider>
          </OrgProvider>
        </I18nProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
