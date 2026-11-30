import { Link } from 'react-router-dom';
import { CATEGORIES } from '@starticks/shared';
import { Logo, useT } from '@starticks/ui';
import { ORGANIZER_URL } from '../api';
import { categoryName } from '../i18n';
import { openMarketingChoices, usePixelId } from './MarketingConsent';
import { FooterTheme } from './Appearance';
import { FooterLanguage } from './LanguageSettings';

export function Footer() {
  const pixelId = usePixelId();
  const t = useT();
  return (
    <footer className="footer">
      <div className="container footer__grid">
        <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
          <Logo size={28} />
          <p className="text-sm footer__muted">{t('footer.tagline')}</p>
          <div className="footer__prefs">
            <FooterTheme />
            <FooterLanguage />
          </div>
        </div>
        <div>
          <h4>{t('footer.explore')}</h4>
          <Link to="/search?when=today">{t('filter.today')}</Link>
          <Link to="/search?when=weekend">{t('filter.weekend')}</Link>
          <Link to="/search?price=free">{t('footer.freeEvents')}</Link>
          <Link to="/search?format=online">{t('footer.onlineEvents')}</Link>
        </div>
        <div>
          <h4>{t('footer.categories')}</h4>
          {CATEGORIES.slice(0, 5).map((c) => (
            <Link key={c.id} to={`/search?category=${c.id}`}>
              {categoryName(t, c.id)}
            </Link>
          ))}
        </div>
        <div>
          <h4>{t('footer.organizers')}</h4>
          <a href={ORGANIZER_URL}>{t('footer.createEvent')}</a>
          <a href={ORGANIZER_URL}>{t('footer.sellTickets')}</a>
          <a href={ORGANIZER_URL}>{t('footer.checkIn')}</a>
        </div>
        <div>
          <h4>{t('footer.account')}</h4>
          <Link to="/account">{t('nav.profile')}</Link>
          <Link to="/tickets">{t('nav.myTickets')}</Link>
          <Link to="/likes">{t('nav.likedEvents')}</Link>
          <Link to="/following">{t('nav.following')}</Link>
          <Link to="/login">{t('nav.login')}</Link>
        </div>
        <div>
          <h4>{t('footer.help')}</h4>
          <Link to="/help">{t('nav.helpCentre')}</Link>
          <Link to="/support/new">{t('nav.contactSupport')}</Link>
          <Link to="/support">{t('footer.yourRequests')}</Link>
          <Link to="/account/delete">{t('footer.deleteAccount')}</Link>
          <Link to="/privacy">{t('footer.privacy')}</Link>
          <Link to="/terms">{t('footer.terms')}</Link>
          {pixelId && (
            <button type="button" className="footer__link-btn" onClick={openMarketingChoices}>
              {t('footer.marketing')}
            </button>
          )}
        </div>
      </div>
      <div className="container footer__base text-xs">
        <span>© {new Date().getFullYear()} Starticks</span>
        <span>{t('footer.motto')}</span>
      </div>
    </footer>
  );
}
