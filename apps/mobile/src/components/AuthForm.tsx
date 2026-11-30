import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ApiError } from '@starticks/client';
import { useAuth } from '../lib/auth';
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
      } else setError('Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: space(4) }}>
      {!compact && (
        <View style={{ gap: 4 }}>
          <Text variant="h1">{mode === 'login' ? 'Welcome back' : 'Create your account'}</Text>
          <Text color={colors.ink3}>{mode === 'login' ? 'Log in to see your tickets and saved events.' : 'Book tickets in seconds and keep them all in one place.'}</Text>
        </View>
      )}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {mode === 'signup' && <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" error={issues.name} returnKeyType="next" />}
      <Field
        label="Email"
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
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
        textContentType={mode === 'login' ? 'password' : 'newPassword'}
        error={issues.password}
        hint={mode === 'signup' ? 'At least 8 characters' : undefined}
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
            Forgot password?
          </Text>
        </Pressable>
      ) : null}
      <Button title={mode === 'login' ? 'Log in' : 'Create account'} size="lg" loading={busy} onPress={submit} />
      <Pressable onPress={() => setMode(mode === 'login' ? 'signup' : 'login')} accessibilityRole="button" style={{ alignSelf: 'center', padding: 8 }}>
        <Text variant="smallBold">
          {mode === 'login' ? 'New to Starticks? ' : 'Already have an account? '}
          <Text variant="smallBold" color={colors.tealInk}>
            {mode === 'login' ? 'Sign up' : 'Log in'}
          </Text>
        </Text>
      </Pressable>
    </View>
  );
}
