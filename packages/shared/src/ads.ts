import { z } from 'zod';

/* ======================================================================== Channels & placements */

export const AD_CHANNELS = ['starticks', 'facebook', 'instagram'] as const;
export type AdChannel = (typeof AD_CHANNELS)[number];
export const META_CHANNELS: AdChannel[] = ['facebook', 'instagram'];
export const isMetaChannel = (c: AdChannel) => c === 'facebook' || c === 'instagram';

export const STARTICKS_PLACEMENTS = ['search', 'discovery', 'category', 'related'] as const;
export type StarticksPlacement = (typeof STARTICKS_PLACEMENTS)[number];
export const META_POSITIONS = ['feed', 'story', 'reels'] as const;
export type MetaPosition = (typeof META_POSITIONS)[number];

export const PLACEMENT_LABELS: Record<StarticksPlacement, string> = {
  search: 'Starticks Search',
  discovery: 'Discovery',
  category: 'Category pages',
  related: 'Related events',
};

export interface PlacementConfig {
  placement: StarticksPlacement;
  enabled: boolean;
  /** Price per 1,000 qualified impressions, in cents. */
  cpmCents: number;
  maxSlots: number;
  /** 1-based positions in the result list where sponsored units may appear. */
  positions: number[];
  /** 0–1; campaigns scoring below this are not shown here. */
  minRelevance: number;
}

export const DEFAULT_PLACEMENTS: PlacementConfig[] = [
  { placement: 'search', enabled: true, cpmCents: 800, maxSlots: 2, positions: [1, 6], minRelevance: 0.2 },
  { placement: 'discovery', enabled: true, cpmCents: 600, maxSlots: 2, positions: [2, 7], minRelevance: 0.1 },
  { placement: 'category', enabled: true, cpmCents: 600, maxSlots: 2, positions: [1, 7], minRelevance: 0.2 },
  { placement: 'related', enabled: true, cpmCents: 400, maxSlots: 1, positions: [1], minRelevance: 0.2 },
];

export const PlacementConfigInput = z.object({
  placement: z.enum(STARTICKS_PLACEMENTS),
  enabled: z.boolean(),
  cpmCents: z.number().int().min(50).max(10_000),
  maxSlots: z.number().int().min(0).max(4),
  positions: z.array(z.number().int().min(1).max(50)).min(1).max(4),
  minRelevance: z.number().min(0).max(1),
});

/* ======================================================================== Packages */

export const PACKAGE_FEATURES = ['marketplace', 'social', 'experiments', 'suggestions', 'managed_review', 'priority_support'] as const;
export type PackageFeature = (typeof PACKAGE_FEATURES)[number];

export const AdPackageInput = z.object({
  key: z.string().regex(/^[a-z0-9_]{3,40}$/, 'Lowercase letters, numbers and underscores'),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(400).default(''),
  pricing: z.enum(['fixed', 'from']),
  currency: z.literal('USD').default('USD'),
  /** Base allocation in cents. price = starticks + meta + fee. */
  starticksMediaCents: z.number().int().min(0).max(10_000_000),
  metaMediaCents: z.number().int().min(0).max(10_000_000),
  feeCents: z.number().int().min(0).max(10_000_000),
  /** For "from" pricing: how amounts above the base split (basis points, must total 10,000). */
  scaling: z
    .object({ starticksBps: z.number().int().min(0).max(10_000), metaBps: z.number().int().min(0).max(10_000), feeBps: z.number().int().min(0).max(10_000) })
    .refine((s) => s.starticksBps + s.metaBps + s.feeBps === 10_000, 'Scaling must total 100%')
    .optional(),
  maxPriceCents: z.number().int().min(0).max(10_000_000).optional(),
  channels: z.array(z.enum(AD_CHANNELS)).min(1),
  features: z.array(z.enum(PACKAGE_FEATURES)).default([]),
  minDays: z.number().int().min(1).max(90).default(3),
  maxDays: z.number().int().min(1).max(120).default(30),
  /** What happens to unused media after settlement. */
  unusedMedia: z.enum(['refund', 'credit']).default('refund'),
  termsText: z.string().trim().min(20).max(5000),
  active: z.boolean().default(true),
  position: z.number().int().min(0).max(100).default(10),
});
export type AdPackageInput = z.infer<typeof AdPackageInput>;

export interface AdPackage extends AdPackageInput {
  id: string; // `${key}@${version}`
  version: number;
  priceCents: number; // base price
  termsVersion: string;
  createdAt: string;
  createdBy: string;
}

/** Immutable copy stored on the campaign at purchase. */
export interface PackageSnapshot {
  packageId: string;
  key: string;
  version: number;
  name: string;
  priceCents: number;
  currency: string;
  allocation: Record<AdChannel | 'meta', number> & { fee: number };
  features: PackageFeature[];
  channels: AdChannel[];
  unusedMedia: 'refund' | 'credit';
  termsVersion: string;
  termsText: string;
  purchasedAt: string;
}

export const DEFAULT_TERMS = `Starticks Ads package terms (v1).
1. You pay the package price up front. The service fee is earned when delivery starts and is not refundable after that.
2. Media budgets are spent only on delivery: Starticks placements are charged per qualified impression; Facebook and Instagram are charged at the cost Meta reports.
3. Delivery starts only after payment is confirmed and the campaign is approved by Starticks (and, for social ads, by Meta).
4. After delivery ends and provider costs settle (usually 3 days), unused media is refunded to your original payment method.
5. We never charge you more than you approved. If a provider reports costs above your approved media budget, Starticks absorbs the difference.
6. If your event is cancelled or sells out, delivery stops and unused media is refunded under these terms.`;

/** Seed defaults (admins can edit; edits create new versions). */
export const DEFAULT_PACKAGES: AdPackageInput[] = [
  {
    key: 'marketplace_boost',
    name: 'Marketplace Boost',
    description: 'Sponsored placements across Starticks search, discovery, category and related events.',
    pricing: 'fixed',
    currency: 'USD',
    starticksMediaCents: 2500,
    metaMediaCents: 0,
    feeCents: 0,
    channels: ['starticks'],
    features: ['marketplace'],
    minDays: 3,
    maxDays: 30,
    unusedMedia: 'refund',
    termsText: DEFAULT_TERMS,
    active: true,
    position: 10,
  },
  {
    key: 'social_boost',
    name: 'Social Boost',
    description: 'Starticks placements plus Facebook and Instagram ads.',
    pricing: 'fixed',
    currency: 'USD',
    starticksMediaCents: 2500,
    metaMediaCents: 6000,
    feeCents: 1400,
    channels: ['starticks', 'facebook', 'instagram'],
    features: ['marketplace', 'social'],
    minDays: 3,
    maxDays: 14,
    unusedMedia: 'refund',
    termsText: DEFAULT_TERMS,
    active: true,
    position: 20,
  },
  {
    key: 'pro_campaign',
    name: 'Pro Campaign',
    description: 'More reach on Facebook and Instagram, creative testing and optimisation suggestions.',
    pricing: 'fixed',
    currency: 'USD',
    starticksMediaCents: 5000,
    metaMediaCents: 16_500,
    feeCents: 3400,
    channels: ['starticks', 'facebook', 'instagram'],
    features: ['marketplace', 'social', 'experiments', 'suggestions'],
    minDays: 5,
    maxDays: 30,
    unusedMedia: 'refund',
    termsText: DEFAULT_TERMS,
    active: true,
    position: 30,
  },
  {
    key: 'managed_campaign',
    name: 'Managed Campaign',
    description: 'A Starticks specialist reviews and tunes your campaign. Choose your budget from $499.',
    pricing: 'from',
    currency: 'USD',
    starticksMediaCents: 7500,
    metaMediaCents: 35_000,
    feeCents: 7400,
    scaling: { starticksBps: 1500, metaBps: 7000, feeBps: 1500 },
    maxPriceCents: 2_500_000,
    channels: ['starticks', 'facebook', 'instagram'],
    features: ['marketplace', 'social', 'experiments', 'suggestions', 'managed_review', 'priority_support'],
    minDays: 7,
    maxDays: 60,
    unusedMedia: 'refund',
    termsText: DEFAULT_TERMS,
    active: true,
    position: 40,
  },
];

export const packagePrice = (p: Pick<AdPackageInput, 'starticksMediaCents' | 'metaMediaCents' | 'feeCents'>) => p.starticksMediaCents + p.metaMediaCents + p.feeCents;

/** Allocation for a purchase price (fixed packages ignore `priceCents`). Rounding goes to the fee so totals match. */
export function allocatePackage(p: AdPackageInput, priceCents?: number): { starticks: number; meta: number; fee: number; total: number } {
  const base = packagePrice(p);
  if (p.pricing === 'fixed' || !priceCents || priceCents <= base) return { starticks: p.starticksMediaCents, meta: p.metaMediaCents, fee: p.feeCents, total: base };
  const extra = priceCents - base;
  const s = p.scaling ?? { starticksBps: 1500, metaBps: 7000, feeBps: 1500 };
  const starticks = p.starticksMediaCents + Math.floor((extra * s.starticksBps) / 10_000);
  const meta = p.metaMediaCents + Math.floor((extra * s.metaBps) / 10_000);
  return { starticks, meta, fee: priceCents - starticks - meta, total: priceCents };
}

/* ======================================================================== Campaigns */

export const AD_OBJECTIVES = [
  { id: 'ticket_sales', label: 'Ticket sales' },
  { id: 'traffic', label: 'Event page visits' },
  { id: 'awareness', label: 'Awareness' },
] as const;
export type AdObjective = (typeof AD_OBJECTIVES)[number]['id'];

export const CAMPAIGN_STATUSES = ['draft', 'awaiting_payment', 'in_review', 'rejected', 'scheduled', 'active', 'paused', 'ended', 'canceled'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const CHANNEL_STATUSES = [
  'draft',
  'pending_review', // Starticks moderation (or Meta review for Meta channels)
  'rejected',
  'provisioning', // Meta objects being created (paused)
  'ready', // approved + funded, waiting for schedule start
  'active',
  'pause_requested',
  'paused',
  'stop_requested',
  'ended',
  'error',
] as const;
export type ChannelStatus = (typeof CHANNEL_STATUSES)[number];

export const AdTargetingInput = z.object({
  cities: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  radius: z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), km: z.number().min(5).max(200), label: z.string().trim().max(120) })
    .optional(),
  categories: z.array(z.string().max(40)).max(10).default([]),
  /** Meta: 18+ minimum by default for event ads. */
  ageMin: z.number().int().min(18).max(65).default(18),
});
export type AdTargeting = z.infer<typeof AdTargetingInput>;

export const CTA_TYPES = [
  { id: 'BUY_TICKETS', label: 'Buy tickets' },
  { id: 'LEARN_MORE', label: 'Learn more' },
  { id: 'SIGN_UP', label: 'Sign up' },
  { id: 'BOOK_NOW', label: 'Book now' },
] as const;
export type CtaType = (typeof CTA_TYPES)[number]['id'];

export const ASPECT_RATIOS = [
  { id: 'square', label: 'Square 1:1', ratio: 1, minWidth: 1080, use: 'Feed' },
  { id: 'portrait', label: 'Portrait 4:5', ratio: 0.8, minWidth: 1080, use: 'Feed (mobile)' },
  { id: 'vertical', label: 'Vertical 9:16', ratio: 9 / 16, minWidth: 1080, use: 'Stories & Reels' },
] as const;
export type AspectRatioId = (typeof ASPECT_RATIOS)[number]['id'];

export const AdImage = z.object({
  url: z.string().url().max(500),
  width: z.number().int().min(1).max(10_000),
  height: z.number().int().min(1).max(10_000),
});
export type AdImage = z.infer<typeof AdImage>;

/** Within 3% of the target ratio and at least the minimum width. */
export function validateAspect(id: AspectRatioId, img: { width: number; height: number }): string | null {
  const spec = ASPECT_RATIOS.find((a) => a.id === id)!;
  const r = img.width / img.height;
  if (Math.abs(r - spec.ratio) / spec.ratio > 0.03) return `${spec.label} images must be ${spec.label.split(' ')[1]} (this one is ${img.width}×${img.height})`;
  if (img.width < spec.minWidth) return `${spec.label} images should be at least ${spec.minWidth}px wide (this one is ${img.width}px)`;
  return null;
}

export const CreativeInput = z.object({
  headline: z.string().trim().min(3, 'Add a headline').max(40, 'Keep the headline under 40 characters'),
  primaryText: z.string().trim().min(10, 'Add the ad text').max(500, 'Keep the text under 500 characters'),
  description: z.string().trim().max(60).optional().or(z.literal('').transform(() => undefined)),
  cta: z.enum(CTA_TYPES.map((c) => c.id) as [CtaType, ...CtaType[]]).default('BUY_TICKETS'),
  images: z.object({ square: AdImage.optional(), portrait: AdImage.optional(), vertical: AdImage.optional() }),
  note: z.string().trim().max(200).optional(),
});
export type CreativeInput = z.infer<typeof CreativeInput>;

export interface CreativeVersion extends CreativeInput {
  id: string;
  version: number;
  review: 'pending' | 'approved' | 'rejected';
  reviewReason?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
  createdBy: string;
}

export const ChannelBudgetInput = z.object({
  channel: z.enum(AD_CHANNELS),
  enabled: z.boolean(),
  positions: z.array(z.enum(META_POSITIONS)).default(['feed', 'story', 'reels']),
  placements: z.array(z.enum(STARTICKS_PLACEMENTS)).default([...STARTICKS_PLACEMENTS]),
});

export const CampaignInput = z.object({
  eventId: z.string().min(1),
  name: z.string().trim().min(3, 'Name the campaign').max(80),
  objective: z.enum(AD_OBJECTIVES.map((o) => o.id) as [AdObjective, ...AdObjective[]]).default('ticket_sales'),
  funding: z.discriminatedUnion('model', [
    z.object({ model: z.literal('prepaid'), packageKey: z.string(), priceCents: z.number().int().min(0).optional() }),
    z.object({ model: z.literal('postpaid'), capCents: z.number().int().min(1000, 'Minimum $10').max(500_000) }),
  ]),
  schedule: z.object({ start: z.string().datetime(), end: z.string().datetime() }),
  targeting: AdTargetingInput,
  channels: z.array(ChannelBudgetInput).min(1),
  /** Meta budget: one shared budget across Facebook + Instagram, or a split (only when separate caps are supported). */
  metaBudgetMode: z.enum(['shared', 'split']).default('shared'),
  /** Split mode only: share of the Meta budget for Facebook, in basis points. */
  metaSplitFacebookBps: z.number().int().min(1000).max(9000).default(5000),
  creative: CreativeInput,
});
export type CampaignInput = z.infer<typeof CampaignInput>;

export interface ChannelState {
  channel: AdChannel;
  enabled: boolean;
  status: ChannelStatus;
  /** Organizer-facing reason (rejection feedback, error that needs action). */
  reason?: string;
  /** What the organizer should do, when anything. */
  action?: string;
  budgetCents: number;
  positions: MetaPosition[];
  placements: StarticksPlacement[];
  lastSyncAt?: string;
  /** Typical provider reporting delay, hours. */
  reportingLagHours: number;
  provider?: { campaignId?: string; adSetId?: string; creativeId?: string; adId?: string; effectiveStatus?: string };
  updatedAt: string;
}

export interface AdCampaign {
  id: string;
  orgId: string;
  eventId: string;
  eventTitle: string;
  name: string;
  objective: AdObjective;
  status: CampaignStatus;
  funding: { model: 'prepaid'; package: PackageSnapshot; payments: AdPayment[] } | { model: 'postpaid'; capCents: number; authorizedAt?: string; authorizedBy?: string };
  schedule: { start: string; end: string };
  targeting: AdTargeting;
  channels: ChannelState[];
  metaBudgetMode: 'shared' | 'split';
  metaSplitFacebookBps: number;
  creatives: CreativeVersion[];
  /** Creative currently delivering (last approved). */
  liveCreativeId?: string;
  experiment?: Experiment;
  /** Organizer-authorised automation rule. */
  autoRule?: { allowMetaReallocationBps: number };
  /** Meta object ids, persisted step by step during provisioning. */
  metaObjects?: { campaignId?: string; structure?: 'per_platform' | 'combined'; adSets: Partial<Record<'facebook' | 'instagram' | 'combined', string>>; imageHash?: string; creativeId?: string; ads: Partial<Record<'facebook' | 'instagram' | 'combined', string>>; retiredAds?: string[] };
  dismissedSuggestions?: string[];
  /** Opaque id for this campaign's tracked links. */
  linkId: string;
  /** Why the campaign stopped early (event cancelled, sold out, admin, budget). */
  endReason?: string;
  createdAt: string;
  updatedAt: string;
  submittedAt?: string;
  endedAt?: string;
  settledAt?: string;
  version: number;
}

export interface AdPayment {
  id: string;
  kind: 'package' | 'topup';
  amounts: { starticks: number; meta: number; fee: number };
  totalCents: number;
  status: 'pending' | 'paid' | 'failed' | 'expired';
  sessionId?: string;
  checkoutUrl?: string;
  paymentIntentId?: string;
  refundedCents: number;
  /** Explicit organizer consent (top-ups and any additional charge). */
  consent?: { at: string; by: string; text: string };
  createdAt: string;
  paidAt?: string;
}

/* ======================================================================== Ledger */

export const LEDGER_TYPES = ['cash_received', 'service_fee', 'media_reserve', 'media_spend', 'adjustment', 'release', 'refund', 'credit', 'overage_review', 'payout_deduction'] as const;
export type LedgerType = (typeof LEDGER_TYPES)[number];

export interface LedgerEntry {
  id: string;
  campaignId: string;
  orgId: string;
  type: LedgerType;
  channel?: AdChannel;
  /** Cents. Positive, except `adjustment` (signed change to posted spend) and `media_reserve` (negative when moved to another channel). */
  amountCents: number;
  currency: string;
  source: 'stripe' | 'starticks_delivery' | 'meta_reconciliation' | 'settlement' | 'admin' | 'payout';
  reference?: string;
  note?: string;
  idempotencyKey: string;
  createdAt: string;
  createdBy: string;
}

export interface ChannelFunds {
  channel: AdChannel;
  approved: number;
  posted: number;
  estimatedUnposted: number;
  remaining: number;
  released: number;
  overage: number;
}

export interface CampaignFunds {
  currency: string;
  paid: number;
  fees: number;
  channels: ChannelFunds[];
  refunded: number;
  credits: number;
  pendingSettlement: number;
  available: number;
}

/** Derives balances from ledger entries (single source of truth). */
export function deriveFunds(entries: LedgerEntry[], estimatedUnposted: Partial<Record<AdChannel, number>> = {}): CampaignFunds {
  const sum = (t: LedgerType, ch?: AdChannel) => entries.filter((e) => e.type === t && (ch === undefined || e.channel === ch)).reduce((n, e) => n + e.amountCents, 0);
  const channels = AD_CHANNELS.filter((c) => entries.some((e) => e.channel === c)).map((channel) => {
    const approved = sum('media_reserve', channel);
    const posted = sum('media_spend', channel) + sum('adjustment', channel); // adjustments are signed spend corrections
    const est = estimatedUnposted[channel] ?? 0;
    return {
      channel,
      approved,
      posted,
      estimatedUnposted: est,
      remaining: Math.max(0, approved - posted - est - sum('release', channel)),
      released: sum('release', channel),
      overage: sum('overage_review', channel),
    };
  });
  const released = sum('release');
  const refunded = sum('refund');
  const credits = sum('credit');
  const unspent = channels.reduce((n, c) => n + Math.max(0, c.approved - c.posted - c.released), 0);
  return {
    currency: entries[0]?.currency ?? 'USD',
    paid: sum('cash_received'),
    fees: sum('service_fee'),
    channels,
    refunded,
    credits,
    pendingSettlement: Math.max(0, released - refunded - credits),
    available: unspent,
  };
}

/* ======================================================================== Reporting & attribution */

export interface ChannelDayMetrics {
  impressions: number;
  /** Platform-reported reach (never summed across channels). */
  reach?: number;
  clicks: number;
  spendCents: number;
  /** Meta-reported purchase conversions (labelled separately; never added to Starticks orders). */
  providerConversions?: number;
  byPosition?: Partial<Record<MetaPosition | StarticksPlacement, { impressions: number; clicks: number; spendCents: number }>>;
}

export interface ReportSnapshot {
  campaignId: string;
  channel: AdChannel;
  date: string; // YYYY-MM-DD
  version: number;
  fetchedAt: string;
  metrics: ChannelDayMetrics;
  /** Provider payload as received (Meta); the normalized metrics derive from it. */
  raw?: unknown;
  correction?: { previousSpendCents: number; deltaCents: number };
}

export interface Attribution {
  orderId: string;
  campaignId: string;
  orgId: string;
  eventId: string;
  channel: AdChannel;
  clickId: string;
  clickedAt: string;
  orderedAt: string;
  tickets: number;
  netRevenueCents: number;
  refundedCents: number;
  status: 'credited' | 'refunded' | 'partially_refunded';
}

export interface CampaignPerformance {
  campaignId: string;
  range: { from: string; to: string };
  totals: {
    impressions: number;
    clicks: number;
    spendCents: number;
    attributedOrders: number;
    netAttributedOrders: number;
    attributedTickets: number;
    netRevenueCents: number;
    costPerOrderCents: number | null;
    roas: number | null;
    /** Separate metric: all sales for the event in the range, attributed or not. */
    totalEventOrders: number;
    totalEventRevenueCents: number;
  };
  byChannel: { channel: AdChannel; impressions: number; reach?: number; clicks: number; spendCents: number; attributedOrders: number; netRevenueCents: number; providerConversions?: number; lastSyncAt?: string; reportingLagHours: number }[];
  byPlacement: { key: string; channel: AdChannel; impressions: number; clicks: number; spendCents: number }[];
  daily: { date: string; impressions: number; clicks: number; spendCents: number; attributedOrders: number }[];
  /** For date comparison. */
  previous?: CampaignPerformance['totals'];
}

/* ======================================================================== Experiments */

export const EXPERIMENT_VARIABLES = ['image', 'headline', 'primaryText', 'cta'] as const;
export type ExperimentVariable = (typeof EXPERIMENT_VARIABLES)[number];
export const EXPERIMENT_METRICS = [
  { id: 'ctr', label: 'Click-through rate' },
  { id: 'conversion_rate', label: 'Click-to-order rate' },
  { id: 'cost_per_order', label: 'Cost per attributed order' },
] as const;
export type ExperimentMetric = (typeof EXPERIMENT_METRICS)[number]['id'];

export const ExperimentInput = z.object({
  variantA: z.string(),
  variantB: z.string(),
  primaryMetric: z.enum(EXPERIMENT_METRICS.map((m) => m.id) as [ExperimentMetric, ...ExperimentMetric[]]),
  allocationBps: z.number().int().refine((v) => v === 5000 || v === 7000, 'Use 50/50 or 70/30'),
  start: z.string().datetime(),
  end: z.string().datetime(),
});

export interface ArmResult {
  creativeId: string;
  impressions: number;
  clicks: number;
  orders: number;
  spendCents: number;
  rate: number;
}

export interface Experiment {
  id: string;
  variantA: string;
  variantB: string;
  changedVariable: ExperimentVariable;
  primaryMetric: ExperimentMetric;
  allocationBps: number;
  start: string;
  end: string;
  /** Starticks inventory is randomized; Meta is randomized only with a verified split test. */
  method: { starticks: 'randomized'; meta: 'meta_split_test' | 'observational' | 'none' };
  status: 'scheduled' | 'running' | 'ended';
  result?: {
    state: 'insufficient_data' | 'inconclusive' | 'winner';
    winner?: 'A' | 'B';
    pValue?: number;
    liftPct?: number;
    arms: { A: ArmResult; B: ArmResult };
    note: string;
    computedAt: string;
  };
  createdAt: string;
}

/** Which single variable differs between two creatives (null when 0 or more than 1 differ). */
export function changedVariable(a: CreativeInput, b: CreativeInput): ExperimentVariable | null | 'many' {
  const diffs: ExperimentVariable[] = [];
  if (JSON.stringify(a.images) !== JSON.stringify(b.images)) diffs.push('image');
  if (a.headline !== b.headline) diffs.push('headline');
  if (a.primaryText !== b.primaryText || (a.description ?? '') !== (b.description ?? '')) diffs.push('primaryText');
  if (a.cta !== b.cta) diffs.push('cta');
  if (diffs.length === 0) return null;
  return diffs.length === 1 ? diffs[0]! : 'many';
}

/** Two-proportion z-test (two-sided). */
export function twoProportionTest(x1: number, n1: number, x2: number, n2: number): { z: number; p: number } {
  if (!n1 || !n2) return { z: 0, p: 1 };
  const p1 = x1 / n1;
  const p2 = x2 / n2;
  const p = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  if (!se) return { z: 0, p: 1 };
  const z = (p1 - p2) / se;
  return { z, p: 2 * (1 - normalCdf(Math.abs(z))) };
}
function normalCdf(x: number) {
  // Abramowitz–Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * (x / Math.SQRT2));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return 0.5 * (1 + y);
}

/* ======================================================================== Suggestions */

export interface AdSuggestion {
  id: string;
  type: 'creative_refresh' | 'schedule' | 'budget_shift';
  title: string;
  detail: string;
  /** Present for budget changes; needs organizer approval unless covered by autoRule. */
  change?: { from: AdChannel; to: AdChannel; amountCents: number };
  requiresApproval: boolean;
  status: 'open' | 'applied' | 'dismissed';
  createdAt: string;
}

/* ======================================================================== Activity / audit */

export interface AdActivity {
  id: string;
  campaignId: string;
  orgId: string;
  at: string;
  actor: string; // email or 'system' or 'meta'
  kind: 'created' | 'edited' | 'submitted' | 'review' | 'payment' | 'provider_sync' | 'provider_error' | 'status' | 'budget' | 'finance' | 'experiment' | 'suggestion' | 'override';
  summary: string;
  detail?: Record<string, unknown>;
}

/* ======================================================================== Serving */

export interface SponsoredUnit {
  campaignId: string;
  eventId: string;
  placement: StarticksPlacement;
  position: number;
  /** Signed; report with POST /ads/impressions once ≥50% visible for ≥1 s. */
  impressionToken: string;
  /** Signed click-through URL (/api/ads/c/…). */
  clickUrl: string;
  creative: { headline: string; primaryText: string; cta: CtaType; imageUrl?: string };
  label: 'Sponsored';
}

export const ImpressionReportInput = z.object({ tokens: z.array(z.string().min(10).max(800)).min(1).max(20) });

/* ======================================================================== Admin */

export const ADMIN_PERMISSIONS = ['finance', 'moderation', 'ops'] as const;
export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export interface AdsControls {
  /** true = kill switch engaged (delivery blocked). */
  killed: Record<AdChannel, boolean>;
  updatedAt: string;
  updatedBy: string;
}

export interface ProviderHealth {
  provider: 'meta';
  mode: 'live' | 'fixture';
  status: 'healthy' | 'degraded' | 'down' | 'not_configured';
  apiVersion: string;
  adAccountId?: string;
  pageId?: string;
  instagramUserId?: string;
  tokenValid: boolean;
  tokenExpiresAt?: string;
  lastSuccessAt?: string;
  lastError?: { at: string; code?: number; message: string };
  rateLimit?: { throttledUntil?: string; usagePct?: number };
  pendingJobs: number;
  failedJobs: number;
}

export const LedgerAdjustmentInput = z.object({
  channel: z.enum(AD_CHANNELS),
  direction: z.enum(['credit_organizer', 'debit_spend']),
  amountCents: z.number().int().min(1).max(1_000_000),
  reason: z.string().trim().min(10).max(500),
});

export const TopUpInput = z.object({
  amounts: z.object({ starticks: z.number().int().min(0).max(1_000_000), meta: z.number().int().min(0).max(1_000_000) }),
  consent: z.literal(true, { message: 'Confirm you authorise this charge' }),
});
