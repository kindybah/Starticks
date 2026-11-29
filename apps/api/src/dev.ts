import { serve } from '@hono/node-server';
import { createApp } from './app';
import { Tokens } from './auth';
import { MemoryMedia } from './media';
import { DEMO, seed } from './seed';
import { MemoryStore } from './store/memory';

const port = Number(process.env.PORT ?? 4000);
const store = new MemoryStore();
await seed(store);

const app = createApp({
  store,
  tokens: new Tokens(process.env.JWT_SECRET ?? 'dev-only-secret-change-me-0123456789abcdef'),
  media: new MemoryMedia(`http://localhost:${port}`),
});

serve({ fetch: app.fetch, port }, () => {
  console.log(`Starticks API (in-memory, demo data) → http://localhost:${port}/api/health`);
  console.log(`  attendee:  ${DEMO.attendee.email} / ${DEMO.attendee.password}`);
  console.log(`  organizer: ${DEMO.organizer.email} / ${DEMO.organizer.password}`);
});
