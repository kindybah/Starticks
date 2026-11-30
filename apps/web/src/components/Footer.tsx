import { Link } from 'react-router-dom';
import { CATEGORIES } from '@starticks/shared';
import { Logo } from '@starticks/ui';
import { ORGANIZER_URL } from '../api';
import { openMarketingChoices, usePixelId } from './MarketingConsent';
import { FooterTheme } from './Appearance';

export function Footer() {
  const pixelId = usePixelId();
  return (
    <footer className="footer">
      <div className="container footer__grid">
        <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
          <Logo size={28} />
          <p className="text-sm footer__muted">Find live experiences worth showing up for, and the tickets to get you in.</p>
          <FooterTheme />
        </div>
        <div>
          <h4>Explore</h4>
          <Link to="/search?when=today">Today</Link>
          <Link to="/search?when=weekend">This weekend</Link>
          <Link to="/search?price=free">Free events</Link>
          <Link to="/search?format=online">Online events</Link>
        </div>
        <div>
          <h4>Categories</h4>
          {CATEGORIES.slice(0, 5).map((c) => (
            <Link key={c.id} to={`/search?category=${c.id}`}>
              {c.label}
            </Link>
          ))}
        </div>
        <div>
          <h4>Organizers</h4>
          <a href={ORGANIZER_URL}>Create an event</a>
          <a href={ORGANIZER_URL}>Sell tickets</a>
          <a href={ORGANIZER_URL}>Check in guests</a>
        </div>
        <div>
          <h4>Your account</h4>
          <Link to="/account">Profile</Link>
          <Link to="/tickets">My tickets</Link>
          <Link to="/likes">Liked events</Link>
          <Link to="/following">Following</Link>
          <Link to="/login">Log in</Link>
        </div>
        <div>
          <h4>Help</h4>
          <Link to="/help">Help centre</Link>
          <Link to="/support/new">Contact support</Link>
          <Link to="/support">Your requests</Link>
          <Link to="/account/delete">Delete account</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
          {pixelId && (
            <button type="button" className="footer__link-btn" onClick={openMarketingChoices}>
              Marketing choices
            </button>
          )}
        </div>
      </div>
      <div className="container footer__base text-xs">
        <span>© {new Date().getFullYear()} Starticks</span>
        <span>Made for people who love being there.</span>
      </div>
    </footer>
  );
}
