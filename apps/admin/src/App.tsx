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
import { NotFound } from './pages/NotFound';

export function App() {
  const { user, loading } = useAuth();
  if (loading) return <PageSpinner />;
  if (!user) return <Login />;
  if (user.role !== 'admin') return <NoAccess />;
  return (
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
        <Route path="/demo" element={<Demo />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Shell>
  );
}
