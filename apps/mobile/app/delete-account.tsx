import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Alert, Platform, ScrollView, View } from 'react-native';
import { ApiError } from '@starticks/client';
import { Button, Field, Notice, Text } from '../src/components/ui';
import { api, API_URL } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { colors, space } from '../src/lib/theme';

const SITE = API_URL.replace(/\/api\/?$/, '');

/** In-app account deletion (App Store guideline 5.1.1(v) and Google Play's account deletion policy). */
export default function DeleteAccount() {
  const { user, logout } = useAuth();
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
      if (Platform.OS !== 'web') Alert.alert('Account deleted', 'Your Starticks account has been permanently deleted.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const confirm = () => {
    if (Platform.OS === 'web') return void run();
    Alert.alert('Delete your account?', 'This is permanent and can’t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void run() },
    ]);
  };

  return (
    <ScrollView style={{ backgroundColor: colors.white }} contentContainerStyle={{ padding: space(5), paddingBottom: space(12), gap: space(4) }} keyboardShouldPersistTaps="handled">
      <Text variant="h1" accessibilityRole="header">
        Delete account
      </Text>
      <Text color={colors.ink2}>Deleting your Starticks account is permanent:</Text>
      <View style={{ gap: space(2) }}>
        {[
          'Your profile, saved events and ticket designs are removed, and you’re signed out everywhere.',
          'Tickets you’ve bought stop appearing in an account. Save any upcoming tickets first.',
          'Order records stay with event organizers as their sales records.',
          'Organizers with upcoming events that have ticket sales must cancel them (or wait until they end) first.',
        ].map((t) => (
          <Text key={t} color={colors.ink2}>
            •  {t}
          </Text>
        ))}
      </View>
      {user ? (
        <View style={{ gap: space(4), marginTop: space(2) }}>
          <Text variant="caption" color={colors.ink3}>
            Signed in as {user.email}
          </Text>
          {error && <Notice tone="error">{error}</Notice>}
          <Field
            label="Confirm with your password"
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            value={password}
            onChangeText={setPassword}
          />
          <Button kind="danger" title="Permanently delete my account" onPress={confirm} loading={busy} disabled={!password} />
        </View>
      ) : (
        <Notice tone="info">Log in to delete your account.</Notice>
      )}
      <Button kind="ghost" title="Privacy policy" onPress={() => WebBrowser.openBrowserAsync(`${SITE}/privacy`)} />
    </ScrollView>
  );
}
