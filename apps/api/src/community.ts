import type { Context, Hono } from 'hono';
import { z } from 'zod';
import {
  ALLOWED_DOC_TYPES,
  CreateSupportTicketInput,
  REPORT_REASONS,
  ReportInput,
  HelpArticleInput,
  HelpFeedbackInput,
  OrganizerProfileInput,
  ProfileInput,
  RatingInput,
  RatingReplyInput,
  SatisfactionInput,
  SavedReplyInput,
  SupportMessageInput,
  SupportTicketPatch,
  VERIFICATION_DOC_TYPES,
  VerificationDecisionInput,
  VerificationDraftInput,
  VerificationInput,
  EMPTY_RATING,
  slugify,
  summarizeRatings,
  type AdminVerificationDetail,
  type AppNotification,
  type DocRef,
  type HelpArticle,
  type NotificationKind,
  type OrganizerCard,
  type OrganizerRating,
  type OrganizerVerification,
  type PublicEvent,
  type PublicOrganizer,
  type RatingSummary,
  type SavedReply,
  type SupportMessage,
  type SupportTicket,
  type User,
  type VerificationDocType,
  type VerificationStatus,
} from '@starticks/shared';
import { supportReplyEmail, verificationApprovedEmail, verificationRejectedEmail, type EmailContext, type EmailMessage } from './email';
import { DEFAULT_HELP_ARTICLES, DEFAULT_SAVED_REPLIES } from './help-defaults';
import { ApiError, body, parse } from './http';
import { newId } from './ids';
import { issueSocketTicket, type Realtime } from './realtime';
import { ALLOWED_IMAGE_TYPES, type Media, type Store, type StoredEvent, type StoredUser } from './store/types';

type Env = import('./app').Env;
type C = Context<Env>;

export interface CommunityDeps {
  store: Store;
  media: Media;
  now: () => Date;
  realtime: Realtime;
  realtimeUrl?: string;
  emailContext: EmailContext;
  requireUser: (c: C) => StoredUser;
  requireOrganizer: (c: C) => StoredUser;
  requireAdmin: (c: C) => StoredUser;
  notify: (userId: string, kind: NotificationKind, title: string, body: string, link?: string, app?: AppNotification['app']) => Promise<void>;
  sendEmail: (to: string, msg: Omit<EmailMessage, 'to'>) => Promise<void>;
  toUser: (u: StoredUser) => User;
  toPublic: (e: StoredEvent) => PublicEvent;
  /** Throws 403 when an admin has switched the feature off. */
  requireFeature?: (id: 'reviews' | 'supportChat', message: string) => Promise<void>;
}

const SAVED_REPLIES_KEY = 'support-saved-replies';
const HELP_SEEDED_KEY = 'help-seeded';

/** Profiles, organizer pages, follows, ratings, verification, support and the help centre. */
export function registerCommunity(app: Hono<Env>, d: CommunityDeps) {
  const { store, media, now, realtime, notify, sendEmail, toUser, toPublic, requireUser, requireOrganizer, requireAdmin, emailContext } = d;
  const iso = () => now().toISOString();
  const verificationStatus = (u: StoredUser): VerificationStatus => (u.isDemo ? 'approved' : (u.organizerVerification ?? 'unverified'));
  const admins = async () => (await store.listUsers()).filter((u) => u.role === 'admin' && !u.suspended);

  /* ================================================================ Profile */

  app.patch('/me/profile', async (c) => {
    const u = requireUser(c);
    const { name, ...profile } = parse(ProfileInput, await body(c));
    await store.updateUser(u.id, { name, profile });
    return c.json(toUser((await store.getUser(u.id))!));
  });

  /** Avatar / organizer logo uploads for any signed-in user (public images, 5 MB). */
  app.post('/me/uploads', async (c) => {
    requireUser(c);
    const { contentType } = parse(z.object({ contentType: z.string() }), await body(c));
    if (!ALLOWED_IMAGE_TYPES[contentType]) throw new ApiError(400, 'Use a JPG, PNG or WebP image');
    return c.json(await media.createUpload(contentType));
  });

  /** The organizer account being acted for (differs from /me when a team admin works in someone else's account). */
  app.get('/organizer/account', (c) => c.json(toUser(requireOrganizer(c))));

  app.put('/organizer/profile', async (c) => {
    const u = requireOrganizer(c);
    const { organizerName, ...organizerProfile } = parse(OrganizerProfileInput, await body(c));
    await store.updateUser(u.id, { organizerName, organizerProfile });
    // Event pages show the organizer name; keep them in step when it changes.
    if (organizerName !== u.organizerName)
      for (const e of await store.listOrganizerEvents(u.id))
        await store.replaceEvent({ ...e, organizerName, version: e.version + 1, updatedAt: iso() }).catch(() => undefined);
    return c.json(toUser((await store.getUser(u.id))!));
  });

  /* ======================================================= Organizer pages */

  const ratingSummary = async (organizerId: string): Promise<RatingSummary> => summarizeRatings(await store.listRatings(organizerId));
  const isLive = (e: StoredEvent) => e.status === 'published' && Date.parse(e.endsAt) >= now().getTime();

  const organizerOr404 = async (id: string) => {
    const u = await store.getUser(id);
    if (!u || !u.organizerName || u.suspended) throw new ApiError(404, 'Organizer not found');
    return u;
  };

  const card = async (u: StoredUser): Promise<OrganizerCard> => {
    const [followers, rating, events] = await Promise.all([store.countFollowers(u.id), ratingSummary(u.id), store.listOrganizerEvents(u.id)]);
    return {
      id: u.id,
      name: u.organizerName!,
      logoUrl: u.organizerProfile?.logoUrl,
      city: u.organizerProfile?.city,
      verified: verificationStatus(u) === 'approved',
      followers,
      rating,
      upcomingEvents: events.filter(isLive).length,
    };
  };

  /** Events by this organizer that the user held a ticket for and that have started (eligible to rate). */
  const attendedEvents = async (userId: string, organizerId: string) => {
    const orders = (await store.listUserOrders(userId)).filter((o) => o.status === 'paid' || o.status === undefined);
    const out: StoredEvent[] = [];
    const seen = new Set<string>();
    for (const o of orders) {
      if (seen.has(o.eventId)) continue;
      seen.add(o.eventId);
      const e = await store.getEvent(o.eventId);
      if (e && e.organizerId === organizerId && Date.parse(e.startsAt) <= now().getTime()) out.push(e);
    }
    return out.sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  };

  app.get('/organizers', async (c) => {
    const q = c.req.query('q')?.trim().toLowerCase();
    const orgs = (await store.listUsers()).filter((u) => u.organizerName && !u.suspended && (!q || u.organizerName.toLowerCase().includes(q)));
    const cards = await Promise.all(orgs.map(card));
    cards.sort((a, b) => Number(b.verified) - Number(a.verified) || b.upcomingEvents - a.upcomingEvents || b.followers - a.followers);
    return c.json(cards.filter((x) => q || x.upcomingEvents > 0).slice(0, 30));
  });

  app.get('/organizers/:id', async (c) => {
    const u = await organizerOr404(c.req.param('id'));
    const viewer = c.get('user');
    const [cardInfo, events] = await Promise.all([card(u), store.listOrganizerEvents(u.id)]);
    const published = events.filter((e) => e.status === 'published');
    const upcoming = published.filter(isLive).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const past = published.filter((e) => !isLive(e)).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
    const organizer: PublicOrganizer = {
      ...(u.organizerProfile ?? {}),
      id: u.id,
      name: u.organizerName!,
      verified: cardInfo.verified,
      followers: cardInfo.followers,
      rating: cardInfo.rating,
      eventsHosted: past.length,
      memberSince: u.createdAt,
    };
    if (viewer) {
      const [following, attended, myRating] = await Promise.all([
        store.listFollowing(viewer.id).then((ids) => ids.includes(u.id)),
        viewer.id === u.id ? Promise.resolve([]) : attendedEvents(viewer.id, u.id),
        store.getRating(u.id, viewer.id),
      ]);
      organizer.viewer = { following, canRate: attended.length > 0, myRating: myRating ?? undefined };
    }
    return c.json({ organizer, upcoming: upcoming.map(toPublic), past: past.slice(0, 12).map(toPublic) });
  });

  /* ================================================================ Follows */

  app.get('/me/following', async (c) => {
    const u = requireUser(c);
    const ids = await store.listFollowing(u.id);
    const orgs = (await Promise.all(ids.map((id) => store.getUser(id)))).filter((x): x is StoredUser => !!x && !!x.organizerName && !x.suspended);
    return c.json(await Promise.all(orgs.map(card)));
  });

  app.put('/me/following/:id', async (c) => {
    const u = requireUser(c);
    const org = await organizerOr404(c.req.param('id'));
    if (org.id === u.id) throw new ApiError(400, 'You can’t follow yourself');
    const already = (await store.listFollowing(u.id)).includes(org.id);
    if (!already) {
      await store.setFollow(u.id, org.id, true, iso());
      await notify(org.id, 'new_follower', 'New follower', `${u.name} now follows ${org.organizerName}.`, '/', 'organizer');
    }
    return c.json({ following: true, followers: await store.countFollowers(org.id) });
  });

  app.delete('/me/following/:id', async (c) => {
    const u = requireUser(c);
    await store.setFollow(u.id, c.req.param('id'), false, iso());
    return c.json({ following: false, followers: await store.countFollowers(c.req.param('id')) });
  });

  /* ================================================================ Ratings */

  app.get('/organizers/:id/ratings', async (c) => {
    const u = await organizerOr404(c.req.param('id'));
    const all = await store.listRatings(u.id);
    return c.json({ summary: summarizeRatings(all), items: all.filter((r) => !r.hidden).slice(0, 100) });
  });

  app.put('/organizers/:id/rating', async (c) => {
    await d.requireFeature?.('reviews', 'Reviews are paused right now.');
    const me = requireUser(c);
    const org = await organizerOr404(c.req.param('id'));
    if (org.id === me.id) throw new ApiError(400, 'You can’t rate your own events');
    const input = parse(RatingInput, await body(c));
    const attended = await attendedEvents(me.id, org.id);
    if (!attended.length) throw new ApiError(403, 'You can rate an organizer after attending one of their events.');
    const event = (input.eventId && attended.find((e) => e.id === input.eventId)) || attended[0]!;
    const prev = await store.getRating(org.id, me.id);
    const rating: OrganizerRating = {
      organizerId: org.id,
      userId: me.id,
      userName: me.name,
      userAvatarUrl: me.avatarUrl,
      stars: input.stars,
      comment: input.comment,
      eventId: event.id,
      eventTitle: event.title,
      reply: prev?.reply,
      hidden: prev?.hidden,
      createdAt: prev?.createdAt ?? iso(),
      updatedAt: iso(),
    };
    await store.putRating(rating);
    if (!prev) await notify(org.id, 'new_rating', `New ${'★'.repeat(input.stars)} rating`, `${me.name} rated ${event.title}${input.comment ? `: “${input.comment.slice(0, 80)}”` : ''}`, '/reviews', 'organizer');
    return c.json({ rating, summary: await ratingSummary(org.id) });
  });

  app.delete('/organizers/:id/rating', async (c) => {
    const me = requireUser(c);
    await store.deleteRating(c.req.param('id'), me.id);
    return c.json({ deleted: true, summary: await ratingSummary(c.req.param('id')) });
  });

  app.get('/organizer/ratings', async (c) => {
    const u = requireOrganizer(c);
    const all = await store.listRatings(u.id);
    return c.json({ summary: summarizeRatings(all), items: all });
  });

  app.post('/organizer/ratings/:userId/reply', async (c) => {
    const u = requireOrganizer(c);
    const { body: text } = parse(RatingReplyInput, await body(c));
    const r = await store.getRating(u.id, c.req.param('userId'));
    if (!r) throw new ApiError(404, 'Review not found');
    const next = { ...r, reply: { body: text, at: iso() } };
    await store.putRating(next);
    return c.json(next);
  });

  app.get('/admin/ratings', async (c) => {
    requireAdmin(c);
    const ratings = await store.listAllRatings();
    const names = new Map((await store.listUsers()).map((u) => [u.id, u.organizerName ?? u.name]));
    return c.json(ratings.slice(0, 500).map((r) => ({ ...r, organizerName: names.get(r.organizerId) ?? 'Unknown' })));
  });

  app.patch('/admin/ratings/:orgId/:userId', async (c) => {
    requireAdmin(c);
    const { hidden } = parse(z.object({ hidden: z.boolean() }), await body(c));
    const r = await store.getRating(c.req.param('orgId'), c.req.param('userId'));
    if (!r) throw new ApiError(404, 'Review not found');
    await store.putRating({ ...r, hidden: hidden || undefined });
    return c.json({ ...r, hidden: hidden || undefined });
  });

  app.delete('/admin/ratings/:orgId/:userId', async (c) => {
    requireAdmin(c);
    await store.deleteRating(c.req.param('orgId'), c.req.param('userId'));
    return c.json({ deleted: true });
  });

  /* ================================================== Organizer verification */

  const blankVerification = (u: StoredUser): OrganizerVerification => ({
    organizerId: u.id,
    organizerName: u.organizerName ?? u.name,
    status: verificationStatus(u),
    history: [],
    updatedAt: iso(),
  });
  const getOrBlank = async (u: StoredUser) => (await store.getVerification(u.id)) ?? blankVerification(u);
  const ownerView = (v: OrganizerVerification) => {
    const { internalNote: _n, ...rest } = v;
    return rest;
  };

  app.get('/organizer/verification', async (c) => {
    const u = requireOrganizer(c);
    return c.json(ownerView(await getOrBlank(u)));
  });

  /** Saves progress while the organizer fills in the form (no validation; submission validates). */
  app.put('/organizer/verification/draft', async (c) => {
    const u = requireOrganizer(c);
    const draft = parse(VerificationDraftInput, await body(c));
    const v = await getOrBlank(u);
    if (v.status === 'pending' || v.status === 'approved') throw new ApiError(409, v.status === 'pending' ? 'Your details are being reviewed' : 'You’re already verified');
    const docs = { ...(v.documents ?? {}) } as Record<string, DocRef>;
    for (const [k, ref] of Object.entries(draft.documents ?? {})) {
      if (!VERIFICATION_DOC_TYPES.some((t) => t.id === k)) continue;
      if (!ref) delete docs[k];
      else if (ref.key.startsWith(`verification/${u.id}/`)) docs[k] = { ...ref, uploadedAt: iso() };
    }
    const next: OrganizerVerification = {
      ...v,
      organizerName: u.organizerName!,
      business: (draft.business ?? v.business) as OrganizerVerification['business'],
      contact: (draft.contact ?? v.contact) as OrganizerVerification['contact'],
      documents: docs,
      updatedAt: iso(),
    };
    await store.putVerification(next);
    return c.json(ownerView(next));
  });

  app.post('/organizer/verification/uploads', async (c) => {
    const u = requireOrganizer(c);
    const { contentType } = parse(z.object({ contentType: z.string(), docType: z.string().optional() }), await body(c));
    if (!ALLOWED_DOC_TYPES[contentType]) throw new ApiError(400, 'Upload a PDF, JPG or PNG (10 MB max)');
    return c.json(await media.createDocUpload(u.id, contentType));
  });

  app.post('/organizer/verification/submit', async (c) => {
    const u = requireOrganizer(c);
    const input = parse(VerificationInput, await body(c));
    const v = await getOrBlank(u);
    if (v.status === 'pending') throw new ApiError(409, 'Your details are already being reviewed');
    if (v.status === 'approved') throw new ApiError(409, 'You’re already verified');
    const documents: Partial<Record<VerificationDocType, DocRef>> = {};
    for (const [k, ref] of Object.entries(input.documents) as [VerificationDocType, DocRef | undefined][]) {
      if (!ref) continue;
      if (!ref.key.startsWith(`verification/${u.id}/`)) throw new ApiError(400, 'Upload the document again', { [`documents.${k}`]: 'Upload it again' });
      if (!(await media.docExists(ref.key))) throw new ApiError(400, 'One of the documents didn’t finish uploading. Upload it again.', { [`documents.${k}`]: 'Upload it again' });
      documents[k] = { ...ref, uploadedAt: v.documents?.[k]?.key === ref.key ? v.documents[k]!.uploadedAt : iso() };
    }
    const next: OrganizerVerification = {
      ...v,
      organizerName: u.organizerName!,
      status: 'pending',
      business: input.business,
      contact: input.contact,
      documents,
      submittedAt: iso(),
      rejectionReason: undefined,
      history: [...v.history, { at: iso(), status: 'pending', by: u.email }],
      updatedAt: iso(),
    };
    await store.putVerification(next);
    await store.updateUser(u.id, { organizerVerification: 'pending' });
    await notify(u.id, 'verification_submitted', 'Verification submitted', 'Thanks! We review most organizers within 1–2 business days.', '/verification', 'organizer');
    for (const a of await admins())
      await notify(a.id, 'verification_submitted', 'Organizer to verify', `${u.organizerName} (${input.business.legalName}) submitted their documents.`, `/verifications/${u.id}`, 'admin');
    return c.json(ownerView(next));
  });

  app.get('/admin/verifications', async (c) => {
    requireAdmin(c);
    const status = c.req.query('status') as VerificationStatus | undefined;
    const list = await store.listVerifications(status && ['unverified', 'pending', 'approved', 'rejected'].includes(status) ? status : undefined);
    list.sort((a, b) => (b.submittedAt ?? b.updatedAt).localeCompare(a.submittedAt ?? a.updatedAt));
    // The queue only needs the summary; documents and IDs stay in the detail view.
    return c.json(
      list.map((v) => ({
        organizerId: v.organizerId,
        organizerName: v.organizerName,
        status: v.status,
        legalName: v.business?.legalName,
        entityType: v.business?.entityType,
        state: v.business?.address?.state,
        contactName: v.contact?.fullName,
        documents: Object.keys(v.documents ?? {}).length,
        submittedAt: v.submittedAt,
        reviewedAt: v.reviewedAt,
        updatedAt: v.updatedAt,
      })),
    );
  });

  app.get('/admin/verifications/:id', async (c) => {
    requireAdmin(c);
    const u = await store.getUser(c.req.param('id'));
    if (!u) throw new ApiError(404, 'Organizer not found');
    const v = await getOrBlank(u);
    const documentLinks: AdminVerificationDetail['documentLinks'] = {};
    for (const [k, ref] of Object.entries(v.documents ?? {}) as [VerificationDocType, DocRef][])
      documentLinks[k] = { url: await media.docUrl(ref.key, ref.name), name: ref.name, contentType: ref.contentType, size: ref.size };
    const detail: AdminVerificationDetail = {
      ...v,
      documentLinks,
      organizer: { id: u.id, name: u.organizerName ?? u.name, email: u.email, createdAt: u.createdAt, eventsCount: (await store.listOrganizerEvents(u.id)).length },
    };
    return c.json(detail);
  });

  app.post('/admin/verifications/:id/decision', async (c) => {
    const me = requireAdmin(c);
    const input = parse(VerificationDecisionInput, await body(c));
    const u = await store.getUser(c.req.param('id'));
    if (!u || !u.organizerName) throw new ApiError(404, 'Organizer not found');
    const v = await getOrBlank(u);
    if (input.decision === 'approve' && v.status !== 'pending' && !(v.documents && Object.keys(v.documents).length))
      throw new ApiError(400, 'This organizer hasn’t submitted documents yet');
    const status: VerificationStatus = input.decision === 'approve' ? 'approved' : 'rejected';
    const next: OrganizerVerification = {
      ...v,
      status,
      reviewedAt: iso(),
      reviewedBy: me.email,
      rejectionReason: input.decision === 'reject' ? input.reason : undefined,
      internalNote: input.internalNote ?? v.internalNote,
      history: [...v.history, { at: iso(), status, by: me.email, note: input.decision === 'reject' ? input.reason : input.internalNote }],
      updatedAt: iso(),
    };
    await store.putVerification(next);
    await store.updateUser(u.id, { organizerVerification: status });
    if (status === 'approved') {
      await notify(u.id, 'organizer_verified', 'You’re verified ✓', `${u.organizerName} can now publish events.`, '/events', 'organizer');
      await sendEmail(u.email, verificationApprovedEmail(emailContext, u.name, u.organizerName));
    } else {
      await notify(u.id, 'verification_rejected', 'Verification needs changes', input.decision === 'reject' ? input.reason : '', '/verification', 'organizer');
      await sendEmail(u.email, verificationRejectedEmail(emailContext, u.name, input.decision === 'reject' ? input.reason : ''));
    }
    return c.json(next);
  });

  /* ================================================================ Support */

  const ref = (id: string) => `ST-${id.slice(0, 6).toUpperCase()}`;
  const preview = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 140);
  const forCustomer = (m: SupportMessage[]) => m.filter((x) => !x.internal);

  const ownTicket = async (c: C, id: string) => {
    const u = requireUser(c);
    const t = await store.getSupportTicket(id);
    if (!t || t.userId !== u.id) throw new ApiError(404, 'Request not found');
    return { u, t };
  };
  const anyTicket = async (id: string) => {
    const t = await store.getSupportTicket(id);
    if (!t) throw new ApiError(404, 'Request not found');
    return t;
  };

  /** Saves a ticket and tells both sides (customer devices + every open agent console). */
  const publishTicket = async (t: SupportTicket, message?: SupportMessage) => {
    await store.putSupportTicket(t);
    if (message) {
      if (!message.internal) await realtime.toUser(t.userId, { type: 'support.message', ticketId: t.id, message, ticket: t });
      await realtime.toAgents({ type: 'support.message', ticketId: t.id, message, ticket: t });
    } else {
      await realtime.toUser(t.userId, { type: 'support.ticket', ticket: t });
      await realtime.toAgents({ type: 'support.ticket', ticket: t });
    }
  };

  app.post('/support/tickets', async (c) => {
    const u = requireUser(c);
    await d.requireFeature?.('supportChat', 'New support requests are paused right now. Email support@starticks.com and we’ll help.');
    const input = parse(CreateSupportTicketInput, await body(c));
    const open = (await store.listUserSupportTickets(u.id)).filter((t) => t.status !== 'resolved');
    if (open.length >= 10) throw new ApiError(429, 'You have 10 open requests. Reply on an existing one, and we’ll get back to you soon.');
    const id = newId();
    const at = iso();
    const message: SupportMessage = { id: newId(), ticketId: id, authorId: u.id, authorName: u.name, authorAvatarUrl: u.avatarUrl, role: 'user', body: input.message, createdAt: at };
    const t: SupportTicket = {
      id,
      ref: ref(id),
      userId: u.id,
      userName: u.name,
      userEmail: u.email,
      userAvatarUrl: u.avatarUrl,
      isOrganizer: !!u.organizerName,
      app: input.app,
      subject: input.subject,
      category: input.category,
      status: 'open',
      priority: input.category === 'payments' || input.category === 'payouts' ? 'high' : 'normal',
      orderId: input.orderId,
      eventId: input.eventId,
      lastMessageAt: at,
      lastMessagePreview: preview(input.message),
      lastMessageBy: 'user',
      unreadByUser: 0,
      unreadByAgent: 1,
      createdAt: at,
      updatedAt: at,
    };
    await store.putSupportMessage(message);
    await publishTicket(t, message);
    for (const a of await admins()) await notify(a.id, 'support_ticket', `New request ${t.ref}`, `${u.name}: ${t.subject}`, `/support/${t.id}`, 'admin');
    return c.json({ ticket: t, messages: [message] }, 201);
  });

  /**
   * Report an event, organizer or review (App Store guideline 1.2). Opens a high-priority "Reported content"
   * request in the admin support inbox, linked to the reporter so the team can follow up.
   */
  app.post('/reports', async (c) => {
    const u = requireUser(c);
    const input = parse(ReportInput, await body(c));
    const recent = (await store.listUserSupportTickets(u.id)).filter((t) => t.category === 'report' && Date.parse(t.createdAt) > Date.now() - 86_400_000);
    if (recent.length >= 20) throw new ApiError(429, 'You’ve sent a lot of reports today. Our team is reviewing them.');
    let label = input.targetId;
    let eventId: string | undefined;
    if (input.targetType === 'event') {
      const e = await store.getEvent(input.targetId);
      if (!e) throw new ApiError(404, 'Event not found');
      label = `${e.title} (${e.organizerName})`;
      eventId = e.id;
    } else {
      const orgId = input.targetType === 'review' ? input.targetId.split(':')[0]! : input.targetId;
      const org = await store.getUser(orgId);
      if (!org?.organizerName) throw new ApiError(404, 'Organizer not found');
      label = input.targetType === 'review' ? `a review on ${org.organizerName} (reviewer ${input.targetId.split(':')[1] ?? '?'})` : org.organizerName;
    }
    const reason = REPORT_REASONS.find((r) => r.id === input.reason)!.label;
    const id = newId();
    const at = iso();
    const text = `Reported ${input.targetType}: ${label}\nTarget id: ${input.targetId}\nReason: ${reason}${input.details ? `\n\n${input.details}` : ''}`;
    const message: SupportMessage = { id: newId(), ticketId: id, authorId: u.id, authorName: u.name, authorAvatarUrl: u.avatarUrl, role: 'user', body: text, createdAt: at };
    const t: SupportTicket = {
      id,
      ref: ref(id),
      userId: u.id,
      userName: u.name,
      userEmail: u.email,
      userAvatarUrl: u.avatarUrl,
      isOrganizer: !!u.organizerName,
      app: input.app,
      subject: `Report: ${label}`.slice(0, 120),
      category: 'report',
      status: 'open',
      priority: 'high',
      eventId,
      lastMessageAt: at,
      lastMessagePreview: preview(text),
      lastMessageBy: 'user',
      unreadByUser: 0,
      unreadByAgent: 1,
      createdAt: at,
      updatedAt: at,
    };
    await store.putSupportMessage(message);
    await publishTicket(t, message);
    for (const a of await admins()) await notify(a.id, 'support_ticket', `Content reported ${t.ref}`, `${reason}: ${label}`.slice(0, 140), `/support/${t.id}`, 'admin');
    return c.json({ ok: true, ref: t.ref }, 201);
  });

  /** Organizers this person has blocked: their events disappear from this person's feeds and search. */
  app.get('/me/blocks', async (c) => {
    const u = requireUser(c);
    const ids = u.blockedOrganizerIds ?? [];
    const users = await Promise.all(ids.map((id) => store.getUser(id)));
    return c.json(users.filter((x): x is StoredUser => !!x?.organizerName).map((x) => ({ id: x.id, name: x.organizerName!, logoUrl: x.organizerProfile?.logoUrl })));
  });
  app.put('/me/blocks/:organizerId', async (c) => {
    const u = requireUser(c);
    const id = c.req.param('organizerId');
    if (id === u.id) throw new ApiError(400, 'You can’t block yourself');
    const org = await store.getUser(id);
    if (!org?.organizerName) throw new ApiError(404, 'Organizer not found');
    const next = [...new Set([...(u.blockedOrganizerIds ?? []), id])].slice(-500);
    await store.updateUser(u.id, { blockedOrganizerIds: next });
    // Blocking also unfollows.
    await store.setFollow(u.id, id, false, iso()).catch(() => undefined);
    return c.json({ blocked: next });
  });
  app.delete('/me/blocks/:organizerId', async (c) => {
    const u = requireUser(c);
    const next = (u.blockedOrganizerIds ?? []).filter((x) => x !== c.req.param('organizerId'));
    await store.updateUser(u.id, { blockedOrganizerIds: next });
    return c.json({ blocked: next });
  });

  app.get('/support/tickets', async (c) => {
    const u = requireUser(c);
    return c.json(await store.listUserSupportTickets(u.id));
  });

  app.get('/support/tickets/:id', async (c) => {
    const { t } = await ownTicket(c, c.req.param('id'));
    return c.json({ ticket: t, messages: forCustomer(await store.listSupportMessages(t.id)) });
  });

  app.post('/support/tickets/:id/messages', async (c) => {
    const { u, t } = await ownTicket(c, c.req.param('id'));
    const { body: text } = parse(SupportMessageInput, await body(c));
    const at = iso();
    const message: SupportMessage = { id: newId(), ticketId: t.id, authorId: u.id, authorName: u.name, authorAvatarUrl: u.avatarUrl, role: 'user', body: text, createdAt: at };
    await store.putSupportMessage(message);
    const next: SupportTicket = { ...t, status: 'open', lastMessageAt: at, lastMessagePreview: preview(text), lastMessageBy: 'user', unreadByAgent: t.unreadByAgent + 1, unreadByUser: 0, updatedAt: at };
    await publishTicket(next, message);
    return c.json({ ticket: next, message }, 201);
  });

  app.post('/support/tickets/:id/read', async (c) => {
    const { t } = await ownTicket(c, c.req.param('id'));
    if (t.unreadByUser) await store.putSupportTicket({ ...t, unreadByUser: 0 });
    return c.json({ ok: true });
  });

  app.post('/support/tickets/:id/satisfaction', async (c) => {
    const { t } = await ownTicket(c, c.req.param('id'));
    const { rating } = parse(SatisfactionInput, await body(c));
    if (t.status !== 'resolved') throw new ApiError(400, 'You can rate support once your request is resolved');
    const next = { ...t, satisfaction: rating, updatedAt: iso() };
    await publishTicket(next);
    return c.json(next);
  });

  // ----- Agent console -----
  app.get('/admin/support/tickets', async (c) => {
    requireAdmin(c);
    const status = c.req.query('status') as SupportTicket['status'] | undefined;
    return c.json(await store.listSupportTickets(status && ['open', 'pending', 'resolved'].includes(status) ? status : undefined));
  });

  app.get('/admin/support/tickets/:id', async (c) => {
    requireAdmin(c);
    const t = await anyTicket(c.req.param('id'));
    const [messages, customer, orders] = await Promise.all([store.listSupportMessages(t.id), store.getUser(t.userId), store.listUserOrders(t.userId)]);
    const recent = await Promise.all(
      orders.slice(0, 5).map(async (o) => ({ id: o.id, eventId: o.eventId, eventTitle: (await store.getEvent(o.eventId))?.title ?? 'Deleted event', total: o.total, currency: o.currency, status: o.status ?? 'paid', createdAt: o.createdAt })),
    );
    return c.json({
      ticket: t,
      messages,
      customer: customer
        ? { ...toUser(customer), orders: recent, openTickets: (await store.listUserSupportTickets(customer.id)).filter((x) => x.status !== 'resolved').length }
        : null,
    });
  });

  app.post('/admin/support/tickets/:id/messages', async (c) => {
    const me = requireAdmin(c);
    const t = await anyTicket(c.req.param('id'));
    const { body: text, internal } = parse(SupportMessageInput, await body(c));
    const at = iso();
    const message: SupportMessage = {
      id: newId(),
      ticketId: t.id,
      authorId: me.id,
      authorName: me.name,
      authorAvatarUrl: me.avatarUrl,
      role: 'agent',
      body: text,
      internal: internal || undefined,
      createdAt: at,
    };
    await store.putSupportMessage(message);
    const next: SupportTicket = internal
      ? { ...t, updatedAt: at }
      : {
          ...t,
          status: 'pending',
          assigneeId: t.assigneeId ?? me.id,
          assigneeName: t.assigneeName ?? me.name,
          lastMessageAt: at,
          lastMessagePreview: preview(text),
          lastMessageBy: 'agent',
          unreadByUser: t.unreadByUser + 1,
          unreadByAgent: 0,
          updatedAt: at,
        };
    await publishTicket(next, message);
    if (!internal) {
      await notify(t.userId, 'support_reply', `Support replied · ${t.ref}`, preview(text), '/support', t.isOrganizer && t.app === 'organizer' ? 'organizer' : 'web');
      // Email only when the customer isn't connected right now (they'd see it live otherwise).
      if (!(await store.listUserConnections(t.userId)).length)
        await sendEmail(t.userEmail, supportReplyEmail(emailContext, { name: t.userName, ref: t.ref, subject: t.subject, preview: text, organizer: t.app === 'organizer' }));
    }
    return c.json({ ticket: next, message }, 201);
  });

  app.patch('/admin/support/tickets/:id', async (c) => {
    const me = requireAdmin(c);
    const t = await anyTicket(c.req.param('id'));
    const patch = parse(SupportTicketPatch, await body(c));
    const at = iso();
    let assignee: StoredUser | null = null;
    if (patch.assigneeId) {
      assignee = await store.getUser(patch.assigneeId);
      if (!assignee || assignee.role !== 'admin') throw new ApiError(400, 'Assign the request to an admin');
    }
    const next: SupportTicket = {
      ...t,
      status: patch.status ?? t.status,
      priority: patch.priority ?? t.priority,
      ...(patch.assigneeId !== undefined ? { assigneeId: assignee?.id, assigneeName: assignee?.name } : {}),
      updatedAt: at,
    };
    if (patch.status && patch.status !== t.status) {
      const label = patch.status === 'resolved' ? 'marked this request as resolved' : patch.status === 'open' ? 'reopened this request' : 'is waiting for your reply';
      const message: SupportMessage = { id: newId(), ticketId: t.id, authorId: me.id, authorName: 'Starticks', role: 'system', body: `${me.name} ${label}.`, createdAt: at };
      await store.putSupportMessage(message);
      await publishTicket(next, message);
    } else await publishTicket(next);
    return c.json(next);
  });

  app.post('/admin/support/tickets/:id/read', async (c) => {
    requireAdmin(c);
    const t = await anyTicket(c.req.param('id'));
    if (t.unreadByAgent) {
      const next = { ...t, unreadByAgent: 0 };
      await store.putSupportTicket(next);
      await realtime.toAgents({ type: 'support.ticket', ticket: next });
    }
    return c.json({ ok: true });
  });

  // ----- Saved replies (help templates for agents) -----
  const savedReplies = async (): Promise<SavedReply[]> => {
    const existing = await store.getMeta<SavedReply[]>(SAVED_REPLIES_KEY);
    if (existing) return existing;
    const seeded = DEFAULT_SAVED_REPLIES.map((r) => ({ ...r, id: newId(), updatedAt: iso() }));
    await store.putMeta(SAVED_REPLIES_KEY, seeded);
    return seeded;
  };
  app.get('/admin/support/replies', async (c) => {
    requireAdmin(c);
    return c.json(await savedReplies());
  });
  app.post('/admin/support/replies', async (c) => {
    requireAdmin(c);
    const input = parse(SavedReplyInput, await body(c));
    const list = await savedReplies();
    if (list.length >= 100) throw new ApiError(400, 'You can keep up to 100 saved replies');
    const r: SavedReply = { ...input, id: newId(), updatedAt: iso() };
    await store.putMeta(SAVED_REPLIES_KEY, [...list, r]);
    return c.json(r, 201);
  });
  app.put('/admin/support/replies/:id', async (c) => {
    requireAdmin(c);
    const input = parse(SavedReplyInput, await body(c));
    const list = await savedReplies();
    const i = list.findIndex((r) => r.id === c.req.param('id'));
    if (i < 0) throw new ApiError(404, 'Saved reply not found');
    list[i] = { ...input, id: list[i]!.id, updatedAt: iso() };
    await store.putMeta(SAVED_REPLIES_KEY, list);
    return c.json(list[i]);
  });
  app.delete('/admin/support/replies/:id', async (c) => {
    requireAdmin(c);
    await store.putMeta(SAVED_REPLIES_KEY, (await savedReplies()).filter((r) => r.id !== c.req.param('id')));
    return c.json({ deleted: true });
  });

  /* ============================================================ Help centre */

  const helpArticles = async (): Promise<HelpArticle[]> => {
    let list = await store.listHelpArticles();
    if (!list.length && !(await store.getMeta(HELP_SEEDED_KEY))) {
      list = DEFAULT_HELP_ARTICLES.map((a) => ({ ...a, id: newId(), slug: slugify(a.title), helpfulYes: 0, helpfulNo: 0, updatedAt: iso() }));
      for (const a of list) await store.putHelpArticle(a);
      await store.putMeta(HELP_SEEDED_KEY, { at: iso() });
    }
    return list.sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
  };

  app.get('/help', async (c) => {
    const audience = c.req.query('audience');
    const q = c.req.query('q')?.trim().toLowerCase();
    const list = (await helpArticles()).filter(
      (a) =>
        a.published &&
        (!audience || a.audience === 'everyone' || a.audience === audience) &&
        (!q || `${a.title} ${a.body}`.toLowerCase().includes(q)),
    );
    return c.json(list);
  });

  app.get('/help/:slug', async (c) => {
    const a = (await helpArticles()).find((x) => x.slug === c.req.param('slug') || x.id === c.req.param('slug'));
    if (!a || (!a.published && c.get('user')?.role !== 'admin')) throw new ApiError(404, 'Article not found');
    return c.json(a);
  });

  app.post('/help/:id/feedback', async (c) => {
    const { helpful } = parse(HelpFeedbackInput, await body(c));
    const a = await store.getHelpArticle(c.req.param('id'));
    if (!a || !a.published) throw new ApiError(404, 'Article not found');
    await store.putHelpArticle({ ...a, helpfulYes: a.helpfulYes + (helpful ? 1 : 0), helpfulNo: a.helpfulNo + (helpful ? 0 : 1) });
    return c.json({ ok: true });
  });

  app.get('/admin/help', async (c) => {
    requireAdmin(c);
    return c.json(await helpArticles());
  });
  app.post('/admin/help', async (c) => {
    requireAdmin(c);
    const input = parse(HelpArticleInput, await body(c));
    const list = await helpArticles();
    let slug = slugify(input.title);
    if (list.some((a) => a.slug === slug)) slug = `${slug}-${newId().slice(0, 4)}`;
    const a: HelpArticle = { ...input, id: newId(), slug, helpfulYes: 0, helpfulNo: 0, updatedAt: iso() };
    await store.putHelpArticle(a);
    return c.json(a, 201);
  });
  app.put('/admin/help/:id', async (c) => {
    requireAdmin(c);
    const input = parse(HelpArticleInput, await body(c));
    const a = await store.getHelpArticle(c.req.param('id'));
    if (!a) throw new ApiError(404, 'Article not found');
    const next: HelpArticle = { ...a, ...input, updatedAt: iso() };
    await store.putHelpArticle(next);
    return c.json(next);
  });
  app.delete('/admin/help/:id', async (c) => {
    requireAdmin(c);
    await store.deleteHelpArticle(c.req.param('id'));
    return c.json({ deleted: true });
  });

  /* =============================================================== Realtime */

  app.post('/realtime/ticket', async (c) => {
    const u = requireUser(c);
    const { agent } = parse(z.object({ agent: z.boolean().optional() }), await c.req.json().catch(() => ({})));
    if (!d.realtimeUrl) return c.json({ url: null, ticket: null });
    const ticket = await issueSocketTicket(store, u.id, !!agent && u.role === 'admin', now().getTime());
    return c.json({ url: d.realtimeUrl, ticket });
  });

  return { ratingSummary: (id: string) => ratingSummary(id).catch(() => EMPTY_RATING) };
}
