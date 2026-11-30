import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { connectRealtime, type RealtimeConnection, type VerificationQueueRow } from '@starticks/client';
import type { RealtimeEvent, SupportTicket } from '@starticks/shared';
import { api } from './api';
import { awaitingReview } from './pages/ads/common';
import { t } from './i18n';

export type LiveStatus = 'connecting' | 'live' | 'offline';
type Listener = (e: RealtimeEvent) => void;

interface LiveState {
  /** Socket state: 'live' = pushed updates; otherwise the console polls every 15 s. */
  status: LiveStatus;
  /** Every support request (all statuses), newest activity first. null until the first load. */
  tickets: SupportTicket[] | null;
  ticketsError: Error | null;
  reloadTickets: () => Promise<void>;
  /** Replaces one request in the shared list (after a reply or a status change). */
  upsertTicket: (t: SupportTicket) => void;
  /** Pending organizer verifications (for the sidebar badge and Overview). */
  pendingVerifications: VerificationQueueRow[] | null;
  reloadVerifications: () => Promise<void>;
  /** ticketId → { name, until } while a customer is typing. */
  typing: Record<string, { name: string; until: number }>;
  /** Sends "agent is typing" to the customer (throttled by the client). */
  sendTyping: (ticketId: string) => void;
  /** Ads work waiting on admins (creative review, settlements). null until the first load. */
  adsAttention: { review: number; settlements: number } | null;
  reloadAds: () => Promise<void>;
  /** Raw realtime events (messages, notifications). Returns an unsubscribe function. */
  subscribe: (fn: Listener) => () => void;
}

const Ctx = createContext<LiveState>(null!);
export const useLive = () => useContext(Ctx);

const BASE_TITLE = 'Starticks Admin';
const POLL_MS = 15_000;
const TYPING_MS = 6_000;
const ADS_POLL_MS = 60_000;

const byActivity = (a: SupportTicket, b: SupportTicket) => b.lastMessageAt.localeCompare(a.lastMessageAt);

/** One agent WebSocket for the whole console, plus the shared support list and queue counts. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null);
  const [ticketsError, setTicketsError] = useState<Error | null>(null);
  const [pendingVerifications, setPending] = useState<VerificationQueueRow[] | null>(null);
  const [typing, setTyping] = useState<LiveState['typing']>({});
  const [adsAttention, setAdsAttention] = useState<LiveState['adsAttention']>(null);
  const listeners = useRef(new Set<Listener>());
  const conn = useRef<RealtimeConnection | null>(null);

  const upsertTicket = useCallback((t: SupportTicket) => {
    setTickets((list) => {
      if (!list) return list;
      const prev = list.find((x) => x.id === t.id);
      // Ignore stale copies (events can arrive out of order with REST responses).
      if (prev && prev.updatedAt > t.updatedAt) return list;
      return [t, ...list.filter((x) => x.id !== t.id)].sort(byActivity);
    });
  }, []);

  const reloadTickets = useCallback(async () => {
    try {
      const list = await api.admin.supportTickets();
      setTickets([...list].sort(byActivity));
      setTicketsError(null);
    } catch (e) {
      setTicketsError(e as Error);
    }
  }, []);

  const reloadVerifications = useCallback(async () => {
    try {
      setPending(await api.admin.verifications('pending'));
    } catch {
      /* keep the last count; the next poll retries */
    }
  }, []);

  const reloadAds = useCallback(async () => {
    try {
      const [campaigns, settlements] = await Promise.all([api.admin.ads.campaigns(), api.admin.ads.settlements()]);
      setAdsAttention({ review: campaigns.filter(awaitingReview).length, settlements: settlements.filter((s) => !s.settledAt).length });
    } catch {
      /* Ads may be switched off (404); keep the last value */
    }
  }, []);

  useEffect(() => {
    void reloadTickets();
    void reloadVerifications();
    void reloadAds();
  }, [reloadTickets, reloadVerifications, reloadAds]);

  // Ads queues have no realtime events; refresh them every minute while the tab is visible.
  useEffect(() => {
    const id = window.setInterval(() => document.visibilityState === 'visible' && void reloadAds(), ADS_POLL_MS);
    return () => window.clearInterval(id);
  }, [reloadAds]);

  // Socket
  useEffect(() => {
    const c = connectRealtime({
      getTicket: () => api.realtimeTicket(true),
      onStatus: setStatus,
      onEvent: (e) => {
        if (e.type === 'support.message' || e.type === 'support.ticket') {
          upsertTicket(e.ticket);
          if (e.type === 'support.message' && e.message.role === 'user')
            setTyping((t) => {
              if (!t[e.ticketId]) return t;
              const { [e.ticketId]: _gone, ...rest } = t;
              return rest;
            });
        } else if (e.type === 'support.typing' && e.role === 'user') {
          setTyping((t) => ({ ...t, [e.ticketId]: { name: e.name, until: Date.now() + TYPING_MS } }));
        } else if (e.type === 'notification') {
          // Verification submissions arrive as notifications; refresh the queue count.
          void reloadVerifications();
        }
        for (const fn of listeners.current) fn(e);
      },
    });
    conn.current = c;
    return () => {
      c.close();
      conn.current = null;
    };
  }, [upsertTicket, reloadVerifications]);

  // Catch up whenever the socket (re)connects, and poll while it's down. Keyed on a boolean so reconnect attempts
  // (connecting → offline → connecting…) don't keep restarting the 15 s timer.
  const isLive = status === 'live';
  useEffect(() => {
    if (isLive) {
      void reloadTickets();
      return;
    }
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void reloadTickets();
      void reloadVerifications();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [isLive, reloadTickets, reloadVerifications]);

  // Expire typing indicators.
  useEffect(() => {
    const keys = Object.keys(typing);
    if (!keys.length) return;
    const next = Math.min(...keys.map((k) => typing[k]!.until));
    const id = window.setTimeout(() => setTyping((t) => Object.fromEntries(Object.entries(t).filter(([, v]) => v.until > Date.now()))), Math.max(50, next - Date.now()));
    return () => window.clearTimeout(id);
  }, [typing]);

  // Unread count in the tab title.
  const unread = useMemo(() => (tickets ?? []).filter((t) => t.unreadByAgent > 0).length, [tickets]);
  useEffect(() => {
    document.title = unread ? `(${unread}) ${BASE_TITLE}` : BASE_TITLE;
  }, [unread]);
  useEffect(() => () => void (document.title = BASE_TITLE), []);

  const subscribe = useCallback((fn: Listener) => {
    listeners.current.add(fn);
    return () => void listeners.current.delete(fn);
  }, []);
  const sendTyping = useCallback((id: string) => conn.current?.typing(id), []);

  const value = useMemo<LiveState>(
    () => ({ status, tickets, ticketsError, reloadTickets, upsertTicket, pendingVerifications, reloadVerifications, adsAttention, reloadAds, typing, sendTyping, subscribe }),
    [status, tickets, ticketsError, reloadTickets, upsertTicket, pendingVerifications, reloadVerifications, adsAttention, reloadAds, typing, sendTyping, subscribe],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function LivePill({ className = '' }: { className?: string }) {
  const { status } = useLive();
  const live = status === 'live';
  return (
    <span className={`livepill ${live ? 'livepill--on' : 'livepill--off'} ${className}`} role="status" title={live ? t('live.updatesArriveInstantly') : t('live.checkingUpdatesEvery15')}>
      <span className="livepill__dot" aria-hidden="true" />
      {live ? t('live.live') : t('live.reconnecting')}
    </span>
  );
}
