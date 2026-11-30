import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '@starticks/client';
import type { OrgMembership, OrgPermission } from '@starticks/shared';
import { api, saveOrg } from './api';
import { useAuth } from './auth';

/** A 403 that means the user was removed from the organizer account they're acting for. */
export const isNotMember = (e: unknown) => e instanceof ApiError && e.status === 403 && e.issues?.org === 'not_member';

interface OrgState {
  /** Organizer accounts this user can act for: their own first, then team memberships. */
  orgs: OrgMembership[];
  /** The one organizer screens act for (sent as x-org-id). */
  current: OrgMembership | null;
  /** True once the list has loaded for the signed-in user. */
  ready: boolean;
  /** One-off message, e.g. after being removed from a team. */
  notice?: string;
  dismissNotice: () => void;
  /** Reloads the list; `prefer` switches to that organization (e.g. one just joined). */
  refresh: (prefer?: string) => Promise<OrgMembership[]>;
  switchOrg: (orgId: string) => Promise<void>;
  /** Leaves a team (not the user's own account). */
  leave: (orgId: string) => Promise<void>;
  /** Clears the organization and shows a message when `e` is the "not a member any more" 403. Returns true if handled. */
  handleError: (e: unknown) => boolean;
  can: (p: OrgPermission) => boolean;
  /** Door staff: scanning only, possibly limited to some events. */
  isDoorStaff: boolean;
}

const Ctx = createContext<OrgState | null>(null);

export function OrgProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [orgs, setOrgs] = useState<OrgMembership[]>([]);
  const [current, setCurrent] = useState<OrgMembership | null>(null);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState<string>();
  const currentRef = useRef(current);
  currentRef.current = current;

  const refresh = useCallback(async (prefer?: string) => {
    if (!api.token) return [];
    let list: OrgMembership[];
    try {
      list = await api.myOrgs();
    } catch {
      setReady(true);
      return [];
    }
    const saved = api.orgId;
    let pick = list.find((o) => o.orgId === (prefer ?? saved));
    if (saved && !prefer && !pick) setNotice('You’re no longer on that organizer team. Ask the account owner if you need access again.');
    pick ??= list[0];
    if ((pick?.orgId ?? null) !== saved) await saveOrg(pick?.orgId ?? null);
    setOrgs(list);
    setCurrent(pick ?? null);
    setReady(true);
    return list;
  }, []);

  useEffect(() => {
    setOrgs([]);
    setCurrent(null);
    setNotice(undefined);
    if (!user) {
      setReady(false);
      return;
    }
    setReady(false);
    void refresh();
  }, [user?.id, user?.organizerName, refresh]);

  const switchOrg = useCallback(
    async (orgId: string) => {
      const next = orgs.find((o) => o.orgId === orgId);
      if (!next) return;
      await saveOrg(orgId);
      setCurrent(next);
      setNotice(undefined);
    },
    [orgs],
  );

  const handleError = useCallback(
    (e: unknown) => {
      if (!isNotMember(e)) return false;
      const name = currentRef.current?.orgName;
      void saveOrg(null).then(() => refresh());
      setCurrent(null);
      setNotice(`You’re no longer a member of ${name ?? 'that organizer account'}. Ask the account owner if you need access again.`);
      return true;
    },
    [refresh],
  );

  const leave = useCallback(
    async (orgId: string) => {
      await api.leaveOrg(orgId);
      if (api.orgId === orgId) await saveOrg(null);
      await refresh();
    },
    [refresh],
  );

  const value = useMemo<OrgState>(
    () => ({
      orgs,
      current,
      ready,
      notice,
      dismissNotice: () => setNotice(undefined),
      refresh,
      switchOrg,
      leave,
      handleError,
      can: (p) => !!current?.permissions.includes(p),
      isDoorStaff: current?.role === 'box_office',
    }),
    [orgs, current, ready, notice, refresh, switchOrg, leave, handleError],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useOrg() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useOrg outside OrgProvider');
  return v;
}
