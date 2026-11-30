import { TicketDesign, type TicketTemplateInput } from '@starticks/shared';

const ALL = { venue: true, date: true, price: true, holder: true, tier: true, orderId: true, organizer: true, terms: false };

export interface StudioPreset {
  key: string;
  name: string;
  blurb: string;
  template: TicketTemplateInput;
}

type Seed = Omit<TicketTemplateInput, 'design' | 'logoUrl' | 'backgroundImageUrl' | 'qrPosition' | 'fields' | 'terms'> &
  Partial<Pick<TicketTemplateInput, 'fields' | 'terms' | 'qrPosition'>> & { design: Parameters<typeof TicketDesign.parse>[0] };

const make = (s: Seed): TicketTemplateInput => ({
  logoUrl: '',
  backgroundImageUrl: '',
  qrPosition: 'right',
  fields: ALL,
  terms: '',
  ...s,
  design: TicketDesign.parse(s.design),
});

/**
 * Modern starting points built from the design options. They live client-side: picking one opens the editor
 * with an unsaved copy, and saving creates the organizer's own template.
 */
export const STUDIO_PRESETS: StudioPreset[] = [
  {
    key: 'neon-festival',
    name: 'Neon gradient festival',
    blurb: 'Electric gradient, confetti and a VIP-ready badge',
    template: make({
      name: 'Neon gradient festival',
      layout: 'festival',
      size: 'ticket',
      font: 'display',
      colors: { background: '#3A0CA3', text: '#FFFFFF', accent: '#00D9C5', muted: '#CBB8FF' },
      design: {
        background: { type: 'gradient', color2: '#F72585', angle: 120, pattern: 'confetti', patternOpacity: 0.35 },
        radius: 16,
        titleScale: 1.1,
        titleWeight: 'black',
        badge: { text: 'Weekend pass', color: '#FFC32C' },
        qr: { size: 'm', frame: true, showCode: true, barcode: false },
        customLines: [{ label: 'Gate', value: 'North' }],
      },
    }),
  },
  {
    key: 'luxe-gold',
    name: 'Luxe gold black-tie',
    blurb: 'Black and gold, serif display type, double border',
    template: make({
      name: 'Luxe gold black-tie',
      layout: 'stub',
      size: 'ticket',
      font: 'elegant',
      colors: { background: '#0E0E10', text: '#F5E7C6', accent: '#D4AF37', muted: '#A89770' },
      design: {
        background: { type: 'gradient', color2: '#2A2418', angle: 160, pattern: 'lines', patternOpacity: 0.06 },
        radius: 6,
        border: 'double',
        borderColor: '#D4AF37',
        titleScale: 1.15,
        titleWeight: 'regular',
        uppercaseTitle: true,
        align: 'center',
        admitText: 'Admit one guest',
        customLines: [{ label: 'Dress code', value: 'Black tie' }],
        numbering: true,
      },
    }),
  },
  {
    key: 'minimal-mono',
    name: 'Minimal mono',
    blurb: 'Swiss-style black on white with a laser barcode',
    template: make({
      name: 'Minimal mono',
      layout: 'minimal',
      size: 'ticket',
      font: 'grotesk',
      colors: { background: '#FFFFFF', text: '#000000', accent: '#000000', muted: '#6B6B73' },
      fields: { ...ALL, organizer: false },
      design: {
        background: { type: 'solid', pattern: 'grid', patternOpacity: 0.06 },
        radius: 4,
        titleScale: 1.2,
        titleWeight: 'bold',
        qr: { size: 'm', frame: true, showCode: true, barcode: true },
      },
    }),
  },
  {
    key: 'retro-stub',
    name: 'Retro concert stub',
    blurb: 'Cream card stock, typewriter type, halftone and a numbered stub',
    template: make({
      name: 'Retro concert stub',
      layout: 'classic',
      size: 'ticket',
      font: 'typewriter',
      colors: { background: '#F3E6C8', text: '#2B1D12', accent: '#C8442B', muted: '#7A5C3E' },
      fields: { ...ALL, terms: true },
      terms: 'Keep this stub. No re-entry without it.',
      design: {
        background: { type: 'solid', pattern: 'halftone', patternOpacity: 0.16 },
        radius: 2,
        border: 'dashed',
        borderColor: '#7A5C3E',
        titleWeight: 'black',
        uppercaseTitle: true,
        numbering: true,
        admitText: 'Admit one',
        watermark: 'Live',
      },
    }),
  },
  {
    key: 'holo-vip',
    name: 'Holographic VIP',
    blurb: 'Foil sheen, VIP badge and a backstage watermark',
    template: make({
      name: 'Holographic VIP',
      layout: 'classic',
      size: 'ticket',
      font: 'grotesk',
      colors: { background: '#111114', text: '#FFFFFF', accent: '#FFC32C', muted: '#B4B4C0' },
      design: {
        background: { type: 'gradient', color2: '#2B2B3A', angle: 135, pattern: 'topo', patternOpacity: 0.14 },
        radius: 14,
        titleScale: 1.1,
        titleWeight: 'black',
        badge: { text: 'VIP', color: '#FFC32C' },
        sheen: true,
        watermark: 'VIP',
        customLines: [{ label: 'Access', value: 'Backstage + lounge' }],
        qr: { size: 'm', frame: true, showCode: true, barcode: false },
      },
    }),
  },
  {
    key: 'pastel-family',
    name: 'Pastel family day',
    blurb: 'Soft pastels, rounded type and friendly waves',
    template: make({
      name: 'Pastel family day',
      layout: 'classic',
      size: 'a4',
      font: 'rounded',
      colors: { background: '#FDF1F5', text: '#2D2240', accent: '#B07CE8', muted: '#6E5F80' },
      design: {
        background: { type: 'gradient', color2: '#DDF3FF', angle: 90, pattern: 'waves', patternOpacity: 0.12 },
        radius: 20,
        titleScale: 1.05,
        titleWeight: 'black',
        align: 'center',
        badge: { text: 'Family', color: '#7FD8BE' },
        customLines: [{ label: 'Kids', value: 'Under 3 free' }],
        admitText: 'Admit family',
      },
    }),
  },
  {
    key: 'conference-badge',
    name: 'Conference crew badge',
    blurb: 'Lanyard badge with dots, big name and a role pill',
    template: make({
      name: 'Conference crew badge',
      layout: 'badge',
      size: 'badge-4x3',
      font: 'display',
      colors: { background: '#FFFFFF', text: '#000000', accent: '#00D9C5', muted: '#6B6B73' },
      fields: { ...ALL, price: false, orderId: false },
      design: {
        background: { type: 'solid', pattern: 'dots', patternOpacity: 0.1 },
        radius: 12,
        titleWeight: 'black',
        badge: { text: 'Speaker', color: '#000000' },
        customLines: [{ label: 'Track', value: 'Design' }],
      },
    }),
  },
];

export const findPreset = (key: string | null | undefined) => STUDIO_PRESETS.find((p) => p.key === key);
