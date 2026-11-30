import { createHash, randomBytes } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { AcceptInviteInput, ORG_ROLES, ROLE_PERMISSIONS, TeamInviteInput, TeamMemberPatch, roleLabel, type AppNotification, type NotificationKind, type OrgMembership, type TeamMember } from '@starticks/shared';
import type { Env, OrgContext } from './app';
import { teamInviteEmail, type EmailContext, type EmailMessage } from './email';
import { ApiError, body, parse } from './http';
import { newId } from './ids';
import type { Store, StoredUser } from './store/types';

type C = Context<Env>;

export interface TeamDeps {
  store: Store;
  now: () => Date;
  emailContext: EmailContext;
  requireUser: (c: C) => StoredUser;
  requireOrganizer: (c: C) => StoredUser;
  orgCtx: (c: C) => OrgContext | null;
  notify: (userId: string, kind: NotificationKind, title: string, body: string, link?: string, app?: AppNotification['app']) => Promise<void>;
  sendEmail: (to: string, msg: Omit<EmailMessage, 'to'>) => Promise<void>;
}

const INVITE_DAYS = 14;
const tokenKey = (token: string) => `teaminvite#${createHash('sha256').update(token).digest('hex')}`;
interface InviteRecord {
  orgId: string;
  memberId: string;
  expiresAt: string;
  /** Must match the member's current nonce: resending an invite invalidates older links. */
  nonce: string;
}

/** Organizer team members: invites by email, roles, event-scoped door staff, and switching organizations. */
export function registerTeam(app: Hono<Env>, d: TeamDeps) {
  const { store, now, requireUser, requireOrganizer, orgCtx, notify, sendEmail, emailContext } = d;
  const iso = () => now().toISOString();
  const organizerSite = emailContext.site.startsWith('http://localhost') ? 'http://localhost:5174' : emailContext.site.replace('://', '://organizer.');

  const issueInvite = async (org: StoredUser, m: TeamMember, inviter: StoredUser) => {
    const token = randomBytes(24).toString('hex');
    const nonce = randomBytes(8).toString('hex');
    await store.putTeamMember({ ...m, inviteNonce: nonce });
    await store.putMeta<InviteRecord>(tokenKey(token), { orgId: org.id, memberId: m.id, expiresAt: m.expiresAt, nonce });
    const link = `${organizerSite}/join?token=${token}`;
    await sendEmail(m.email, teamInviteEmail(emailContext, { orgName: org.organizerName!, inviter: inviter.name, roleLabel: roleLabel(m.role), link, expiresAt: m.expiresAt }));
    const existing = await store.getUserByEmail(m.email);
    if (existing) await notify(existing.id, 'team_invite', `Join ${org.organizerName}`, `${inviter.name} invited you as ${roleLabel(m.role)}.`, `/join?token=${token}`, 'organizer');
    return token;
  };

  /** Members can't manage people with more access than themselves, and only owners manage admins. */
  const canManage = (ctx: OrgContext, role: TeamMember['role']) => ctx.role === 'owner' || (ctx.role === 'admin' && role !== 'admin');

  app.get('/organizer/team', async (c) => {
    const org = requireOrganizer(c);
    const members = await store.listTeamMembers(org.id);
    return c.json({
      owner: { id: org.id, name: org.name, email: org.email, avatarUrl: org.avatarUrl },
      members: members.map(({ inviteNonce: _n, ...m }) => ({ ...m, expired: m.status === 'invited' && m.expiresAt < iso() })),
      roles: ORG_ROLES,
      permissions: ROLE_PERMISSIONS,
      you: { role: orgCtx(c)!.role, userId: orgCtx(c)!.actor.id },
    });
  });

  app.post('/organizer/team/invites', async (c) => {
    const org = requireOrganizer(c);
    const ctx = orgCtx(c)!;
    const input = parse(TeamInviteInput, await body(c));
    if (!canManage(ctx, input.role)) throw new ApiError(403, 'Only the owner can add admins');
    if (input.email === org.email) throw new ApiError(400, 'That’s the owner’s email', { email: 'Already the owner' });
    const members = await store.listTeamMembers(org.id);
    if (members.some((m) => m.email === input.email)) throw new ApiError(409, 'That person is already on your team or invited', { email: 'Already on the team' });
    if (members.length >= 50) throw new ApiError(400, 'Teams can have up to 50 members');
    if (input.eventIds.length) {
      if (input.role !== 'box_office') throw new ApiError(400, 'Only door staff can be limited to specific events');
      const own = new Set((await store.listOrganizerEvents(org.id)).map((e) => e.id));
      if (input.eventIds.some((id) => !own.has(id))) throw new ApiError(400, 'Pick events from your account');
    }
    const m: TeamMember = { id: newId(), orgId: org.id, email: input.email, role: input.role, eventIds: input.eventIds, status: 'invited', invitedBy: ctx.actor.email, invitedAt: iso(), expiresAt: new Date(now().getTime() + INVITE_DAYS * 86_400_000).toISOString() };
    await store.putTeamMember(m);
    await issueInvite(org, m, ctx.actor);
    return c.json(m, 201);
  });

  app.post('/organizer/team/:id/resend', async (c) => {
    const org = requireOrganizer(c);
    const m = await store.getTeamMember(org.id, c.req.param('id'));
    if (!m || m.status !== 'invited') throw new ApiError(404, 'Invite not found');
    if (!canManage(orgCtx(c)!, m.role)) throw new ApiError(403, 'Only the owner can manage admins');
    const next = { ...m, expiresAt: new Date(now().getTime() + INVITE_DAYS * 86_400_000).toISOString() };
    await store.putTeamMember(next);
    await issueInvite(org, next, orgCtx(c)!.actor);
    return c.json(next);
  });

  app.patch('/organizer/team/:id', async (c) => {
    const org = requireOrganizer(c);
    const ctx = orgCtx(c)!;
    const patch = parse(TeamMemberPatch, await body(c));
    const m = await store.getTeamMember(org.id, c.req.param('id'));
    if (!m) throw new ApiError(404, 'Team member not found');
    if (m.userId === ctx.actor.id) throw new ApiError(400, 'You can’t change your own role');
    if (!canManage(ctx, m.role) || (patch.role && !canManage(ctx, patch.role))) throw new ApiError(403, 'Only the owner can manage admins');
    const role = patch.role ?? m.role;
    const eventIds = role === 'box_office' ? (patch.eventIds ?? m.eventIds) : [];
    if (eventIds.length) {
      const own = new Set((await store.listOrganizerEvents(org.id)).map((e) => e.id));
      if (eventIds.some((id) => !own.has(id))) throw new ApiError(400, 'Pick events from your account');
    }
    const next: TeamMember = { ...m, role, eventIds };
    await store.putTeamMember(next);
    if (m.userId && role !== m.role) await notify(m.userId, 'team_joined', `Your role at ${org.organizerName} changed`, `You’re now ${roleLabel(role)}.`, '/', 'organizer');
    return c.json(next);
  });

  app.delete('/organizer/team/:id', async (c) => {
    const org = requireOrganizer(c);
    const ctx = orgCtx(c)!;
    const m = await store.getTeamMember(org.id, c.req.param('id'));
    if (!m) throw new ApiError(404, 'Team member not found');
    if (!canManage(ctx, m.role)) throw new ApiError(403, 'Only the owner can remove admins');
    await store.deleteTeamMember(org.id, m.id);
    return c.json({ deleted: true });
  });

  /* ---------------------------------------------------------------- Invitee side */

  const readInvite = async (token: string) => {
    const rec = await store.getMeta<InviteRecord>(tokenKey(token));
    const m = rec ? await store.getTeamMember(rec.orgId, rec.memberId) : null;
    const org = rec ? await store.getUser(rec.orgId) : null;
    if (!rec || !m || !org?.organizerName || m.status !== 'invited' || (m.inviteNonce && rec.nonce !== m.inviteNonce)) throw new ApiError(404, 'This invite isn’t valid any more. Ask for a new one.');
    return { rec, m, org };
  };

  /** Invite preview (who invited you, to what, as which role). */
  app.get('/team/invites/:token', async (c) => {
    const { m, org } = await readInvite(c.req.param('token'));
    return c.json({ orgName: org.organizerName, orgLogoUrl: org.organizerProfile?.logoUrl, role: m.role, roleLabel: roleLabel(m.role), email: m.email, expired: m.expiresAt < iso(), invitedBy: m.invitedBy });
  });

  app.post('/team/accept', async (c) => {
    const u = requireUser(c);
    const { token } = parse(AcceptInviteInput, await body(c));
    const { rec, m, org } = await readInvite(token);
    if (m.expiresAt < iso()) throw new ApiError(410, 'This invite has expired. Ask for a new one.');
    // Invites are personal: only the invited address can accept.
    if (u.email.toLowerCase() !== m.email.toLowerCase()) throw new ApiError(403, `This invite is for ${m.email}. Sign in with that email to accept.`, { email: 'mismatch' });
    if (u.id === org.id) throw new ApiError(400, 'You already own this account');
    if (u.emailVerified === false) throw new ApiError(403, 'Confirm your email first: enter the 6-digit code we sent you.', { email: 'unverified' });
    const next: TeamMember = { ...m, status: 'active', userId: u.id, name: u.name, acceptedAt: iso(), inviteNonce: undefined };
    await store.putTeamMember(next);
    await store.deleteMeta(tokenKey(token));
    void rec;
    await notify(org.id, 'team_joined', `${u.name} joined your team`, `${u.name} is now ${roleLabel(m.role)}.`, '/team', 'organizer');
    const membership: OrgMembership = { orgId: org.id, orgName: org.organizerName!, logoUrl: org.organizerProfile?.logoUrl, role: m.role, permissions: ROLE_PERMISSIONS[m.role], eventIds: m.eventIds.length ? m.eventIds : undefined };
    return c.json(membership);
  });

  /** Organizations the signed-in user can act for: their own (if they're an organizer) plus team memberships. */
  app.get('/me/orgs', async (c) => {
    const u = requireUser(c);
    const out: OrgMembership[] = [];
    if (u.organizerName) out.push({ orgId: u.id, orgName: u.organizerName, logoUrl: u.organizerProfile?.logoUrl, role: 'owner', permissions: ROLE_PERMISSIONS.owner });
    for (const m of await store.listUserMemberships(u.id)) {
      const org = await store.getUser(m.orgId);
      if (!org?.organizerName || org.suspended) continue;
      out.push({ orgId: org.id, orgName: org.organizerName, logoUrl: org.organizerProfile?.logoUrl, role: m.role, permissions: ROLE_PERMISSIONS[m.role], eventIds: m.eventIds.length ? m.eventIds : undefined });
    }
    return c.json(out);
  });

  app.post('/me/orgs/:orgId/leave', async (c) => {
    const u = requireUser(c);
    const m = (await store.listUserMemberships(u.id)).find((x) => x.orgId === c.req.param('orgId'));
    if (!m) throw new ApiError(404, 'You’re not on that team');
    await store.deleteTeamMember(m.orgId, m.id);
    return c.json({ left: true });
  });
}
