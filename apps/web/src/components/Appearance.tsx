import { useCallback } from 'react';
import type { ThemeId } from '@starticks/shared';
import { Alert, ThemePicker, ThemeSelect, useT, useThemeSetting } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { useThemes } from '../i18n';

/** Applies instantly; when signed in, also saves to the account so it follows the user to other devices. */
function useThemeChoice() {
  const { user } = useAuth();
  const save = useCallback((id: string) => api.setPreferences({ theme: id as ThemeId }), []);
  return useThemeSetting(user ? save : undefined);
}

/** "Appearance" card for the account page. */
export function AppearanceSection() {
  const { theme, choose, status } = useThemeChoice();
  const t = useT();
  const themes = useThemes();
  return (
    <section className="card card--pad appearance" aria-labelledby="appearance-title">
      <div className="appearance__head">
        <div>
          <h2 id="appearance-title" className="appearance__title">
            {t('appearance.title')}
          </h2>
          <p className="text-sm muted">{t('appearance.body')}</p>
        </div>
        <span className="text-xs muted" aria-live="polite">
          {status === 'saving' ? t('common.saving') : status === 'saved' ? t('common.savedToAccount') : ''}
        </span>
      </div>
      {status === 'error' && <Alert tone="warning">{t('appearance.error')}</Alert>}
      <ThemePicker themes={themes} value={theme} onChange={choose} label={t('appearance.picker')} />
    </section>
  );
}

/** Small theme control for the footer, available to signed-out visitors too. */
export function FooterTheme() {
  const { theme, choose } = useThemeChoice();
  const t = useT();
  const themes = useThemes();
  return <ThemeSelect themes={themes} value={theme} onChange={choose} className="footer__theme" label={t('appearance.theme')} />;
}
