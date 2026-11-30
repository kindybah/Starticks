import { useEffect, useState } from 'react';
import type { User } from '@starticks/shared';
import { api } from './api';
import { useAuth } from './auth';
import { useOrg } from './org';

/**
 * The organizer account the pages should describe: the signed-in user when they're working in their own account,
 * otherwise the organization they're acting for (team admins). `isOwn` tells callers whether saving may update the
 * signed-in user's session data.
 */
export function useOrgAccount(): { account: User | null; isOwn: boolean; setAccount: (u: User) => void } {
  const { user, setUser } = useAuth();
  const { current } = useOrg();
  const isOwn = !current || current.orgId === user?.id;
  const [other, setOther] = useState<User | null>(null);
  useEffect(() => {
    if (isOwn || !current) return setOther(null);
    let live = true;
    api.organizer.account().then((u) => live && setOther(u), () => live && setOther(null));
    return () => {
      live = false;
    };
  }, [isOwn, current?.orgId]);
  return {
    account: isOwn ? user : other,
    isOwn,
    setAccount: (u: User) => (isOwn ? setUser(u) : setOther(u)),
  };
}
