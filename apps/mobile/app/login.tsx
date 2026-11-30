import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { ScrollView } from 'react-native';
import { AuthForm } from '../src/components/AuthForm';
import { useAuth } from '../src/lib/auth';
import { useResponsive } from '../src/lib/motion';
import { space } from '../src/lib/theme';

export default function LoginSheet() {
  const { user } = useAuth();
  const r = useResponsive();
  const signedIn = useRef(!!user);
  signedIn.current = !!user;
  // Signed in from a screen stacked on top (e.g. password reset): close the sheet when we come back to it.
  useFocusEffect(
    useCallback(() => {
      if (signedIn.current && router.canGoBack()) router.back();
    }, []),
  );
  return (
    <ScrollView contentContainerStyle={{ padding: r.gutter, paddingTop: space(2), width: '100%', maxWidth: 520, alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
      <AuthForm onDone={() => router.back()} />
    </ScrollView>
  );
}
