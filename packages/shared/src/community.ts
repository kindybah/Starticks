import { z } from 'zod';
import { COUNTRY_CODES, CURRENCY_CODES } from './money';
import { CATEGORY_IDS } from './categories';

/* ================================================================== Profile */

const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal('').transform(() => undefined));
const httpsUrl = z.string().trim().url('Enter a full link starting with https://').max(500).refine((u) => /^https?:\/\//.test(u), 'Enter a full link starting with https://');
const optionalUrl = httpsUrl.optional().or(z.literal('').transform(() => undefined));
const phone = z
  .string()
  .trim()
  .max(30)
  .regex(/^\+?[0-9 ()\-.]{7,30}$/, 'Enter a valid phone number, e.g. +1 212 555 0100');

/** Personal profile. Everything optional except the name; `avatarUrl` comes from POST /me/uploads. */
export const ProfileInput = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(80),
  avatarUrl: optionalUrl,
  phone: phone.optional().or(z.literal('').transform(() => undefined)),
  bio: optionalText(300),
  city: optionalText(80),
  country: optionalText(80),
  /** YYYY-MM-DD; must be at least 13 years ago. */
  birthday: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
    .refine((d) => {
      const t = Date.parse(d);
      return !Number.isNaN(t) && t < Date.now() - 13 * 365.25 * 86_400_000 && t > Date.parse('1900-01-01');
    }, 'Enter a real date of birth (13+)')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  interests: z.array(z.enum(CATEGORY_IDS as unknown as [string, ...string[]])).max(12).default([]),
});
export type ProfileInput = z.infer<typeof ProfileInput>;

export interface UserProfile {
  avatarUrl?: string;
  phone?: string;
  bio?: string;
  city?: string;
  country?: string;
  birthday?: string;
  interests?: string[];
}

/** Share of the profile that's filled in (0–100). Same rule on every app. */
export function profileCompletion(u: { name?: string; emailVerified?: boolean } & UserProfile): number {
  const checks = [!!u.name, u.emailVerified !== false, !!u.avatarUrl, !!u.phone, !!u.bio, !!u.city, !!u.birthday, (u.interests?.length ?? 0) > 0];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

/* ======================================================= Organizer profile */

export const OrganizerProfileInput = z.object({
  organizerName: z.string().trim().min(2, 'Enter your organizer name').max(80),
  logoUrl: optionalUrl,
  coverUrl: optionalUrl,
  bio: optionalText(1000),
  city: optionalText(80),
  /** Defaults for new events: ISO country and currency codes. */
  country: z.string().trim().toUpperCase().refine((c) => COUNTRY_CODES.includes(c), 'Choose a country').optional().or(z.literal('').transform(() => undefined)),
  currency: z.string().trim().toUpperCase().refine((c) => CURRENCY_CODES.includes(c), 'Choose a currency').optional().or(z.literal('').transform(() => undefined)),
  website: optionalUrl,
  instagram: optionalText(60),
  x: optionalText(60),
  tiktok: optionalText(60),
  facebook: optionalText(120),
});
export type OrganizerProfileInput = z.infer<typeof OrganizerProfileInput>;
export type OrganizerProfile = Omit<OrganizerProfileInput, 'organizerName'>;

export interface RatingSummary {
  average: number; // 0 when there are no ratings; one decimal
  count: number;
  /** Count per star, index 0 = 1 star … index 4 = 5 stars. */
  distribution: [number, number, number, number, number];
}
export const EMPTY_RATING: RatingSummary = { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] };

/** Public organizer page (GET /organizers/:id). */
export interface PublicOrganizer extends OrganizerProfile {
  id: string;
  name: string;
  verified: boolean;
  followers: number;
  rating: RatingSummary;
  eventsHosted: number;
  memberSince: string;
  /** Present only when signed in. */
  viewer?: { following: boolean; canRate: boolean; myRating?: OrganizerRating };
}

/** Card used in "Following" lists and search. */
export interface OrganizerCard {
  id: string;
  name: string;
  logoUrl?: string;
  city?: string;
  verified: boolean;
  followers: number;
  rating: RatingSummary;
  upcomingEvents: number;
}

/* =================================================================== Ratings */

export const RatingInput = z.object({
  stars: z.number().int().min(1, 'Pick 1 to 5 stars').max(5, 'Pick 1 to 5 stars'),
  comment: optionalText(1000),
  /** The event the rating is about (must be one the user attended). Defaults to their latest. */
  eventId: z.string().optional(),
});
export type RatingInput = z.infer<typeof RatingInput>;

export interface OrganizerRating {
  organizerId: string;
  userId: string;
  userName: string;
  userAvatarUrl?: string;
  stars: number;
  comment?: string;
  eventId?: string;
  eventTitle?: string;
  reply?: { body: string; at: string };
  /** Hidden by an admin (still counted out of the average). */
  hidden?: boolean;
  createdAt: string;
  updatedAt: string;
}

export const RatingReplyInput = z.object({ body: z.string().trim().min(1, 'Write a reply').max(1000) });

export interface RatingList {
  summary: RatingSummary;
  items: OrganizerRating[];
}

/** Recomputes the summary from visible ratings. */
export function summarizeRatings(ratings: Pick<OrganizerRating, 'stars' | 'hidden'>[]): RatingSummary {
  const visible = ratings.filter((r) => !r.hidden);
  const distribution: RatingSummary['distribution'] = [0, 0, 0, 0, 0];
  for (const r of visible) distribution[r.stars - 1]!++;
  const sum = visible.reduce((n, r) => n + r.stars, 0);
  return { average: visible.length ? Math.round((sum / visible.length) * 10) / 10 : 0, count: visible.length, distribution };
}

/* ================================================== Organizer verification */

export const VERIFICATION_STATUSES = ['unverified', 'pending', 'approved', 'rejected'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const ENTITY_TYPES = [
  { id: 'llc', label: 'LLC' },
  { id: 'corporation', label: 'Corporation (C-corp / S-corp)' },
  { id: 'partnership', label: 'Partnership' },
  { id: 'sole_proprietor', label: 'Sole proprietor' },
  { id: 'nonprofit', label: 'Nonprofit' },
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number]['id'];

/** Private documents (stored in a private bucket; only admins can open them, through short-lived links). */
export const VERIFICATION_DOC_TYPES = [
  { id: 'governmentIdFront', label: 'Government ID (front)', required: true },
  { id: 'governmentIdBack', label: 'Government ID (back)', required: false },
  { id: 'formationDocument', label: 'Business formation document (e.g. LLC Articles of Organization)', required: true },
  { id: 'einLetter', label: 'IRS EIN letter (CP 575 / 147C)', required: false },
] as const;
export type VerificationDocType = (typeof VERIFICATION_DOC_TYPES)[number]['id'];
export const ALLOWED_DOC_TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
export const MAX_DOC_BYTES = 10 * 1024 * 1024;

export const DocRef = z.object({
  key: z.string().min(1).max(300),
  name: z.string().trim().min(1).max(160),
  contentType: z.enum(Object.keys(ALLOWED_DOC_TYPES) as [string, ...string[]]),
  size: z.number().int().min(1).max(MAX_DOC_BYTES),
});
export type DocRef = z.infer<typeof DocRef> & { uploadedAt?: string };

export const Address = z.object({
  line1: z.string().trim().min(3, 'Enter the street address').max(120),
  line2: optionalText(120),
  city: z.string().trim().min(2, 'Enter the city').max(80),
  state: z.string().trim().min(2, 'Enter the state').max(80),
  postalCode: z.string().trim().min(3, 'Enter the ZIP / postal code').max(20),
  country: z.string().trim().min(2).max(80).default('United States'),
});
export type Address = z.infer<typeof Address>;

export const VerificationInput = z.object({
  business: z.object({
    legalName: z.string().trim().min(2, 'Enter the legal business name').max(160),
    dba: optionalText(160),
    entityType: z.enum(ENTITY_TYPES.map((e) => e.id) as [EntityType, ...EntityType[]]),
    /** US EIN (12-3456789). Sole proprietors may leave it blank. */
    ein: z
      .string()
      .trim()
      .regex(/^\d{2}-?\d{7}$/, 'Enter the 9-digit EIN, e.g. 12-3456789')
      .optional()
      .or(z.literal('').transform(() => undefined)),
    formationState: z.string().trim().min(2, 'Enter the state where it was formed').max(80),
    formationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD').optional().or(z.literal('').transform(() => undefined)),
    address: Address,
    phone,
    email: z.string().trim().toLowerCase().email('Enter a valid business email'),
    website: optionalUrl,
    description: z.string().trim().min(20, 'Tell us what events you run (20+ characters)').max(1000),
  }),
  contact: z.object({
    fullName: z.string().trim().min(3, 'Enter the full legal name').max(120),
    title: z.string().trim().min(2, 'Enter their role, e.g. Owner').max(80),
    email: z.string().trim().toLowerCase().email('Enter a valid email'),
    phone,
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD'),
  }),
  documents: z.object({
    governmentIdFront: DocRef,
    governmentIdBack: DocRef.optional(),
    formationDocument: DocRef,
    einLetter: DocRef.optional(),
  }),
  /** Confirms the information is accurate and the person is authorised to act for the business. */
  attest: z.literal(true, { message: 'Confirm the information is accurate' }),
}).superRefine((v, ctx) => {
  if (v.business.entityType !== 'sole_proprietor' && !v.business.ein)
    ctx.addIssue({ code: 'custom', path: ['business', 'ein'], message: 'Enter the 9-digit EIN, e.g. 12-3456789' });
});
export type VerificationInput = z.infer<typeof VerificationInput>;

/** Partial save while filling in the form (nothing validated beyond types). */
export const VerificationDraftInput = z.object({
  business: z.record(z.string(), z.unknown()).optional(),
  contact: z.record(z.string(), z.unknown()).optional(),
  documents: z.record(z.string(), DocRef.nullable()).optional(),
});

export interface OrganizerVerification {
  organizerId: string;
  organizerName: string;
  status: VerificationStatus;
  business?: VerificationInput['business'];
  contact?: VerificationInput['contact'];
  documents?: Partial<Record<VerificationDocType, DocRef>>;
  submittedAt?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  /** Shown to the organizer when rejected. */
  rejectionReason?: string;
  /** Admin-only notes. */
  internalNote?: string;
  history: { at: string; status: VerificationStatus; by?: string; note?: string }[];
  updatedAt: string;
}

/** What the organizer sees about their own verification (EIN masked). */
export type OrganizerVerificationView = Omit<OrganizerVerification, 'internalNote'>;

/** Admin review payload: documents come with short-lived (5 min) download links. */
export interface AdminVerificationDetail extends OrganizerVerification {
  documentLinks: Partial<Record<VerificationDocType, { url: string; name: string; contentType: string; size: number }>>;
  organizer: { id: string; name: string; email: string; createdAt: string; eventsCount: number };
}

export const VerificationDecisionInput = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('approve'), internalNote: optionalText(1000) }),
  z.object({
    decision: z.literal('reject'),
    reason: z.string().trim().min(10, 'Tell the organizer what to fix (10+ characters)').max(1000),
    internalNote: optionalText(1000),
  }),
]);
export type VerificationDecisionInput = z.infer<typeof VerificationDecisionInput>;

export const maskEin = (ein?: string) => (ein ? `••-•••${ein.replace(/\D/g, '').slice(-4)}` : undefined);
