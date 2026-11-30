import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { ApiError } from '@starticks/client';
import { SuccessCheck } from '../src/components/Celebration';
import { CodeInput } from '../src/components/VerifyEmail';
import { Button, Field, Ionicons, Notice, Text } from '../src/components/ui';
import { api } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { useT } from '../src/lib/i18n';
import { FadeIn, haptic, useResponsive } from '../src/lib/motion';
import { colors, space } from '../src/lib/theme';

const COOLDOWN = 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Forgot password: email → 6-digit code + new password → signed in on this device. */
export default function ForgotPassword() {
  const params = useLocalSearchParams<{ email?: string }>();
  const r = useResponsive();
  const { resetPassword } = useAuth();
  const t = useT();
  const [step, setStep] = useState<'email' | 'reset' | 'done'>('email');
  const [email, setEmail] = useState(params.email ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [note, setNote] = useState<string>();
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const pwd = useRef<ComponentRef<typeof TextInput>>(null);
  const cooldown = Math.max(0, COOLDOWN - Math.floor((now - sentAt) / 1000));

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(t);
  }, [cooldown, now]);

  async function send(isResend = false) {
    const addr = email.trim();
    if (!EMAIL_RE.test(addr)) return setIssues({ email: t('forgot.invalidEmail') });
    setBusy(!isResend);
    setError(undefined);
    setIssues({});
    setNote(undefined);
    try {
      await api.forgotPassword(addr);
      setSentAt(Date.now());
      setNow(Date.now());
      setStep('reset');
      if (isResend) setNote(t('forgot.newCode'));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('common.genericError'));
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setError(undefined);
    setIssues({});
    if (code.length !== 6) return setIssues({ code: t('forgot.enterCode') });
    if (password.length < 8) return setIssues({ password: t('forgot.passwordShort') });
    setBusy(true);
    try {
      await resetPassword({ email: email.trim(), code, password });
      setStep('done');
    } catch (e) {
      haptic.error();
      if (e instanceof ApiError) {
        setIssues(e.issues);
        setError(Object.keys(e.issues).length ? undefined : e.message);
      } else setError(t('common.genericError'));
    } finally {
      setBusy(false);
    }
  }

  const sentTo = t('forgot.sent', { email: '\u0000' }).split('\u0000');
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.white }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: r.gutter, paddingTop: space(4), gap: space(4), width: '100%', maxWidth: 520, alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        {step === 'done' ? (
          <View style={{ alignItems: 'center', gap: space(3), paddingTop: space(6) }}>
            <SuccessCheck />
            <FadeIn delay={200}>
              <Text variant="h1" accessibilityRole="header" style={{ textAlign: 'center' }}>
                {t('forgot.updated')}
              </Text>
            </FadeIn>
            <FadeIn delay={300}>
              <Text color={colors.ink3} style={{ textAlign: 'center' }}>
                {t('forgot.signedIn')}
              </Text>
            </FadeIn>
            <Button title={t('common.continue')} size="lg" onPress={() => router.back()} style={{ alignSelf: 'stretch', marginTop: space(4) }} />
          </View>
        ) : (
          <>
            <FadeIn>
              <View style={{ gap: space(3) }}>
                <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={step === 'email' ? 'key' : 'mail-unread'} size={26} color={colors.black} />
                </View>
                <Text variant="h1" accessibilityRole="header">
                  {step === 'email' ? t('forgot.title') : t('verify.checkEmail')}
                </Text>
                <Text color={colors.ink2}>
                  {step === 'email' ? (
                    t('forgot.intro')
                  ) : (
                    <>
                      {sentTo[0]}
                      <Text variant="bodyBold">{email.trim()}</Text>
                      {sentTo[1]}
                    </>
                  )}
                </Text>
              </View>
            </FadeIn>
            {error ? <Notice tone="error">{error}</Notice> : null}
            {note ? <Notice tone="success">{note}</Notice> : null}

            {step === 'email' ? (
              <FadeIn index={1}>
                <View style={{ gap: space(4) }}>
                  <Field
                    label={t('auth.email')}
                    value={email}
                    onChangeText={setEmail}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    autoComplete="email"
                    textContentType="emailAddress"
                    autoFocus={!email}
                    error={issues.email}
                    onSubmitEditing={() => send()}
                    returnKeyType="send"
                  />
                  <Button title={t('forgot.sendCode')} size="lg" loading={busy} onPress={() => send()} />
                </View>
              </FadeIn>
            ) : (
              <FadeIn index={1}>
                <View style={{ gap: space(4) }}>
                  <View style={{ gap: 6 }}>
                    <Text variant="smallBold">{t('forgot.resetCode')}</Text>
                    <CodeInput
                      value={code}
                      onChangeText={(d) => {
                        setCode(d);
                        if (issues.code) setIssues((i) => ({ ...i, code: '' }));
                        if (d.length === 6) pwd.current?.focus();
                      }}
                      error={!!issues.code}
                      busy={busy}
                      label={t('forgot.codeLabel')}
                    />
                    {issues.code ? (
                      <Text variant="small" color={colors.danger}>
                        {issues.code}
                      </Text>
                    ) : null}
                  </View>
                  <Field
                    ref={pwd}
                    label={t('forgot.newPassword')}
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    autoComplete="new-password"
                    textContentType="newPassword"
                    hint={t('auth.passwordHint')}
                    error={issues.password}
                    onSubmitEditing={reset}
                    returnKeyType="go"
                  />
                  <Button title={t('forgot.reset')} size="lg" loading={busy} onPress={reset} />
                  <Pressable
                    onPress={cooldown > 0 ? undefined : () => send(true)}
                    disabled={cooldown > 0}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: cooldown > 0 }}
                    style={{ alignSelf: 'center', padding: 10 }}
                  >
                    <Text variant="smallBold" color={cooldown > 0 ? colors.ink3 : colors.tealInk}>
                      {cooldown > 0 ? t('verify.resendIn', { s: cooldown }) : t('verify.resend')}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setStep('email');
                      setCode('');
                      setError(undefined);
                      setNote(undefined);
                    }}
                    accessibilityRole="button"
                    style={{ alignSelf: 'center', padding: 6 }}
                  >
                    <Text variant="small" color={colors.ink3}>
                      {t('forgot.differentEmail')}
                    </Text>
                  </Pressable>
                </View>
              </FadeIn>
            )}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
