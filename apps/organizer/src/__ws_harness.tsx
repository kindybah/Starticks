// TEMPORARY test harness for the campaign workspace (removed after testing).
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@starticks/ui';
import '@starticks/ui/styles.css';
import './app.css';
import './community.css';
import { AuthProvider, useAuth } from './auth';
import type { ReactNode } from 'react';
function Gate({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  return loading || !user ? <p>loading</p> : <>{children}</>;
}
import { Shell } from './components/Shell';
import { RealtimeProvider } from './realtime';
import { SupportProvider } from './support';
import CampaignWorkspace from './pages/marketing/CampaignWorkspace';

const w = window as unknown as { __root?: ReturnType<typeof createRoot> };
w.__root ??= createRoot(document.getElementById('root')!);
w.__root.render(
  <BrowserRouter>
    <ToastProvider>
      <AuthProvider>
        <Gate><RealtimeProvider>
          <SupportProvider>
            <Routes>
              <Route element={<Shell />}>
                <Route path="marketing/campaigns/:id" element={<CampaignWorkspace />} />
                <Route path="*" element={<p>harness</p>} />
              </Route>
            </Routes>
          </SupportProvider>
        </RealtimeProvider></Gate>
      </AuthProvider>
    </ToastProvider>
  </BrowserRouter>,
);
