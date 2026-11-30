import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Alert, Platform, ScrollView, View } from 'react-native';
import { ApiError } from '@starticks/client';
import { Button, Field, Notice, Text } from '../src/components/ui';
import { api, API_URL } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { useT } from '../src/lib/i18n';
import { colors, space } from '../src/lib/theme';

const SITE = API_URL.replace(/\/api\/?$/, '');

/** In-app account deletion (App Store guideline 5.1.1(v) and Google Play's account deletion policy). */
export default function DeleteAccount() {
  const { user, logout } = useAuth();
  const t = useT();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api.deleteAccount(password);
      logout();
      router.replace('/');
      if (Platform.OS !== 'web') Alert.alert(t('delete.doneTitle'), t('delete.doneBody'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.genericError'));
    } finally {
      setBusy(false);
    }
  };

  const confirm = () => {
    if (Platform.OS === 'web') return void run();
    Alert.alert(t('delete.confirmTitle'), t('delete.confirmBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('delete.delete'), style: 'destructive', onPress: () => void run() },
    ]);
  };

  return (
    <ScrollView style={{ backgroundColor: colors.white }} contentContainerStyle={{ padding: space(5), paddingBottom: space(12), gap: space(4) }} keyboardShouldPersistTaps="handled">
      <Text variant="h1" accessibilityRole="header">
        {t('account.delete')}
      </Text>
      <Text color={colors.ink2}>{t('delete.intro')}</Text>
      <View style={{ gap: space(2) }}>
        {[
          t('delete.point1'),
          t('delete.point2'),
          t('delete.point3'),
          t('delete.point4'),
        ].map((line) => (
          <Text key={line} color={colors.ink2}>
            •  {line}
          </Text>
        ))}
      </View>
      {user ? (
        <View style={{ gap: space(4), marginTop: space(2) }}>
          <Text variant="caption" color={colors.ink3}>
            {t('delete.signedInAs', { email: user.email })}
          </Text>
          {error && <Notice tone="error">{error}</Notice>}
          <Field
            label={t('delete.confirmPassword')}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            value={password}
            onChangeText={setPassword}
          />
          <Button kind="danger" title={t('delete.button')} onPress={confirm} loading={busy} disabled={!password} />
        </View>
      ) : (
        <Notice tone="info">{t('delete.loginFirst')}</Notice>
      )}
      <Button kind="ghost" title={t('account.privacy')} onPress={() => WebBrowser.openBrowserAsync(`${SITE}/privacy`)} />
    </ScrollView>
  );
}
