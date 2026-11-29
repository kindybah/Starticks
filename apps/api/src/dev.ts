import { serve } from '@hono/node-server';
import { createApp } from './app';
import { Tokens } from './auth';
import { MemoryMedia } from './media';
import { DEMO_ACCOUNTS, DEV_DEMO_PASSWORD, seedDemo } from './seed';
import { MemoryStore } from './store/memory';

const port = Number(process.env.PORT ?? 4000);
const store = new MemoryStore();
await seedDemo(store, { password: DEV_DEMO_PASSWORD });

const app = createApp({
  store,
  tokens: new Tokens(process.env.JWT_SECRET ?? 'dev-only-secret-change-me-0123456789abcdef'),
  media: new MemoryMedia(`http://localhost:${port}`),
  demoPassword: async () => DEV_DEMO_PASSWORD,
});

serve({ fetch: app.fetch, port }, () => {
  console.log(`Starticks API (in-memory, demo data) → http://localhost:${port}/api/health`);
  for (const [role, a] of Object.entries(DEMO_ACCOUNTS)) console.log(`  ${role.padEnd(9)} ${a.email} / ${DEV_DEMO_PASSWORD}`);
});
