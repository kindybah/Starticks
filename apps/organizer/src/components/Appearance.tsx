import { useCallback } from 'react';
import { createPortal } from 'react-dom';
import { THEMES, type ThemeId } from '@starticks/shared';
import { Alert, Modal, ThemePicker, useThemeSetting } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';

/** Applies instantly; when signed in, also saves to the account (shared with the customer site). */
function useThemeChoice() {
  const { user } = useAuth();
  const save = useCallback((id: string) => api.setPreferences({ theme: id as ThemeId }), []);
  return useThemeSetting(user ? save : undefined);
}

function SaveNote({ status }: { status: ReturnType<typeof useThemeSetting>['status'] }) {
  return (
    <span className="text-xs muted" aria-live="polite">
      {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved to your account' : ''}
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
        <h2 id="appearance-title">Appearance</h2>
        <p className="muted">
          Your colour theme for Starticks, here and on the customer site. Only you see it. <SaveNote status={status} />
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
    <Modal open={open} onClose={onClose} title="Appearance" width={720}>
      <div className="stack" style={{ '--gap': '14px' } as React.CSSProperties}>
        <p className="text-sm muted">
          Pick a colour theme. It applies straight away and follows your account. <SaveNote status={status} />
        </p>
        {status === 'error' && <Alert tone="warning">{ERROR}</Alert>}
        <ThemePicker themes={THEMES} value={theme} onChange={choose} compact />
      </div>
    </Modal>,
    document.body,
  );
}
