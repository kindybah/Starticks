import { Navigate, Route, Routes } from 'react-router-dom';
import { PageSpinner } from '@starticks/ui';
import { useAuth } from './auth';
import { Shell } from './components/Shell';
import { Login, NoAccess } from './pages/Login';
import { Overview } from './pages/Overview';
import { Users } from './pages/Users';
import { Events } from './pages/Events';
import { Orders } from './pages/Orders';
import { Content } from './pages/Content';
import { FinanceFees, FinanceOverview, FinancePayouts } from './pages/Finance';
import { FinanceEventPayouts } from './pages/EventPayouts';
import { Demo } from './pages/Demo';
import { VerificationQueue, VerificationReview } from './pages/Verifications';
import { Support } from './pages/Support';
import { HelpArticleEditor, HelpArticles, SavedReplies } from './pages/HelpCenter';
import { Reviews } from './pages/Reviews';
import { LiveProvider } from './live';
import { AdsOverview } from './pages/ads/AdsOverview';
import { AdsPackageEditor, AdsPackages } from './pages/ads/AdsPackages';
import { AdsPlacements } from './pages/ads/AdsPlacements';
import { AdsModeration } from './pages/ads/AdsModeration';
import { AdsCampaignDetail, AdsCampaigns } from './pages/ads/AdsCampaigns';
import { AdsSettlements, AdsSpend } from './pages/ads/AdsMoney';
import { AdsAccess, AdsAudit, AdsJobs } from './pages/ads/AdsOps';
import { NotFound } from './pages/NotFound';
import { Features, Purge } from './pages/Settings';
import { FeaturesProvider } from './features';

export function App() {
  const { user, loading } = useAuth();
  if (loading) return <PageSpinner />;
  if (!user) return <Login />;
  if (user.role !== 'admin') return <NoAccess />;
  return (
    <LiveProvider>
      <FeaturesProvider>
      <Shell>
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/users" element={<Users />} />
          <Route path="/events" element={<Events />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/finance" element={<FinanceOverview />} />
          <Route path="/finance/fees" element={<FinanceFees />} />
          <Route path="/finance/payouts" element={<FinancePayouts />} />
          <Route path="/finance/event-payouts" element={<FinanceEventPayouts />} />
          <Route path="/content" element={<Content />} />
          <Route path="/verifications" element={<VerificationQueue />} />
          <Route path="/verifications/:id" element={<VerificationReview />} />
          <Route path="/support" element={<Support />} />
          <Route path="/support/:id" element={<Support />} />
          <Route path="/reviews" element={<Reviews />} />
          <Route path="/help-center" element={<HelpArticles />} />
          <Route path="/help-center/new" element={<HelpArticleEditor />} />
          <Route path="/help-center/replies" element={<SavedReplies />} />
          <Route path="/help-center/:id" element={<HelpArticleEditor />} />
          <Route path="/ads" element={<AdsOverview />} />
          <Route path="/ads/campaigns" element={<AdsCampaigns />} />
          <Route path="/ads/campaigns/:id" element={<AdsCampaignDetail />} />
          <Route path="/ads/moderation" element={<AdsModeration />} />
          <Route path="/ads/packages" element={<AdsPackages />} />
          <Route path="/ads/packages/:key" element={<AdsPackageEditor />} />
          <Route path="/ads/placements" element={<AdsPlacements />} />
          <Route path="/ads/spend" element={<AdsSpend />} />
          <Route path="/ads/settlements" element={<AdsSettlements />} />
          <Route path="/ads/jobs" element={<AdsJobs />} />
          <Route path="/ads/audit" element={<AdsAudit />} />
          <Route path="/ads/access" element={<AdsAccess />} />
          <Route path="/demo" element={<Demo />} />
          <Route path="/settings" element={<Navigate to="/settings/features" replace />} />
          <Route path="/settings/features" element={<Features />} />
          <Route path="/settings/purge" element={<Purge />} />
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Shell>
      </FeaturesProvider>
    </LiveProvider>
  );
}
