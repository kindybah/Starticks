import { ApiError } from '@starticks/client';
import type { FinanceSettings, PublicEvent, TFunction } from '@starticks/shared';
import { computeTotals, eventPath, formatMoney, priceLabel } from '@starticks/shared';

type CalEvent = Pick<PublicEvent, 'id' | 'title' | 'startsAt' | 'endsAt' | 'format' | 'venue' | 'onlineUrl'> & { summary?: string };

const icsDate = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/[,;]/g, (m) => `\\${m}`).replace(/\n/g, '\\n');

export function locationText(e: Pick<PublicEvent, 'format' | 'venue'>, t: TFunction): string {
  if (e.format === 'online' || !e.venue) return t('event.onlineEvent');
  return [e.venue.name, e.venue.address, e.venue.city, e.venue.country].filter(Boolean).join(', ');
}

export function shortLocation(e: Pick<PublicEvent, 'format' | 'venue'>, t: TFunction): string {
  if (e.format === 'online' || !e.venue) return t('event.online');
  return `${e.venue.name} · ${e.venue.city}`;
}

export function mapsUrl(e: Pick<PublicEvent, 'venue'>): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    [e.venue?.name, e.venue?.address, e.venue?.city, e.venue?.country].filter(Boolean).join(', '),
  )}`;
}

/** Downloads an .ics file so the event lands in any calendar app. */
export function downloadIcs(e: CalEvent) {
  const url = `${location.origin}${eventPath({ id: e.id, slug: 'event' })}`;
  const body = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Starticks//Events//EN',
    'BEGIN:VEVENT',
    `UID:${e.id}@starticks`,
    `DTSTAMP:${icsDate(new Date().toISOString())}`,
    `DTSTART:${icsDate(e.startsAt)}`,
    `DTEND:${icsDate(e.endsAt)}`,
    `SUMMARY:${esc(e.title)}`,
    `DESCRIPTION:${esc((e.summary ? e.summary + '\n\n' : '') + url)}`,
    `LOCATION:${esc(e.format === 'online' || !e.venue ? e.onlineUrl || 'Online' : [e.venue.name, e.venue.address, e.venue.city, e.venue.country].filter(Boolean).join(', '))}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type: 'text/calendar' }));
  a.download = `${e.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const REFUND_POLICIES = ['none', '1_day', '7_days', '30_days'];

/** The event's refund policy as a sentence in the active language. */
export const refundText = (policy: string, t: TFunction) => t(`refund.${REFUND_POLICIES.includes(policy) ? policy : '7_days'}`);

export function remaining(t: { capacity: number; sold: number }) {
  return Math.max(0, t.capacity - t.sold);
}

/** Like shared priceLabel, but reads well when the cheapest tier is free ("Free – $10" rather than "From Free"). */
export function priceText(min: number, max: number, currency: string, t: TFunction): string {
  if (min === 0 && max > 0) return t('price.freeTo', { max: formatMoney(max, currency) });
  return priceLabel(min, max, currency);
}

/**
 * USD events use Starticks' own checkout (Stripe Elements + Stripe Tax). Their advertised prices are "all-in": the
 * ticket plus the mandatory Starticks fee when the buyer pays it (US live-event ticket pricing rules). Tax is added
 * at checkout by Stripe, so it is never part of the advertised price.
 */
export const MARKETPLACE_CURRENCY = 'USD';
export const isAllInCurrency = (currency: string) => currency.toUpperCase() === MARKETPLACE_CURRENCY;

/** Fee settings for USD checkout maths: Stripe Tax replaces the admin's flat tax rate there. */
export const marketplaceFinance = (f: FinanceSettings): FinanceSettings => ({ ...f, taxRateBps: 0 });

/** Whether checkout adds any sales tax (Stripe Tax on, or an admin flat rate above 0%): drives the "+ tax" notes. */
export const chargesTax = (f: FinanceSettings & { automaticTax?: boolean }): boolean => !!f.automaticTax || f.taxRateBps > 0;

/** One ticket's all-in price (face value + buyer-paid Starticks fee, no tax), computed exactly like the API. */
export function allInUnit(price: number, finance: FinanceSettings, currency: string): number {
  return computeTotals([price], marketplaceFinance(finance), currency).total;
}

/**
 * Price label for an event: all-in for USD events with paid tickets, unchanged otherwise. `allIn` tells the caller
 * to show the "incl. fees" / "+ tax at checkout" notes.
 */
export function eventPriceText(e: Pick<PublicEvent, 'minPrice' | 'maxPrice' | 'currency'>, finance: FinanceSettings, t: TFunction): { text: string; allIn: boolean } {
  if (!isAllInCurrency(e.currency) || e.maxPrice === 0) return { text: priceText(e.minPrice, e.maxPrice, e.currency, t), allIn: false };
  const min = e.minPrice === 0 ? 0 : allInUnit(e.minPrice, finance, e.currency);
  return { text: priceText(min, allInUnit(e.maxPrice, finance, e.currency), e.currency, t), allIn: true };
}

/** True when the API refused because the account's email isn't confirmed yet. */
export function isUnverified(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403 && err.issues?.email === 'unverified';
}

/** Seconds left before "resend code" is allowed, given the code was sent at sign-up time (`createdAt`). */
export function resendCooldown(createdAt: string, now = Date.now()): number {
  return Math.max(0, 60 - Math.floor((now - Date.parse(createdAt)) / 1000));
}

/** Only allow same-site relative redirects after login. */
export function safeNext(n: string | null | undefined): string {
  return n && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n : '/';
}
