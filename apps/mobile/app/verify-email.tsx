import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Ionicons, Text } from '../src/components/ui';
import { VerifyEmailPanel } from '../src/components/VerifyEmail';
import { useAuth } from '../src/lib/auth';
import { useT } from '../src/lib/i18n';
import { colors, space } from '../src/lib/theme';

/** Shown right after sign-up, and from the banner on Account/Tickets. */
export default function VerifyEmailScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const done = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <ScrollView
      style={{ backgroundColor: colors.white }}
      contentContainerStyle={{ padding: space(5), paddingTop: space(8), paddingBottom: insets.bottom + space(8) }}
      keyboardShouldPersistTaps="handled"
    >
      {user && user.emailVerified === false ? <VerifyEmailPanel onVerified={done} /> : <VerifyDone onDone={done} />}
    </ScrollView>
  );
}


function VerifyDone({ onDone }: { onDone: () => void }) {
  const t = useT();
  return (
    <View style={{ alignItems: 'center', gap: space(4) }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.teal, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="checkmark" size={34} color={colors.black} />
      </View>
      <Text variant="h1">{t('verify.confirmed')}</Text>
      <Text color={colors.ink3} style={{ textAlign: 'center' }}>
        {t('verify.allSet')}
      </Text>
      <Button title={t('common.continue')} size="lg" onPress={onDone} style={{ alignSelf: 'stretch' }} />
    </View>
  );
}
