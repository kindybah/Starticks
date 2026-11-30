import { z } from 'zod';

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #FFC32C');

export const TICKET_LAYOUTS = ['classic', 'stub', 'minimal', 'festival', 'thermal', 'badge'] as const;
export const TICKET_SIZES = ['ticket', 'a4', 'letter', 'thermal-80mm', 'badge-4x3'] as const;
export const TICKET_FONTS = ['jakarta', 'serif', 'mono', 'condensed', 'display', 'rounded', 'elegant', 'grotesk', 'typewriter'] as const;

export type TicketLayout = (typeof TICKET_LAYOUTS)[number];
export type TicketSize = (typeof TICKET_SIZES)[number];
export type TicketFont = (typeof TICKET_FONTS)[number];

/** Physical sizes used by the print studio's @page rules and previews. */
export const TICKET_SIZE_SPECS: Record<TicketSize, { label: string; widthMm: number; heightMm: number; perPage: number; pageCss: string }> = {
  ticket: { label: 'Event ticket · 8 × 3 in', widthMm: 203.2, heightMm: 76.2, perPage: 1, pageCss: '8in 3in' },
  a4: { label: 'A4 sheet · 3 tickets per page', widthMm: 190, heightMm: 88, perPage: 3, pageCss: 'A4' },
  letter: { label: 'US Letter · 3 tickets per page', widthMm: 196, heightMm: 84, perPage: 3, pageCss: 'letter' },
  'thermal-80mm': { label: 'Thermal receipt · 80 mm', widthMm: 72, heightMm: 120, perPage: 1, pageCss: '80mm 130mm' },
  'badge-4x3': { label: 'Lanyard badge · 4 × 3 in', widthMm: 101.6, heightMm: 76.2, perPage: 1, pageCss: '4in 3in' },
};

export const TicketFields = z.object({
  venue: z.boolean().default(true),
  date: z.boolean().default(true),
  price: z.boolean().default(true),
  holder: z.boolean().default(true),
  tier: z.boolean().default(true),
  orderId: z.boolean().default(true),
  organizer: z.boolean().default(true),
  terms: z.boolean().default(false),
});
export type TicketFields = z.infer<typeof TicketFields>;

const unit = z.number().min(0).max(1);

/** Advanced design options (all optional; existing templates render exactly as before). */
export const TicketDesign = z.object({
  background: z
    .object({
      type: z.enum(['solid', 'gradient', 'image']).default('solid'),
      /** Second gradient colour. */
      color2: hex.optional(),
      angle: z.number().int().min(0).max(360).default(135),
      pattern: z.enum(['none', 'dots', 'grid', 'lines', 'waves', 'confetti', 'halftone', 'topo']).default('none'),
      patternOpacity: unit.default(0.12),
      imageOpacity: unit.default(0.35),
      /** Darkens the background image for legible text. */
      overlay: unit.default(0.2),
    })
    .prefault({}),
  radius: z.number().int().min(0).max(32).default(12),
  border: z.enum(['none', 'solid', 'dashed', 'double']).default('none'),
  borderColor: hex.optional(),
  perforation: z.boolean().default(true),
  /** Title size multiplier. */
  titleScale: z.number().min(0.8).max(1.6).default(1),
  titleWeight: z.enum(['regular', 'bold', 'black']).default('bold'),
  uppercaseTitle: z.boolean().default(false),
  align: z.enum(['left', 'center']).default('left'),
  logoSize: z.enum(['s', 'm', 'l']).default('m'),
  logoPosition: z.enum(['top-left', 'top-right', 'center']).default('top-left'),
  qr: z
    .object({
      size: z.enum(['s', 'm', 'l']).default('m'),
      /** White rounded frame behind the code (keeps it scannable on dark/photo backgrounds). */
      frame: z.boolean().default(true),
      showCode: z.boolean().default(true),
      /** Also print a Code 128 barcode of the ticket code (for laser scanners). */
      barcode: z.boolean().default(false),
    })
    .prefault({}),
  badge: z.object({ text: z.string().trim().max(24).default(''), color: hex.optional() }).prefault({}),
  /** Extra lines like "Gate: B" or "Dress code: White". */
  customLines: z.array(z.object({ label: z.string().trim().max(24), value: z.string().trim().max(60) })).max(3).default([]),
  /** Prints "No. 0001" on physical tickets. */
  numbering: z.boolean().default(false),
  watermark: z.string().trim().max(30).default(''),
  /** Holographic foil sheen across the stub. */
  sheen: z.boolean().default(false),
  admitText: z.string().trim().max(24).default('Admit one'),
});
export type TicketDesign = z.infer<typeof TicketDesign>;

export const TicketTemplateInput = z.object({
  name: z.string().trim().min(1, 'Name your template').max(60),
  layout: z.enum(TICKET_LAYOUTS),
  size: z.enum(TICKET_SIZES),
  font: z.enum(TICKET_FONTS).default('jakarta'),
  colors: z.object({ background: hex, text: hex, accent: hex, muted: hex }),
  logoUrl: z.string().url().or(z.literal('')).default(''),
  backgroundImageUrl: z.string().url().or(z.literal('')).default(''),
  qrPosition: z.enum(['right', 'left']).default('right'),
  fields: TicketFields,
  terms: z.string().trim().max(400).default(''),
  design: TicketDesign.prefault({}),
});
export type TicketTemplateInput = z.infer<typeof TicketTemplateInput>;

export interface TicketTemplate extends TicketTemplateInput {
  /** "builtin:<layout>" for presets, otherwise a generated id. */
  id: string;
  organizerId?: string;
  builtin?: boolean;
  createdAt: string;
  updatedAt: string;
}

const ALL_FIELDS: TicketFields = { venue: true, date: true, price: true, holder: true, tier: true, orderId: true, organizer: true, terms: false };
const T0 = '2026-01-01T00:00:00.000Z';
const preset = (id: string, t: Omit<TicketTemplateInput, 'design'> & { design?: Partial<TicketDesign> }): TicketTemplate => ({
  ...t,
  design: TicketDesign.parse(t.design ?? {}),
  id: `builtin:${id}`,
  builtin: true,
  createdAt: T0,
  updatedAt: T0,
});

/** Fills design defaults for templates saved before design options existed. */
export function normalizeTemplate<T extends Omit<TicketTemplateInput, 'design'> & { design?: unknown }>(t: T): T & { design: TicketDesign } {
  const parsed = TicketDesign.safeParse(t.design ?? {});
  return { ...t, design: parsed.success ? parsed.data : TicketDesign.parse({}) };
}

/** Professionally designed starting points; organizers can duplicate and customise any of them. */
export const BUILTIN_TEMPLATES: TicketTemplate[] = [
  preset('classic', {
    name: 'Classic Night',
    layout: 'classic',
    size: 'ticket',
    font: 'jakarta',
    colors: { background: '#000000', text: '#FFFFFF', accent: '#FFC32C', muted: '#A1A1AA' },
    logoUrl: '',
    backgroundImageUrl: '',
    qrPosition: 'right',
    fields: ALL_FIELDS,
    terms: '',
  }),
  preset('festival', {
    name: 'Festival Pass',
    layout: 'festival',
    size: 'ticket',
    font: 'condensed',
    colors: { background: '#00D9C5', text: '#000000', accent: '#FFC32C', muted: '#0B4D47' },
    logoUrl: '',
    backgroundImageUrl: '',
    qrPosition: 'right',
    fields: ALL_FIELDS,
    terms: '',
  }),
  preset('minimal', {
    name: 'Minimal',
    layout: 'minimal',
    size: 'ticket',
    font: 'jakarta',
    colors: { background: '#FFFFFF', text: '#000000', accent: '#00D9C5', muted: '#6B6B73' },
    logoUrl: '',
    backgroundImageUrl: '',
    qrPosition: 'right',
    fields: { ...ALL_FIELDS, organizer: false },
    terms: '',
  }),
  preset('stub', {
    name: 'Perforated Stub',
    layout: 'stub',
    size: 'a4',
    font: 'serif',
    colors: { background: '#FFF8E6', text: '#1A1A1A', accent: '#000000', muted: '#7A6A45' },
    logoUrl: '',
    backgroundImageUrl: '',
    qrPosition: 'right',
    fields: { ...ALL_FIELDS, terms: true },
    terms: 'Non-transferable. Valid for one entry. Keep this stub for re-entry.',
  }),
  preset('thermal', {
    name: 'Box Office Receipt',
    layout: 'thermal',
    size: 'thermal-80mm',
    font: 'mono',
    colors: { background: '#FFFFFF', text: '#000000', accent: '#000000', muted: '#555555' },
    logoUrl: '',
    backgroundImageUrl: '',
    qrPosition: 'right',
    fields: { ...ALL_FIELDS, terms: true },
    terms: 'Present this ticket at the entrance.',
  }),
  preset('badge', {
    name: 'Lanyard Badge',
    layout: 'badge',
    size: 'badge-4x3',
    font: 'jakarta',
    colors: { background: '#FFFFFF', text: '#000000', accent: '#FFC32C', muted: '#6B6B73' },
    logoUrl: '',
    backgroundImageUrl: '',
    qrPosition: 'right',
    fields: { ...ALL_FIELDS, price: false, orderId: false },
    terms: '',
  }),
];

export const DEFAULT_TEMPLATE_ID = 'builtin:classic';

export function findBuiltinTemplate(id: string | undefined): TicketTemplate | undefined {
  return BUILTIN_TEMPLATES.find((t) => t.id === id);
}

/** Everything a ticket face renders; shared by the organizer print studio, the web app and the mobile app. */
export interface PrintableTicket {
  code: string;
  orderId: string;
  holderName: string;
  tierName: string;
  price: number;
  currency: string;
  eventTitle: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  venue?: string;
  city?: string;
  online?: boolean;
  organizerName: string;
  /** Physical (printed) ticket and its number in the print batch. */
  physical?: boolean;
  serial?: number;
}
