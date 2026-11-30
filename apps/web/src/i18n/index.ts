import { CATEGORIES, SUPPORT_CATEGORIES, THEMES, type Dictionaries, type TFunction } from '@starticks/shared';
import { useI18n } from '@starticks/ui';
import { useMemo } from 'react';
import { en } from './en';
import { fr } from './fr';

/** The customer site's messages. English is the source of truth; `fr` is type-checked to have every key. */
export const dicts: Dictionaries = { en, fr };
export type MessageKey = keyof typeof en;

const has = (k: string) => Object.prototype.hasOwnProperty.call(en, k);

/** Event category name in the active language (falls back to the shared English label for unknown ids). */
export const categoryName = (t: TFunction, id: string) => (has(`cat.${id}`) ? t(`cat.${id}`) : (CATEGORIES.find((c) => c.id === id)?.label ?? id));

/** Support topic name in the active language. */
export const supportTopicName = (t: TFunction, id: string) =>
  has(`supportCat.${id}`) ? t(`supportCat.${id}`) : (SUPPORT_CATEGORIES.find((c) => c.id === id)?.label ?? t('supportCat.other'));

/** THEMES with names and descriptions translated (for ThemePicker / ThemeSelect). */
export function useThemes() {
  const { t, lang } = useI18n();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => THEMES.map((th) => ({ ...th, label: t(`theme.${th.id}`), description: t(`theme.${th.id}.desc`) })), [lang, t]);
}
