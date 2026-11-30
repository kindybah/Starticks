import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { connectRealtime, type RealtimeConnection } from '@starticks/client';
import type { RealtimeEvent } from '@starticks/shared';
import { api } from './api';
import { useAuth } from './auth';

export type RealtimeStatus = 'connecting' | 'live' | 'offline';
type Listener = (e: RealtimeEvent) => void;

interface RealtimeState {
  status: RealtimeStatus;
  subscribe: (fn: Listener) => () => void;
  /** Tells support the organizer is typing on a request (throttled by the connection). */
  typing: (ticketId: string) => void;
}

const Ctx = createContext<RealtimeState>({ status: 'offline', subscribe: () => () => {}, typing: () => {} });

/**
 * One WebSocket for the whole app (support chat, live notifications, verification updates). The REST API stays
 * the source of truth: screens poll while `status` isn't 'live'.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user, refresh } = useAuth();
  const [status, setStatus] = useState<RealtimeStatus>('connecting');
  const listeners = useRef(new Set<Listener>());
  const conn = useRef<RealtimeConnection | null>(null);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    if (!user?.id) return;
    const c = connectRealtime({
      getTicket: () => api.realtimeTicket(),
      onStatus: setStatus,
      onEvent: (e) => {
        // Verification decisions change what the organizer can do (publish, banners, sidebar), so re-read /me.
        if (e.type === 'notification' && /verif/i.test(`${e.title} ${e.link ?? ''}`)) void refreshRef.current().catch(() => undefined);
        for (const l of listeners.current) l(e);
      },
    });
    conn.current = c;
    return () => {
      c.close();
      conn.current = null;
    };
  }, [user?.id]);

  const subscribe = useCallback((fn: Listener) => {
    listeners.current.add(fn);
    return () => void listeners.current.delete(fn);
  }, []);
  const typing = useCallback((ticketId: string) => conn.current?.typing(ticketId), []);
  const value = useMemo(() => ({ status, subscribe, typing }), [status, subscribe, typing]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useRealtime = () => useContext(Ctx);

/** Runs `fn` for every realtime event while the component is mounted (always the latest `fn`). */
export function useRealtimeEvent(fn: Listener) {
  const { subscribe } = useRealtime();
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => subscribe((e) => ref.current(e)), [subscribe]);
}
