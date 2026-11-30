import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ToastProvider } from '@starticks/ui';
import '@starticks/ui/styles.css';
import '@starticks/ui/theme-init';
import './app.css';
import './community.css';
import './marketing.css';
import './team.css';
import { App } from './App';
import { AuthProvider } from './auth';
import { OrgProvider } from './org';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <OrgProvider>
            <App />
          </OrgProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
