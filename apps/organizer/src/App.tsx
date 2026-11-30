import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import type { OrgPermission } from '@starticks/shared';
import { PageSpinner, useToast } from '@starticks/ui';
import { useAuth } from './auth';
import { homeFor, isDoorStaff, useOrg } from './org';
import { Shell } from './components/Shell';
import { NoAccess, OrgPicker } from './components/OrgSwitcher';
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
import { TeamPage } from './pages/Team';
import { JoinTeam } from './pages/JoinTeam';
import CampaignsPage from './pages/marketing/Campaigns';
import CampaignWizard from './pages/marketing/CampaignWizard';
import CampaignWorkspace from './pages/marketing/CampaignWorkspace';
import { RealtimeProvider } from './realtime';
import { WelcomeOnboarding } from './components/Language';
import { SupportProvider } from './support';

export function App() {
  const { user, loading } = useAuth();
  if (loading) return <PageSpinner />;
  return (
    <>
      <Routes>
        {/* Invite links work signed in or out. */}
        <Route path="/join" element={<JoinTeam />} />
        <Route path="*" element={user ? <SignedIn /> : <SignedOut />} />
      </Routes>
      {/* First sign-in or sign-up without a saved language: welcome + language choice. Keyed so a new account gets its own. */}
      {user && <WelcomeOnboarding key={user.id} />}
    </>
  );
}

function SignedOut() {
  return (
    <Routes>
      <Route path="/signup" element={<AuthPage mode="signup" />} />
      <Route path="*" element={<AuthPage mode="login" />} />
    </Routes>
  );
}

function SignedIn() {
  const { user } = useAuth();
  const org = useOrg();
  const [, rerender] = useState(0);
  const toast = useToast();
  const hasCurrent = !!org.current;
  // Removed from a team but there's still somewhere to land (e.g. their own account): tell them once.
  useEffect(() => {
    if (hasCurrent && org.notice) {
      toast(org.notice, 'info');
      org.dismissNotice();
    }
  }, [hasCurrent, org.notice]); // eslint-disable-line react-hooks/exhaustive-deps

  // Owners confirm their email before they can publish; team members act for someone else's account, so skip the gate.
  if (user!.organizerName && user!.emailVerified === false && !verifyDeferred(user!.id)) return <VerifyEmailPage onLater={() => rerender((n) => n + 1)} />;
  if (org.orgs === null) return <PageSpinner />;
  if (!org.current || org.error) {
    if (org.error) return <OrgPicker />;
    // Nobody to act for yet: a brand-new organizer sets up their profile; team members choose an organization.
    if (org.orgs.length === 0 && !org.notice) return <OrganizerSetup />;
    return <OrgPicker />;
  }

  return (
    <RealtimeProvider>
      <SupportProvider>
        {/* Keyed by organization so every page reloads its data after switching. */}
        <AppRoutes key={org.current.orgId} />
      </SupportProvider>
    </RealtimeProvider>
  );
}

/** Route guard: shows a friendly page when the current role can't use this part of the app. */
function Need({ perm, children }: { perm: OrgPermission[]; children: ReactNode }) {
  const { can } = useOrg();
  return can(...perm) ? <>{children}</> : <NoAccess />;
}

function Home() {
  const { current, can } = useOrg();
  if (isDoorStaff(current) || !can('events.read', 'orders', 'finance')) return <Navigate to={homeFor(current)} replace />;
  return <Dashboard />;
}

function AppRoutes() {
  const EVENTS: OrgPermission[] = ['events.read', 'events.write'];
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Home />} />
        <Route path="events" element={<Need perm={EVENTS}><EventsPage /></Need>} />
        <Route path="events/new" element={<Need perm={['events.write']}><Builder /></Need>} />
        <Route path="events/:id/edit" element={<Need perm={['events.write']}><Builder /></Need>} />
        <Route path="events/:id/attendees" element={<Need perm={['events.read', 'orders']}><Attendees /></Need>} />
        <Route path="events/:id/print" element={<Need perm={['print']}><PrintTickets /></Need>} />
        <Route path="studio" element={<Need perm={['print']}><Studio /></Need>} />
        <Route path="studio/new" element={<Need perm={['print']}><TemplateEditor /></Need>} />
        <Route path="studio/:id" element={<Need perm={['print']}><TemplateEditor /></Need>} />
        <Route path="orders" element={<Need perm={['orders']}><Orders /></Need>} />
        <Route path="payouts" element={<Need perm={['finance']}><PayoutsPage /></Need>} />
        <Route path="check-in" element={<Need perm={['checkin']}><CheckIn /></Need>} />
        <Route path="team" element={<Need perm={['team']}><TeamPage /></Need>} />
        <Route path="marketing" element={<Navigate to="/marketing/campaigns" replace />} />
        <Route path="marketing/campaigns" element={<Need perm={['marketing']}><CampaignsPage /></Need>} />
        <Route path="marketing/campaigns/new" element={<Need perm={['marketing']}><CampaignWizard key="new" /></Need>} />
        <Route path="marketing/campaigns/:id/edit" element={<Need perm={['marketing']}><CampaignWizard key="edit" /></Need>} />
        <Route path="marketing/campaigns/:id" element={<Need perm={['marketing']}><CampaignWorkspace /></Need>} />
        <Route path="verification" element={<Need perm={['settings']}><VerificationPage /></Need>} />
        <Route path="profile" element={<Need perm={['settings']}><ProfilePage /></Need>} />
        <Route path="reviews" element={<Need perm={['settings']}><ReviewsPage /></Need>} />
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
  );
}
