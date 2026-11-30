import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { I18nProvider, ToastProvider, useT } from '@starticks/ui';
import type { LanguageId } from '@starticks/shared';
import '@starticks/ui/styles.css';
import '@starticks/ui/theme-init';
import './app.css';
import './community.css';
import './engage.css';
import { api } from './api';
import { AuthProvider } from './auth';
import { dicts } from './i18n';
import { Onboarding } from './components/Onboarding';
import { SellingFastPopup } from './components/SellingFast';
import { Announcement } from './components/Announcement';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { MarketingConsent } from './components/MarketingConsent';
import { VerifyBanner } from './components/VerifyBanner';
import { NotificationsProvider } from './notifications';
import { RealtimeProvider } from './realtime';
import { Account } from './pages/Account';
import { Following } from './pages/Following';
import { HelpArticlePage, HelpHome } from './pages/Help';
import { OrganizerPage } from './pages/Organizer';
import { SupportList, SupportNew, SupportThreadPage } from './pages/Support';
import { NotificationsPage } from './pages/Notifications';
import { EventPage } from './pages/EventPage';
import { CheckoutCancelled, CheckoutComplete } from './pages/Checkout';
import { ForgotPassword } from './pages/ForgotPassword';
import { Home } from './pages/Home';
import { DeleteAccount, Privacy, Terms } from './pages/Legal';
import { AuthPage, Likes, NotFound, RequireAuth } from './pages/Misc';
import { Search } from './pages/Search';
import { Tickets } from './pages/Tickets';

/** Saves the language to the account when signed in (the API client holds the session token). */
const saveLanguage = (language: LanguageId) => (api.token ? api.setPreferences({ language }) : Promise.resolve());

function Layout() {
  const { pathname } = useLocation();
  const t = useT();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        {t('nav.skip')}
      </a>
      <Announcement />
      <Header />
      <VerifyBanner />
      <main id="main" className="shell__main">
        <Outlet />
      </main>
      <Footer />
      <MarketingConsent />
      <SellingFastPopup />
      <Onboarding />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <I18nProvider dicts={dicts} save={saveLanguage}>
        <AuthProvider>
          <NotificationsProvider>
          <RealtimeProvider>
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
              <Route path="account" element={<RequireAuth><Account /></RequireAuth>} />
              <Route path="following" element={<RequireAuth><Following /></RequireAuth>} />
              <Route path="o/:id" element={<OrganizerPage />} />
              <Route path="help" element={<HelpHome />} />
              <Route path="help/:slug" element={<HelpArticlePage />} />
              <Route path="support" element={<RequireAuth><SupportList /></RequireAuth>} />
              <Route path="support/new" element={<RequireAuth><SupportNew /></RequireAuth>} />
              <Route path="support/:id" element={<RequireAuth><SupportThreadPage /></RequireAuth>} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
          </RealtimeProvider>
          </NotificationsProvider>
        </AuthProvider>
        </I18nProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
