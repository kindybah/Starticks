import { DEFAULT_TEMPLATE_ID, EventInput, type CategoryId, type PublicEvent } from '@starticks/shared';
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
  price: string; // dollars, as typed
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
  venue: { name: string; address: string; city: string; country: string };
  onlineUrl: string;
  currency: string;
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

export function emptyDraft(): Draft {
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
    venue: { name: '', address: '', city: '', country: '' },
    onlineUrl: '',
    currency: 'USD',
    refundPolicy: '7_days',
    tiers: [newTier()],
    ticketTemplateId: DEFAULT_TEMPLATE_ID,
  };
}

export function fromEvent(e: PublicEvent): Draft {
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
    venue: { name: e.venue?.name ?? '', address: e.venue?.address ?? '', city: e.venue?.city ?? '', country: e.venue?.country ?? '' },
    onlineUrl: e.onlineUrl ?? '',
    currency: e.currency,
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
          price: t.price === 0 ? '' : (t.price / 100).toFixed(t.price % 100 ? 2 : 0),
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
        ? { ...d.venue, name: d.venue.name.trim(), city: d.venue.city.trim() }
        : undefined,
    onlineUrl: d.format === 'online' ? d.onlineUrl.trim() : undefined,
    currency: d.currency,
    refundPolicy: d.refundPolicy,
    ticketTemplateId: d.ticketTemplateId || undefined,
    tiers: d.tiers.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      price: t.free ? 0 : Math.round(num(t.price) * 100),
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
};

export function validate(d: Draft): Record<string, string> {
  const r = EventInput.safeParse(toPayload(d));
  const out: Record<string, string> = {};
  if (!r.success) {
    for (const i of r.error.issues) {
      const key = i.path.join('.') || '_';
      if (out[key]) continue;
      const base = key.replace(/^tiers\.\d+\./, 'tiers.*.');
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
  return out;
}

export function stepOf(key: string): StepId {
  if (/^(title|summary|category|tags)/.test(key)) return 'basics';
  if (/^(startsAt|endsAt|timezone|format|venue|onlineUrl)/.test(key)) return 'when';
  if (/^(coverUrl|description)/.test(key)) return 'details';
  if (/^(tiers|ticketTemplateId)/.test(key)) return 'tickets';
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
