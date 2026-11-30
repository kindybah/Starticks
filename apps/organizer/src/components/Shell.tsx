import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import type { OrgPermission } from '@starticks/shared';
import { Button, Icon, Logo, LogoMark, buttonClass, type IconName } from '@starticks/ui';
import { CUSTOMER_URL } from '../api';
import { isDoorStaff, useOrg } from '../org';
import { useSupport } from '../support';
import { OrgBell, OrgVerifyBanner } from './OrgNotifications';
import { OrgSwitcher } from './OrgSwitcher';
import { STATUS_META, StatusDot, useVerificationStatus } from './verification';

type NavItem = { to: string; label: string; icon: IconName; end?: boolean; perm?: OrgPermission[] };
const NAV: NavItem[] = [
  { to: '/', label: 'Home', icon: 'home', end: true, perm: ['events.read', 'orders', 'finance'] },
  { to: '/events', label: 'Events', icon: 'calendar', perm: ['events.read', 'events.write'] },
  { to: '/orders', label: 'Orders', icon: 'list', perm: ['orders'] },
  { to: '/payouts', label: 'Payouts', icon: 'dollar', perm: ['finance'] },
  { to: '/check-in', label: 'Check-in', icon: 'qr', perm: ['checkin'] },
  { to: '/studio', label: 'Print studio', icon: 'ticket', perm: ['print'] },
];
const NAV_MARKETING: NavItem[] = [{ to: '/marketing/campaigns', label: 'Campaigns', icon: 'spark', perm: ['marketing'] }];
const NAV_ACCOUNT: NavItem[] = [
  { to: '/team', label: 'Team', icon: 'users', perm: ['team'] },
  { to: '/profile', label: 'Profile', icon: 'user', perm: ['settings'] },
  { to: '/reviews', label: 'Reviews', icon: 'star', perm: ['settings'] },
  { to: '/verification', label: 'Verification', icon: 'shield', perm: ['settings'] },
  { to: '/help', label: 'Help & support', icon: 'help' },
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
  const { current } = useOrg();
  if (isDoorStaff(current)) return <ScannerShell />;
  return <FullShell />;
}

/** Door staff: no sidebar, just the scanner (and the organization/account menu). */
function ScannerShell() {
  const [header, setHeader] = useState<Header>({ title: '' });
  return (
    <HeaderCtx.Provider value={setHeader}>
      <div className="scanshell">
        <header className="scanshell__top">
          <Link to="/check-in" aria-label="Check-in" className="scanshell__brand">
            <span className="hide-sm">
              <Logo product="Check-in" size={26} onDark />
            </span>
            <span className="scanshell__mark">
              <LogoMark size={30} onDark />
            </span>
          </Link>
          <span className="spacer" />
          <OrgBell />
          <OrgSwitcher placement="down" compact />
        </header>
        <main className="scanshell__main">
          {header.back && (
            <Link to={header.back.to} className="topbar__back">
              <Icon name="arrowLeft" size={16} /> {header.back.label}
            </Link>
          )}
          <h1 className="sr-only">{header.title}</h1>
          <Outlet />
        </main>
      </div>
    </HeaderCtx.Provider>
  );
}

function FullShell() {
  const { current, can } = useOrg();
  const [header, setHeader] = useState<Header>({ title: '' });
  const [drawer, setDrawer] = useState(false);
  const [, rerender] = useState(0);
  const loc = useLocation();
  const vstatus = useVerificationStatus();
  const { unread } = useSupport();
  const owner = current?.role === 'owner';
  const allowed = (n: NavItem) => !n.perm || can(...n.perm);
  const marketing = NAV_MARKETING.filter(allowed);

  useEffect(() => {
    setDrawer(false);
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
            {NAV.filter(allowed).map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className="navlink">
                <Icon name={n.icon} size={20} />
                {n.label}
              </NavLink>
            ))}
            {marketing.length > 0 && (
              <span className="sidebar__group" aria-hidden="true">
                Marketing
              </span>
            )}
            {marketing.map((n) => (
              <NavLink key={n.to} to={n.to} className="navlink">
                <Icon name={n.icon} size={20} />
                {n.label}
              </NavLink>
            ))}
            <span className="sidebar__group" aria-hidden="true">
              Account
            </span>
            {NAV_ACCOUNT.filter(allowed).map((n) => {
              const help = n.to === '/help';
              // Verification status belongs to the account owner's own login.
              const verify = n.to === '/verification' && owner;
              return (
                <NavLink
                  key={n.to}
                  to={n.to}
                  className={({ isActive }) => `navlink ${isActive || (help && loc.pathname.startsWith('/support')) ? 'active' : ''}`}
                >
                  <Icon name={n.icon} size={20} />
                  <span className="navlink__label">
                    {n.label}
                    {verify && <span className="sr-only">: {STATUS_META[vstatus].label}</span>}
                    {help && unread > 0 && <span className="sr-only">, {unread} unread repl{unread === 1 ? 'y' : 'ies'}</span>}
                  </span>
                  {verify && <StatusDot status={vstatus} />}
                  {help && unread > 0 && (
                    <span className="navlink__end countbadge" aria-hidden="true">
                      {unread > 9 ? '9+' : unread}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </nav>
          <div className="sidebar__foot">
            <a className="navlink" href={CUSTOMER_URL} target="_blank" rel="noreferrer">
              <Icon name="external" size={20} />
              View customer site
            </a>
            <OrgSwitcher />
          </div>
        </aside>
        {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}

        <div className="main">
          <header className="topbar">
            <span className="topbar__menuwrap">
              <Button
                className="topbar__menu"
                variant="ghost"
                icon="menu"
                aria-label={unread > 0 ? `Open menu (${unread} unread support repl${unread === 1 ? 'y' : 'ies'})` : 'Open menu'}
                onClick={() => setDrawer(true)}
              />
              {unread > 0 && <span className="topbar__menudot" aria-hidden="true" />}
            </span>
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
            {!header.hideCreate && can('events.write') && (
              <Link to="/events/new" className={buttonClass('primary')}>
                <Icon name="plus" size={18} />
                <span className="hide-sm">Create event</span>
              </Link>
            )}
          </header>
          {owner && <OrgVerifyBanner onDismiss={() => rerender((n) => n + 1)} />}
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
