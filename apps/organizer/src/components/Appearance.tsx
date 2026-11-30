import { useCallback } from 'react';
import { createPortal } from 'react-dom';
import { type ThemeId } from '@starticks/shared';
import { THEMES } from '../i18n/shared';
import { Alert, Modal, ThemePicker, useThemeSetting } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { t } from '../i18n';

/** Applies instantly; when signed in, also saves to the account (shared with the customer site). */
function useThemeChoice() {
  const { user } = useAuth();
  const save = useCallback((id: string) => api.setPreferences({ theme: id as ThemeId }), []);
  return useThemeSetting(user ? save : undefined);
}

function SaveNote({ status }: { status: ReturnType<typeof useThemeSetting>['status'] }) {
  return (
    <span className="text-xs muted" aria-live="polite">
      {status === 'saving' ? t('appearance.saving') : status === 'saved' ? t('appearance.savedAccount') : ''}
    </span>
  );
}

const ERROR = 'Couldn’t save your theme to your account. It’s still applied on this device; try again later.';

/** "Appearance" panel for the profile page. */
export function AppearancePanel() {
  const { theme, choose, status } = useThemeChoice();
  return (
    <section className="card panel" aria-labelledby="appearance-title">
      <header>
        <h2 id="appearance-title">{t('appearance.appearance')}</h2>
        <p className="muted">
          {t('appearance.colourThemeStarticksHere')}{' '}<SaveNote status={status} />
        </p>
      </header>
      {status === 'error' && <Alert tone="warning">{ERROR}</Alert>}
      <ThemePicker themes={THEMES} value={theme} onChange={choose} />
    </section>
  );
}

/** The same picker in a dialog, opened from the account menu (available to every team member). */
export function AppearanceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { theme, choose, status } = useThemeChoice();
  // Portal: the account menu lives in the sidebar's stacking context, which would trap the dialog.
  return createPortal(
    <Modal open={open} onClose={onClose} title={t('appearance.appearance')} width={720}>
      <div className="stack" style={{ '--gap': '14px' } as React.CSSProperties}>
        <p className="text-sm muted">
          {t('appearance.pickColourThemeApplies')}{' '}<SaveNote status={status} />
        </p>
        {status === 'error' && <Alert tone="warning">{ERROR}</Alert>}
        <ThemePicker themes={THEMES} value={theme} onChange={choose} compact />
      </div>
    </Modal>,
    document.body,
  );
}
