import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider } from '@starticks/ui';
import '@starticks/ui/styles.css';
import './app.css';
import { AuthProvider } from './auth';
import { Announcement } from './components/Announcement';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { VerifyBanner } from './components/VerifyBanner';
import { NotificationsProvider } from './notifications';
import { NotificationsPage } from './pages/Notifications';
import { EventPage } from './pages/EventPage';
import { CheckoutCancelled, CheckoutComplete } from './pages/Checkout';
import { ForgotPassword } from './pages/ForgotPassword';
import { Home } from './pages/Home';
import { DeleteAccount, Privacy, Terms } from './pages/Legal';
import { AuthPage, Likes, NotFound, RequireAuth } from './pages/Misc';
import { Search } from './pages/Search';
import { Tickets } from './pages/Tickets';

function Layout() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Announcement />
      <Header />
      <VerifyBanner />
      <main id="main" className="shell__main">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <NotificationsProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Home />} />
              <Route path="search" element={<Search />} />
              <Route path="e/:param" element={<EventPage />} />
              <Route path="login" element={<AuthPage mode="login" />} />
              <Route path="signup" element={<AuthPage mode="signup" />} />
              <Route path="forgot-password" element={<ForgotPassword />} />
              <Route path="checkout/complete" element={<CheckoutComplete />} />
              <Route path="checkout/cancelled" element={<RequireAuth><CheckoutCancelled /></RequireAuth>} />
              <Route path="tickets" element={<RequireAuth><Tickets /></RequireAuth>} />
              <Route path="likes" element={<RequireAuth><Likes /></RequireAuth>} />
              <Route path="notifications" element={<RequireAuth><NotificationsPage /></RequireAuth>} />
              <Route path="privacy" element={<Privacy />} />
              <Route path="terms" element={<Terms />} />
              <Route path="account/delete" element={<DeleteAccount />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
          </NotificationsProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
