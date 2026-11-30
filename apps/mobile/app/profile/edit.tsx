import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Animated, KeyboardAvoidingView, Linking, Platform, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CATEGORIES, ProfileInput, profileCompletion, type User } from '@starticks/shared';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { ApiError } from '@starticks/client';
import { Avatar, ProgressRing } from '../../src/components/community';
import { Sheet } from '../../src/components/Sheet';
import { Button, EmptyState, Field, Ionicons, Notice, Text } from '../../src/components/ui';
import { api, API_URL } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { FadeIn, PressableScale, haptic, useReduceMotion, useResponsive } from '../../src/lib/motion';
import { canPickPhotos, pickProfilePhoto, toUploadFile } from '../../src/lib/photoPicker';
import { colors, fonts, radius, shadow, space } from '../../src/lib/theme';

const SITE = API_URL.replace(/\/api$/, '');

interface Form {
  name: string;
  phone: string;
  bio: string;
  city: string;
  country: string;
  birthday: string;
  interests: string[];
}

const fromUser = (u: User): Form => ({
  name: u.name ?? '',
  phone: u.phone ?? '',
  bio: u.bio ?? '',
  city: u.city ?? '',
  country: u.country ?? '',
  birthday: u.birthday ?? '',
  interests: u.interests ?? [],
});

/** The full payload PATCH /me/profile expects (it replaces the whole profile). */
const payload = (f: Form, avatarUrl: string | undefined) => ({ ...f, avatarUrl: avatarUrl ?? '' });

/** Keeps the birthday as YYYY-MM-DD while typing digits. */
function formatBirthday(raw: string) {
  const d = raw.replace(/\D/g, '').slice(0, 8);
  if (d.length <= 4) return d;
  if (d.length <= 6) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
}

function InterestChip({ id, label, on, onPress }: { id: string; label: string; on: boolean; onPress: () => void }) {
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) return v.setValue(on ? 1 : 0);
    Animated.spring(v, { toValue: on ? 1 : 0, useNativeDriver: false, speed: 18, bounciness: 10 }).start();
  }, [on, reduce, v]);
  return (
    <PressableScale onPress={onPress} scaleTo={0.92} hapticOnPress="tap" accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label}>
      <Animated.View
        style={{
          height: 42,
          paddingHorizontal: 14,
          borderRadius: radius.pill,
          borderWidth: 1.5,
          borderColor: v.interpolate({ inputRange: [0, 1], outputRange: [colors.line, colors.black] }),
          backgroundColor: v.interpolate({ inputRange: [0, 1], outputRange: [colors.white, colors.black] }),
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <CategoryIcon id={id} size={20} />
        <Text variant="smallBold" color={on ? colors.white : colors.ink2}>
          {label}
        </Text>
        <Animated.View style={{ width: v.interpolate({ inputRange: [0, 1], outputRange: [0, 18] }), opacity: v, overflow: 'hidden' }}>
          <Ionicons name="checkmark-circle" size={18} color={colors.yellow} />
        </Animated.View>
      </Animated.View>
    </PressableScale>
  );
}

function Section({ title, children, index }: { title: string; children: React.ReactNode; index: number }) {
  return (
    <FadeIn index={index} style={{ gap: space(4) }}>
      <Text variant="eyebrow" color={colors.ink3}>
        {title}
      </Text>
      {children}
    </FadeIn>
  );
}

export default function EditProfile() {
  const { user, updateUser } = useAuth();
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const [form, setForm] = useState<Form | null>(user ? fromUser(user) : null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoSheet, setPhotoSheet] = useState<'menu' | 'unavailable' | 'denied' | null>(null);
  const refs = {
    phone: useRef<ComponentRef<typeof TextInput>>(null),
    bio: useRef<ComponentRef<typeof TextInput>>(null),
    city: useRef<ComponentRef<typeof TextInput>>(null),
    country: useRef<ComponentRef<typeof TextInput>>(null),
    birthday: useRef<ComponentRef<typeof TextInput>>(null),
  };
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  if (!user || !form) return <EmptyState icon="person-outline" title="Log in to edit your profile" action={<Button title="Log in" onPress={() => router.push('/login')} />} />;

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => (f ? { ...f, [k]: v } : f));
    setSaved(false);
    if (errors[k]) setErrors(({ [k]: _drop, ...rest }) => rest);
  };
  const toggleInterest = (id: string) => set('interests', form.interests.includes(id) ? form.interests.filter((x) => x !== id) : [...form.interests, id]);

  // Live preview of the score: only values that would pass validation count.
  const ok = (k: keyof typeof ProfileInput.shape, v: unknown) => !!v && ProfileInput.shape[k].safeParse(v).success;
  const preview = profileCompletion({
    ...user,
    name: ok('name', form.name) ? form.name : '',
    phone: ok('phone', form.phone) ? form.phone : undefined,
    bio: form.bio.trim() || undefined,
    city: form.city.trim() || undefined,
    birthday: ok('birthday', form.birthday) ? form.birthday : undefined,
    interests: form.interests,
    avatarUrl: user.avatarUrl,
  });

  /** Photo changes save straight away, on top of the last saved profile (unsaved field edits stay in the form). */
  const savePhoto = async (avatarUrl: string | undefined) => {
    const next = await api.updateProfile(ProfileInput.parse(payload(fromUser(user), avatarUrl)));
    updateUser(next);
  };

  const changePhoto = async () => {
    setPhotoSheet(null);
    if (!canPickPhotos()) return setPhotoSheet('unavailable');
    const picked = await pickProfilePhoto();
    if (picked.status === 'unavailable') return setPhotoSheet('unavailable');
    if (picked.status === 'denied') return setPhotoSheet('denied');
    if (picked.status !== 'picked') return;
    setPhotoBusy(true);
    setError(undefined);
    try {
      const url = await api.uploadAvatar(await toUploadFile(picked));
      await savePhoto(url);
      haptic.success();
    } catch (e) {
      haptic.error();
      setError(e instanceof Error ? e.message : 'Couldn’t upload that photo. Try another one.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const removePhoto = async () => {
    setPhotoSheet(null);
    setPhotoBusy(true);
    try {
      await savePhoto(undefined);
      haptic.tap();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t remove the photo.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const save = async () => {
    setError(undefined);
    const parsed = ProfileInput.safeParse(payload(form, user.avatarUrl));
    if (!parsed.success) {
      const map: Record<string, string> = {};
      for (const i of parsed.error.issues) {
        const k = String(i.path[0] ?? '');
        if (k && !map[k]) map[k] = i.message;
      }
      setErrors(map);
      haptic.error();
      scroll.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    setSaving(true);
    try {
      const next = await api.updateProfile(parsed.data);
      updateUser(next);
      setErrors({});
      setSaved(true);
      haptic.success();
      setTimeout(() => (router.canGoBack() ? router.back() : router.replace('/account')), 650);
    } catch (e) {
      haptic.error();
      if (e instanceof ApiError && Object.keys(e.issues).length) setErrors(e.issues);
      else setError(e instanceof Error ? e.message : 'Couldn’t save your profile.');
    } finally {
      setSaving(false);
    }
  };

  const nCols = r.width >= 680;
  const row = (a: React.ReactNode, b: React.ReactNode) =>
    nCols ? (
      <View style={{ flexDirection: 'row', gap: space(4) }}>
        <View style={{ flex: 1 }}>{a}</View>
        <View style={{ flex: 1 }}>{b}</View>
      </View>
    ) : (
      <>
        {a}
        {b}
      </>
    );

  return (
    <>
      <Stack.Screen options={{ title: 'Edit profile' }} />
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.white }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={{ padding: r.gutter, paddingBottom: space(8), gap: space(7), width: '100%', maxWidth: r.readable, alignSelf: 'center' }}
        >
          {/* Photo */}
          <FadeIn style={{ alignItems: 'center', gap: space(3), paddingTop: space(2) }}>
            <PressableScale onPress={() => setPhotoSheet('menu')} scaleTo={0.95} accessibilityRole="button" accessibilityLabel="Change profile photo" disabled={photoBusy}>
              <ProgressRing value={preview} size={124} stroke={6} track={colors.surface3} color={preview >= 100 ? colors.teal : colors.yellow}>
                <Avatar uri={user.avatarUrl} name={form.name || user.name} size={102} />
                {photoBusy ? (
                  <View style={{ position: 'absolute', width: 102, height: 102, borderRadius: 51, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
                    <ActivityIndicator color={colors.white} />
                  </View>
                ) : null}
              </ProgressRing>
              <View style={[{ position: 'absolute', right: 6, bottom: 6, width: 36, height: 36, borderRadius: 18, backgroundColor: colors.black, borderWidth: 3, borderColor: colors.white, alignItems: 'center', justifyContent: 'center' }, shadow]}>
                <Ionicons name="camera" size={16} color={colors.white} />
              </View>
            </PressableScale>
            <Text variant="smallBold" color={colors.ink3}>
              Profile {preview}% complete
            </Text>
          </FadeIn>

          {error ? <Notice tone="error">{error}</Notice> : null}
          {Object.keys(errors).length ? <Notice tone="error">Check the highlighted fields.</Notice> : null}

          <Section title="About you" index={1}>
            <Field label="Name" value={form.name} onChangeText={(v) => set('name', v)} error={errors.name} autoComplete="name" textContentType="name" returnKeyType="next" onSubmitEditing={() => refs.phone.current?.focus()} maxLength={80} />
            <View style={{ gap: 6 }}>
              <Field
                ref={refs.bio}
                label="Bio"
                value={form.bio}
                onChangeText={(v) => set('bio', v)}
                error={errors.bio}
                placeholder="A line or two about you and the events you love"
                multiline
                maxLength={300}
                style={{ minHeight: 96, paddingTop: 13, paddingBottom: 13, textAlignVertical: 'top' }}
              />
              <Text variant="caption" color={form.bio.length > 280 ? colors.warning : colors.ink3} style={{ alignSelf: 'flex-end' }}>
                {form.bio.length}/300
              </Text>
            </View>
          </Section>

          <Section title="Contact and location" index={2}>
            {row(
              <Field ref={refs.phone} label="Phone" value={form.phone} onChangeText={(v) => set('phone', v)} error={errors.phone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" placeholder="+1 212 555 0100" returnKeyType="next" onSubmitEditing={() => refs.city.current?.focus()} />,
              <Field
                ref={refs.birthday}
                label="Birthday"
                value={form.birthday}
                onChangeText={(v) => set('birthday', formatBirthday(v))}
                error={errors.birthday}
                hint="YYYY-MM-DD, e.g. 1994-07-21. Only used to tailor picks."
                placeholder="YYYY-MM-DD"
                keyboardType="number-pad"
                maxLength={10}
                autoComplete="birthdate-full"
              />,
            )}
            {row(
              <Field ref={refs.city} label="City" value={form.city} onChangeText={(v) => set('city', v)} error={errors.city} autoComplete="postal-address-locality" textContentType="addressCity" returnKeyType="next" onSubmitEditing={() => refs.country.current?.focus()} />,
              <Field ref={refs.country} label="Country" value={form.country} onChangeText={(v) => set('country', v)} error={errors.country} autoComplete="country" textContentType="countryName" returnKeyType="done" />,
            )}
          </Section>

          <Section title="Interests" index={3}>
            <Text variant="small" color={colors.ink3} style={{ marginTop: -space(2) }}>
              Pick what you’re into. We use it to suggest events.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
              {CATEGORIES.map((c) => (
                <InterestChip key={c.id} id={c.id} label={c.label} on={form.interests.includes(c.id)} onPress={() => toggleInterest(c.id)} />
              ))}
            </View>
            {errors.interests ? (
              <Text variant="caption" color={colors.danger} style={{ fontFamily: fonts.bold }}>
                {errors.interests}
              </Text>
            ) : null}
          </Section>
        </ScrollView>

        <View style={{ borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.white, paddingTop: space(3), paddingBottom: insets.bottom + space(3), paddingHorizontal: r.gutter }}>
          <Button
            title={saved ? 'Saved' : 'Save changes'}
            icon={saved ? 'checkmark' : undefined}
            kind={saved ? 'secondary' : 'accent'}
            size="lg"
            loading={saving}
            onPress={save}
            style={{ width: '100%', maxWidth: r.readable - r.gutter * 2, alignSelf: 'center' }}
          />
        </View>
      </KeyboardAvoidingView>

      <Sheet visible={photoSheet === 'menu'} onClose={() => setPhotoSheet(null)} title="Profile photo">
        <View style={{ gap: space(3), paddingTop: space(2) }}>
          <Button title={user.avatarUrl ? 'Choose a new photo' : 'Choose a photo'} icon="images-outline" kind="primary" size="lg" onPress={changePhoto} />
          {user.avatarUrl ? <Button title="Remove photo" icon="trash-outline" kind="danger" size="lg" onPress={removePhoto} /> : null}
        </View>
      </Sheet>

      <Sheet visible={photoSheet === 'unavailable'} onClose={() => setPhotoSheet(null)} title="Update the app">
        <View style={{ gap: space(4), paddingTop: space(2) }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.yellowSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="phone-portrait-outline" size={26} color={colors.black} />
          </View>
          <Text color={colors.ink2}>Update the app to change your photo here, or change it on starticks.com.</Text>
          <Button title="Open starticks.com" icon="open-outline" kind="primary" size="lg" onPress={() => Linking.openURL(SITE).catch(() => {})} />
          <Button title="Not now" kind="secondary" size="lg" onPress={() => setPhotoSheet(null)} />
        </View>
      </Sheet>

      <Sheet visible={photoSheet === 'denied'} onClose={() => setPhotoSheet(null)} title="Allow photo access">
        <View style={{ gap: space(4), paddingTop: space(2) }}>
          <Text color={colors.ink2}>To pick a profile photo, allow Starticks to access your photos in Settings.</Text>
          <Button title="Open Settings" icon="settings-outline" kind="primary" size="lg" onPress={() => Linking.openSettings().catch(() => {})} />
        </View>
      </Sheet>
    </>
  );
}
