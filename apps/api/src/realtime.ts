import { randomBytes } from 'node:crypto';
import { ApiGatewayManagementApiClient, GoneException, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import type { RealtimeEvent } from '@starticks/shared';
import type { Store } from './store/types';

/** Delivers one event to one connection. Returns false when the connection is gone (it is then forgotten). */
export interface RealtimeSender {
  send(connectionId: string, event: RealtimeEvent): Promise<boolean>;
}

/** Production: API Gateway WebSocket management API (https://{api}.execute-api.{region}.amazonaws.com/{stage}). */
export class ApiGatewaySender implements RealtimeSender {
  private client: ApiGatewayManagementApiClient;
  constructor(endpoint: string) {
    this.client = new ApiGatewayManagementApiClient({ endpoint });
  }
  async send(connectionId: string, event: RealtimeEvent) {
    try {
      await this.client.send(new PostToConnectionCommand({ ConnectionId: connectionId, Data: new TextEncoder().encode(JSON.stringify(event)) }));
      return true;
    } catch (err) {
      if (err instanceof GoneException || (err as { name?: string }).name === 'GoneException') return false;
      console.error('realtime send failed', err instanceof Error ? err.message : err);
      return true; // transient: keep the connection
    }
  }
}

/** Local dev + tests: connections are callbacks registered by the dev WebSocket server (or a test). */
export class MemorySender implements RealtimeSender {
  sockets = new Map<string, (data: string) => void>();
  sent: { connectionId: string; event: RealtimeEvent }[] = [];
  async send(connectionId: string, event: RealtimeEvent) {
    this.sent.push({ connectionId, event });
    const s = this.sockets.get(connectionId);
    if (!s) return false;
    s(JSON.stringify(event));
    return true;
  }
}

export interface Realtime {
  toUser(userId: string, event: RealtimeEvent): Promise<void>;
  toAgents(event: RealtimeEvent): Promise<void>;
}

/** Fan-out helper. Never throws: realtime is a nicety on top of the REST API, which stays the source of truth. */
export function createRealtime(store: Store, sender?: RealtimeSender): Realtime {
  const deliver = async (conns: { connectionId: string }[], event: RealtimeEvent) => {
    if (!sender) return;
    await Promise.all(
      conns.map(async (c) => {
        if (!(await sender.send(c.connectionId, event))) await store.deleteConnection(c.connectionId).catch(() => undefined);
      }),
    );
  };
  return {
    async toUser(userId, event) {
      try {
        await deliver(await store.listUserConnections(userId), event);
      } catch (err) {
        console.error('realtime toUser failed', err);
      }
    },
    async toAgents(event) {
      try {
        await deliver(await store.listAgentConnections(), event);
      } catch (err) {
        console.error('realtime toAgents failed', err);
      }
    },
  };
}

/* ------------------------------------------------------------- Connection tickets */

interface WsTicket {
  userId: string;
  agent: boolean;
  expiresAt: number;
}
const ticketKey = (t: string) => `wsticket#${t}`;

/** Single-use, 60-second ticket so the session token never appears in a WebSocket URL (URLs end up in logs). */
export async function issueSocketTicket(store: Store, userId: string, agent: boolean, now = Date.now()): Promise<string> {
  const ticket = randomBytes(24).toString('hex');
  await store.putMeta<WsTicket>(ticketKey(ticket), { userId, agent, expiresAt: now + 60_000 });
  return ticket;
}

/* ------------------------------------------------------------- Socket routes */

export interface SocketEvent {
  route: '$connect' | '$disconnect' | '$default' | string;
  connectionId: string;
  ticket?: string;
  body?: string | null;
}

/** API Gateway allows 2 h per connection; clients reconnect before then. */
const CONNECTION_TTL_S = 2 * 60 * 60 + 300;

export async function handleSocket(e: SocketEvent, deps: { store: Store; sender: RealtimeSender; now?: () => number }): Promise<{ statusCode: number }> {
  const { store, sender } = deps;
  const now = deps.now ?? Date.now;
  if (e.route === '$connect') {
    if (!e.ticket || !/^[a-f0-9]{48}$/.test(e.ticket)) return { statusCode: 401 };
    const t = await store.getMeta<WsTicket>(ticketKey(e.ticket));
    if (!t) return { statusCode: 401 };
    await store.deleteMeta(ticketKey(e.ticket)); // single use
    if (t.expiresAt < now()) return { statusCode: 401 };
    const user = await store.getUser(t.userId);
    if (!user || user.suspended) return { statusCode: 403 };
    await store.putConnection({
      connectionId: e.connectionId,
      userId: t.userId,
      agent: t.agent && user.role === 'admin',
      connectedAt: new Date(now()).toISOString(),
      ttl: Math.floor(now() / 1000) + CONNECTION_TTL_S,
    });
    return { statusCode: 200 };
  }
  if (e.route === '$disconnect') {
    await store.deleteConnection(e.connectionId);
    return { statusCode: 200 };
  }

  // $default: small client → server messages.
  let msg: { action?: string; ticketId?: string } = {};
  try {
    msg = JSON.parse(e.body ?? '{}');
  } catch {
    return { statusCode: 400 };
  }
  const conn = await store.getConnection(e.connectionId);
  if (!conn) return { statusCode: 410 };
  if (msg.action === 'ping') {
    await sender.send(e.connectionId, { type: 'pong' });
    return { statusCode: 200 };
  }
  if (msg.action === 'typing' && typeof msg.ticketId === 'string') {
    const ticket = await store.getSupportTicket(msg.ticketId);
    if (!ticket) return { statusCode: 404 };
    const rt = createRealtime(store, sender);
    if (conn.agent) {
      await rt.toUser(ticket.userId, { type: 'support.typing', ticketId: ticket.id, name: 'Starticks support', role: 'agent' });
    } else if (ticket.userId === conn.userId) {
      await rt.toAgents({ type: 'support.typing', ticketId: ticket.id, name: ticket.userName, role: 'user' });
    }
    return { statusCode: 200 };
  }
  return { statusCode: 200 };
}
