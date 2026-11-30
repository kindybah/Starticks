import type { RealtimeEvent } from '@starticks/shared';

export interface RealtimeOptions {
  /** Fetches a single-use ticket (client.realtimeTicket). url null = realtime is off on this server. */
  getTicket: () => Promise<{ url: string | null; ticket: string | null }>;
  onEvent: (e: RealtimeEvent) => void;
  /** 'live' while the socket is open; 'offline' otherwise (callers should poll then). */
  onStatus?: (s: 'connecting' | 'live' | 'offline') => void;
}

export interface RealtimeConnection {
  /** Tell support you're typing (throttled to one message per 3 s). */
  typing(ticketId: string): void;
  close(): void;
  readonly live: boolean;
}

/**
 * Keeps one WebSocket open with automatic reconnect (exponential backoff up to 30 s), a keep-alive ping every
 * 5 minutes (API Gateway drops idle sockets after 10) and a planned reconnect before the 2-hour limit.
 * Works in browsers and React Native (both have a global WebSocket). The REST API stays the source of truth:
 * when `live` is false, poll.
 */
export function connectRealtime(opts: RealtimeOptions): RealtimeConnection {
  let ws: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let live = false;
  let ping: ReturnType<typeof setInterval> | undefined;
  let recycle: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let lastTyping = 0;

  const status = (s: 'connecting' | 'live' | 'offline') => {
    live = s === 'live';
    opts.onStatus?.(s);
  };
  const cleanup = () => {
    clearInterval(ping);
    clearTimeout(recycle);
  };
  const schedule = () => {
    if (closed) return;
    const delay = Math.min(30_000, 1000 * 2 ** attempt) + Math.random() * 500;
    attempt++;
    retry = setTimeout(open, delay);
  };

  async function open() {
    if (closed) return;
    status('connecting');
    let t: { url: string | null; ticket: string | null };
    try {
      t = await opts.getTicket();
    } catch {
      status('offline');
      return schedule();
    }
    if (!t.url || !t.ticket) return status('offline'); // realtime disabled: stay on polling
    if (closed) return;
    const socket = new WebSocket(`${t.url}?ticket=${encodeURIComponent(t.ticket)}`);
    ws = socket;
    socket.onopen = () => {
      attempt = 0;
      status('live');
      ping = setInterval(() => socket.readyState === 1 && socket.send(JSON.stringify({ action: 'ping' })), 5 * 60_000);
      recycle = setTimeout(() => socket.close(), 110 * 60_000); // reconnect before API Gateway's 2 h cap
    };
    socket.onmessage = (m) => {
      try {
        const e = JSON.parse(typeof m.data === 'string' ? m.data : '') as RealtimeEvent;
        if (e && e.type !== 'pong') opts.onEvent(e);
      } catch {
        /* ignore malformed frames */
      }
    };
    socket.onclose = () => {
      cleanup();
      if (ws === socket) ws = null;
      status('offline');
      schedule();
    };
    socket.onerror = () => socket.close();
  }

  void open();
  return {
    typing(ticketId: string) {
      const n = Date.now();
      if (!ws || ws.readyState !== 1 || n - lastTyping < 3000) return;
      lastTyping = n;
      ws.send(JSON.stringify({ action: 'typing', ticketId }));
    },
    close() {
      closed = true;
      clearTimeout(retry);
      cleanup();
      ws?.close();
      ws = null;
    },
    get live() {
      return live;
    },
  };
}
