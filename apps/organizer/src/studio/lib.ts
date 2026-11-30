import { useCallback, useEffect, useState } from 'react';
import {
  BUILTIN_TEMPLATES,
  normalizeTemplate,
  DEFAULT_TEMPLATE_ID,
  TICKET_SIZE_SPECS,
  type Attendee,
  type PrintableTicket,
  type PublicEvent,
  type TicketFont,
  type TicketLayout,
  type TicketSize,
  type TicketTemplate,
  type TicketTemplateInput,
} from '@starticks/shared';
import { api } from '../api';
import { t } from '../i18n';

export const LAYOUT_META: Record<TicketLayout, { label: string; blurb: string; size: TicketSize }> = {
  classic: { get label() { return t('studioLibCtx.classic'); }, get blurb() { return t('studioLibCtx.boldNightOutTicket'); }, size: 'ticket' },
  festival: { get label() { return t('studioLibCtx.festival'); }, get blurb() { return t('studioLibCtx.loudCondensedTypeStriped'); }, size: 'ticket' },
  minimal: { get label() { return t('studioLibCtx.minimal'); }, get blurb() { return t('studioLibCtx.quietEditorialLayoutHairline'); }, size: 'ticket' },
  stub: { get label() { return t('studioLibCtx.perforatedStub'); }, get blurb() { return t('studioLibCtx.vintageEngravedTicketNumbered'); }, size: 'a4' },
  thermal: { get label() { return t('studioLibCtx.thermalReceipt'); }, get blurb() { return t('studioLibCtx.thermalBlurb'); }, size: 'thermal-80mm' },
  badge: { get label() { return t('studioLibCtx.lanyardBadge'); }, get blurb() { return t('studioLibCtx.bigNameBadgeConferences'); }, size: 'badge-4x3' },
};

/** Short size label that doesn't repeat the layout name ("Thermal receipt · Thermal receipt · 80 mm"). */
export const SIZE_SHORT: Record<TicketSize, string> = {
  get ticket() { return t('studioLibCtx.sizeTicket'); },
  get a4() { return t('studioLibCtx.sizeA4'); },
  get letter() { return t('studioLibCtx.sizeLetter'); },
  get 'thermal-80mm'() { return t('studioLibCtx.sizeThermal'); },
  get 'badge-4x3'() { return t('studioLibCtx.sizeBadge'); },
};

export const FONT_LABELS: Record<TicketFont, string> = {
  get jakarta() { return t('studioLibCtx.jakartaSans'); },
  get serif() { return t('studioLibCtx.frauncesSerif'); },
  get mono() { return t('studioLibCtx.jetbrainsMono'); },
  get condensed() { return t('studioLibCtx.oswaldCondensed'); },
  get display() { return t('studioLibCtx.bricolageDisplay'); },
  get rounded() { return t('studioLibCtx.nunitoRounded'); },
  get elegant() { return t('studioLibCtx.playfairElegant'); },
  get grotesk() { return t('studioLibCtx.spaceGrotesk'); },
  get typewriter() { return t('studioLibCtx.courierPrimeTypewriter'); },
};

export const BRAND_SWATCHES = ['#000000', '#FFFFFF', '#FFC32C', '#00D9C5', '#1D1D22', '#F6F6F7', '#00796D', '#E8456B'];

/** Colour presets; `color2` is used when the background is a gradient. */
export const PALETTES: { name: string; colors: TicketTemplateInput['colors']; color2: string }[] = [
  { get name() { return t('studioLibCtx.palMidnightNeon'); }, colors: { background: '#0B0B1A', text: '#FFFFFF', accent: '#00D9C5', muted: '#A5A6C9' }, color2: '#3A0CA3' },
  { get name() { return t('studioLibCtx.palBrandYellow'); }, colors: { background: '#FFC32C', text: '#000000', accent: '#000000', muted: '#5C4500' }, color2: '#FF9F1C' },
  { get name() { return t('studioLibCtx.palMono'); }, colors: { background: '#FFFFFF', text: '#000000', accent: '#000000', muted: '#6B6B73' }, color2: '#E7E7EA' },
  { get name() { return t('studioLibCtx.palPastel'); }, colors: { background: '#FDF1F5', text: '#2D2240', accent: '#B07CE8', muted: '#6E5F80' }, color2: '#DDF3FF' },
  { get name() { return t('studioLibCtx.palFestival'); }, colors: { background: '#00D9C5', text: '#000000', accent: '#FFC32C', muted: '#0B4D47' }, color2: '#FFC32C' },
  { get name() { return t('studioLibCtx.palLuxeGold'); }, colors: { background: '#0E0E10', text: '#F5E7C6', accent: '#D4AF37', muted: '#A89770' }, color2: '#2A2418' },
  { get name() { return t('studioLibCtx.palNight'); }, colors: { background: '#000000', text: '#FFFFFF', accent: '#FFC32C', muted: '#A1A1AA' }, color2: '#1D1D22' },
  { get name() { return t('studioLibCtx.palPaper'); }, colors: { background: '#FFFFFF', text: '#000000', accent: '#00D9C5', muted: '#6B6B73' }, color2: '#F6F6F7' },
];

export const HEX = /^#[0-9a-fA-F]{6}$/;

export function specFor(t: Pick<TicketTemplate, 'size'>) {
  return TICKET_SIZE_SPECS[t.size] ?? TICKET_SIZE_SPECS.ticket;
}

/** Realistic sample data for previews and "Print sample". */
export function sampleTicket(organizerName = 'Pulse Collective', i = 0, opts: { physical?: boolean } = {}): PrintableTicket {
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
    tierName: i % 2 ? 'VIP' : t('common.generalAdmission'),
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
    ...(opts.physical ? { physical: true, serial: i + 1, holderName: t('studioLibCtx.boxOffice'), price: 3500, tierName: t('common.generalAdmission') } : {}),
  };
}

/** Placeholder data that shows where each field goes (the editor's "sample data" toggle off). */
export function placeholderTicket(physical = false): PrintableTicket {
  const start = new Date();
  start.setDate(start.getDate() + 30);
  start.setHours(19, 0, 0, 0);
  return {
    code: 'TICKETCODE',
    orderId: 'order-id',
    holderName: physical ? t('studioLibCtx.batchLabel') : t('studioLibCtx.attendeeName'),
    tierName: t('common.ticketType'),
    price: 0,
    currency: 'USD',
    eventTitle: t('studioLibCtx.eventTitle'),
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 3 * 3_600_000).toISOString(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    venue: t('studioLibCtx.venueName'),
    get city() { return t('common.city'); },
    online: false,
    organizerName: t('common.organizerName'),
    ...(physical ? { physical: true, serial: 1 } : {}),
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
    ...(a.physical ? { physical: true, serial: a.serial } : {}),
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
    design: structuredClone(normalizeTemplate(t).design),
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
