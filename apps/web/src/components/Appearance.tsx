import { useCallback } from 'react';
import { THEMES, type ThemeId } from '@starticks/shared';
import { Alert, ThemePicker, ThemeSelect, useThemeSetting } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';

/** Applies instantly; when signed in, also saves to the account so it follows the user to other devices. */
function useThemeChoice() {
  const { user } = useAuth();
  const save = useCallback((id: string) => api.setPreferences({ theme: id as ThemeId }), []);
  return useThemeSetting(user ? save : undefined);
}

/** "Appearance" card for the account page. */
export function AppearanceSection() {
  const { theme, choose, status } = useThemeChoice();
  return (
    <section className="card card--pad appearance" aria-labelledby="appearance-title">
      <div className="appearance__head">
        <div>
          <h2 id="appearance-title" className="appearance__title">
            Appearance
          </h2>
          <p className="text-sm muted">Pick a colour theme. It applies straight away and follows you to your other devices.</p>
        </div>
        <span className="text-xs muted" aria-live="polite">
          {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved to your account' : ''}
        </span>
      </div>
      {status === 'error' && <Alert tone="warning">Couldn’t save your theme to your account. It’s still applied on this device; try again later.</Alert>}
      <ThemePicker themes={THEMES} value={theme} onChange={choose} />
    </section>
  );
}

/** Small theme control for the footer, available to signed-out visitors too. */
export function FooterTheme() {
  const { theme, choose } = useThemeChoice();
  return <ThemeSelect themes={THEMES} value={theme} onChange={choose} className="footer__theme" />;
}
