import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { I18nProvider, ToastProvider, useLanguage } from '@starticks/ui';
import type { LanguageId } from '@starticks/shared';
import '@starticks/ui/styles.css';
import '@starticks/ui/theme-init';
import './app.css';
import './community.css';
import './marketing.css';
import './team.css';
import './language.css';
import './pickers.css';
import { App } from './App';
import { AuthProvider } from './auth';
import { OrgProvider } from './org';
import { api } from './api';
import { dicts, syncI18n } from './i18n';

/** Saves the language to the account when signed in (the choice always applies on this device). */
const saveLanguage = (language: LanguageId) => (api.token ? api.setPreferences({ language }) : Promise.resolve());

/**
 * Re-renders the whole tree when the language changes (state is kept), with the module-level `t()` already
 * switched to the new language before any page renders.
 */
function Root() {
  syncI18n(useLanguage());
  return (
    <StrictMode>
      <I18nProvider dicts={dicts} save={saveLanguage}>
        <BrowserRouter>
          <ToastProvider>
            <AuthProvider>
              <OrgProvider>
                <App />
              </OrgProvider>
            </AuthProvider>
          </ToastProvider>
        </BrowserRouter>
      </I18nProvider>
    </StrictMode>
  );
}

createRoot(document.getElementById('root')!).render(<Root />);
