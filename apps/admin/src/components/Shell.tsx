import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Avatar, Badge, Icon, Logo, type IconName } from '@starticks/ui';
import { CUSTOMER_URL } from '../api';
import { useAuth } from '../auth';
import { AdminBell } from './AdminBell';
import { useLive } from '../live';

type NavItem = { to: string; label: string; icon: IconName; badge?: 'verifications' | 'support' | 'ads'; match?: (path: string) => boolean };
const NAV: { label?: string; items: NavItem[] }[] = [
  {
    items: [
      { to: '/', label: 'Overview', icon: 'home' },
      { to: '/users', label: 'Users', icon: 'users' },
      { to: '/events', label: 'Events', icon: 'calendar' },
      { to: '/orders', label: 'Orders', icon: 'ticket' },
      { to: '/finance', label: 'Finance', icon: 'dollar' },
    ],
  },
  {
    label: 'Trust & support',
    items: [
      { to: '/verifications', label: 'Verifications', icon: 'verified', badge: 'verifications' },
      { to: '/support', label: 'Support', icon: 'message', badge: 'support' },
      { to: '/reviews', label: 'Reviews', icon: 'star' },
    ],
  },
  {
    label: 'Ads',
    items: [
      { to: '/ads', label: 'Ads overview', icon: 'chart', match: (p) => p.startsWith('/ads') && !p.startsWith('/ads/campaigns') && !p.startsWith('/ads/moderation') },
      { to: '/ads/campaigns', label: 'Ad campaigns', icon: 'list' },
      { to: '/ads/moderation', label: 'Creative review', icon: 'image', badge: 'ads' },
    ],
  },
  {
    label: 'Site',
    items: [
      { to: '/content', label: 'Content', icon: 'edit' },
      { to: '/help-center', label: 'Help centre', icon: 'help' },
      { to: '/demo', label: 'Demo data', icon: 'spark' },
    ],
  },
];

const TITLES: Record<string, string> = {
  '/': 'Overview',
  '/users': 'Users',
  '/events': 'Events',
  '/orders': 'Orders',
  '/finance': 'Finance',
  '/finance/fees': 'Fees & tax',
  '/finance/payouts': 'Payouts',
  '/content': 'Site content',
  '/demo': 'Demo data',
  '/verifications': 'Verifications',
  '/support': 'Support',
  '/reviews': 'Reviews',
  '/help-center': 'Help centre',
  '/help-center/replies': 'Saved replies',
  '/help-center/new': 'New article',
  '/ads': 'Ads',
  '/ads/campaigns': 'Ad campaigns',
  '/ads/moderation': 'Creative review',
  '/ads/packages': 'Ad packages',
  '/ads/packages/new': 'New package',
  '/ads/placements': 'Ad placements',
  '/ads/spend': 'Spend reconciliation',
  '/ads/settlements': 'Settlements',
  '/ads/jobs': 'Ad jobs',
  '/ads/audit': 'Ads audit history',
  '/ads/access': 'Admin access',
};

function titleFor(path: string) {
  if (TITLES[path]) return TITLES[path];
  if (path.startsWith('/verifications/')) return 'Review verification';
  if (path.startsWith('/support/')) return 'Support';
  if (path.startsWith('/help-center/')) return 'Edit article';
  if (path.startsWith('/ads/campaigns/')) return 'Ad campaign';
  if (path.startsWith('/ads/packages/')) return 'Edit package';
  return 'Admin';
}

export function Shell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const [q, setQ] = useState('');
  const loc = useLocation();
  const navigate = useNavigate();
  const menuRef = useRef<HTMLDivElement>(null);
  const live = useLive();
  const badges = {
    verifications: live.pendingVerifications?.length ?? 0,
    support: (live.tickets ?? []).filter((t) => t.unreadByAgent > 0).length,
    ads: live.adsAttention?.review ?? 0,
  };
  const badgeLabel = { verifications: 'pending', support: 'unread', ads: 'awaiting review' };
  const flush = loc.pathname === '/support' || loc.pathname.startsWith('/support/');

  useEffect(() => setDrawer(false), [loc.pathname]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);

  const search = (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    if (!term) return;
    // Emails go to Users, everything else to Events.
    navigate(term.includes('@') ? `/users?q=${encodeURIComponent(term)}` : `/events?q=${encodeURIComponent(term)}`);
  };

  return (
    <div className={`shell ${drawer ? 'shell--open' : ''}`}>
      <aside className="side" aria-label="Admin navigation">
        <div className="side__brand">
          <Logo product="Admin" size={28} onDark />
        </div>
        <nav className="side__nav">
          {NAV.map((g, i) => (
            <div key={i} className="side__group">
              {g.label && <div className="side__label">{g.label}</div>}
              {g.items.map((n) => {
                const count = n.badge ? badges[n.badge] : 0;
                return (
                  <NavLink
                    key={n.to}
                    to={n.to}
                    end={n.to === '/' || !!n.match}
                    className={({ isActive }) => `side__link ${(n.match ? n.match(loc.pathname) : isActive) ? 'active' : ''}`}
                  >
                    <Icon name={n.icon} size={18} />
                    <span className="side__text">{n.label}</span>
                    {n.badge && count > 0 && (
                      <span className={`side__badge side__badge--${n.badge}`}>
                        {count}
                        <span className="sr-only"> {badgeLabel[n.badge]}</span>
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="side__foot">
          <a className="side__link" href={CUSTOMER_URL} target="_blank" rel="noreferrer">
            <Icon name="external" size={18} /> View customer site
          </a>
          <div className="side__env">
            <span className="side__dot" /> Production console
          </div>
        </div>
      </aside>
      <button className="shell__scrim" aria-label="Close menu" onClick={() => setDrawer(false)} />

      <div className="main">
        <header className="topbar">
          <button className="btn btn--ghost btn--icon topbar__menu" aria-label="Open menu" onClick={() => setDrawer(true)}>
            <Icon name="menu" />
          </button>
          <h1 className="topbar__title">{titleFor(loc.pathname)}</h1>
          <form className="topbar__search" onSubmit={search} role="search">
            <Icon name="search" size={18} />
            <label className="sr-only" htmlFor="global-search">
              Search events or users
            </label>
            <input id="global-search" placeholder="Search events, or a user’s email" value={q} onChange={(e) => setQ(e.target.value)} />
          </form>
          <a className="btn btn--secondary btn--sm topbar__site" href={CUSTOMER_URL} target="_blank" rel="noreferrer">
            <Icon name="external" size={16} /> View site
          </a>
          <AdminBell />
          <div className="acct" ref={menuRef}>
            <button className="acct__btn" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
              <Avatar name={user!.name} size={34} />
              <span className="acct__name">{user!.name}</span>
              <Icon name="chevronDown" size={16} />
            </button>
            {menu && (
              <div className="acct__menu" role="menu">
                <div className="acct__who">
                  <strong>{user!.name}</strong>
                  <span className="muted text-sm">{user!.email}</span>
                  <span className="row" style={{ gap: 6, marginTop: 6 }}>
                    <Badge tone="brand">Admin</Badge>
                    {user!.isDemo && <Badge tone="warning">Demo account</Badge>}
                  </span>
                </div>
                <button role="menuitem" className="acct__item" onClick={logout}>
                  <Icon name="logout" size={18} /> Sign out
                </button>
              </div>
            )}
          </div>
        </header>
        <main className={`page ${flush ? 'page--flush' : ''}`}>{children}</main>
      </div>
    </div>
  );
}
