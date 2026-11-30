import { z } from 'zod';

export const NOTIFICATION_KINDS = [
  'account_verified',
  'order_confirmed',
  'ticket_checked_in',
  'new_sale',
  'event_published',
  'event_cancelled',
  'admin_granted',
  'order_refunded',
  'payout_sent',
  'verification_submitted',
  'organizer_verified',
  'verification_rejected',
  'new_event_followed',
  'new_follower',
  'new_rating',
  'support_reply',
  'support_ticket',
  'team_invite',
  'team_joined',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export interface AppNotification {
  id: string;
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  /** Path within the relevant app (e.g. "/tickets", "/events/abc/attendees") or an absolute URL. */
  link?: string;
  /** Which app the link belongs to. */
  app?: 'web' | 'organizer' | 'admin';
  readAt?: string;
  createdAt: string;
}

export interface NotificationList {
  items: AppNotification[];
  unread: number;
}

export const VerifyEmailInput = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from your email'),
});
export type VerifyEmailInput = z.infer<typeof VerifyEmailInput>;

export const MarkReadInput = z.object({ ids: z.array(z.string().max(80)).max(200).optional() });

export const COMPANY = {
  name: 'Starticks',
  legalName: 'Starticks',
  address: ['228 Park Avenue S', 'New York, NY 10017', 'United States'],
  supportEmail: 'support@starticks.com',
  site: 'https://starticks.com',
} as const;
