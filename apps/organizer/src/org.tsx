import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ORG_ROLES, type OrgMembership, type OrgPermission, type OrgRole } from '@starticks/shared';
import { api, NOT_MEMBER_EVENT } from './api';
import { useAuth } from './auth';

export const roleMeta = (r: OrgRole) => ORG_ROLES.find((x) => x.id === r) ?? { id: r, label: r, description: '' };
/** Door staff get the focused scanner shell. */
export const isDoorStaff = (m: OrgMembership | null | undefined) => m?.role === 'box_office';

/** Where a role lands after sign-in or switching organizations. */
export function homeFor(m: OrgMembership | null | undefined): string {
  if (!m) return '/';
  const p = m.permissions;
  if (isDoorStaff(m)) return '/check-in';
  if (p.some((x) => x === 'events.read' || x === 'orders' || x === 'finance')) return '/';
  if (p.includes('checkin')) return '/check-in';
  if (p.includes('marketing')) return '/marketing/campaigns';
  if (p.includes('team')) return '/team';
  return '/help';
}

interface OrgState {
  /** null while loading. */
  orgs: OrgMembership[] | null;
  current: OrgMembership | null;
  error: string;
  /** Set when the user was signed out of an organization (removed from the team). */
  notice: string;
  dismissNotice: () => void;
  /** True when the current role has any of the given permissions. */
  can: (...perms: OrgPermission[]) => boolean;
  select: (orgId: string) => void;
  /** Forget the chosen organization (back to the picker when there are several). */
  clear: () => void;
  reload: () => Promise<OrgMembership[]>;
  leave: (orgId: string) => Promise<void>;
}

const Ctx = createContext<OrgState>(null!);
export const useOrg = () => useContext(Ctx);

/** Picks the organization to act for: the stored choice, else the user's own account, else their only team. */
function pick(list: OrgMembership[], ownId: string | undefined): OrgMembership | null {
  const stored = api.orgId ? list.find((o) => o.orgId === api.orgId) : undefined;
  if (stored) return stored;
  const own = list.find((o) => o.role === 'owner' && o.orgId === ownId);
  if (own) return own;
  return list.length === 1 ? list[0]! : null;
}

export function OrgProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [orgs, setOrgs] = useState<OrgMembership[] | null>(null);
  const [current, setCurrent] = useState<OrgMembership | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const userId = user?.id;
  const isOrganizer = !!user?.organizerName;
  const userRef = useRef(user);
  userRef.current = user;
  const currentRef = useRef(current);
  currentRef.current = current;

  const apply = useCallback((m: OrgMembership | null) => {
    api.setOrg(m ? m.orgId : null);
    setCurrent(m);
  }, []);

  const reload = useCallback(async () => {
    try {
      const list = await api.myOrgs();
      const stored = api.orgId;
      // The team they were working with dropped them while they were away: say so instead of silently moving on.
      if (stored && stored !== userRef.current?.id && !list.some((o) => o.orgId === stored)) {
        api.setOrg(null);
        setNotice('You’re no longer a member of the team you were working with. Ask them for a new invite if that’s a mistake.');
      }
      setOrgs(list);
      setError('');
      apply(pick(list, userRef.current?.id));
      return list;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t load your organizations');
      setOrgs([]);
      return [];
    }
  }, [apply]);

  useEffect(() => {
    setOrgs(null);
    setCurrent(null);
    if (!userId) return;
    void reload();
  }, [userId, isOrganizer, reload]);

  // The API says we're not on this team any more: forget it and go back to the picker.
  useEffect(() => {
    const onNotMember = () => {
      const was = currentRef.current;
      api.setOrg(null);
      setCurrent(null);
      setNotice(was ? `You’re no longer a member of ${was.orgName}.` : 'You’re no longer a member of that team.');
      void (async () => {
        const list = await api.myOrgs().catch(() => [] as OrgMembership[]);
        setOrgs(list);
        // Only auto-select the user's own account here; otherwise let them choose.
        const own = list.find((o) => o.role === 'owner' && o.orgId === userRef.current?.id);
        if (own) apply(own);
      })();
    };
    window.addEventListener(NOT_MEMBER_EVENT, onNotMember);
    return () => window.removeEventListener(NOT_MEMBER_EVENT, onNotMember);
  }, [apply]);

  const select = useCallback(
    (orgId: string) => {
      const m = orgs?.find((o) => o.orgId === orgId);
      if (m) apply(m);
    },
    [orgs, apply],
  );
  const clear = useCallback(() => apply(null), [apply]);
  const leave = useCallback(
    async (orgId: string) => {
      await api.leaveOrg(orgId);
      if (api.orgId === orgId) api.setOrg(null);
      const list = await api.myOrgs();
      setOrgs(list);
      const own = list.find((o) => o.role === 'owner' && o.orgId === userRef.current?.id);
      apply(own ?? (list.length === 1 ? list[0]! : null));
    },
    [apply],
  );
  const can = useCallback((...perms: OrgPermission[]) => !!current && perms.some((p) => current.permissions.includes(p)), [current]);
  const dismissNotice = useCallback(() => setNotice(''), []);

  const value = useMemo(
    () => ({ orgs, current, error, notice, dismissNotice, can, select, clear, reload, leave }),
    [orgs, current, error, notice, dismissNotice, can, select, clear, reload, leave],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
