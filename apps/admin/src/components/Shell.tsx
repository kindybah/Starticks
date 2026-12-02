import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Avatar, Badge, Icon, Logo, type IconName, LanguageSwitch } from '@starticks/ui';
import { CUSTOMER_URL } from '../api';
import { useAuth } from '../auth';
import { AdminBell } from './AdminBell';
import { useLive } from '../live';
import { t } from '../i18n';
import { MaintenanceBanner } from '../features';

type NavItem = { to: string; label: string; icon: IconName; badge?: 'verifications' | 'support' | 'ads'; match?: (path: string) => boolean };
const NAV: { label?: string; items: NavItem[] }[] = [
  {
    items: [
      { to: '/', get label() { return t('common.overview'); }, icon: 'home' },
      { to: '/users', get label() { return t('common.users'); }, icon: 'users' },
      { to: '/events', get label() { return t('common.events'); }, icon: 'calendar' },
      { to: '/orders', get label() { return t('common.orders'); }, icon: 'ticket' },
      { to: '/finance', get label() { return t('common.finance'); }, icon: 'dollar' },
    ],
  },
  {
    get label() { return t('shell.trustSupport'); },
    items: [
      { to: '/verifications', get label() { return t('shell.verifications'); }, icon: 'verified', badge: 'verifications' },
      { to: '/support', get label() { return t('shell.support'); }, icon: 'message', badge: 'support' },
      { to: '/reviews', get label() { return t('shell.reviews'); }, icon: 'star' },
    ],
  },
  {
    get label() { return t('shell.ads'); },
    items: [
      { to: '/ads', get label() { return t('shell.adsOverview'); }, icon: 'chart', match: (p) => p.startsWith('/ads') && !p.startsWith('/ads/campaigns') && !p.startsWith('/ads/moderation') },
      { to: '/ads/campaigns', get label() { return t('shell.adCampaigns'); }, icon: 'list' },
      { to: '/ads/moderation', get label() { return t('common.creativeReview'); }, icon: 'image', badge: 'ads' },
    ],
  },
  {
    get label() { return t('shell.site'); },
    items: [
      { to: '/content', get label() { return t('shell.content'); }, icon: 'edit' },
      { to: '/help-center', get label() { return t('shell.helpCentre'); }, icon: 'help' },
      { to: '/demo', get label() { return t('shell.demoData'); }, icon: 'spark' },
    ],
  },
  {
    get label() { return t('shell.settings'); },
    items: [
      { to: '/settings/features', get label() { return t('shell.features'); }, icon: 'settings' },
      { to: '/settings/purge', get label() { return t('shell.dataPurge'); }, icon: 'trash' },
    ],
  },
];

const TITLES: Record<string, string> = {
  get '/'() { return t('common.overview'); },
  get '/users'() { return t('common.users'); },
  get '/events'() { return t('common.events'); },
  get '/orders'() { return t('common.orders'); },
  get '/finance'() { return t('common.finance'); },
  get '/finance/fees'() { return t('shell.feesTax'); },
  get '/finance/payouts'() { return t('shell.payouts'); },
  get '/finance/event-payouts'() { return t('evp.nav'); },
  get '/content'() { return t('shell.siteContent'); },
  get '/demo'() { return t('shell.demoData'); },
  get '/settings/features'() { return t('shell.features'); },
  get '/settings/purge'() { return t('shell.dataPurge'); },
  get '/verifications'() { return t('shell.verifications'); },
  get '/support'() { return t('shell.support'); },
  get '/reviews'() { return t('shell.reviews'); },
  get '/help-center'() { return t('shell.helpCentre'); },
  get '/help-center/replies'() { return t('common.savedReplies'); },
  get '/help-center/new'() { return t('shell.newArticle'); },
  get '/ads'() { return t('shell.ads'); },
  get '/ads/campaigns'() { return t('shell.adCampaigns'); },
  get '/ads/moderation'() { return t('common.creativeReview'); },
  get '/ads/packages'() { return t('shell.adPackages'); },
  get '/ads/packages/new'() { return t('shell.newPackage'); },
  get '/ads/placements'() { return t('shell.adPlacements'); },
  get '/ads/spend'() { return t('shell.spendReconciliation'); },
  get '/ads/settlements'() { return t('common.settlements'); },
  get '/ads/jobs'() { return t('shell.adJobs'); },
  get '/ads/audit'() { return t('shell.adsAuditHistory'); },
  get '/ads/access'() { return t('common.adminAccess'); },
};

function titleFor(path: string) {
  if (TITLES[path]) return TITLES[path];
  if (path.startsWith('/verifications/')) return t('shell.reviewVerification');
  if (path.startsWith('/support/')) return t('shell.support');
  if (path.startsWith('/help-center/')) return t('shell.editArticle');
  if (path.startsWith('/ads/campaigns/')) return t('shell.adCampaign');
  if (path.startsWith('/ads/packages/')) return t('shell.editPackage');
  return t('shell.admin');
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
  const badgeLabel = { verifications: t('shell.badgePending'), support: t('shell.badgeUnread'), ads: t('shell.badgeAwaitingReview') };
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
      <aside className="side" aria-label={t('shell.adminNavigation')}>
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
            <Icon name="external" size={18} /> {' '}{t('shell.viewCustomerSite')}
          </a>
          <div className="side__env">
            <span className="side__dot" /> {' '}{t('shell.productionConsole')}
          </div>
        </div>
      </aside>
      <button className="shell__scrim" aria-label={t('shell.closeMenu')} onClick={() => setDrawer(false)} />

      <div className="main">
        <MaintenanceBanner />
        <header className="topbar">
          <button className="btn btn--ghost btn--icon topbar__menu" aria-label={t('shell.openMenu')} onClick={() => setDrawer(true)}>
            <Icon name="menu" />
          </button>
          <h1 className="topbar__title">{titleFor(loc.pathname)}</h1>
          <form className="topbar__search" onSubmit={search} role="search">
            <Icon name="search" size={18} />
            <label className="sr-only" htmlFor="global-search">
              {t('shell.searchEventsUsers')}
            </label>
            <input id="global-search" placeholder={t('shell.searchEventsUsersEmail')} value={q} onChange={(e) => setQ(e.target.value)} />
          </form>
          <a className="btn btn--secondary btn--sm topbar__site" href={CUSTOMER_URL} target="_blank" rel="noreferrer">
            <Icon name="external" size={16} /> {' '}{t('shell.viewSite')}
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
                    <Badge tone="brand">{t('common.admin')}</Badge>
                    {user!.isDemo && <Badge tone="warning">{t('shell.demoAccount')}</Badge>}
                  </span>
                </div>
                <div className="acct__lang">
                  <span className="text-xs muted">Language / Langue</span>
                  <LanguageSwitch className="lang-switch--sm" label="Language / Langue" />
                </div>
                <button role="menuitem" className="acct__item" onClick={logout}>
                  <Icon name="logout" size={18} /> {' '}{t('shell.signOut')}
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
