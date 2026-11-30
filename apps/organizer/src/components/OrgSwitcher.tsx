import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import type { OrgMembership } from '@starticks/shared';
import { Alert, Button, Icon, Logo, Modal, buttonClass, cx, useI18n } from '@starticks/ui';
import { useAuth } from '../auth';
import { homeFor, isDoorStaff, roleMeta, useOrg } from '../org';
import { usePageHeader } from './Shell';
import { UserAvatar } from './bits';
import { VerifiedSeal, useVerificationStatus } from './verification';
import { AppearanceDialog } from './Appearance';
import { LanguageDialog } from './Language';
import { t } from '../i18n';

export function OrgAvatar({ org, size = 36 }: { org: Pick<OrgMembership, 'orgName' | 'logoUrl'>; size?: number }) {
  return <UserAvatar name={org.orgName} url={org.logoUrl} size={size} square />;
}

/** "Owner", "Door staff · 1 event"… */
export function roleLine(m: OrgMembership) {
  const label = roleMeta(m.role).label;
  if (m.role === 'box_office' && m.eventIds?.length) return t('orgSwitcher.roleEvents', { label, count: m.eventIds.length });
  return label;
}

/**
 * Account + organization menu: who you're acting for, your role there, every organization you can switch to,
 * "Leave team", profile and log out.
 */
export function OrgSwitcher({ placement = 'up', compact }: { placement?: 'up' | 'down'; compact?: boolean }) {
  const { user, logout } = useAuth();
  const { orgs, current, select, can } = useOrg();
  const vstatus = useVerificationStatus();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState<OrgMembership | null>(null);
  const [appearance, setAppearance] = useState(false);
  const [language, setLanguage] = useState(false);
  const { lang } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', key);
    ref.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  if (!current || !user) return null;
  const owner = current.role === 'owner';
  const switchTo = (m: OrgMembership) => {
    setOpen(false);
    if (m.orgId === current.orgId) return;
    select(m.orgId);
    nav(homeFor(m), { replace: true });
  };
  // Arrow keys move between menu items.
  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (
    <div className={cx('usermenu orgswitch', compact && 'orgswitch--compact')} ref={ref}>
      <button
        ref={btn}
        className="usermenu__btn orgswitch__btn"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t('orgSwitcher.orgnameRolelineSwitchOrganization', { orgName: current.orgName, roleLine: roleLine(current) })}
      >
        <OrgAvatar org={current} size={compact ? 32 : 36} />
        <span className="usermenu__text">
          <span className="usermenu__name">
            <strong className="truncate">{current.orgName}</strong>
            {owner && vstatus === 'approved' && <VerifiedSeal size={15} />}
          </span>
          <span className="orgswitch__role text-xs">{roleLine(current)}</span>
        </span>
        <Icon name="chevronDown" size={16} />
      </button>
      {open && (
        <div className={cx('menu orgswitch__menu', placement === 'up' ? 'menu--up' : 'menu--down')} role="menu" aria-label={t('orgSwitcher.organizationsAccount')} onKeyDown={onMenuKey}>
          <div className="orgswitch__me">
            <UserAvatar name={user.name} url={user.avatarUrl} size={28} />
            <span className="stack" style={{ '--gap': '0px', minWidth: 0 } as React.CSSProperties}>
              <strong className="truncate text-sm">{user.name}</strong>
              <span className="truncate text-xs muted">{user.email}</span>
            </span>
          </div>
          {(orgs?.length ?? 0) > 1 && (
            <>
              <div className="orgswitch__label" id="orgswitch-orgs">{t('orgSwitcher.switchOrganization')}</div>
              <div role="group" aria-labelledby="orgswitch-orgs">
                {orgs!.map((m) => (
                  <button key={m.orgId} role="menuitemradio" aria-checked={m.orgId === current.orgId} className="menu__item orgswitch__org" onClick={() => switchTo(m)}>
                    <OrgAvatar org={m} size={28} />
                    <span className="stack" style={{ '--gap': '0px', minWidth: 0, flex: 1 } as React.CSSProperties}>
                      <span className="truncate">{m.orgName}</span>
                      <span className="text-xs muted truncate">{roleLine(m)}</span>
                    </span>
                    {m.orgId === current.orgId && <Icon name="check" size={16} />}
                  </button>
                ))}
              </div>
              <hr className="orgswitch__hr" />
            </>
          )}
          {can('settings') && (
            <Link role="menuitem" className="menu__item" to="/profile" onClick={() => setOpen(false)}>
              <Icon name="user" size={18} /> {t('orgSwitcher.organizerProfile')}
            </Link>
          )}
          {!isDoorStaff(current) && (
            <Link role="menuitem" className="menu__item" to="/support" onClick={() => setOpen(false)}>
              <Icon name="message" size={18} /> {t('orgSwitcher.mySupportRequests')}
            </Link>
          )}
          {!owner && (
            <button
              role="menuitem"
              className="menu__item menu__item--danger"
              onClick={() => {
                setOpen(false);
                setLeaving(current);
              }}
            >
              <Icon name="x" size={18} /> {t('orgSwitcher.leaveTeam')}
            </button>
          )}
          <button
            role="menuitem"
            className="menu__item"
            onClick={() => {
              setOpen(false);
              setAppearance(true);
            }}
          >
            <Icon name="eye" size={18} /> {t('orgSwitcher.appearance')}
          </button>
          <button
            role="menuitem"
            className="menu__item"
            onClick={() => {
              setOpen(false);
              setLanguage(true);
            }}
          >
            <Icon name="globe" size={18} /> {t('orgSwitcher.language')}
            <span className="menu__hint" aria-hidden="true">
              {lang.toUpperCase()}
            </span>
          </button>
          <button role="menuitem" className="menu__item" onClick={logout}>
            <Icon name="logout" size={18} /> {t('orgSwitcher.logOut')}
          </button>
        </div>
      )}
      <LeaveDialog org={leaving} onClose={() => setLeaving(null)} />
      <AppearanceDialog open={appearance} onClose={() => setAppearance(false)} />
      <LanguageDialog open={language} onClose={() => setLanguage(false)} />
    </div>
  );
}

function LeaveDialog({ org, onClose }: { org: OrgMembership | null; onClose: () => void }) {
  const { leave } = useOrg();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setError(''), [org]);
  return (
    <Modal
      open={!!org}
      onClose={onClose}
      title={org ? t('orgSwitcher.leaveOrgname', { orgName: org.orgName }) : ''}
      width={440}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            loading={busy}
            onClick={async () => {
              if (!org) return;
              setBusy(true);
              try {
                await leave(org.orgId);
                onClose();
                nav('/', { replace: true });
              } catch (e) {
                setError(e instanceof ApiError ? e.message : t('orgSwitcher.couldntLeaveTeam'));
              } finally {
                setBusy(false);
              }
            }}
          >
            {t('orgSwitcher.leaveTeam')}
          </Button>
        </div>
      }
    >
      {org && (
        <div className="stack">
          <p>
            {t('orgSwitcher.youllLose')}{' '}<strong>{roleMeta(org.role).label}</strong> {t('orgSwitcher.accessOrgnameStraightAway', { orgName: org.orgName })}
          </p>
          {error && <Alert tone="error"><span>{error}</span></Alert>}
        </div>
      )}
    </Modal>
  );
}

/** Full-screen chooser for people who belong to several organizations (and nothing picked yet). */
export function OrgPicker() {
  const { user, logout } = useAuth();
  const { orgs, select, error, reload, notice, dismissNotice } = useOrg();
  const nav = useNavigate();
  useEffect(() => {
    document.title = t('orgSwitcher.chooseOrganizationStarticksOrganizer');
  }, []);
  return (
    <div className="orgpick">
      <header className="orgpick__top">
        <Logo product="Organizer" size={28} />
        <span className="spacer" />
        <Button variant="ghost" size="sm" onClick={logout}>
          {t('orgSwitcher.logOut')}
        </Button>
      </header>
      <main className="orgpick__main">
        <div className="orgpick__card card">
          <span className="eyebrow">{t('orgSwitcher.hiSplit', { split: user?.name.split(' ')[0] })}</span>
          <h1 className="orgpick__title">{t('orgSwitcher.whichTeamWorking')}</h1>
          <p className="muted">
            {(orgs?.length ?? 0) > 1
              ? 'You’re on more than one organizer team. Pick one; you can switch any time from the menu.'
              : (orgs?.length ?? 0) === 1
                ? t('orgSwitcher.chooseOrganizationWork')
                : t('orgSwitcher.youreNotAnyOrganizer')}
          </p>
          {notice && (
            <div className="orgpick__notice" role="status">
              <Alert tone="warning"><span>{notice}</span></Alert>
              <button className="linkbtn text-sm" onClick={dismissNotice}>
                {t('common.dismiss')}
              </button>
            </div>
          )}
          {error && (
            <Alert tone="error"><span>
              {error} <button className="linkbtn" onClick={() => void reload()}>{t('common.tryAgain')}</button>
            </span></Alert>
          )}
          <ul className="orgpick__list">
            {(orgs ?? []).map((m) => (
              <li key={m.orgId}>
                <button
                  className="orgpick__item"
                  onClick={() => {
                    select(m.orgId);
                    nav(homeFor(m), { replace: true });
                  }}
                >
                  <OrgAvatar org={m} size={44} />
                  <span className="stack" style={{ '--gap': '2px', minWidth: 0, flex: 1 } as React.CSSProperties}>
                    <strong className="truncate">{m.orgName}</strong>
                    <span className="text-sm muted">{roleLine(m)}</span>
                  </span>
                  <Icon name="chevronRight" size={20} />
                </button>
              </li>
            ))}
          </ul>
          {!user?.organizerName && orgs?.length === 0 && (
            <Button variant="secondary" onClick={dismissNotice} style={{ alignSelf: 'flex-start' }}>
              {t('orgSwitcher.setUpMyOwn')}
            </Button>
          )}
        </div>
      </main>
    </div>
  );
}

/** Shown instead of a page the current role can't use. */
export function NoAccess() {
  usePageHeader({ title: t('orgSwitcher.noAccess'), hideCreate: true });
  const { current } = useOrg();
  if (!current) return null;
  const role = roleMeta(current.role);
  const home = homeFor(current);
  return (
    <div className="card noaccess" role="region" aria-labelledby="noaccess-title">
      <span className="noaccess__icon" aria-hidden="true">
        <Icon name="lock" size={28} />
      </span>
      <h2 id="noaccess-title">{t('orgSwitcher.roleDoesntInclude')}</h2>
      <p className="muted">
        {t('orgSwitcher.youreSigned')}{' '}<strong>{current.orgName}</strong> {t('orgSwitcher.as')}{' '}<strong>{role.label}</strong>. {role.description}
      </p>
      <p className="muted text-sm">{t('orgSwitcher.ifNeedAccessAsk')}</p>
      <Link to={home} className={buttonClass('primary')}>
        {home === '/check-in' ? t('orgSwitcher.goCheck') : t('orgSwitcher.goHome')}
      </Link>
    </div>
  );
}
