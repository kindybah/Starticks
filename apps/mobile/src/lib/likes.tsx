import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';
import { useAuth } from './auth';

interface Likes {
  ids: Set<string>;
  toggle: (eventId: string) => void;
  version: number;
}
const Ctx = createContext<Likes>({ ids: new Set(), toggle: () => {}, version: 0 });

/** Liked event ids shared by every card; optimistic toggles; logged-out taps open the login sheet. */
export function LikesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [ids, setIds] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!user) return setIds(new Set());
    api.likes().then((r) => setIds(new Set(r.ids)), () => {});
  }, [user]);

  const toggle = useCallback(
    (eventId: string) => {
      if (!user) return router.push('/login');
      const liked = ids.has(eventId);
      const next = new Set(ids);
      if (liked) next.delete(eventId);
      else next.add(eventId);
      setIds(next);
      (liked ? api.unlike(eventId) : api.like(eventId)).then(
        () => setVersion((v) => v + 1),
        () => setIds(ids), // roll back on failure
      );
    },
    [ids, user],
  );

  const value = useMemo(() => ({ ids, toggle, version }), [ids, toggle, version]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useLikes = () => useContext(Ctx);
