import { useState } from 'react';
import { Pressable, Text as RNText, View } from 'react-native';
import { LANGUAGES, type LanguageId } from '@starticks/shared';
import { useI18n } from '../lib/i18n';
import { PressableScale, haptic } from '../lib/motion';
import { colors, fonts, radius, space } from '../lib/theme';
import { Sheet } from './Sheet';
import { Ionicons, Text } from './ui';

/** Native name + flag, never translated ("Français" stays "Français" in the English UI). */
export const languageName = (id: LanguageId) => LANGUAGES.find((l) => l.id === id)?.native ?? id;

/** Two large radio cards: 🇬🇧 English / 🇫🇷 Français. Picking one applies instantly. */
export function LanguageCards({ onPicked, dark }: { onPicked?: (lang: LanguageId) => void; dark?: boolean }) {
  const { lang, setLanguage, t } = useI18n();
  return (
    <View style={{ gap: space(3) }} accessibilityRole="radiogroup" accessibilityLabel={t('language.title')}>
      {LANGUAGES.map((l) => {
        const on = l.id === lang;
        return (
          <PressableScale
            key={l.id}
            onPress={() => {
              haptic.medium();
              setLanguage(l.id);
              onPicked?.(l.id);
            }}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={l.native}
            scaleTo={0.97}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space(4),
              minHeight: 84,
              paddingHorizontal: space(5),
              borderRadius: radius.xl,
              borderWidth: 2,
              borderColor: on ? colors.yellow : dark ? 'rgba(255,255,255,0.14)' : colors.line,
              backgroundColor: on ? (dark ? 'rgba(255,195,44,0.14)' : colors.yellowSoft) : dark ? 'rgba(255,255,255,0.06)' : colors.white,
            }}
          >
            <RNText style={{ fontSize: 38 }} accessibilityElementsHidden importantForAccessibility="no">
              {l.flag}
            </RNText>
            <View style={{ flex: 1 }}>
              <Text variant="h2" color={dark ? colors.white : colors.ink}>
                {l.native}
              </Text>
              <Text variant="small" color={dark ? 'rgba(255,255,255,0.6)' : colors.ink3}>
                {l.id === 'fr' ? 'Interface en français' : 'Interface in English'}
              </Text>
            </View>
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                borderWidth: 2,
                borderColor: on ? colors.yellow : dark ? 'rgba(255,255,255,0.3)' : colors.line,
                backgroundColor: on ? colors.yellow : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {on ? <Ionicons name="checkmark" size={18} color={colors.black} /> : null}
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}

/** "Language / Langue" settings row; opens a sheet with the two cards. Saved to the account when signed in. */
export function LanguageRow() {
  const { lang, t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => {
          haptic.tap();
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={`${t('language.setting')}, ${languageName(lang)}`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 60, paddingVertical: space(3), opacity: pressed ? 0.6 : 1 })}
      >
        <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="language-outline" size={19} color={colors.black} />
        </View>
        <Text variant="bodyBold" style={{ flex: 1 }}>
          {t('language.setting')}
        </Text>
        <Text variant="small" color={colors.ink3} style={{ fontFamily: fonts.semibold }}>
          {LANGUAGES.find((l) => l.id === lang)?.flag} {languageName(lang)}
        </Text>
        <Ionicons name="chevron-forward" size={18} color={colors.ink3} />
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={t('language.setting')}>
        <Text color={colors.ink3} style={{ marginBottom: space(4) }}>
          {t('language.hint')}
        </Text>
        <LanguageCards onPicked={() => setTimeout(() => setOpen(false), 250)} />
      </Sheet>
    </>
  );
}
