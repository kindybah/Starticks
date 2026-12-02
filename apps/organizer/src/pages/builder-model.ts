import {
  COUNTRIES,
  CURRENCY_CODES,
  DEFAULT_TEMPLATE_ID,
  EventInput,
  countryInfo,
  currencyDecimals,
  isStripeCurrency,
  minorToInput,
  toMinor,
  type CategoryId,
  type OrganizerProfile,
  type PublicEvent,
} from '@starticks/shared';
import { t, locale } from '../i18n';

export type StepId = 'basics' | 'when' | 'details' | 'tickets' | 'publish';
export const STEPS: { id: StepId; label: string; hint: string }[] = [
  { id: 'basics', get label() { return t('builderModel.basics'); }, get hint() { return t('builderModel.titleSummaryCategory'); } },
  { id: 'when', get label() { return t('builderModel.dateLocation'); }, get hint() { return t('builderModel.whenWhere'); } },
  { id: 'details', get label() { return t('builderModel.details'); }, get hint() { return t('builderModel.coverImageDescription'); } },
  { id: 'tickets', get label() { return t('common.tickets'); }, get hint() { return t('builderModel.typesPricesQuantities'); } },
  { id: 'publish', get label() { return t('builderModel.publish'); }, get hint() { return t('builderModel.reviewGoLive'); } },
];

export interface TierDraft {
  key: string;
  id?: string;
  name: string;
  description: string;
  free: boolean;
  price: string; // major units of the event currency, as typed ("12.50", "50 000")
  capacity: string;
  maxPerOrder: string;
  sold: number;
}

export interface Draft {
  title: string;
  summary: string;
  description: string;
  category: CategoryId | '';
  tags: string[];
  coverUrl: string;
  start: string; // datetime-local wall time in `timezone`
  end: string;
  timezone: string;
  format: 'in_person' | 'online';
  /** `region` (US state code) and `postalCode` let Stripe Tax tax tickets where a US event happens. */
  venue: { name: string; address: string; city: string; country: string; region?: string; postalCode?: string };
  onlineUrl: string;
  /** ISO 3166-1 alpha-2, or '' when not chosen (older events). The source of truth for `venue.country`. */
  country: string;
  currency: string;
  /** True once the organizer picked the currency themselves; choosing a country then leaves it alone. */
  currencyManual: boolean;
  refundPolicy: 'none' | '1_day' | '7_days' | '30_days';
  tiers: TierDraft[];
  /** Print-studio design used for this event's tickets. */
  ticketTemplateId: string;
}

export const TIMEZONES = [
  'America/Los_Angeles',
  'America/Denver',
  'America/Chicago',
  'America/New_York',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Africa/Lagos',
  'Africa/Conakry',
  'Africa/Johannesburg',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
  'UTC',
];

export const localTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

let k = 0;
export const newTier = (over: Partial<TierDraft> = {}): TierDraft => ({
  key: `t${++k}`,
  name: t('common.generalAdmission'),
  description: '',
  free: false,
  price: '25',
  capacity: '100',
  maxPerOrder: '10',
  sold: 0,
  ...over,
});

/* ---------- Time zone conversion (wall time in tz <-> UTC ISO) ---------- */
function tzOffsetMs(utcMs: number, tz: string) {
  const parts = new Intl.DateTimeFormat(locale(), {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'));
  return asUtc - utcMs;
}

export function wallToIso(local: string, tz: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!m) return '';
  const guess = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  let utc = guess - tzOffsetMs(guess, tz);
  utc = guess - tzOffsetMs(utc, tz);
  return new Date(utc).toISOString();
}

export function isoToWall(iso: string, tz: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  return new Date(ms + tzOffsetMs(ms, tz)).toISOString().slice(0, 16);
}

/* ---------- US sales tax (Stripe Tax) ---------- */

/** US states, DC and Puerto Rico: two-letter code → name. Stripe Tax needs the venue's state and ZIP code. */
export const US_STATE_CODES: [string, string][] = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'], ['CO', 'Colorado'],
  ['CT', 'Connecticut'], ['DE', 'Delaware'], ['DC', 'District of Columbia'], ['FL', 'Florida'], ['GA', 'Georgia'],
  ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'], ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'],
  ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'], ['MD', 'Maryland'], ['MA', 'Massachusetts'],
  ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'],
  ['NE', 'Nebraska'], ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'],
  ['NY', 'New York'], ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'],
  ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['PR', 'Puerto Rico'], ['RI', 'Rhode Island'], ['SC', 'South Carolina'],
  ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'],
  ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
];
export const US_ZIP_RE = /^\d{5}(-\d{4})?$/;

/**
 * In-person events selling USD tickets are taxed where they happen (Stripe Tax performance location), so they need a
 * US venue with its state and ZIP code. Free events and other currencies don't.
 */
export const needsUsTaxAddress = (d: Pick<Draft, 'format' | 'currency' | 'tiers'>) =>
  d.format === 'in_person' && d.currency.toUpperCase() === 'USD' && d.tiers.some((x) => !x.free);

/* ---------- Country & currency ---------- */

/** Region subtag of a BCP-47 tag ("fr-GN" → "GN"), or the likely region of a bare language ("fr" → "FR"). */
export function regionOf(tag: string): string {
  const m = /^[a-z]{2,3}(?:[-_][A-Za-z]{4})?[-_]([A-Za-z]{2})\b/i.exec(tag.trim());
  if (m) return m[1]!.toUpperCase();
  try {
    const IntlLocale = (Intl as unknown as { Locale?: new (t: string) => { maximize(): { region?: string } } }).Locale;
    return IntlLocale ? (new IntlLocale(tag).maximize().region ?? '') : '';
  } catch {
    return '';
  }
}

/** The usual currency for a country, or USD. */
export const currencyForCountry = (country: string) => countryInfo(country)?.currency ?? 'USD';

/**
 * Country and currency for a new event: the organizer profile's defaults, otherwise a guess from the browser
 * language ("fr-GN" → Guinea / GNF), otherwise USD with no country.
 */
export function newEventDefaults(profile?: Pick<OrganizerProfile, 'country' | 'currency'>, languages: readonly string[] = browserLanguages()) {
  const known = (c?: string) => (c && countryInfo(c) ? c.toUpperCase() : '');
  let country = known(profile?.country);
  if (!country) for (const l of languages) if ((country = known(regionOf(l)))) break;
  const picked = profile?.currency && CURRENCY_CODES.includes(profile.currency.toUpperCase()) ? profile.currency.toUpperCase() : '';
  const currency = picked || (country ? currencyForCountry(country) : 'USD');
  return { country, currency, currencyManual: !!picked && picked !== (country ? currencyForCountry(country) : 'USD') };
}

function browserLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  return navigator.languages?.length ? navigator.languages : navigator.language ? [navigator.language] : [];
}

/** Example amount for a price field in this currency: "50000" (GNF), "25.00" (EUR), "25.000" (KWD). */
export const pricePlaceholder = (currency: string) => {
  const d = currencyDecimals(currency);
  return d === 0 ? '50000' : (25).toFixed(d);
};
/** Prefill for a new ticket type's price. Zero-decimal currencies start empty (no sensible universal amount). */
export const defaultPrice = (currency: string) => (currencyDecimals(currency) === 0 ? '' : '25');
/** Keeps only characters a price in this currency can contain. */
export const cleanPrice = (v: string, currency: string) => v.replace(currencyDecimals(currency) === 0 ? /[^0-9\s]/g : /[^0-9.,\s]/g, '');
/** Typed price → stored integer (NaN when invalid). */
export const tierMinor = (tr: Pick<TierDraft, 'free' | 'price'>, currency: string) => (tr.free ? 0 : toMinor(tr.price, currency));

/** Finds the country code for a free-text venue country ("Guinea", "guinée" in English data) on older events. */
function countryFromName(name: string): string {
  const n = name.trim().toLowerCase();
  if (!n) return '';
  if (/^[a-z]{2}$/.test(n) && countryInfo(n)) return n.toUpperCase();
  return COUNTRIES.find((c) => c.name.toLowerCase() === n)?.code ?? '';
}

/**
 * Applies a country choice: the currency follows the country unless the organizer picked one by hand, or tickets
 * have been sold (the currency is locked then).
 */
export function withCountry(d: Draft, country: string): Partial<Draft> {
  const locked = d.tiers.some((x) => x.sold > 0);
  if (locked || d.currencyManual || !country) return { country };
  return { country, ...withCurrency(d, currencyForCountry(country), false) };
}

/** Applies a currency change. Untouched default prices are swapped for the new currency's default. */
export function withCurrency(d: Draft, currency: string, manual = true): Partial<Draft> {
  const from = defaultPrice(d.currency);
  const to = defaultPrice(currency);
  return {
    currency,
    currencyManual: manual,
    tiers: d.tiers.map((x) => (!x.sold && !x.id && !x.free && x.price === from ? { ...x, price: to } : x)),
  };
}

export function emptyDraft(defaults: { country: string; currency: string; currencyManual: boolean } = newEventDefaults()): Draft {
  const d = new Date();
  d.setDate(d.getDate() + 14);
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return {
    title: '',
    summary: '',
    description: '',
    category: '',
    tags: [],
    coverUrl: '',
    start: `${day}T19:00`,
    end: `${day}T22:00`,
    timezone: localTz(),
    format: 'in_person',
    venue: { name: '', address: '', city: '', country: '', region: '', postalCode: '' },
    onlineUrl: '',
    country: defaults.country,
    currency: defaults.currency,
    currencyManual: defaults.currencyManual,
    refundPolicy: '7_days',
    tiers: [newTier({ price: defaultPrice(defaults.currency) })],
    ticketTemplateId: DEFAULT_TEMPLATE_ID,
  };
}

export function fromEvent(e: PublicEvent): Draft {
  const country = e.country && countryInfo(e.country) ? e.country : countryFromName(e.venue?.country ?? '');
  return {
    title: e.title,
    summary: e.summary,
    description: e.description,
    category: e.category,
    tags: e.tags,
    coverUrl: e.coverUrl,
    start: isoToWall(e.startsAt, e.timezone),
    end: isoToWall(e.endsAt, e.timezone),
    timezone: e.timezone,
    format: e.format,
    venue: { name: e.venue?.name ?? '', address: e.venue?.address ?? '', city: e.venue?.city ?? '', country: e.venue?.country ?? '', region: e.venue?.region ?? '', postalCode: e.venue?.postalCode ?? '' },
    onlineUrl: e.onlineUrl ?? '',
    country,
    currency: e.currency,
    currencyManual: !country || e.currency !== currencyForCountry(country),
    refundPolicy: e.refundPolicy,
    ticketTemplateId: e.ticketTemplateId ?? DEFAULT_TEMPLATE_ID,
    tiers: [...e.tiers]
      .sort((a, b) => a.position - b.position)
      .map((t) =>
        newTier({
          id: t.id,
          name: t.name,
          description: t.description,
          free: t.price === 0,
          price: t.price === 0 ? '' : minorToInput(t.price, e.currency),
          capacity: String(t.capacity),
          maxPerOrder: String(t.maxPerOrder),
          sold: t.sold,
        }),
      ),
  };
}

const num = (s: string) => (s.trim() === '' ? NaN : Number(s));

/** Builds the API payload. Invalid numbers stay NaN so zod reports them on the right field. */
export function toPayload(d: Draft) {
  return {
    title: d.title,
    summary: d.summary,
    description: d.description,
    category: d.category || undefined,
    tags: d.tags,
    coverUrl: d.coverUrl.trim(),
    startsAt: wallToIso(d.start, d.timezone),
    endsAt: wallToIso(d.end, d.timezone),
    timezone: d.timezone,
    format: d.format,
    venue:
      d.format === 'in_person' && (d.venue.name.trim() || d.venue.city.trim())
        ? {
            ...d.venue,
            name: d.venue.name.trim(),
            city: d.venue.city.trim(),
            region: d.venue.region?.trim().toUpperCase() || undefined,
            postalCode: d.venue.postalCode?.trim() || undefined,
            // The picker is the source of truth; the stored text is the English name (kept for older readers).
            country: d.country ? (countryInfo(d.country)?.name ?? d.venue.country) : d.venue.country.trim(),
          }
        : undefined,
    onlineUrl: d.format === 'online' ? d.onlineUrl.trim() : undefined,
    country: d.country || undefined,
    currency: d.currency,
    refundPolicy: d.refundPolicy,
    ticketTemplateId: d.ticketTemplateId || undefined,
    tiers: d.tiers.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      price: tierMinor(t, d.currency),
      capacity: num(t.capacity),
      maxPerOrder: num(t.maxPerOrder),
    })),
  };
}

const FRIENDLY: Record<string, string> = {
  get category() { return t('builderModel.chooseCategory'); },
  get startsAt() { return t('builderModel.chooseStartDateTime'); },
  get endsAt() { return t('builderModel.chooseEndDateTime'); },
  get onlineUrl() { return t('builderModel.enterValidLinkE'); },
  get coverUrl() { return t('builderModel.enterValidImageUrl'); },
  get country() { return t('money.chooseCountry'); },
};

export function validate(d: Draft): Record<string, string> {
  const r = EventInput.safeParse(toPayload(d));
  const out: Record<string, string> = {};
  if (!r.success) {
    for (const i of r.error.issues) {
      const key = i.path.join('.') || '_';
      if (out[key]) continue;
      const base = key.replace(/^tiers\.\d+\./, 'tiers.*.');
      if (key === 'currency') {
        out[key] = isStripeCurrency(d.currency) ? t('money.chooseCurrency') : t('money.noCardPaymentsError', { currency: d.currency });
        continue;
      }
      if (key === 'tiers' && currencyDecimals(d.currency) === 3 && d.tiers.some((x) => tierMinor(x, d.currency) % 10 !== 0)) {
        out[key] = t('money.atMostTwoDecimals', { currency: d.currency });
        continue;
      }
      out[key] =
        FRIENDLY[key] ??
        (base === 'tiers.*.price' ? t('builderModel.enterPriceMarkFree') : base === 'tiers.*.capacity' ? t('builderModel.enterHowManyAvailable') : base === 'tiers.*.maxPerOrder' ? t('builderModel.between110') : i.message);
    }
  }
  if (d.format === 'in_person') {
    if (!d.venue.name.trim()) out['venue.name'] ??= 'Add the venue name';
    if (!d.venue.city.trim()) out['venue.city'] ??= 'Add the city';
    delete out.venue;
  }
  if (d.format === 'online' && !d.onlineUrl.trim()) out.onlineUrl ??= 'Add the link attendees will use to join';
  if (needsUsTaxAddress(d)) {
    if (d.country !== 'US') out.country ??= t('tax.usdNeedsUs');
    const region = d.venue.region?.trim().toUpperCase() ?? '';
    if (!US_STATE_CODES.some(([c]) => c === region)) out['venue.region'] ??= t('tax.chooseState');
    const zip = d.venue.postalCode?.trim() ?? '';
    if (!US_ZIP_RE.test(zip)) out['venue.postalCode'] ??= zip ? t('tax.zipInvalid') : t('tax.zipRequired');
  }
  // Checked here too: zod only runs the schema-level refinements once every field parses.
  if (!isStripeCurrency(d.currency) && d.tiers.some((x) => !x.free)) out.currency ??= t('money.noCardPaymentsError', { currency: d.currency });
  return out;
}

export function stepOf(key: string): StepId {
  if (/^(title|summary|category|tags)/.test(key)) return 'basics';
  if (/^(startsAt|endsAt|timezone|format|venue|onlineUrl|country)/.test(key)) return 'when';
  if (/^(coverUrl|description)/.test(key)) return 'details';
  if (/^(tiers|ticketTemplateId|currency)/.test(key)) return 'tickets';
  return 'publish';
}

export function stepComplete(step: StepId, d: Draft, issues: Record<string, string>): boolean {
  const keys = Object.keys(issues);
  switch (step) {
    case 'basics':
      return !!d.title.trim() && !!d.category && !keys.some((k) => stepOf(k) === 'basics');
    case 'when':
      return !keys.some((k) => stepOf(k) === 'when');
    case 'details':
      return !!d.coverUrl && !keys.some((k) => stepOf(k) === 'details');
    case 'tickets':
      return d.tiers.length > 0 && !keys.some((k) => stepOf(k) === 'tickets');
    case 'publish':
      return false;
  }
}
