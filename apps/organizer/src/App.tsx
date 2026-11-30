import { useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { PageSpinner } from '@starticks/ui';
import { useAuth } from './auth';
import { Shell } from './components/Shell';
import { AuthPage, OrganizerSetup, VerifyEmailPage, verifyDeferred } from './pages/Auth';
import { Dashboard } from './pages/Dashboard';
import { EventsPage } from './pages/Events';
import { Builder } from './pages/Builder';
import { Attendees } from './pages/Attendees';
import { Orders } from './pages/Orders';
import { CheckIn } from './pages/CheckIn';
import { NotFound } from './pages/NotFound';
import { Studio } from './pages/Studio';
import { TemplateEditor } from './pages/TemplateEditor';
import { PrintTickets } from './pages/PrintTickets';
import { PayoutsPage } from './pages/Payouts';
import { VerificationPage } from './pages/Verification';
import { ProfilePage } from './pages/Profile';
import { ReviewsPage } from './pages/Reviews';
import { HelpArticlePage, HelpPage } from './pages/Help';
import { SupportListPage, SupportNewPage, SupportThreadPage } from './pages/Support';
import CampaignsPage from './pages/marketing/Campaigns';
import CampaignWizard from './pages/marketing/CampaignWizard';
import CampaignWorkspace from './pages/marketing/CampaignWorkspace';
import { RealtimeProvider } from './realtime';
import { SupportProvider } from './support';

export function App() {
  const { user, loading } = useAuth();
  const [, rerender] = useState(0);
  if (loading) return <PageSpinner />;

  if (!user)
    return (
      <Routes>
        <Route path="/signup" element={<AuthPage mode="signup" />} />
        <Route path="*" element={<AuthPage mode="login" />} />
      </Routes>
    );

  if (user.emailVerified === false && !verifyDeferred(user.id)) return <VerifyEmailPage onLater={() => rerender((n) => n + 1)} />;

  if (!user.organizerName) return <OrganizerSetup />;

  return (
    <RealtimeProvider>
      <SupportProvider>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<Dashboard />} />
            <Route path="events" element={<EventsPage />} />
            <Route path="events/new" element={<Builder />} />
            <Route path="events/:id/edit" element={<Builder />} />
            <Route path="events/:id/attendees" element={<Attendees />} />
            <Route path="events/:id/print" element={<PrintTickets />} />
            <Route path="studio" element={<Studio />} />
            <Route path="studio/new" element={<TemplateEditor />} />
            <Route path="studio/:id" element={<TemplateEditor />} />
            <Route path="orders" element={<Orders />} />
            <Route path="payouts" element={<PayoutsPage />} />
            <Route path="check-in" element={<CheckIn />} />
            <Route path="marketing" element={<Navigate to="/marketing/campaigns" replace />} />
            <Route path="marketing/campaigns" element={<CampaignsPage />} />
            <Route path="marketing/campaigns/new" element={<CampaignWizard key="new" />} />
            <Route path="marketing/campaigns/:id/edit" element={<CampaignWizard key="edit" />} />
            <Route path="marketing/campaigns/:id" element={<CampaignWorkspace />} />
            <Route path="verification" element={<VerificationPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="reviews" element={<ReviewsPage />} />
            <Route path="help" element={<HelpPage />} />
            <Route path="help/:slug" element={<HelpArticlePage />} />
            <Route path="support" element={<SupportListPage />} />
            <Route path="support/new" element={<SupportNewPage />} />
            <Route path="support/:id" element={<SupportThreadPage />} />
            <Route path="login" element={<Navigate to="/" replace />} />
            <Route path="signup" element={<Navigate to="/" replace />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </SupportProvider>
    </RealtimeProvider>
  );
}
