import { LanguageSwitch, useT } from '@starticks/ui';
import { useAuth } from '../auth';

/** "Language / Langue" card for the account page (next to Appearance). Saving to the account happens in I18nProvider. */
export function LanguageSection() {
  const t = useT();
  const { user } = useAuth();
  return (
    <section className="card card--pad appearance lang-section" aria-labelledby="language-title">
      <div className="appearance__head">
        <div>
          <h2 id="language-title" className="appearance__title">
            Language <span className="muted">/ Langue</span>
          </h2>
          <p className="text-sm muted">{user ? t('language.bodyAccount') : t('language.body')}</p>
        </div>
      </div>
      <LanguageSwitch label={t('language.label')} className="lang-switch--lg" />
    </section>
  );
}

/** Compact switch for the footer, so signed-out visitors can change language too. */
export function FooterLanguage() {
  const t = useT();
  return <LanguageSwitch label={t('language.label')} className="footer__lang" />;
}
