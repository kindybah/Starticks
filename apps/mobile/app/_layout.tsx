import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../src/lib/auth';
import { LikesProvider } from '../src/lib/likes';
import { NotificationsProvider } from '../src/lib/notifications';
import { OrgProvider } from '../src/lib/org';
import { RealtimeProvider } from '../src/lib/realtime';
import { colors, fonts } from '../src/lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

function Root() {
  const { ready } = useAuth();
  const [fontsLoaded] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });
  const done = ready && fontsLoaded;
  useEffect(() => {
    if (done) SplashScreen.hideAsync().catch(() => {});
  }, [done]);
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
        <Stack.Screen name="event/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="e/[param]" options={{ headerShown: false, animation: 'none' }} />
        <Stack.Screen name="checkout/[id]" options={{ presentation: 'modal', title: 'Get tickets' }} />
        <Stack.Screen name="checkout/complete" options={{ headerShown: false, animation: 'none', presentation: 'transparentModal' }} />
        <Stack.Screen name="checkout/cancelled" options={{ headerShown: false, animation: 'none', presentation: 'transparentModal' }} />
        <Stack.Screen name="forgot-password" options={{ presentation: 'modal', title: 'Reset password' }} />
        <Stack.Screen
          name="order/[id]"
          options={{ title: 'Your tickets', headerStyle: { backgroundColor: colors.black }, headerTintColor: colors.white, contentStyle: { backgroundColor: colors.black } }}
        />
        <Stack.Screen name="login" options={{ presentation: 'modal', title: '' }} />
        <Stack.Screen name="delete-account" options={{ title: 'Delete account' }} />
        <Stack.Screen name="verify-email" options={{ presentation: 'modal', title: 'Confirm email' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
        <Stack.Screen name="organizer/index" options={{ title: 'Organizer tools' }} />
        <Stack.Screen name="organizer/scan/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="organizer/switch" options={{ presentation: 'modal', title: 'Organizer accounts' }} />
        <Stack.Screen name="join" options={{ title: 'Join a team' }} />
        <Stack.Screen name="profile/edit" options={{ title: 'Edit profile' }} />
        <Stack.Screen name="o/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="following" options={{ title: 'Following' }} />
        <Stack.Screen name="help/index" options={{ headerShown: false }} />
        <Stack.Screen name="help/[slug]" options={{ title: '' }} />
        <Stack.Screen name="support/index" options={{ title: 'My requests' }} />
        <Stack.Screen name="support/new" options={{ title: 'New request', presentation: 'modal' }} />
        <Stack.Screen name="support/[id]" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}

export default function Layout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <OrgProvider>
          <LikesProvider>
            <NotificationsProvider>
              <RealtimeProvider>
                <Root />
              </RealtimeProvider>
            </NotificationsProvider>
          </LikesProvider>
        </OrgProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
