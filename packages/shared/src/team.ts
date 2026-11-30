import { z } from 'zod';

/* ============================================================================ Team roles */

/** What a role can do in the organizer app. Enforced by the API on every organizer route. */
export const ORG_PERMISSIONS = ['events.read', 'events.write', 'orders', 'checkin', 'print', 'marketing', 'finance', 'settings', 'team'] as const;
export type OrgPermission = (typeof ORG_PERMISSIONS)[number];

export const ORG_ROLES = [
  { id: 'owner', label: 'Owner', description: 'Full access, including team, payouts and verification. Every organizer account has exactly one owner.' },
  { id: 'admin', label: 'Admin', description: 'Everything except changing the owner.' },
  { id: 'event_manager', label: 'Event manager', description: 'Create and edit events, see orders and attendees, print tickets and check people in.' },
  { id: 'box_office', label: 'Door staff', description: 'Scanning only: check people in at the door. Can be limited to specific events.' },
  { id: 'marketing', label: 'Marketing', description: 'Run Starticks Ads campaigns and see events.' },
  { id: 'finance', label: 'Finance', description: 'Payouts, orders and ad billing.' },
] as const;
export type OrgRole = (typeof ORG_ROLES)[number]['id'];
export type InvitableRole = Exclude<OrgRole, 'owner'>;

export const ROLE_PERMISSIONS: Record<OrgRole, OrgPermission[]> = {
  owner: [...ORG_PERMISSIONS],
  admin: [...ORG_PERMISSIONS],
  event_manager: ['events.read', 'events.write', 'orders', 'checkin', 'print'],
  box_office: ['checkin'],
  marketing: ['events.read', 'marketing'],
  finance: ['events.read', 'orders', 'finance'],
};

export const roleLabel = (r: OrgRole) => ORG_ROLES.find((x) => x.id === r)?.label ?? r;

export const TeamInviteInput = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  role: z.enum(['admin', 'event_manager', 'box_office', 'marketing', 'finance']),
  /** Door staff only: limit to these events (empty = all events). */
  eventIds: z.array(z.string().min(1)).max(50).default([]),
});
export type TeamInviteInput = z.infer<typeof TeamInviteInput>;

export const TeamMemberPatch = z
  .object({
    role: z.enum(['admin', 'event_manager', 'box_office', 'marketing', 'finance']).optional(),
    eventIds: z.array(z.string().min(1)).max(50).optional(),
  })
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');

export interface TeamMember {
  id: string;
  orgId: string;
  email: string;
  /** Set once the invite is accepted. */
  userId?: string;
  name?: string;
  role: InvitableRole;
  eventIds: string[];
  status: 'invited' | 'active';
  invitedBy: string;
  invitedAt: string;
  acceptedAt?: string;
  /** Invite links expire after 14 days. */
  expiresAt: string;
  /** Server-only: identifies the current invite link (resending replaces it). */
  inviteNonce?: string;
}

/** An organization the signed-in user can act for (their own, or one they're a member of). */
export interface OrgMembership {
  orgId: string;
  orgName: string;
  logoUrl?: string;
  role: OrgRole;
  permissions: OrgPermission[];
  /** Door staff limited to specific events. */
  eventIds?: string[];
}

export const AcceptInviteInput = z.object({ token: z.string().min(20).max(200) });

/* ============================================================================ Printed (physical) tickets */

export const PrintBatchInput = z.object({
  tierId: z.string().min(1),
  quantity: z.number().int().min(1, 'Print at least 1 ticket').max(500, 'Print up to 500 tickets at a time'),
  templateId: z.string().max(80).optional(),
  /** Printed on each ticket where the holder name would go, e.g. "Box office" or "Guest". */
  label: z.string().trim().max(40).default('Admission'),
  note: z.string().trim().max(200).optional(),
});
export type PrintBatchInput = z.infer<typeof PrintBatchInput>;

export interface PrintBatch {
  id: string;
  eventId: string;
  tierId: string;
  tierName: string;
  label: string;
  note?: string;
  templateId?: string;
  quantity: number;
  /** Ticket codes in print order (ticket #1 = codes[0]). */
  codes: string[];
  voided: number;
  scanned: number;
  createdAt: string;
  createdBy: string;
}

export const VoidPrintedInput = z.object({
  /** Codes to void; omit to void every unscanned ticket in the batch. */
  codes: z.array(z.string().min(4).max(40)).max(500).optional(),
});

/* ============================================================================ Door scan history */

export type ScanResult = 'valid' | 'duplicate' | 'invalid' | 'wrong_event';

/** One door scan attempt, kept for the event's scan history (like a box-office audit log). */
export interface ScanRecord {
  id: string;
  eventId: string;
  /** The code as scanned (normalised). */
  code: string;
  result: ScanResult;
  /** Why an invalid scan failed: not_found, unpaid, refunded, voided, other_organizer, other_event. */
  reason?: string;
  message?: string;
  holderName?: string;
  tierName?: string;
  orderId?: string;
  physical?: boolean;
  serial?: number;
  /** Duplicates: when the ticket was first admitted. */
  firstCheckedInAt?: string;
  scannedAt: string;
  /** Email of the team member (or owner) who scanned. */
  scannedBy: string;
}
