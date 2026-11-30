import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { connectRealtime, type RealtimeConnection } from '@starticks/client';
import type { RealtimeEvent } from '@starticks/shared';
import { api } from './api';
import { useAuth } from './auth';
import { useNotifications } from './notifications';

export type RealtimeStatus = 'off' | 'connecting' | 'live' | 'offline';
type Listener = (e: RealtimeEvent) => void;

interface RealtimeCtx {
  /** 'off' when signed out or in the background; 'live' while the socket is open. Poll whenever it isn't 'live'. */
  status: RealtimeStatus;
  /** Tells support you're typing on a request (the client throttles to one frame every 3 s). */
  typing: (ticketId: string) => void;
  subscribe: (fn: Listener) => () => void;
  /** Unread support replies across all of the user's requests. */
  supportUnread: number;
  refreshSupportUnread: () => void;
}

const Ctx = createContext<RealtimeCtx>({
  status: 'off',
  typing: () => {},
  subscribe: () => () => {},
  supportUnread: 0,
  refreshSupportUnread: () => {},
});

export const useRealtime = () => useContext(Ctx);

/** Runs `handler` for every realtime event while mounted (always the latest handler, no resubscribe). */
export function useRealtimeEvent(handler: Listener) {
  const { subscribe } = useRealtime();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => subscribe((e) => ref.current(e)), [subscribe]);
}

/** Calls `fn` whenever the app comes back to the foreground. */
export function useOnForeground(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let prev = AppState.currentState as AppStateStatus | null;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && prev !== 'active') ref.current();
      prev = s;
    });
    return () => sub.remove();
  }, []);
}

/**
 * One WebSocket for the whole app (support chat, notification bell, support badge). It opens while someone is
 * signed in and the app is in the foreground, closes on sign-out or when the app goes to the background, and
 * reconnects on return. The REST API stays the source of truth: screens poll while `status` isn't 'live'.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id;
  const { setUnread, refreshCount } = useNotifications();
  const [status, setStatus] = useState<RealtimeStatus>('off');
  const [active, setActive] = useState(AppState.currentState !== 'background');
  const [supportUnread, setSupportUnread] = useState(0);
  const conn = useRef<RealtimeConnection | null>(null);
  const listeners = useRef(new Set<Listener>());
  const notif = useRef({ setUnread, refreshCount });
  notif.current = { setUnread, refreshCount };

  const refreshSupportUnread = useCallback(() => {
    if (!api.token) return setSupportUnread(0);
    api.supportTickets().then(
      (list) => setSupportUnread(list.reduce((n, t) => n + (t.unreadByUser || 0), 0)),
      () => {},
    );
  }, []);

  useEffect(() => {
    // iOS passes through 'inactive' briefly (app switcher, Control Centre): keep the socket for that.
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setActive(true);
      else if (s === 'background') setActive(false);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!userId || !active) {
      setStatus('off');
      if (!userId) setSupportUnread(0);
      return;
    }
    refreshSupportUnread();
    const c = connectRealtime({
      getTicket: () => api.realtimeTicket(),
      onStatus: (s) => setStatus(s),
      onEvent: (e) => {
        if (e.type === 'notification') {
          // Instant bell update; the count in the event is authoritative, a refetch keeps it honest.
          if (typeof e.unread === 'number') notif.current.setUnread(e.unread);
          else void notif.current.refreshCount();
        }
        if (e.type === 'support.message' || e.type === 'support.ticket') refreshSupportUnread();
        for (const l of listeners.current) l(e);
      },
    });
    conn.current = c;
    return () => {
      c.close();
      conn.current = null;
    };
  }, [userId, active, refreshSupportUnread]);

  // Fallback while the socket is down: refresh the support badge every minute (the bell has its own 60 s poll).
  const live = status === 'live';
  useEffect(() => {
    if (!userId || !active || live) return;
    const t = setInterval(refreshSupportUnread, 60_000);
    return () => clearInterval(t);
  }, [userId, active, live, refreshSupportUnread]);

  const typing = useCallback((ticketId: string) => conn.current?.typing(ticketId), []);
  const subscribe = useCallback((fn: Listener) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  const value = useMemo(
    () => ({ status, typing, subscribe, supportUnread, refreshSupportUnread }),
    [status, typing, subscribe, supportUnread, refreshSupportUnread],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
