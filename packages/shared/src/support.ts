import { z } from 'zod';

/* ============================================================ In-app support */

export const SUPPORT_CATEGORIES = [
  { id: 'orders', label: 'Tickets & orders' },
  { id: 'payments', label: 'Payments & refunds' },
  { id: 'account', label: 'Account & sign-in' },
  { id: 'events', label: 'Creating & managing events' },
  { id: 'payouts', label: 'Payouts' },
  { id: 'verification', label: 'Organizer verification' },
  { id: 'other', label: 'Something else' },
  { id: 'report', label: 'Reported content' },
] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number]['id'];

/**
 * open      → waiting on Starticks
 * pending   → Starticks replied, waiting on the customer
 * resolved  → closed by an agent (a new customer message reopens it)
 */
export const SUPPORT_STATUSES = ['open', 'pending', 'resolved'] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
export type SupportApp = 'web' | 'organizer' | 'mobile';

export const CreateSupportTicketInput = z.object({
  subject: z.string().trim().min(4, 'Add a short subject').max(120),
  category: z.enum(SUPPORT_CATEGORIES.map((c) => c.id) as [SupportCategory, ...SupportCategory[]]),
  message: z.string().trim().min(10, 'Describe the problem (10+ characters)').max(5000),
  orderId: z.string().max(40).optional(),
  eventId: z.string().max(40).optional(),
  app: z.enum(['web', 'organizer', 'mobile']).default('web'),
});
export type CreateSupportTicketInput = z.infer<typeof CreateSupportTicketInput>;

export const SupportMessageInput = z.object({
  body: z.string().trim().min(1, 'Write a message').max(5000),
  /** Agents only: an internal note the customer never sees. */
  internal: z.boolean().optional(),
});

export const SupportTicketPatch = z
  .object({
    status: z.enum(SUPPORT_STATUSES).optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    /** Agent user id, or null to unassign. */
    assigneeId: z.string().nullable().optional(),
  })
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');

export interface SupportTicket {
  id: string;
  /** Short human reference shown to customers, e.g. ST-4K2Q9. */
  ref: string;
  userId: string;
  userName: string;
  userEmail: string;
  userAvatarUrl?: string;
  isOrganizer: boolean;
  app: SupportApp;
  subject: string;
  category: SupportCategory;
  status: SupportStatus;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  orderId?: string;
  eventId?: string;
  assigneeId?: string;
  assigneeName?: string;
  lastMessageAt: string;
  lastMessagePreview: string;
  lastMessageBy: 'user' | 'agent';
  /** Messages the customer / agents haven't read yet. */
  unreadByUser: number;
  unreadByAgent: number;
  /** Customer's rating of the support received, after it's resolved. */
  satisfaction?: 'good' | 'bad';
  createdAt: string;
  updatedAt: string;
}

export interface SupportMessage {
  id: string;
  ticketId: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string;
  role: 'user' | 'agent' | 'system';
  body: string;
  /** Agent-only note (never returned to the customer). */
  internal?: boolean;
  createdAt: string;
}

export interface SupportThread {
  ticket: SupportTicket;
  messages: SupportMessage[];
}

export const SatisfactionInput = z.object({ rating: z.enum(['good', 'bad']) });

/* ========================================================= Saved replies */

/** Reply templates for agents. Placeholders: {{name}}, {{firstName}}, {{ref}}, {{agent}}. */
export const SavedReplyInput = z.object({
  title: z.string().trim().min(2).max(80),
  body: z.string().trim().min(2).max(5000),
  category: z.enum(SUPPORT_CATEGORIES.map((c) => c.id) as [SupportCategory, ...SupportCategory[]]).optional(),
});
export type SavedReplyInput = z.infer<typeof SavedReplyInput>;
export interface SavedReply extends SavedReplyInput {
  id: string;
  updatedAt: string;
}

export function fillReply(body: string, v: { name: string; ref: string; agent: string }): string {
  return body
    .replaceAll('{{name}}', v.name)
    .replaceAll('{{firstName}}', v.name.split(' ')[0] ?? v.name)
    .replaceAll('{{ref}}', v.ref)
    .replaceAll('{{agent}}', v.agent);
}

/* ============================================================== Help centre */

export const HELP_AUDIENCES = ['everyone', 'attendees', 'organizers'] as const;
export type HelpAudience = (typeof HELP_AUDIENCES)[number];

export const HelpArticleInput = z.object({
  title: z.string().trim().min(4).max(140),
  /** Plain text with simple Markdown: blank-line paragraphs, "- " bullets, "1. " steps, **bold**, [links](https://…). */
  body: z.string().trim().min(20).max(20_000),
  category: z.enum(SUPPORT_CATEGORIES.map((c) => c.id) as [SupportCategory, ...SupportCategory[]]),
  audience: z.enum(HELP_AUDIENCES).default('everyone'),
  published: z.boolean().default(true),
  position: z.number().int().min(0).max(1000).default(100),
});
export type HelpArticleInput = z.infer<typeof HelpArticleInput>;

export interface HelpArticle extends HelpArticleInput {
  id: string;
  slug: string;
  helpfulYes: number;
  helpfulNo: number;
  updatedAt: string;
}

export const HelpFeedbackInput = z.object({ helpful: z.boolean() });

/* ================================================================ Realtime */

/**
 * Messages pushed over the realtime WebSocket (wss URL from GET /site → realtimeUrl). Connect with
 * `?ticket=` from POST /realtime/ticket (single use, 60 s). Clients send {"action":"ping"} every few minutes and
 * {"action":"typing","ticketId"} while typing. Clients must also poll as a fallback when the socket is closed.
 */
export type RealtimeEvent =
  | { type: 'support.message'; ticketId: string; message: SupportMessage; ticket: SupportTicket }
  | { type: 'support.ticket'; ticket: SupportTicket }
  | { type: 'support.typing'; ticketId: string; name: string; role: 'user' | 'agent' }
  | { type: 'notification'; unread: number; title: string; body: string; link?: string; app?: string }
  | { type: 'pong' };

/* ============================================================ Reporting & blocking (App Store guideline 1.2) */

export const REPORT_REASONS = [
  { id: 'spam', label: 'Spam or scam' },
  { id: 'offensive', label: 'Offensive or inappropriate' },
  { id: 'misleading', label: 'Misleading or fake event' },
  { id: 'dangerous', label: 'Dangerous or illegal' },
  { id: 'other', label: 'Something else' },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]['id'];

export const ReportInput = z.object({
  targetType: z.enum(['event', 'organizer', 'review']),
  /** Event id, organizer id, or for reviews `${organizerId}:${reviewerUserId}`. */
  targetId: z.string().trim().min(1).max(100),
  reason: z.enum(REPORT_REASONS.map((r) => r.id) as [ReportReason, ...ReportReason[]]),
  details: z.string().trim().max(1000).optional(),
  app: z.enum(['web', 'organizer', 'mobile']).default('mobile'),
});
export type ReportInput = z.infer<typeof ReportInput>;
