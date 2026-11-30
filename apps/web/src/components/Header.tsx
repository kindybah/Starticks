import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Icon, Logo, buttonClass } from '@starticks/ui';
import { ORGANIZER_URL } from '../api';
import { useAuth } from '../auth';
import { useRealtime } from '../realtime';
import { UserAvatar } from './Community';
import { HeaderBell } from './HeaderBell';

/** Gentle nudge shown in the account menu and drawer until the profile is complete. */
function ProfileNudge({ pct }: { pct: number }) {
  return (
    <Link to="/account" className="nudge" role="menuitem">
      <span className="nudge__top">
        <strong>Complete your profile</strong>
        <span className="nudge__pct">{pct}%</span>
      </span>
      <span className="nudge__bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
      <span className="text-xs muted">Add a few details so organizers know who’s coming.</span>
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
        <span className="sr-only">Search events</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search events" autoFocus={autoFocus} />
      </label>
      <span className="searchbar__divider" aria-hidden="true" />
      <label className="searchbar__part searchbar__city">
        <Icon name="pin" size={18} />
        <span className="sr-only">City</span>
        <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Any city" />
      </label>
      <button type="submit" className="searchbar__go" aria-label="Search">
        <Icon name="search" size={18} />
      </button>
    </form>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const { supportUnread } = useRealtime();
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
      <button className="menu__trigger" aria-haspopup="menu" aria-expanded={open} aria-label={`Account menu for ${user.name}`} onClick={() => setOpen(!open)}>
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
            <Icon name="user" size={18} /> Profile
          </Link>
          <Link role="menuitem" to="/tickets">
            <Icon name="ticket" size={18} /> My tickets
          </Link>
          <Link role="menuitem" to="/likes">
            <Icon name="heart" size={18} /> Liked events
          </Link>
          <Link role="menuitem" to="/following">
            <Icon name="users" size={18} /> Following
          </Link>
          <div className="menu__sep" role="separator" />
          <Link role="menuitem" to="/support">
            <Icon name="message" size={18} /> Support requests
            <CountBadge n={supportUnread} label="unread support replies" />
          </Link>
          <Link role="menuitem" to="/help">
            <Icon name="help" size={18} /> Help centre
          </Link>
          <a role="menuitem" href={ORGANIZER_URL}>
            <Icon name="chart" size={18} /> Organizer dashboard
          </a>
          <div className="menu__sep" role="separator" />
          <button role="menuitem" onClick={logout}>
            <Icon name="logout" size={18} /> Log out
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
  useEffect(() => {
    setDrawer(false);
    setMobileSearch(false);
  }, [pathname, search]);
  const next = encodeURIComponent(pathname + search);

  return (
    <header className="header">
      <div className="container header__inner">
        <Link to="/" className="header__logo" aria-label="Starticks home">
          <Logo size={30} />
        </Link>
        <div className="header__search">
          <SearchBar compact />
        </div>
        <nav className="header__nav" aria-label="Main">
          <NavLink to="/search" className="navlink">
            Find events
          </NavLink>
          <a href={ORGANIZER_URL} className="navlink">
            Create events
          </a>
          <NavLink to="/help" className="navlink">
            Help
          </NavLink>
          {user && (
            <>
              <NavLink to="/likes" className="navlink navlink--icon">
                <Icon name="heart" size={18} />
                Likes
              </NavLink>
              <NavLink to="/tickets" className="navlink navlink--icon">
                <Icon name="ticket" size={18} />
                Tickets
              </NavLink>
            </>
          )}
        </nav>
        <div className="header__actions">
          {ready && !user && (
            <>
              <Link to={`/login?next=${next}`} className={buttonClass('ghost')}>
                Log in
              </Link>
              <Link to={`/signup?next=${next}`} className={buttonClass('primary')}>
                Sign up
              </Link>
            </>
          )}
          {user && <HeaderBell />}
          <UserMenu />
        </div>
        <div className="header__mobile">
          {user && <HeaderBell />}
          <Button variant="ghost" icon="search" aria-label="Search" onClick={() => setMobileSearch((v) => !v)} />
          <Button variant="ghost" icon={drawer ? 'x' : 'menu'} aria-label="Menu" aria-expanded={drawer} onClick={() => setDrawer((v) => !v)} />
        </div>
      </div>
      {mobileSearch && (
        <div className="container header__mobile-search">
          <SearchBar autoFocus />
        </div>
      )}
      {drawer && (
        <nav className="drawer" aria-label="Mobile">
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
              <Icon name="search" /> Find events
            </Link>
            <a href={ORGANIZER_URL}>
              <Icon name="plus" /> Create events
            </a>
            <Link to="/likes">
              <Icon name="heart" /> Likes
            </Link>
            <Link to="/tickets">
              <Icon name="ticket" /> Tickets
            </Link>
            {user && (
              <>
                <Link to="/following">
                  <Icon name="users" /> Following
                </Link>
                <Link to="/support">
                  <Icon name="message" /> Support requests
                  <CountBadge n={supportUnread} label="unread support replies" />
                </Link>
              </>
            )}
            <Link to="/help">
              <Icon name="help" /> Help centre
            </Link>
            {user ? (
              <button onClick={logout}>
                <Icon name="logout" /> Log out
              </button>
            ) : (
              <div className="row" style={{ padding: '12px 0' }}>
                <Link to={`/login?next=${next}`} className={buttonClass('secondary', 'md', { block: true })}>
                  Log in
                </Link>
                <Link to={`/signup?next=${next}`} className={buttonClass('primary', 'md', { block: true })}>
                  Sign up
                </Link>
              </div>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
