import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SupportTicket } from '@starticks/shared';
import { api } from './api';
import { useRealtime, useRealtimeEvent } from './realtime';

interface SupportState {
  tickets: SupportTicket[] | null;
  error: boolean;
  /** Replies from Starticks the organizer hasn't read yet (sidebar badge). */
  unread: number;
  reload: () => Promise<void>;
  upsert: (t: SupportTicket) => void;
  /** The request on screen right now: its replies never count as unread. */
  setViewing: (id: string | null) => void;
}

const Ctx = createContext<SupportState>(null!);
export const useSupport = () => useContext(Ctx);

export function SupportProvider({ children }: { children: ReactNode }) {
  const { status } = useRealtime();
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null);
  const [error, setError] = useState(false);
  const viewing = useRef<string | null>(null);

  const clean = (t: SupportTicket) => (t.id === viewing.current && t.unreadByUser ? { ...t, unreadByUser: 0 } : t);

  const reload = useCallback(async () => {
    try {
      const list = await api.supportTickets();
      setTickets(list.map(clean));
      setError(false);
    } catch {
      setError(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const upsert = useCallback((t: SupportTicket) => {
    setTickets((xs) => {
      const next = clean(t);
      if (!xs) return [next];
      return xs.some((x) => x.id === t.id) ? xs.map((x) => (x.id === t.id ? next : x)) : [next, ...xs];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setViewing = useCallback((id: string | null) => {
    viewing.current = id;
    if (id) setTickets((xs) => xs?.map((x) => (x.id === id && x.unreadByUser ? { ...x, unreadByUser: 0 } : x)) ?? xs);
  }, []);

  useEffect(() => {
    void reload();
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reload]);

  // Without a live socket, check for replies now and then so the badge stays honest.
  const live = status === 'live';
  useEffect(() => {
    if (live) {
      void reload(); // catch up on anything missed while reconnecting
      return;
    }
    const id = window.setInterval(() => document.visibilityState === 'visible' && void reload(), 30_000);
    return () => window.clearInterval(id);
  }, [live, reload]);

  useRealtimeEvent((e) => {
    if (e.type === 'support.message' || e.type === 'support.ticket') upsert(e.ticket);
  });

  const unread = (tickets ?? []).reduce((n, t) => n + (t.unreadByUser || 0), 0);
  const value = useMemo(() => ({ tickets, error, unread, reload, upsert, setViewing }), [tickets, error, unread, reload, upsert, setViewing]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
