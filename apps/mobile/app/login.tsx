import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef } from 'react';
import { ScrollView, View } from 'react-native';
import { AuthForm } from '../src/components/AuthForm';
import { Notice } from '../src/components/ui';
import { useAuth } from '../src/lib/auth';
import { useT } from '../src/lib/i18n';
import { useResponsive } from '../src/lib/motion';
import { space } from '../src/lib/theme';

/** Login / sign-up sheet. Onboarding opens it with `mode` (login | signup) and `intent` (organizer → organizer tools after). */
export default function LoginSheet() {
  const { user } = useAuth();
  const t = useT();
  const r = useResponsive();
  const { mode, intent } = useLocalSearchParams<{ mode?: string; intent?: string }>();
  const organizer = intent === 'organizer';
  const signedIn = useRef(!!user);
  signedIn.current = !!user;
  // Signed in from a screen stacked on top (e.g. password reset): close the sheet when we come back to it.
  useFocusEffect(
    useCallback(() => {
      if (signedIn.current && router.canGoBack()) router.back();
    }, []),
  );
  const done = () => {
    if (organizer) router.replace('/organizer');
    else router.back();
  };
  return (
    <ScrollView contentContainerStyle={{ padding: r.gutter, paddingTop: space(2), width: '100%', maxWidth: 520, alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
      {organizer ? (
        <View style={{ marginBottom: space(4) }}>
          <Notice tone="info">{t('onboarding.organizerLoginNote')}</Notice>
        </View>
      ) : null}
      <AuthForm onDone={done} initialMode={mode === 'signup' ? 'signup' : 'login'} />
    </ScrollView>
  );
}
