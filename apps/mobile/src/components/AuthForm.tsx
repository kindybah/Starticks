import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ApiError } from '@starticks/client';
import { useAuth } from '../lib/auth';
import { useT } from '../lib/i18n';
import { markCodeSent } from './VerifyEmail';
import { colors, space } from '../lib/theme';
import { Button, Field, Notice, Text } from './ui';

/** Login / sign-up form used by the Account tab, the login sheet and inline in checkout. */
export function AuthForm({
  onDone,
  compact,
  verifyInline,
  initialEmail = '',
  initialMode = 'login',
}: {
  onDone?: () => void;
  compact?: boolean;
  verifyInline?: boolean;
  /** Prefills the email (e.g. the address a team invite was sent to). */
  initialEmail?: string;
  initialMode?: 'login' | 'signup';
}) {
  const { login, signup } = useAuth();
  const t = useT();
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [issues, setIssues] = useState<Record<string, string>>({});

  async function submit() {
    setBusy(true);
    setError(undefined);
    setIssues({});
    try {
      if (mode === 'login') {
        await login(email.trim(), password);
        onDone?.();
      } else {
        const u = await signup({ name: name.trim(), email: email.trim(), password });
        if (u.emailVerified === false) markCodeSent();
        onDone?.();
        // New accounts confirm their email with the code we just sent (checkout shows it inline instead).
        if (u.emailVerified === false && !verifyInline) router.push('/verify-email');
      }
    } catch (e) {
      if (e instanceof ApiError) {
        setIssues(e.issues);
        setError(Object.keys(e.issues).length ? undefined : e.message);
      } else setError(t('common.genericError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: space(4) }}>
      {!compact && (
        <View style={{ gap: 4 }}>
          <Text variant="h1">{mode === 'login' ? t('auth.welcomeBack') : t('auth.createTitle')}</Text>
          <Text color={colors.ink3}>{mode === 'login' ? t('auth.loginBody') : t('auth.signupBody')}</Text>
        </View>
      )}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {mode === 'signup' && <Field label={t('auth.fullName')} value={name} onChangeText={setName} autoComplete="name" textContentType="name" error={issues.name} returnKeyType="next" />}
      <Field
        label={t('auth.email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
        error={issues.email}
      />
      <Field
        label={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
        textContentType={mode === 'login' ? 'password' : 'newPassword'}
        error={issues.password}
        hint={mode === 'signup' ? t('auth.passwordHint') : undefined}
        onSubmitEditing={submit}
        returnKeyType="go"
      />
      {mode === 'login' ? (
        <Pressable
          onPress={() => router.push({ pathname: '/forgot-password', params: email.trim() ? { email: email.trim() } : {} })}
          accessibilityRole="link"
          hitSlop={8}
          style={{ alignSelf: 'flex-end', marginTop: -space(2) }}
        >
          <Text variant="smallBold" color={colors.tealInk}>
            {t('auth.forgot')}
          </Text>
        </Pressable>
      ) : null}
      <Button title={mode === 'login' ? t('auth.login') : t('auth.createAccount')} size="lg" loading={busy} onPress={submit} />
      <Pressable onPress={() => setMode(mode === 'login' ? 'signup' : 'login')} accessibilityRole="button" style={{ alignSelf: 'center', padding: 8 }}>
        <Text variant="smallBold">
          {mode === 'login' ? t('auth.newHere') : t('auth.haveAccount')}{' '}
          <Text variant="smallBold" color={colors.tealInk}>
            {mode === 'login' ? t('auth.signup') : t('auth.login')}
          </Text>
        </Text>
      </Pressable>
    </View>
  );
}
