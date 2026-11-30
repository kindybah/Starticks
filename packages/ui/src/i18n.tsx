import { createContext, useCallback, useContext, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { LANGUAGES, LANGUAGE_STORAGE_KEY, languageFromLocale, localeFor, makeT, setFormatLanguage, type Dictionaries, type LanguageId, type TFunction } from '@starticks/shared';

/**
 * Interface language for the web apps. The choice lives on this device (localStorage) and, when signed in,
 * on the account (`PUT /me/preferences {language}`), so it follows the user to the mobile app and back.
 * Before anyone chooses, the browser language decides (French browsers get French).
 */
const EVENT = 'starticks:lang';
const isLang = (v: unknown): v is LanguageId => v === 'en' || v === 'fr';

function read(): LanguageId {
  try {
    const v = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (isLang(v)) return v;
  } catch {
    /* storage blocked */
  }
  return languageFromLocale(typeof navigator !== 'undefined' ? navigator.language : 'en');
}

/** True once the visitor picked a language (used to show first-visit onboarding only once). */
export function hasChosenLanguage(): boolean {
  try {
    return isLang(localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return true; // can't remember the choice: don't nag on every visit
  }
}

let current: LanguageId = typeof window === 'undefined' ? 'en' : read();
const sync = (lang: LanguageId) => {
  setFormatLanguage(lang);
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
};
sync(current);

/** Applies a language everywhere on the page and remembers it on this device. */
export function applyLanguage(lang: LanguageId) {
  if (!isLang(lang)) return;
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    /* still applies for this visit */
  }
  if (lang === current) return;
  current = lang;
  sync(lang);
  window.dispatchEvent(new Event(EVENT));
}

const subscribe = (cb: () => void) => {
  const onStorage = (e: StorageEvent) => {
    if (e.key === LANGUAGE_STORAGE_KEY && isLang(e.newValue) && e.newValue !== current) {
      current = e.newValue;
      sync(current);
      cb();
    }
  };
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', onStorage);
  };
};
export const useLanguage = (): LanguageId => useSyncExternalStore(subscribe, () => current, () => 'en' as LanguageId);

type Ctx = { lang: LanguageId; locale: string; t: TFunction; setLanguage: (l: LanguageId) => void };
const I18nCtx = createContext<Ctx | null>(null);

/**
 * Wrap each app once. `dicts` are that app's messages (English required). `save` persists the choice to the
 * account when signed in (debounced; failures keep the local choice).
 */
export function I18nProvider({ dicts, save, children }: { dicts: Dictionaries; save?: (lang: LanguageId) => Promise<unknown>; children: ReactNode }) {
  const lang = useLanguage();
  const saveRef = useRef(save);
  saveRef.current = save;
  const t = useMemo(() => makeT(lang, dicts), [lang, dicts]);
  const setLanguage = useCallback((l: LanguageId) => {
    applyLanguage(l);
    saveRef.current?.(l).catch(() => undefined);
  }, []);
  const value = useMemo(() => ({ lang, locale: localeFor(lang), t, setLanguage }), [lang, t, setLanguage]);
  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>;
}

const fallbackT = makeT('en', { en: {} });
/** `t`, the active language and a setter. Outside a provider it returns keys/English (keeps tests simple). */
export function useI18n(): Ctx {
  return useContext(I18nCtx) ?? { lang: 'en', locale: 'en-US', t: fallbackT, setLanguage: applyLanguage };
}
export const useT = () => useI18n().t;

/** Segmented English / Français switch (radiogroup). */
export function LanguageSwitch({ className, label = 'Language' }: { className?: string; label?: string }) {
  const { lang, setLanguage } = useI18n();
  return (
    <div role="radiogroup" aria-label={label} className={['lang-switch', className].filter(Boolean).join(' ')}>
      {LANGUAGES.map((l: (typeof LANGUAGES)[number]) => (
        <button key={l.id} type="button" role="radio" aria-checked={lang === l.id} className="lang-switch__opt" onClick={() => setLanguage(l.id)} lang={l.id}>
          <span aria-hidden>{l.flag}</span> {l.native}
        </button>
      ))}
    </div>
  );
}
