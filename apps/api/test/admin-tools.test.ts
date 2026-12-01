import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { Tokens } from '../src/auth';
import { MemoryMailer } from '../src/email';
import { FakePayments } from '../src/payments';
import { MemoryMedia } from '../src/media';
import { MemoryStore } from '../src/store/memory';

let app: ReturnType<typeof createApp>;
let store: MemoryStore;
let mailer: MemoryMailer;
let clock = new Date('2027-03-01T15:00:00Z');
const D = 86_400_000;

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const res = await app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) }, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function signup(email: string, organizerName?: string, verify = true) {
  const r = await call('POST', '/auth/signup', { body: { name: 'Test Person', email, password: 'password123', organizerName } });
  if (r.status !== 201) return { status: r.status, token: '', id: '' };
  if (verify) {
    const code = [...mailer.sent].reverse().find((m) => m.to === email && m.tag === 'verify_email')!.subject.slice(0, 6);
    await call('POST', '/auth/verify-email', { token: r.json.token, body: { code } });
  }
  return { status: 201, token: r.json.token as string, id: r.json.user.id as string };
}
const login = async (email: string, password: string) => call('POST', '/auth/login', { body: { email, password } });

beforeEach(() => {
  clock = new Date('2027-03-01T15:00:00Z');
  store = new MemoryStore();
  mailer = new MemoryMailer();
  app = createApp({ store, tokens: new Tokens('x'.repeat(40)), media: new MemoryMedia('http://localhost'), mailer, payments: new FakePayments(), organizerVerification: false, now: () => clock });
});

async function admin() {
  const a = await signup('admin@example.com');
  await store.updateUser(a.id, { role: 'admin' });
  return a;
}

describe('admin account management', () => {
  it('edits name and email, sets a password (signing the person out), sends reset codes and deletes accounts', async () => {
    const a = await admin();
    const u = await signup('ana@example.com');
    await signup('taken@example.com');
    expect((await call('PATCH', `/admin/users/${u.id}`, { token: u.token, body: { name: 'X' } })).status).toBe(403);
    expect((await call('PATCH', `/admin/users/${u.id}`, { token: a.token, body: { email: 'taken@example.com' } })).status).toBe(409);
    const p = await call('PATCH', `/admin/users/${u.id}`, { token: a.token, body: { name: 'Ana Diallo', email: 'Ana.New@example.com', emailVerified: true } });
    expect(p.json).toMatchObject({ name: 'Ana Diallo', email: 'ana.new@example.com', emailVerified: true });
    expect((await login('ana@example.com', 'password123')).status).toBe(401);
    expect((await login('ana.new@example.com', 'password123')).status).toBe(200);

    expect((await call('POST', `/admin/users/${u.id}/password`, { token: a.token, body: { password: 'short' } })).status).toBe(400);
    expect((await call('POST', `/admin/users/${u.id}/password`, { token: a.token, body: { password: 'brand-new-pass' } })).json).toMatchObject({ updated: true, signedOut: true });
    expect((await call('GET', '/me', { token: u.token })).status).toBe(401); // old session revoked
    expect((await login('ana.new@example.com', 'brand-new-pass')).status).toBe(200);
    expect((await call('POST', `/admin/users/${u.id}/password`, { token: a.token, body: { sendResetEmail: true } })).json.sent).toBe(true);
    expect(mailer.sent.some((m) => m.to === 'ana.new@example.com' && m.tag === 'password_reset')).toBe(true);

    expect((await call('DELETE', `/admin/users/${a.id}`, { token: a.token })).status).toBe(400);
    expect((await call('DELETE', `/admin/users/${u.id}`, { token: a.token })).json.deleted).toBe(true);
    expect((await login('ana.new@example.com', 'brand-new-pass')).status).toBe(401);
  });
});

describe('feature switches', () => {
  it('turns features off and on, enforced by the API', async () => {
    const a = await admin();
    expect((await call('GET', '/features')).json).toMatchObject({ signups: true, guestCheckout: true, maintenance: false });
    expect((await call('PUT', '/admin/features', { token: a.token, body: { signups: false, sellingFast: false } })).json).toMatchObject({ signups: false, sellingFast: false });
    expect((await signup('new@example.com')).status).toBe(403);
    expect((await call('GET', '/events/trending')).json.events).toEqual([]);
    await call('PUT', '/admin/features', { token: a.token, body: { signups: true } });
    expect((await signup('new@example.com')).status).toBe(201);

    // Maintenance: non-admins can browse but not change things; admins can.
    const u = await signup('user@example.com');
    await call('PUT', '/admin/features', { token: a.token, body: { maintenance: true } });
    expect((await call('GET', '/events')).status).toBe(200);
    expect((await call('PUT', '/me/preferences', { token: u.token, body: { theme: 'dark' } })).status).toBe(503);
    expect((await login('user@example.com', 'password123')).status).toBe(200);
    expect((await call('PUT', '/me/preferences', { token: a.token, body: { theme: 'dark' } })).status).toBe(200);
    expect((await call('PUT', '/admin/features', { token: a.token, body: { maintenance: false } })).status).toBe(200);
    expect((await call('PUT', '/me/preferences', { token: u.token, body: { theme: 'dark' } })).status).toBe(200);
  });
});

describe('data purge', () => {
  it('previews, then removes only old, non-financial data', async () => {
    const a = await admin();
    const ghost = await signup('ghost@example.com', undefined, false); // never verified
    const fresh = await signup('fresh@example.com', undefined, false);
    await store.updateUser(ghost.id, {} as never);
    (await store.getUser(ghost.id))!.createdAt; // created at `clock`
    clock = new Date(clock.getTime() + 120 * D);
    // 'fresh' signs up later and must survive.
    const late = await signup('late@example.com', undefined, false);
    const preview = await call('POST', '/admin/purge', { token: a.token, body: { targets: ['unverifiedAccounts', 'readNotifications'], olderThanDays: 90 } });
    expect(preview.json.dryRun).toBe(true);
    expect(preview.json.counts.unverifiedAccounts).toBe(2); // ghost + fresh (both 120 days old)
    expect(await store.getUser(ghost.id)).not.toBeNull();
    const run = await call('POST', '/admin/purge', { token: a.token, body: { targets: ['unverifiedAccounts'], olderThanDays: 90, confirm: true } });
    expect(run.json).toMatchObject({ dryRun: false, counts: { unverifiedAccounts: 2 } });
    expect(await store.getUser(ghost.id)).toBeNull();
    expect(await store.getUser(fresh.id)).toBeNull();
    expect(await store.getUser(late.id)).not.toBeNull();
    expect(await store.getUser(a.id)).not.toBeNull();
    expect((await call('POST', '/admin/purge', { token: late.token, body: { targets: ['demo'] } })).status).toBe(403);
  });
});
