import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Platform, Pressable, TextInput, View, useWindowDimensions } from 'react-native';
import { ApiError } from '@starticks/client';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { colors, fonts, radius, space } from '../lib/theme';
import { Button, Ionicons, Notice, Text } from './ui';

const LEN = 6;
const COOLDOWN = 60;

// When the last code was emailed (sign-up or resend), so the countdown survives leaving and reopening the screen.
let lastSentAt = 0;
export const markCodeSent = () => {
  lastSentAt = Date.now();
};
const secondsLeft = () => Math.max(0, COOLDOWN - Math.floor((Date.now() - lastSentAt) / 1000));

/**
 * Six-digit email code entry. A single hidden TextInput drives six visual boxes, so iOS "From Mail" autofill
 * (textContentType="oneTimeCode"), Android autofill and pasting a whole code all work.
 */
export function VerifyEmailPanel({ onVerified, compact }: { onVerified?: () => void; compact?: boolean }) {
  const { user, updateUser } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sentNote, setSentNote] = useState<string>();
  const [cooldown, setCooldown] = useState(secondsLeft);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown(secondsLeft()), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function submit(value = code) {
    if (value.length !== LEN || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const u = await api.verifyEmail(value);
      updateUser(u);
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onVerified?.();
    } catch (e) {
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
      setCode('');
      input.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError(undefined);
    setSentNote(undefined);
    try {
      await api.resendCode();
      setSentNote('New code sent. Check your inbox (and spam folder).');
      markCodeSent();
      setCooldown(secondsLeft());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Couldn’t send a new code. Try again.');
    }
  }

  const onChange = (t: string) => {
    const digits = t.replace(/\D/g, '').slice(0, LEN);
    setCode(digits);
    if (error) setError(undefined);
    if (digits.length === LEN) void submit(digits);
  };

  return (
    <View style={{ gap: space(4) }}>
      {!compact && (
        <View style={{ alignItems: 'center', gap: space(3) }}>
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="mail-unread" size={30} color={colors.black} />
          </View>
          <Text variant="h1" accessibilityRole="header" style={{ textAlign: 'center' }}>
            Check your email
          </Text>
        </View>
      )}
      <Text color={colors.ink2} style={{ textAlign: compact ? 'left' : 'center' }}>
        Enter the 6-digit code we sent to <Text variant="bodyBold">{user?.email ?? 'your email'}</Text>. It expires in 10 minutes.
      </Text>

      <CodeInput ref={input} value={code} onChangeText={onChange} error={!!error} busy={busy} />

      {error ? <Notice tone="error">{error}</Notice> : null}
      {sentNote ? <Notice tone="success">{sentNote}</Notice> : null}

      <Button title="Verify email" size="lg" loading={busy} disabled={code.length !== LEN} onPress={() => submit()} />
      <Pressable onPress={cooldown > 0 ? undefined : resend} disabled={cooldown > 0} accessibilityRole="button" accessibilityState={{ disabled: cooldown > 0 }} style={{ alignSelf: 'center', padding: 10 }}>
        <Text variant="smallBold" color={cooldown > 0 ? colors.ink3 : colors.tealInk}>
          {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Didn’t get it? Resend code'}
        </Text>
      </Pressable>
    </View>
  );
}

/**
 * Six-digit code entry. A single hidden TextInput drives six visual boxes, so iOS "From Mail" autofill
 * (textContentType="oneTimeCode"), Android autofill and pasting a whole code all work. Used for email
 * verification and password reset.
 */
export function CodeInput({
  ref: input,
  value: code,
  onChangeText,
  error,
  busy,
  autoFocus = true,
  label = '6-digit verification code',
}: {
  ref?: RefObject<ComponentRef<typeof TextInput> | null>;
  value: string;
  onChangeText: (digits: string) => void;
  error?: boolean;
  busy?: boolean;
  autoFocus?: boolean;
  label?: string;
}) {
  const own = useRef<ComponentRef<typeof TextInput>>(null);
  const { width } = useWindowDimensions();
  // Six boxes fit the space they're given (inside cards too), else a 320pt-wide phone with gutters.
  const [avail, setAvail] = useState(0);
  const box = Math.max(34, Math.min(52, Math.floor(((avail || Math.min(width, 520) - 32) - 40) / 6)));
  const ref = input ?? own;
  const onChange = (t: string) => onChangeText(t.replace(/\D/g, '').slice(0, LEN));
  return (
    <View onLayout={(e) => setAvail(Math.round(e.nativeEvent.layout.width))}>
      <Pressable onPress={() => ref.current?.focus()} accessibilityRole="none" style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
        {Array.from({ length: LEN }, (_, i) => {
          const filled = i < code.length;
          const active = i === code.length && !busy;
          return (
            <View
              key={i}
              style={{
                width: box,
                height: box + 10,
                borderRadius: radius.md,
                borderWidth: active ? 2 : 1,
                borderColor: error ? colors.danger : active ? colors.teal : filled ? colors.black : colors.line,
                backgroundColor: filled ? colors.surface2 : colors.white,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontFamily: fonts.extrabold, fontSize: 24 }}>{code[i] ?? ''}</Text>
            </View>
          );
        })}
      </Pressable>
      <TextInput
        ref={ref}
        value={code}
        onChangeText={onChange}
        autoFocus={autoFocus}
        keyboardType="number-pad"
        inputMode="numeric"
        textContentType="oneTimeCode"
        autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
        maxLength={LEN}
        accessibilityLabel={label}
        caretHidden
        // Kept in the layout (not display:none) so it can receive focus, paste and autofill.
        style={{ position: 'absolute', opacity: 0.01, height: 1, width: 1, left: 0, top: 0 }}
      />

    </View>
  );
}

/** Shown on Account and Tickets while a signed-in user hasn't confirmed their email yet. */
export function VerifyBanner() {
  const { user } = useAuth();
  if (!user || user.emailVerified !== false) return null;
  return (
    <Pressable
      onPress={() => router.push('/verify-email')}
      accessibilityRole="button"
      accessibilityLabel="Confirm your email to buy tickets. Enter code"
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(4), borderRadius: radius.lg, backgroundColor: colors.yellow, opacity: pressed ? 0.85 : 1 })}
    >
      <Ionicons name="mail-unread" size={22} color={colors.black} />
      <View style={{ flex: 1 }}>
        <Text variant="bodyBold">Confirm your email</Text>
        <Text variant="small" color={colors.ink2}>
          Enter the code we sent to {user.email} to buy tickets.
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.black} />
    </Pressable>
  );
}
