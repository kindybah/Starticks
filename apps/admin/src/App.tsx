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
import { Demo } from './pages/Demo';
import { VerificationQueue, VerificationReview } from './pages/Verifications';
import { Support } from './pages/Support';
import { HelpArticleEditor, HelpArticles, SavedReplies } from './pages/HelpCenter';
import { Reviews } from './pages/Reviews';
import { LiveProvider } from './live';
import { NotFound } from './pages/NotFound';

export function App() {
  const { user, loading } = useAuth();
  if (loading) return <PageSpinner />;
  if (!user) return <Login />;
  if (user.role !== 'admin') return <NoAccess />;
  return (
    <LiveProvider>
      <Shell>
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/users" element={<Users />} />
          <Route path="/events" element={<Events />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/finance" element={<FinanceOverview />} />
          <Route path="/finance/fees" element={<FinanceFees />} />
          <Route path="/finance/payouts" element={<FinancePayouts />} />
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
          <Route path="/demo" element={<Demo />} />
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Shell>
    </LiveProvider>
  );
}
