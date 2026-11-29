import { useCallback, useEffect, useState } from 'react';
import {
  BUILTIN_TEMPLATES,
  DEFAULT_TEMPLATE_ID,
  TICKET_SIZE_SPECS,
  type Attendee,
  type PrintableTicket,
  type PublicEvent,
  type TicketLayout,
  type TicketSize,
  type TicketTemplate,
  type TicketTemplateInput,
} from '@starticks/shared';
import { api } from '../api';

export const LAYOUT_META: Record<TicketLayout, { label: string; blurb: string; size: TicketSize }> = {
  classic: { label: 'Classic', blurb: 'Bold night-out ticket with a tear-off QR stub', size: 'ticket' },
  festival: { label: 'Festival', blurb: 'Loud, condensed type and a striped pass band', size: 'ticket' },
  minimal: { label: 'Minimal', blurb: 'Quiet, editorial layout with hairline details', size: 'ticket' },
  stub: { label: 'Perforated stub', blurb: 'Vintage engraved ticket with a numbered stub', size: 'a4' },
  thermal: { label: 'Thermal receipt', blurb: '80 mm box-office printer, black only', size: 'thermal-80mm' },
  badge: { label: 'Lanyard badge', blurb: 'Big name badge for conferences and crew', size: 'badge-4x3' },
};

/** Short size label that doesn't repeat the layout name ("Thermal receipt · Thermal receipt · 80 mm"). */
export const SIZE_SHORT: Record<TicketSize, string> = {
  ticket: '8 × 3 in ticket',
  a4: 'A4 · 3 per page',
  letter: 'US Letter · 3 per page',
  'thermal-80mm': '80 mm roll',
  'badge-4x3': '4 × 3 in badge',
};

export const FONT_LABELS = { jakarta: 'Jakarta (sans)', serif: 'Fraunces (serif)', mono: 'JetBrains (mono)', condensed: 'Oswald (condensed)' } as const;

export const BRAND_SWATCHES = ['#000000', '#FFFFFF', '#FFC32C', '#00D9C5', '#1D1D22', '#F6F6F7', '#00796D', '#E8456B'];

export const PALETTES: { name: string; colors: TicketTemplateInput['colors'] }[] = [
  { name: 'Night', colors: { background: '#000000', text: '#FFFFFF', accent: '#FFC32C', muted: '#A1A1AA' } },
  { name: 'Lagoon', colors: { background: '#00D9C5', text: '#000000', accent: '#FFC32C', muted: '#0B4D47' } },
  { name: 'Paper', colors: { background: '#FFFFFF', text: '#000000', accent: '#00D9C5', muted: '#6B6B73' } },
  { name: 'Gold', colors: { background: '#FFC32C', text: '#000000', accent: '#000000', muted: '#6B5300' } },
  { name: 'Ink', colors: { background: '#1D1D22', text: '#FFFFFF', accent: '#00D9C5', muted: '#9CA3AF' } },
];

export const HEX = /^#[0-9a-fA-F]{6}$/;

export function specFor(t: Pick<TicketTemplate, 'size'>) {
  return TICKET_SIZE_SPECS[t.size] ?? TICKET_SIZE_SPECS.ticket;
}

/** Realistic sample data for previews and "Print sample". */
export function sampleTicket(organizerName = 'Pulse Collective', i = 0): PrintableTicket {
  const start = new Date();
  start.setDate(start.getDate() + 21);
  start.setHours(20, 0, 0, 0);
  const end = new Date(start.getTime() + 4 * 3_600_000);
  const names = ['Amara Diallo', 'Jordan Lee', 'Sam Patel', 'Taylor Brooks'];
  const codes = ['K7QW3MZP9A', 'H4TR8NXC2B', 'P9LD6VYE3C', 'W2BF7GQH5D'];
  return {
    code: codes[i % codes.length]!,
    orderId: ['q8x2m4kz7d9p', 'r3t6y9b2n5c8'][i % 2]!,
    holderName: names[i % names.length]!,
    tierName: i % 2 ? 'VIP' : 'General admission',
    price: i % 2 ? 8500 : 3500,
    currency: 'USD',
    eventTitle: 'Midnight Frequencies: Deep House Rooftop',
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    venue: 'The Elevation Rooftop',
    city: 'Brooklyn',
    online: false,
    organizerName,
  };
}

export function toPrintable(a: Attendee, e: PublicEvent): PrintableTicket {
  return {
    code: a.code,
    orderId: a.orderId,
    holderName: a.holderName,
    tierName: a.tierName,
    price: a.price,
    currency: e.currency,
    eventTitle: e.title,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    timezone: e.timezone,
    venue: e.venue?.name,
    city: e.venue?.city,
    online: e.format === 'online',
    organizerName: e.organizerName,
  };
}

/** The editable part of a template (what the API accepts). */
export function toInput(t: TicketTemplate | TicketTemplateInput): TicketTemplateInput {
  return {
    name: t.name,
    layout: t.layout,
    size: t.size,
    font: t.font,
    colors: { ...t.colors },
    logoUrl: t.logoUrl ?? '',
    backgroundImageUrl: t.backgroundImageUrl ?? '',
    qrPosition: t.qrPosition ?? 'right',
    fields: { ...t.fields },
    terms: t.terms ?? '',
  };
}

export function useTemplates() {
  const [custom, setCustom] = useState<TicketTemplate[] | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    api.organizer.templates().then(
      (r) => setCustom(r.custom),
      (e: Error) => setError(e.message),
    );
  }, []);
  useEffect(reload, [reload]);
  const all = [...BUILTIN_TEMPLATES, ...(custom ?? [])];
  const find = (id: string | undefined) => all.find((t) => t.id === (id || DEFAULT_TEMPLATE_ID)) ?? BUILTIN_TEMPLATES[0]!;
  return { builtin: BUILTIN_TEMPLATES, custom: custom ?? [], all, loading: custom === null && !error, error, reload, setCustom, find };
}
