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

export function makeT(lang: LanguageId, dicts: Dictionaries): TFunction {
  const primary = dicts[lang] ?? dicts.en;
  const plurals = new Intl.PluralRules(localeFor(lang));
  return (key, vars) => {
    let k = key;
    if (vars && typeof vars.count === 'number') {
      const form = `${key}_${plurals.select(vars.count) === 'one' ? 'one' : 'other'}`;
      if (primary[form] !== undefined || dicts.en[form] !== undefined) k = form;
    }
    const template = primary[k] ?? dicts.en[k] ?? key;
    return fill(template, vars);
  };
}

/** Keys present in English but missing from another language (use in tests to keep dictionaries complete). */
export const missingKeys = (dicts: Dictionaries, lang: LanguageId) => Object.keys(dicts.en).filter((k) => dicts[lang]?.[k] === undefined);
