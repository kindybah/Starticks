import type { LanguageId } from './themes';

/**
 * Tiny translation core shared by every app (web, organizer, admin, mobile).
 *
 * - Messages are flat `{ key: template }` maps, one per language. English is the source of truth and the fallback.
 * - Templates interpolate `{name}` placeholders.
 * - Plurals: pass `count` and define `key_one` / `key_other` (French treats 0 and 1 as singular).
 */
export type Messages = Record<string, string>;
export type Dictionaries = { en: Messages } & Partial<Record<LanguageId, Messages>>;
export type TFunction = (key: string, vars?: Record<string, string | number>) => string;

export const LANGUAGE_STORAGE_KEY = 'starticks.lang';

/** BCP-47 locale used for dates, numbers and money in each language. */
export const localeFor = (lang: LanguageId) => (lang === 'fr' ? 'fr-FR' : 'en-US');

const fill = (template: string, vars?: Record<string, string | number>) =>
  vars ? template.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] !== undefined ? String(vars[k]) : m)) : template;

/**
 * Singular or plural, per CLDR: English uses "one" only for 1; French also for 0 (and fractions below 2).
 * Written out by hand because Hermes (the React Native engine) has no Intl.PluralRules and would throw.
 */
export const pluralForm = (lang: LanguageId, n: number): 'one' | 'other' =>
  lang === 'fr' ? (Math.abs(n) < 2 ? 'one' : 'other') : n === 1 ? 'one' : 'other';

export function makeT(lang: LanguageId, dicts: Dictionaries): TFunction {
  const primary = dicts[lang] ?? dicts.en;
  return (key, vars) => {
    let k = key;
    if (vars && typeof vars.count === 'number') {
      const form = `${key}_${pluralForm(lang, vars.count)}`;
      if (primary[form] !== undefined || dicts.en[form] !== undefined) k = form;
    }
    const template = primary[k] ?? dicts.en[k] ?? key;
    return fill(template, vars);
  };
}

/** Keys present in English but missing from another language (use in tests to keep dictionaries complete). */
export const missingKeys = (dicts: Dictionaries, lang: LanguageId) => Object.keys(dicts.en).filter((k) => dicts[lang]?.[k] === undefined);
