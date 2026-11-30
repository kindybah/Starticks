import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LANGUAGE_STORAGE_KEY, languageFromLocale, localeFor, makeT, setFormatLanguage, type LanguageId, type TFunction } from '@starticks/shared';
import { en } from '../i18n/en';
import { fr } from '../i18n/fr';
import { api } from './api';
import { useAuth } from './auth';
import { kv } from './storage';

export const dictionaries = { en, fr };
export type MessageKey = keyof typeof en;

/** The phone's preferred language (expo-localization isn't installed, so read it from Intl). */
export function deviceLanguage(): LanguageId {
  try {
    return languageFromLocale(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    return 'en';
  }
}

/*
 * The current language also lives at module level so plain helpers (whereText, relative dates, alerts fired from
 * callbacks) can translate without a hook. Components that call them still use useT() so they re-render on change.
 */
let current: LanguageId = deviceLanguage();
let currentT: TFunction = makeT(current, dictionaries);
setFormatLanguage(current);

function applyGlobal(lang: LanguageId) {
  current = lang;
  currentT = makeT(lang, dictionaries);
  setFormatLanguage(lang);
}

/** Translate outside React (same dictionaries as useT). */
export const tr: TFunction = (key, vars) => currentT(key, vars);
/** BCP-47 locale for Intl / toLocale*String calls ("en-US" or "fr-FR"). */
export const currentLocale = () => localeFor(current);
export const currentLanguage = () => current;
/** Organizer team role name in the current language ("Door staff" / "Contrôle d’accès"). */
export const roleName = (role: string) => tr(`role.${role}`);

/** Reads the language saved on this device, if any. */
export async function savedLanguage(): Promise<LanguageId | null> {
  const v = await kv.get(LANGUAGE_STORAGE_KEY);
  return v === 'en' || v === 'fr' ? v : null;
}

interface I18nState {
  lang: LanguageId;
  /** BCP-47 locale for dates and numbers. */
  locale: string;
  t: TFunction;
  /** True once the saved language has been read (the splash stays up until then, so English never flashes). */
  ready: boolean;
  /** Applies instantly, remembers it on this device and saves it to the account when signed in. */
  setLanguage: (lang: LanguageId) => void;
}

const Ctx = createContext<I18nState | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const { user, ready: authReady, updateUser } = useAuth();
  const [lang, setLang] = useState<LanguageId>(current);
  const [loaded, setLoaded] = useState(false);
  /** The account language we last applied or saved, so our own save doesn't bounce back. */
  const lastServer = useRef<LanguageId | undefined>(undefined);

  const apply = useCallback((l: LanguageId) => {
    applyGlobal(l);
    setLang(l);
    void kv.set(LANGUAGE_STORAGE_KEY, l);
  }, []);

  useEffect(() => {
    savedLanguage().then((l) => {
      if (l && l !== current) {
        applyGlobal(l);
        setLang(l);
      }
      setLoaded(true);
    });
  }, []);

  // A signed-in user's account language wins over the device choice. An account without one adopts this device's.
  useEffect(() => {
    if (!authReady || !loaded) return;
    if (!user) {
      lastServer.current = undefined;
      return;
    }
    const server = user.language;
    if (server && server !== lastServer.current) {
      lastServer.current = server;
      if (server !== current) apply(server);
    } else if (!server && lastServer.current === undefined) {
      lastServer.current = current;
      api
        .setPreferences({ language: current })
        .then(updateUser)
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.language, authReady, loaded]);

  const setLanguage = useCallback(
    (l: LanguageId) => {
      apply(l);
      if (user) {
        lastServer.current = l;
        api
          .setPreferences({ language: l })
          .then(updateUser)
          .catch(() => {});
      }
    },
    [apply, user, updateUser],
  );

  const value = useMemo<I18nState>(() => ({ lang, locale: localeFor(lang), t: makeT(lang, dictionaries), ready: loaded, setLanguage }), [lang, loaded, setLanguage]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside I18nProvider');
  return v;
}

/** The translate function for the current language: t('key', { name: 'Ana', count: 2 }). */
export const useT = () => useI18n().t;
