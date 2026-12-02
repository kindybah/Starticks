import { serve } from '@hono/node-server';
import { createApp } from './app';
import { Tokens } from './auth';
import { MemoryMailer } from './email';
import { FakePayments, StripePayments } from './payments';
import { MemoryMedia } from './media';
import { DEMO_ACCOUNTS, DEV_DEMO_PASSWORD, seedDemo } from './seed';
import { MemoryStore } from './store/memory';
import { MemorySender, handleSocket } from './realtime';
import { WebSocketServer } from 'ws';
import { randomUUID } from 'node:crypto';

const port = Number(process.env.PORT ?? 4000);
const store = new MemoryStore();
await seedDemo(store, { password: DEV_DEMO_PASSWORD });

// Local stand-in for the API Gateway WebSocket API (same routes, same auth ticket).
const wsPort = Number(process.env.WS_PORT ?? port + 1);
const sender = new MemorySender();
const wss = new WebSocketServer({ port: wsPort });
wss.on('connection', async (socket, req) => {
  const connectionId = randomUUID();
  const ticket = new URL(req.url ?? '/', 'http://x').searchParams.get('ticket') ?? undefined;
  const r = await handleSocket({ route: '$connect', connectionId, ticket }, { store, sender });
  if (r.statusCode !== 200) return socket.close(4401, 'Unauthorized');
  sender.sockets.set(connectionId, (data) => socket.send(data));
  socket.on('message', (data) => void handleSocket({ route: '$default', connectionId, body: data.toString() }, { store, sender }));
  socket.on('close', () => {
    sender.sockets.delete(connectionId);
    void handleSocket({ route: '$disconnect', connectionId }, { store, sender });
  });
});

function realStripe() {
  const key = process.env.STRIPE_DEV_SECRET_KEY;
  const pk = process.env.STRIPE_PUBLISHABLE_KEY;
  if (!key) return new FakePayments(`http://localhost:${port}/api`);
  if (!/^(sk|rk)_test_/.test(key) || !/^pk_test_/.test(pk ?? '')) throw new Error('Local real-Stripe mode is test-only: use sk_/rk_test_ and pk_test_ keys');
  console.log('Payments: real Stripe TEST mode');
  return new StripePayments(async () => key, async () => process.env.STRIPE_DEV_WEBHOOK_SECRET ?? 'whsec_unused_locally', 'test', { publishableKey: pk });
}

const app = createApp({
  store,
  tokens: new Tokens(process.env.JWT_SECRET ?? 'dev-only-secret-change-me-0123456789abcdef'),
  media: new MemoryMedia(`http://localhost:${port}`, { strictDocs: true }),
  demoPassword: async () => DEV_DEMO_PASSWORD,
  // Local: emails (incl. verification codes) are printed to this console instead of being sent.
  mailer: new MemoryMailer(true),
  // Local: "Stripe Checkout" is a pretend page served by this API (Pay / Cancel buttons).
  // Opt-in real Stripe TEST mode (end-to-end checks): STRIPE_DEV_SECRET_KEY=sk_test_… STRIPE_PUBLISHABLE_KEY=pk_test_…
  // Webhooks don't reach localhost, so orders confirm through the return page's status poll.
  payments: realStripe(),
  realtimeSender: sender,
  realtimeUrl: `ws://localhost:${wsPort}`,
  emailContext: { site: process.env.SITE_URL ?? 'http://localhost:5173', api: `http://localhost:${port}/api` },
});

// Local stand-in for the scheduled ads worker (production: EventBridge every minute).
setInterval(() => void app.ads.tick().catch((e) => console.error('ads worker', e)), 15_000);
setInterval(() => void app.sweepExpiredHolds().catch((e) => console.error('hold sweep', e)), 60_000);
setInterval(() => void app.runPayouts().catch((e) => console.error('payout worker', e)), 60_000);

serve({ fetch: app.fetch, port }, () => {
  console.log(`Starticks API (in-memory, demo data) → http://localhost:${port}/api/health · realtime ws://localhost:${wsPort}`);
  for (const [role, a] of Object.entries(DEMO_ACCOUNTS)) console.log(`  ${role.padEnd(9)} ${a.email} / ${DEV_DEMO_PASSWORD}`);
});
