import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Avatar, Button, Icon, Logo, buttonClass, type IconName } from '@starticks/ui';
import { useAuth } from '../auth';
import { CUSTOMER_URL } from '../api';
import { OrgBell, OrgVerifyBanner } from './OrgNotifications';

const NAV: { to: string; label: string; icon: IconName; end?: boolean }[] = [
  { to: '/', label: 'Home', icon: 'home', end: true },
  { to: '/events', label: 'Events', icon: 'calendar' },
  { to: '/orders', label: 'Orders', icon: 'list' },
  { to: '/payouts', label: 'Payouts', icon: 'dollar' },
  { to: '/check-in', label: 'Check-in', icon: 'qr' },
  { to: '/studio', label: 'Print studio', icon: 'ticket' },
];

interface Header {
  title: string;
  back?: { to: string; label: string };
  hideCreate?: boolean;
}
const HeaderCtx = createContext<(h: Header) => void>(() => {});

/** Pages declare their top-bar title (and optional back link) with this hook. */
export function usePageHeader(h: Header) {
  const set = useContext(HeaderCtx);
  useEffect(() => {
    set(h);
    document.title = `${h.title} · Starticks Organizer`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [h.title, h.back?.to, h.hideCreate]);
}

export function Shell() {
  const { user, logout } = useAuth();
  const [header, setHeader] = useState<Header>({ title: '' });
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const [, rerender] = useState(0);
  const loc = useLocation();

  useEffect(() => {
    setDrawer(false);
    setMenu(false);
  }, [loc.pathname]);

  return (
    <HeaderCtx.Provider value={setHeader}>
      <div className="shell">
        <aside className={`sidebar ${drawer ? 'sidebar--open' : ''}`} aria-label="Main navigation">
          <div className="sidebar__brand">
            <Link to="/" aria-label="Starticks Organizer home" style={{ textDecoration: 'none' }}>
              <Logo product="Organizer" size={28} />
            </Link>
            <Button className="sidebar__close" variant="ghost" icon="x" aria-label="Close menu" onClick={() => setDrawer(false)} />
          </div>
          <nav className="sidebar__nav">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className="navlink">
                <Icon name={n.icon} size={20} />
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="sidebar__foot">
            <a className="navlink" href={CUSTOMER_URL} target="_blank" rel="noreferrer">
              <Icon name="external" size={20} />
              View customer site
            </a>
            <div className="usermenu">
              <button className="usermenu__btn" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu">
                <Avatar name={user!.name} size={36} />
                <span className="usermenu__text">
                  <strong>{user!.organizerName}</strong>
                  <span className="muted text-xs">{user!.email}</span>
                </span>
                <Icon name="chevronDown" size={16} />
              </button>
              {menu && (
                <div className="menu menu--up" role="menu">
                  <button role="menuitem" className="menu__item" onClick={logout}>
                    <Icon name="logout" size={18} /> Log out
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>
        {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}

        <div className="main">
          <header className="topbar">
            <Button className="topbar__menu" variant="ghost" icon="menu" aria-label="Open menu" onClick={() => setDrawer(true)} />
            <div className="topbar__title">
              {header.back && (
                <Link to={header.back.to} className="topbar__back">
                  <Icon name="arrowLeft" size={16} /> {header.back.label}
                </Link>
              )}
              <h1>{header.title}</h1>
            </div>
            <span className="spacer" />
            <OrgBell />
            {!header.hideCreate && (
              <Link to="/events/new" className={buttonClass('primary')}>
                <Icon name="plus" size={18} />
                <span className="hide-sm">Create event</span>
              </Link>
            )}
          </header>
          <OrgVerifyBanner onDismiss={() => rerender((n) => n + 1)} />
          <main className="content">
            <Outlet />
          </main>
        </div>
      </div>
    </HeaderCtx.Provider>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="card section">
      <div className="section__head">
        <h2>{title}</h2>
        <span className="spacer" />
        {action}
      </div>
      {children}
    </section>
  );
}
