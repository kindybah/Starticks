import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { LANGUAGES, type LanguageId } from '@starticks/shared';
import { Icon, LanguageSwitch, LogoMark, Modal, applyLanguage, buttonClass, hasChosenLanguage, useI18n, type IconName } from '@starticks/ui';
import { useAuth } from '../auth';
import { useOrg } from '../org';
import { t } from '../i18n';

/** Applies instantly; the provider also saves it to the account when signed in. */
function useLanguageChoice() {
  const { lang, setLanguage } = useI18n();
  const { user, setUser } = useAuth();
  const choose = (l: LanguageId) => {
    setLanguage(l);
    // Keep the signed-in user in step so the saved-language effect never flips it back.
    if (user && user.language !== l) setUser({ ...user, language: l });
  };
  return { lang, choose };
}

/** Bilingual on purpose: whoever lands on it can read it, whatever the current language. */
const BILINGUAL = 'Language / Langue';

/** "Language" panel for the profile page (next to Appearance). */
export function LanguagePanel() {
  return (
    <section className="card panel" aria-labelledby="language-title">
      <header>
        <h2 id="language-title">{BILINGUAL}</h2>
        <p className="muted">{t('language.panelBody')}</p>
      </header>
      <LanguageCards />
    </section>
  );
}

/** The same choice in a dialog, opened from the account menu (available to every team member). */
export function LanguageDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return createPortal(
    <Modal open={open} onClose={onClose} title={BILINGUAL} width={520}>
      <div className="stack" style={{ '--gap': '14px' } as React.CSSProperties}>
        <p className="text-sm muted">{t('language.dialogBody')}</p>
        <LanguageCards onChosen={onClose} />
      </div>
    </Modal>,
    document.body,
  );
}

/** Compact English / Français switch for the signed-out pages. */
export function AuthLanguageSwitch() {
  return <LanguageSwitch className="lang-switch--sm" label={BILINGUAL} />;
}

const SUB: Record<LanguageId, string> = { en: 'English (US)', fr: 'Français (France)' };

/** Two large cards (radiogroup). Arrow keys move between them, like any radio group. */
function LanguageCards({ onChosen, large }: { onChosen?: (l: LanguageId) => void; large?: boolean }) {
  const { lang, choose } = useLanguageChoice();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: ReactKeyboardEvent, i: number) => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const next = (i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : LANGUAGES.length - 1)) % LANGUAGES.length;
    refs.current[next]?.focus();
  };
  return (
    <div className={`langcards${large ? ' langcards--lg' : ''}`} role="radiogroup" aria-label={BILINGUAL}>
      {LANGUAGES.map((l, i) => (
        <button
          key={l.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={lang === l.id}
          tabIndex={lang === l.id ? 0 : -1}
          className="langcard"
          lang={l.id}
          onKeyDown={(e) => onKey(e, i)}
          onClick={() => {
            choose(l.id);
            onChosen?.(l.id);
          }}
        >
          <span className="langcard__flag" aria-hidden="true">
            {l.flag}
          </span>
          <span className="langcard__text">
            <strong>{l.native}</strong>
            <span className="muted text-sm">{SUB[l.id]}</span>
          </span>
          <span className="langcard__check" aria-hidden="true">
            <Icon name="check" size={16} />
          </span>
        </button>
      ))}
    </div>
  );
}

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
type Step = 'splash' | 'lang' | 'done';

/**
 * First-sign-in welcome: a short logo splash, then the language choice, then where to start.
 * Shown once, when neither the account nor this device has a language yet.
 */
export function WelcomeOnboarding() {
  const { user } = useAuth();
  const [open, setOpen] = useState(() => !!user && !user.language && !hasChosenLanguage());
  if (!open) return null;
  return <WelcomeDialog onClose={() => setOpen(false)} />;
}

function WelcomeDialog({ onClose }: { onClose: () => void }) {
  const { lang } = useI18n();
  const { current, can } = useOrg();
  const [step, setStep] = useState<Step>('splash');
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef<() => void>(() => {});
  // Leaving without choosing keeps the language shown now, remembered on this device so we don't ask again.
  closeRef.current = () => {
    if (!hasChosenLanguage()) applyLanguage(lang);
    onClose();
  };

  // Splash: brief, and shorter still (no animation) for reduced motion.
  useEffect(() => {
    if (step !== 'splash') return;
    const id = window.setTimeout(() => setStep('lang'), reducedMotion() ? 700 : 1600);
    return () => window.clearTimeout(id);
  }, [step]);

  // Focus: the dialog itself during the splash, then the first control of each step.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (step === 'splash') el.focus();
    else (el.querySelector<HTMLElement>('[aria-checked="true"]') ?? el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>('button, a'))?.focus();
  }, [step]);

  // Esc closes; Tab stays inside the dialog.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRef.current();
      }
      if (e.key === 'Tab' && ref.current) {
        const f = [...ref.current.querySelectorAll<HTMLElement>('button, [href], input, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled'));
        if (!f.length) return e.preventDefault();
        const first = f[0]!;
        const last = f[f.length - 1]!;
        if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, []);

  const show = (...perm: Parameters<typeof can>) => !current || can(...perm);
  const starts: { to: string; icon: IconName; title: string; body: string; ok: boolean }[] = [
    { to: '/events/new', icon: 'plus', title: t('welcome.createTitle'), body: t('welcome.createBody'), ok: show('events.write') },
    { to: '/team', icon: 'users', title: t('welcome.teamTitle'), body: t('welcome.teamBody'), ok: show('team') },
    { to: '/check-in', icon: 'qr', title: t('welcome.checkinTitle'), body: t('welcome.checkinBody'), ok: show('checkin') },
  ];

  const label = step === 'splash' ? t('welcome.splashLabel') : step === 'lang' ? 'Choose your language / Choisissez votre langue' : t('welcome.doneTitle');

  return createPortal(
    <div className="welcome-backdrop">
      <div ref={ref} className={`welcome welcome--${step}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        {step === 'splash' ? (
          <div className="welcome__splash" aria-live="polite">
            <span className="welcome__logo">
              <LogoMark size={88} onDark />
            </span>
            <span className="welcome__wordmark">Starticks Organizer</span>
          </div>
        ) : (
          <>
            <button type="button" className="welcome__close" aria-label={t('welcome.close')} onClick={() => closeRef.current()}>
              <Icon name="x" size={18} />
            </button>
            <ol className="welcome__dots" aria-label={t('welcome.progress')}>
              <li aria-current={step === 'lang' ? 'step' : undefined}>
                <span className="sr-only">{t('welcome.stepLanguage')}</span>
              </li>
              <li aria-current={step === 'done' ? 'step' : undefined}>
                <span className="sr-only">{t('welcome.stepStart')}</span>
              </li>
            </ol>
            {step === 'lang' ? (
              <div className="welcome__step" key="lang">
                <span className="welcome__mark" aria-hidden="true">
                  <LogoMark size={44} />
                </span>
                <h2 className="welcome__title">
                  <span lang="en">Choose your language</span>
                  <span className="welcome__title2" lang="fr">
                    Choisissez votre langue
                  </span>
                </h2>
                <p className="muted text-sm">{t('welcome.langBody')}</p>
                <LanguageCards large onChosen={() => setStep('done')} />
              </div>
            ) : (
              <div className="welcome__step" key="done">
                <span className="welcome__badge" aria-hidden="true">
                  <Icon name="check" size={28} />
                </span>
                <h2 className="welcome__title">{t('welcome.doneTitle')}</h2>
                <p className="muted">{t('welcome.doneBody')}</p>
                <ul className="welcome__starts">
                  {starts
                    .filter((s) => s.ok)
                    .map((s) => (
                      <li key={s.to}>
                        <Link to={s.to} className="welcome__start" onClick={onClose}>
                          <span className="welcome__starticon" aria-hidden="true">
                            <Icon name={s.icon} size={20} />
                          </span>
                          <span className="welcome__starttext">
                            <strong>{s.title}</strong>
                            <span className="muted text-sm">{s.body}</span>
                          </span>
                          <Icon name="chevronRight" size={18} />
                        </Link>
                      </li>
                    ))}
                </ul>
                <div className="welcome__foot">
                  <button type="button" className="linkbtn text-sm" onClick={() => setStep('lang')}>
                    {t('welcome.back')}
                  </button>
                  <span className="spacer" />
                  <button type="button" className={buttonClass('primary')} data-autofocus onClick={onClose}>
                    {t('welcome.getStarted')}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
