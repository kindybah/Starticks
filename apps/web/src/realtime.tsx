import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { connectRealtime, type RealtimeConnection } from '@starticks/client';
import type { RealtimeEvent } from '@starticks/shared';
import { useT, useToast } from '@starticks/ui';
import { api } from './api';
import { useAuth } from './auth';
import { useNotificationCenter } from './notifications';

export type RealtimeStatus = 'off' | 'connecting' | 'live' | 'offline';
type Listener = (e: RealtimeEvent) => void;

interface RealtimeCtx {
  /** 'off' when signed out; 'live' while the socket is open. Poll whenever it isn't 'live'. */
  status: RealtimeStatus;
  /** Tell support you're typing on a request (throttled by the client to one frame every 3 s). */
  typing: (ticketId: string) => void;
  subscribe: (fn: Listener) => () => void;
  /** Unread support replies across the user's requests (header badge). */
  supportUnread: number;
  reloadSupportUnread: () => void;
}

const Ctx = createContext<RealtimeCtx | null>(null);

export function useRealtime() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useRealtime outside RealtimeProvider');
  return v;
}

/** Runs `handler` for every realtime event while the component is mounted (latest handler, no resubscribe). */
export function useRealtimeEvent(handler: Listener) {
  const { subscribe } = useRealtime();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => subscribe((e) => ref.current(e)), [subscribe]);
}

/**
 * One WebSocket per tab, shared by the whole app (support chat, notification bell, support badges).
 * Opens when someone signs in and closes on sign-out. The REST API stays the source of truth: callers poll
 * while `status` isn't 'live'.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id;
  const [status, setStatus] = useState<RealtimeStatus>('off');
  const conn = useRef<RealtimeConnection | null>(null);
  const listeners = useRef(new Set<Listener>());
  const notifications = useNotificationCenter();
  const refreshRef = useRef(notifications.refresh);
  refreshRef.current = notifications.refresh;
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  useEffect(() => {
    if (!userId) {
      setStatus('off');
      return;
    }
    const c = connectRealtime({
      getTicket: () => api.realtimeTicket(),
      onStatus: (s) => setStatus(s),
      onEvent: (e) => {
        if (e.type === 'notification') {
          void refreshRef.current();
          // The support chat already shows its own replies live; don't toast over it.
          const onThisThread = e.link === '/support' && location.pathname.startsWith('/support/');
          if (!onThisThread && (!e.app || e.app === 'web')) toastRef.current(e.title, 'info');
        }
        for (const l of listeners.current) l(e);
      },
    });
    conn.current = c;
    return () => {
      c.close();
      conn.current = null;
    };
  }, [userId]);

  const live = status === 'live';
  // Support badge: refetched on any support event, and slowly polled while the socket is down.
  const [supportUnread, setSupportUnread] = useState(0);
  const reloadSupportUnread = useCallback(() => {
    if (!api.token) return;
    api.supportTickets().then((list) => setSupportUnread(list.reduce((n, t) => n + t.unreadByUser, 0)), () => {});
  }, []);
  useEffect(() => {
    if (!userId) return setSupportUnread(0);
    reloadSupportUnread();
    if (live) return;
    const id = setInterval(() => document.visibilityState === 'visible' && reloadSupportUnread(), 60_000);
    return () => clearInterval(id);
  }, [userId, live, reloadSupportUnread]);
  useEffect(() => {
    const fn: Listener = (e) => {
      if (e.type === 'support.message' || e.type === 'support.ticket') reloadSupportUnread();
    };
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, [reloadSupportUnread]);

  const typing = useCallback((ticketId: string) => conn.current?.typing(ticketId), []);
  const subscribe = useCallback((fn: Listener) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  const value = useMemo(
    () => ({ status, typing, subscribe, supportUnread, reloadSupportUnread }),
    [status, typing, subscribe, supportUnread, reloadSupportUnread],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Small "Live" / "Reconnecting…" pill. */
export function LiveIndicator({ status }: { status: RealtimeStatus }) {
  const t = useT();
  if (status === 'off') return null;
  const live = status === 'live';
  return (
    <span className={`live-pill${live ? ' live-pill--on' : ''}`} role="status">
      <span className="live-pill__dot" aria-hidden="true" />
      {live ? t('live.on') : t('live.reconnecting')}
    </span>
  );
}
