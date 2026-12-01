import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { LANGUAGES, type LanguageId } from '@starticks/shared';
import { Icon, LogoMark, hasChosenLanguage, useI18n } from '@starticks/ui';
import { ORGANIZER_URL } from '../api';
import { useAuth } from '../auth';
import { useFeatures, useFeaturesSettled } from '../features';

/* ------------------------------------------------------------------ open state (read by the "Selling fast" popup) */

let isOpen = false;
const subs = new Set<() => void>();
function setOpenState(v: boolean) {
  if (isOpen === v) return;
  isOpen = v;
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
/** True while the first-visit welcome overlay is on screen. */
export const useOnboardingOpen = () => useSyncExternalStore(subscribe, () => isOpen, () => false);

/* ------------------------------------------------------------------ helpers */

const SPLASH_MS = 1200;
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function prefersReducedMotion() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Routes where a welcome overlay would get in the way (payment returns, app hand-offs). */
const SKIP = /^\/(checkout|account\/delete)/;

type Phase = 'splash' | 'language' | 'intent';

/**
 * First-visit welcome: a short brand splash, then "Choose your language", then "What brings you here?".
 * Shown once per device, only after mount (never in the server/crawler HTML), and never to signed-in users whose
 * account already has a language. Picking a language applies it at once and records it, so the overlay won't return;
 * dismissing it keeps (and records) the language the browser suggested.
 */
export function Onboarding() {
  const { user, ready } = useAuth();
  const { t, lang, setLanguage } = useI18n();
  const { pathname } = useLocation();
  const { onboarding } = useFeatures();
  const featuresSettled = useFeaturesSettled();
  const [phase, setPhase] = useState<Phase | null>(null);
  const decided = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const restore = useRef<HTMLElement | null>(null);

  // Decide once, after auth has settled (a signed-in account with a saved language never sees it).
  useEffect(() => {
    if (!ready || !featuresSettled || decided.current) return;
    decided.current = true;
    // Admins can switch the welcome screens off.
    if (!onboarding || user?.language || hasChosenLanguage() || SKIP.test(pathname)) return;
    restore.current = document.activeElement as HTMLElement | null;
    setPhase('splash');
  }, [ready, user, pathname, featuresSettled, onboarding]);

  // Switched off while it's showing: close it.
  useEffect(() => {
    if (!onboarding) setPhase(null);
  }, [onboarding]);

  const open = phase !== null;
  useEffect(() => {
    setOpenState(open);
    if (!open) return;
    const root = document.documentElement;
    const prev = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = prev;
      setOpenState(false);
    };
  }, [open]);

  // Splash → language step (shorter and static with reduced motion).
  useEffect(() => {
    if (phase !== 'splash') return;
    const id = setTimeout(() => setPhase('language'), prefersReducedMotion() ? 350 : SPLASH_MS);
    return () => clearTimeout(id);
  }, [phase]);

  // Move focus into each step.
  useEffect(() => {
    if (!phase) return;
    const el = panel.current;
    if (!el) return;
    const first = phase === 'splash' ? el : el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus({ preventScroll: true });
  }, [phase]);

  const close = useCallback(() => {
    // Record the language in use so this never shows again (and the account gets it too when signed in).
    if (!hasChosenLanguage()) setLanguage(lang);
    setPhase(null);
    const back = restore.current;
    if (back && document.contains(back)) back.focus({ preventScroll: true });
  }, [lang, setLanguage]);

  const choose = (l: LanguageId) => {
    setLanguage(l);
    setPhase('intent');
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'Tab' || !panel.current) return;
    const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => x.offsetParent !== null);
    if (!items.length) {
      e.preventDefault();
      return;
    }
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === panel.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  if (!phase) return null;

  const step = phase === 'intent' ? 2 : 1;
  return (
    <div className={`onb onb--${phase}`} role="presentation" onKeyDown={onKeyDown}>
      <div className="onb__backdrop" aria-hidden="true" />
      <div
        ref={panel}
        className="onb__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="onb-title"
        aria-describedby={phase === 'splash' ? undefined : 'onb-desc'}
        tabIndex={-1}
        onClick={phase === 'splash' ? () => setPhase('language') : undefined}
      >
        <div className="onb__brand" aria-hidden={phase !== 'splash'}>
          <span className="onb__glow" aria-hidden="true" />
          <span className="onb__mark">
            <LogoMark size={phase === 'splash' ? 76 : 44} />
          </span>
          <span className="onb__word">Starticks</span>
        </div>

        {phase === 'splash' ? (
          <h2 id="onb-title" className="sr-only">
            {t('onb.welcome')}
          </h2>
        ) : (
          <>
            <button type="button" className="onb__close" onClick={close} aria-label={t('onb.close')}>
              <Icon name="x" size={18} />
            </button>
            <ol className="onb__steps" aria-label={t('onb.progress', { step, total: 2 })}>
              <li className={step >= 1 ? 'is-on' : undefined} />
              <li className={step >= 2 ? 'is-on' : undefined} />
            </ol>

            {phase === 'language' ? (
              <div className="onb__step" key="language">
                <h2 id="onb-title" className="onb__title">
                  <span lang="en">Choose your language</span>
                  <span className="onb__title-alt" lang="fr">
                    Choisissez votre langue
                  </span>
                </h2>
                <p id="onb-desc" className="onb__desc">
                  <span lang="en">You can change it any time in the footer.</span>{' '}
                  <span lang="fr">Modifiable à tout moment en bas de page.</span>
                </p>
                <div className="onb__cards" role="group" aria-labelledby="onb-title">
                  {LANGUAGES.map((l, i) => (
                    <button
                      key={l.id}
                      type="button"
                      lang={l.id}
                      className={`onb-card${lang === l.id ? ' onb-card--suggested' : ''}`}
                      onClick={() => choose(l.id)}
                      data-autofocus={lang === l.id ? '' : undefined}
                      style={{ '--i': i } as React.CSSProperties}
                    >
                      <span className="onb-card__flag" aria-hidden="true">
                        {l.flag}
                      </span>
                      <span className="onb-card__text">
                        <span className="onb-card__title">{l.native}</span>
                        <span className="onb-card__desc">{l.id === 'fr' ? 'Continuer en français' : 'Continue in English'}</span>
                      </span>
                      <Icon name="chevronRight" size={20} className="onb-card__chev" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="onb__step" key="intent">
                <h2 id="onb-title" className="onb__title">
                  {t('onb.intentTitle')}
                </h2>
                <p id="onb-desc" className="onb__desc">
                  {t('onb.intentBody')}
                </p>
                <div className="onb__cards">
                  <button type="button" className="onb-card onb-card--primary" onClick={close} data-autofocus="" style={{ '--i': 0 } as React.CSSProperties}>
                    <span className="onb-card__icon" aria-hidden="true">
                      <Icon name="ticket" size={24} />
                    </span>
                    <span className="onb-card__text">
                      <span className="onb-card__title">{t('onb.attendee')}</span>
                      <span className="onb-card__desc">{t('onb.attendeeDesc')}</span>
                    </span>
                    <Icon name="chevronRight" size={20} className="onb-card__chev" />
                  </button>
                  <a
                    className="onb-card"
                    href={`${ORGANIZER_URL.replace(/\/$/, '')}/signup?lang=${lang}`}
                    onClick={() => setOpenState(false)}
                    style={{ '--i': 1 } as React.CSSProperties}
                  >
                    <span className="onb-card__icon onb-card__icon--alt" aria-hidden="true">
                      <Icon name="chart" size={24} />
                    </span>
                    <span className="onb-card__text">
                      <span className="onb-card__title">{t('onb.organizer')}</span>
                      <span className="onb-card__desc">{t('onb.organizerDesc')}</span>
                    </span>
                    <Icon name="chevronRight" size={20} className="onb-card__chev" />
                  </a>
                </div>
                <button type="button" className="link-btn onb__back text-sm" onClick={() => setPhase('language')}>
                  <Icon name="arrowLeft" size={14} /> {t('onb.changeLanguage')}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
