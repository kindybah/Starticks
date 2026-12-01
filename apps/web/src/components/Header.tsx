import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Icon, Logo, buttonClass, useT } from '@starticks/ui';
import { ORGANIZER_URL } from '../api';
import { useAuth } from '../auth';
import { MaintenanceBanner, useFeatures } from '../features';
import { useRealtime } from '../realtime';
import { UserAvatar } from './Community';
import { HeaderBell } from './HeaderBell';

/** Gentle nudge shown in the account menu and drawer until the profile is complete. */
function ProfileNudge({ pct }: { pct: number }) {
  const t = useT();
  return (
    <Link to="/account" className="nudge" role="menuitem">
      <span className="nudge__top">
        <strong>{t('profile.complete')}</strong>
        <span className="nudge__pct">{pct}%</span>
      </span>
      <span className="nudge__bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
      <span className="text-xs muted">{t('nudge.body')}</span>
    </Link>
  );
}

function CountBadge({ n, label }: { n: number; label: string }) {
  if (!n) return null;
  return (
    <span className="menu__count" aria-label={`${n} ${label}`}>
      {n > 9 ? '9+' : n}
    </span>
  );
}

export function SearchBar({ compact, autoFocus, onSubmitted }: { compact?: boolean; autoFocus?: boolean; onSubmitted?: () => void }) {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const t = useT();
  const onSearch = pathname === '/search';
  const [q, setQ] = useState(onSearch ? params.get('q') ?? '' : '');
  const [city, setCity] = useState(onSearch ? params.get('city') ?? '' : '');

  useEffect(() => {
    if (onSearch) {
      setQ(params.get('q') ?? '');
      setCity(params.get('city') ?? '');
    }
  }, [params, onSearch]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const next = new URLSearchParams(onSearch ? params : undefined);
    q.trim() ? next.set('q', q.trim()) : next.delete('q');
    city.trim() ? next.set('city', city.trim()) : next.delete('city');
    navigate(`/search?${next}`);
    onSubmitted?.();
  }

  return (
    <form className={`searchbar${compact ? ' searchbar--compact' : ''}`} role="search" onSubmit={submit}>
      <label className="searchbar__part">
        <Icon name="search" size={18} />
        <span className="sr-only">{t('search.events')}</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(compact ? 'search.short' : 'search.events')} autoFocus={autoFocus} />
      </label>
      <span className="searchbar__divider" aria-hidden="true" />
      <label className="searchbar__part searchbar__city">
        <Icon name="pin" size={18} />
        <span className="sr-only">{t('search.city')}</span>
        <input value={city} onChange={(e) => setCity(e.target.value)} placeholder={t(compact ? 'search.cityShort' : 'search.anyCity')} />
      </label>
      <button type="submit" className="searchbar__go" aria-label={t('search.submit')}>
        <Icon name="search" size={18} />
      </button>
    </form>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const { supportUnread } = useRealtime();
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  if (!user) return null;
  return (
    <div className="menu" ref={ref}>
      <button className="menu__trigger" aria-haspopup="menu" aria-expanded={open} aria-label={t('nav.accountMenu', { name: user.name })} onClick={() => setOpen(!open)}>
        <span className="menu__avatar">
          <UserAvatar name={user.name} src={user.avatarUrl} size={34} />
          {(supportUnread > 0 || user.profileCompletion < 100) && <span className={`menu__dot${supportUnread > 0 ? ' menu__dot--alert' : ''}`} aria-hidden="true" />}
        </span>
        <span className="menu__name">{user.name.split(' ')[0]}</span>
        <Icon name="chevronDown" size={16} />
      </button>
      {open && (
        <div className="menu__list" role="menu">
          <div className="menu__head">
            <strong>{user.name}</strong>
            <span className="text-xs muted">{user.email}</span>
          </div>
          {user.profileCompletion < 100 && <ProfileNudge pct={user.profileCompletion} />}
          <Link role="menuitem" to="/account">
            <Icon name="user" size={18} /> {t('nav.profile')}
          </Link>
          <Link role="menuitem" to="/tickets">
            <Icon name="ticket" size={18} /> {t('nav.myTickets')}
          </Link>
          <Link role="menuitem" to="/likes">
            <Icon name="heart" size={18} /> {t('nav.likedEvents')}
          </Link>
          <Link role="menuitem" to="/following">
            <Icon name="users" size={18} /> {t('nav.following')}
          </Link>
          <div className="menu__sep" role="separator" />
          <Link role="menuitem" to="/support">
            <Icon name="message" size={18} /> {t('nav.supportRequests')}
            <CountBadge n={supportUnread} label={t('nav.unreadReplies')} />
          </Link>
          <Link role="menuitem" to="/help">
            <Icon name="help" size={18} /> {t('nav.helpCentre')}
          </Link>
          <a role="menuitem" href={ORGANIZER_URL}>
            <Icon name="chart" size={18} /> {t('nav.organizerDashboard')}
          </a>
          <div className="menu__sep" role="separator" />
          <button role="menuitem" onClick={logout}>
            <Icon name="logout" size={18} /> {t('nav.logout')}
          </button>
        </div>
      )}
    </div>
  );
}

export function Header() {
  const { user, ready } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);
  const { pathname, search } = useLocation();
  const { logout } = useAuth();
  const { supportUnread } = useRealtime();
  const features = useFeatures();
  const t = useT();
  useEffect(() => {
    setDrawer(false);
    setMobileSearch(false);
  }, [pathname, search]);
  const next = encodeURIComponent(pathname + search);

  return (
    <header className="header">
      <MaintenanceBanner />
      <div className="container header__inner">
        <Link to="/" className="header__logo" aria-label={t('nav.home')}>
          <Logo size={30} />
        </Link>
        <div className="header__search">
          <SearchBar compact />
        </div>
        <nav className="header__nav" aria-label={t('nav.main')}>
          <NavLink to="/search" className="navlink">
            {t('nav.explore')}
          </NavLink>
          <a href={ORGANIZER_URL} className="navlink">
            {t('nav.createEvents')}
          </a>
          <NavLink to="/help" className="navlink">
            {t('nav.help')}
          </NavLink>
          {user && (
            <>
              <NavLink to="/likes" className="navlink navlink--icon">
                <Icon name="heart" size={18} />
                {t('nav.likes')}
              </NavLink>
              <NavLink to="/tickets" className="navlink navlink--icon">
                <Icon name="ticket" size={18} />
                {t('nav.tickets')}
              </NavLink>
            </>
          )}
        </nav>
        <div className="header__actions">
          {ready && !user && (
            <>
              <Link to={`/login?next=${next}`} className={buttonClass('ghost')}>
                {t('nav.login')}
              </Link>
              {features.signups && (
                <Link to={`/signup?next=${next}`} className={buttonClass('primary')}>
                  {t('nav.signup')}
                </Link>
              )}
            </>
          )}
          {user && <HeaderBell />}
          <UserMenu />
        </div>
        <div className="header__mobile">
          {user && <HeaderBell />}
          <Button variant="ghost" icon="search" aria-label={t('search.submit')} onClick={() => setMobileSearch((v) => !v)} />
          <Button variant="ghost" icon={drawer ? 'x' : 'menu'} aria-label={t('nav.menu')} aria-expanded={drawer} onClick={() => setDrawer((v) => !v)} />
        </div>
      </div>
      {mobileSearch && (
        <div className="container header__mobile-search">
          <SearchBar autoFocus />
        </div>
      )}
      {drawer && (
        <nav className="drawer" aria-label={t('nav.mobile')}>
          <div className="container stack" style={{ '--gap': '4px' } as React.CSSProperties}>
            {user && (
              <Link to="/account" className="row drawer__user">
                <UserAvatar name={user.name} src={user.avatarUrl} />
                <div>
                  <strong>{user.name}</strong>
                  <div className="text-xs muted">{user.email}</div>
                </div>
                <span className="spacer" />
                <Icon name="chevronRight" size={18} />
              </Link>
            )}
            {user && user.profileCompletion < 100 && <ProfileNudge pct={user.profileCompletion} />}
            <Link to="/search">
              <Icon name="search" /> {t('nav.findEvents')}
            </Link>
            <a href={ORGANIZER_URL}>
              <Icon name="plus" /> {t('nav.createEvents')}
            </a>
            <Link to="/likes">
              <Icon name="heart" /> {t('nav.likes')}
            </Link>
            <Link to="/tickets">
              <Icon name="ticket" /> {t('nav.tickets')}
            </Link>
            {user && (
              <>
                <Link to="/following">
                  <Icon name="users" /> {t('nav.following')}
                </Link>
                <Link to="/support">
                  <Icon name="message" /> {t('nav.supportRequests')}
                  <CountBadge n={supportUnread} label={t('nav.unreadReplies')} />
                </Link>
              </>
            )}
            <Link to="/help">
              <Icon name="help" /> {t('nav.helpCentre')}
            </Link>
            {user ? (
              <button onClick={logout}>
                <Icon name="logout" /> {t('nav.logout')}
              </button>
            ) : (
              <div className="row" style={{ padding: '12px 0' }}>
                <Link to={`/login?next=${next}`} className={buttonClass('secondary', 'md', { block: true })}>
                  {t('nav.login')}
                </Link>
                {features.signups && (
                  <Link to={`/signup?next=${next}`} className={buttonClass('primary', 'md', { block: true })}>
                    {t('nav.signup')}
                  </Link>
                )}
              </div>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
