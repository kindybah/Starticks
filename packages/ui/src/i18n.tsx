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

/* ---------------------------------------------------------------- Built-in UI kit labels */

const UI_EN = {
  optional: '(optional)',
  loading: 'Loading',
  close: 'Close',
  fewer: 'Fewer {label}',
  more: 'More {label}',
  justNow: 'just now',
  minAgo: '{n} min ago',
  hAgo: '{n} h ago',
  yesterday: 'Yesterday',
  unread: 'Unread',
  notifications: 'Notifications',
  notificationsUnread: 'Notifications, {n} unread',
  newCount: '{n} new',
  markAll: 'Mark all as read',
  caughtUp: 'You’re all caught up',
  caughtUpBody: 'Order updates, sales and reminders will show up here.',
  digit: 'Digit {i} of {n}',
  verificationCode: 'Verification code',
  checkEmail: 'Check your email',
  useDifferentEmail: 'Use a different email',
  later: 'Do this later',
  emailConfirmed: 'Email confirmed. You’re all set!',
  sentCode: 'We sent a 6-digit code to {email}. Enter it below. It expires in 10 minutes.',
  verifyEmail: 'Verify email',
  didntGet: 'Didn’t get it? Check spam, or',
  sending: 'Sending…',
  resendIn: 'resend in {n}s',
  resend: 'resend code',
  codeFailed: 'That code didn’t work. Try again.',
  resendFailed: 'Couldn’t send a new code. Try again shortly.',
};
const UI_FR: typeof UI_EN = {
  optional: '(facultatif)',
  loading: 'Chargement',
  close: 'Fermer',
  fewer: 'Moins de {label}',
  more: 'Plus de {label}',
  justNow: 'à l’instant',
  minAgo: 'il y a {n} min',
  hAgo: 'il y a {n} h',
  yesterday: 'Hier',
  unread: 'Non lu',
  notifications: 'Notifications',
  notificationsUnread: 'Notifications, {n} non lues',
  newCount: '{n} nouvelles',
  markAll: 'Tout marquer comme lu',
  caughtUp: 'Vous êtes à jour',
  caughtUpBody: 'Les mises à jour de commandes, ventes et rappels apparaîtront ici.',
  digit: 'Chiffre {i} sur {n}',
  verificationCode: 'Code de vérification',
  checkEmail: 'Consultez vos e-mails',
  useDifferentEmail: 'Utiliser une autre adresse',
  later: 'Plus tard',
  emailConfirmed: 'E-mail confirmé. Tout est prêt !',
  sentCode: 'Nous avons envoyé un code à 6 chiffres à {email}. Saisissez-le ci-dessous. Il expire dans 10 minutes.',
  verifyEmail: 'Vérifier l’e-mail',
  didntGet: 'Rien reçu ? Vérifiez vos spams, ou',
  sending: 'Envoi…',
  resendIn: 'renvoyer dans {n} s',
  resend: 'renvoyer le code',
  codeFailed: 'Ce code ne fonctionne pas. Réessayez.',
  resendFailed: 'Impossible d’envoyer un nouveau code. Réessayez dans un instant.',
};
const UI_DICTS = { en: UI_EN, fr: UI_FR };
export type UiKey = keyof typeof UI_EN;
/** Labels built into the shared components, in the active language. */
export const useUiT = (): ((key: UiKey, vars?: Record<string, string | number>) => string) => {
  const lang = useLanguage();
  return useMemo(() => makeT(lang, UI_DICTS), [lang]);
};
/** Same, outside React (plain helpers such as relativeTime). */
export const uiT = (key: UiKey, vars?: Record<string, string | number>) => makeT(current, UI_DICTS)(key, vars);
export const currentLanguage = () => current;
