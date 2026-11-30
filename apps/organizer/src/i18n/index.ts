import { localeFor, makeT, type Dictionaries, type LanguageId, type TFunction } from '@starticks/shared';
import { en } from './en';
import { fr } from './fr';

/** The organizer app's messages. `fr` must have every key in `en` (checked by `i18n.test.ts`). */
export const dicts: Dictionaries = { en, fr };

let lang: LanguageId = 'en';
let current: TFunction = makeT('en', dicts);

/**
 * Keeps the module-level `t` in step with the active language. Called by the app root on every render, before
 * any page renders, so `t()` in components, helpers and models always reads the language being rendered.
 */
export function syncI18n(l: LanguageId) {
  if (l === lang) return;
  lang = l;
  current = makeT(l, dicts);
}

/** Translate a message key (`{name}` interpolation; pass `count` for `_one` / `_other` plurals). */
export function t(key: string, vars?: Record<string, string | number | null | undefined>): string {
  if (!vars) return current(key);
  const clean: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(vars)) clean[k] = v ?? '';
  return current(key, clean);
}
/** BCP-47 locale for dates and numbers in the active language. */
export const locale = () => localeFor(lang);
export const currentLanguage = () => lang;
