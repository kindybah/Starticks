import { STARTICKS_PLACEMENTS, allocatePackage, validateAspect, type AdCampaign, type AdImage, type AdObjective, type AdPackage, type AspectRatioId, type CampaignInput, type CtaType, type MetaPosition, type PublicEvent, type StarticksPlacement } from '@starticks/shared';
import { ASPECT_RATIOS } from '../../../i18n/shared';
import { DAY_MS, fromLocalInput, toLocalInput, usd } from '../../../marketing-shared';
import { t } from '../../../i18n';

export type StepId = 'event' | 'package' | 'schedule' | 'channels' | 'creative' | 'review';
export const STEPS: { id: StepId; label: string; hint: string }[] = [
  { id: 'event', get label() { return t('model.eventGoal'); }, get hint() { return t('model.whatYourePromoting'); } },
  { id: 'package', get label() { return t('common.package'); }, get hint() { return t('model.budgetPayment'); } },
  { id: 'schedule', get label() { return t('model.scheduleAudience'); }, get hint() { return t('model.whenWho'); } },
  { id: 'channels', get label() { return t('model.channels'); }, get hint() { return t('model.whereAdsAppear'); } },
  { id: 'creative', get label() { return t('common.creative'); }, get hint() { return t('model.imageText'); } },
  { id: 'review', get label() { return t('model.reviewPay'); }, get hint() { return t('model.checkSubmit'); } },
];

/** Which step an API issue key (`creative.images.vertical`, `schedule.end`, …) belongs to. */
export function stepOf(key: string): StepId {
  if (key.startsWith('creative')) return 'creative';
  if (key.startsWith('schedule') || key.startsWith('targeting')) return 'schedule';
  if (key.startsWith('channels') || key.startsWith('metaBudget') || key.startsWith('metaSplit')) return 'channels';
  if (key.startsWith('funding')) return 'package';
  if (key === 'eventId' || key === 'name' || key === 'objective') return 'event';
  return 'review';
}

export const POSTPAID = '__postpaid';
export const POSTPAID_MIN = 1000;
export const POSTPAID_MAX = 500_000;
export const POSTPAID_DAYS = { min: 1, max: 120 };

export interface MetaChannelDraft {
  enabled: boolean;
  positions: MetaPosition[];
}
export interface Draft {
  eventId: string;
  name: string;
  objective: AdObjective;
  /** A package key, or POSTPAID for "Pay from ticket sales". */
  packageKey: string;
  /** Managed ("from") packages only. */
  priceCents: number;
  capCents: number;
  start: string; // datetime-local
  end: string; // datetime-local
  where: 'cities' | 'radius';
  cities: string[];
  radius: { lat: string; lng: string; km: number; label: string };
  categories: string[];
  starticks: { enabled: boolean; placements: StarticksPlacement[] };
  facebook: MetaChannelDraft;
  instagram: MetaChannelDraft;
  metaBudgetMode: 'shared' | 'split';
  metaSplitFacebookBps: number;
  creative: { headline: string; primaryText: string; description: string; cta: CtaType; images: Partial<Record<AspectRatioId, AdImage>> };
}

const ALL_POS: MetaPosition[] = ['feed', 'story', 'reels'];

export function emptyDraft(): Draft {
  const start = new Date(Math.ceil((Date.now() + 10 * 60_000) / 3_600_000) * 3_600_000);
  return {
    eventId: '',
    name: '',
    objective: 'ticket_sales',
    packageKey: 'social_boost',
    priceCents: 0,
    capCents: 5000,
    start: toLocalInput(start),
    end: toLocalInput(start.getTime() + 7 * DAY_MS),
    where: 'cities',
    cities: [],
    radius: { lat: '', lng: '', km: 25, label: '' },
    categories: [],
    starticks: { enabled: true, placements: [...STARTICKS_PLACEMENTS] },
    facebook: { enabled: true, positions: [...ALL_POS] },
    instagram: { enabled: true, positions: [...ALL_POS] },
    metaBudgetMode: 'shared',
    metaSplitFacebookBps: 5000,
    creative: { headline: '', primaryText: '', description: '', cta: 'BUY_TICKETS', images: {} },
  };
}

export function fromCampaign(c: AdCampaign): Draft {
  const d = emptyDraft();
  const ch = (id: 'starticks' | 'facebook' | 'instagram') => c.channels.find((x) => x.channel === id);
  const last = c.creatives[c.creatives.length - 1];
  return {
    ...d,
    eventId: c.eventId,
    name: c.name,
    objective: c.objective,
    packageKey: c.funding.model === 'prepaid' ? c.funding.package.key : POSTPAID,
    priceCents: c.funding.model === 'prepaid' ? c.funding.package.priceCents : 0,
    capCents: c.funding.model === 'postpaid' ? c.funding.capCents : d.capCents,
    start: toLocalInput(c.schedule.start),
    end: toLocalInput(c.schedule.end),
    where: c.targeting.radius ? 'radius' : 'cities',
    cities: c.targeting.cities,
    radius: c.targeting.radius ? { lat: String(c.targeting.radius.lat), lng: String(c.targeting.radius.lng), km: c.targeting.radius.km, label: c.targeting.radius.label } : d.radius,
    categories: c.targeting.categories,
    starticks: { enabled: !!ch('starticks')?.enabled, placements: ch('starticks')?.placements.length ? ch('starticks')!.placements : [...STARTICKS_PLACEMENTS] },
    facebook: { enabled: !!ch('facebook')?.enabled, positions: ch('facebook')?.positions.length ? ch('facebook')!.positions : [...ALL_POS] },
    instagram: { enabled: !!ch('instagram')?.enabled, positions: ch('instagram')?.positions.length ? ch('instagram')!.positions : [...ALL_POS] },
    metaBudgetMode: c.metaBudgetMode,
    metaSplitFacebookBps: c.metaSplitFacebookBps,
    creative: last
      ? { headline: last.headline, primaryText: last.primaryText, description: last.description ?? '', cta: last.cta, images: { ...last.images } }
      : d.creative,
  };
}

export const isPostpaid = (d: Pick<Draft, 'packageKey'>) => d.packageKey === POSTPAID;

/** The channels the current funding choice can actually use. */
export function allowedChannels(d: Draft, pkg: AdPackage | undefined, socialAvailable: boolean, killed: Partial<Record<'starticks' | 'facebook' | 'instagram', boolean>> = {}) {
  if (isPostpaid(d)) return { starticks: !killed.starticks, facebook: false, instagram: false };
  const has = (c: 'starticks' | 'facebook' | 'instagram') => !!pkg?.channels.includes(c) && !killed[c];
  return { starticks: has('starticks'), facebook: has('facebook') && socialAvailable, instagram: has('instagram') && socialAvailable };
}

export function toInput(d: Draft, allowed: ReturnType<typeof allowedChannels>): CampaignInput {
  const radius =
    d.where === 'radius' && d.radius.lat !== '' && d.radius.lng !== '' && Number.isFinite(Number(d.radius.lat)) && Number.isFinite(Number(d.radius.lng))
      ? { lat: Number(d.radius.lat), lng: Number(d.radius.lng), km: d.radius.km, label: d.radius.label.trim() || t('model.selectedArea') }
      : undefined;
  const fb = d.facebook.enabled && allowed.facebook;
  const ig = d.instagram.enabled && allowed.instagram;
  return {
    eventId: d.eventId,
    name: d.name.trim(),
    objective: d.objective,
    funding: isPostpaid(d) ? { model: 'postpaid', capCents: d.capCents } : { model: 'prepaid', packageKey: d.packageKey, priceCents: d.priceCents || undefined },
    schedule: { start: fromLocalInput(d.start), end: fromLocalInput(d.end) },
    targeting: { cities: d.where === 'cities' ? d.cities : [], radius, categories: d.categories, ageMin: 18 },
    channels: [
      { channel: 'starticks', enabled: d.starticks.enabled && allowed.starticks, positions: [...ALL_POS], placements: d.starticks.placements },
      { channel: 'facebook', enabled: fb, positions: d.facebook.positions, placements: [] },
      { channel: 'instagram', enabled: ig, positions: d.instagram.positions, placements: [] },
    ],
    metaBudgetMode: fb && ig ? d.metaBudgetMode : 'shared',
    metaSplitFacebookBps: d.metaSplitFacebookBps,
    creative: {
      headline: d.creative.headline.trim(),
      primaryText: d.creative.primaryText.trim(),
      description: d.creative.description.trim() || undefined,
      cta: d.creative.cta,
      images: d.creative.images,
    },
  };
}

/** Money split for the current choice (cents). */
export function allocation(d: Draft, pkg: AdPackage | undefined) {
  if (isPostpaid(d)) return { starticks: d.capCents, meta: 0, fee: 0, total: d.capCents };
  if (!pkg) return { starticks: 0, meta: 0, fee: 0, total: 0 };
  return allocatePackage(pkg, pkg.pricing === 'from' ? d.priceCents || pkg.priceCents : undefined);
}

/** Per-channel budgets, mirroring how the API splits the Meta budget. */
export function channelBudgets(d: Draft, pkg: AdPackage | undefined, allowed: ReturnType<typeof allowedChannels>) {
  const a = allocation(d, pkg);
  const fb = d.facebook.enabled && allowed.facebook;
  const ig = d.instagram.enabled && allowed.instagram;
  const both = fb && ig;
  const fbShare = both && d.metaBudgetMode === 'split' ? Math.round((a.meta * d.metaSplitFacebookBps) / 10_000) : both ? Math.round(a.meta / 2) : fb ? a.meta : 0;
  return {
    alloc: a,
    starticks: d.starticks.enabled && allowed.starticks ? a.starticks : 0,
    facebook: fb ? fbShare : 0,
    instagram: ig ? (both ? a.meta - fbShare : a.meta) : 0,
    shared: both && d.metaBudgetMode === 'shared',
    metaOn: fb || ig,
  };
}

export const daysOf = (d: Pick<Draft, 'start' | 'end'>) => {
  const s = Date.parse(fromLocalInput(d.start));
  const e = Date.parse(fromLocalInput(d.end));
  return Number.isFinite(s) && Number.isFinite(e) ? Math.ceil((e - s) / DAY_MS) : 0;
};

export function dayLimits(d: Draft, pkg: AdPackage | undefined) {
  return isPostpaid(d) ? POSTPAID_DAYS : { min: pkg?.minDays ?? 1, max: pkg?.maxDays ?? 30 };
}

/** Client-side checks, keyed like the API's `issues`. The API stays the source of truth. */
export function validate(d: Draft, ctx: { pkg?: AdPackage; event?: PublicEvent; allowed: ReturnType<typeof allowedChannels>; isNew: boolean }): Record<string, string> {
  const i: Record<string, string> = {};
  if (!d.eventId) i.eventId = t('model.chooseEventPromote');
  if (d.name.trim().length < 3) i.name = t('model.nameCampaign');
  if (isPostpaid(d)) {
    if (!(d.capCents >= POSTPAID_MIN)) i['funding.capCents'] = t('model.spendingLimitLeast10');
    if (d.capCents > POSTPAID_MAX) i['funding.capCents'] = t('model.spendingLimitMost5');
  } else if (!ctx.pkg) i.funding = t('common.choosePackage');
  const s = Date.parse(fromLocalInput(d.start));
  const e = Date.parse(fromLocalInput(d.end));
  if (!Number.isFinite(s)) i['schedule.start'] = t('model.chooseStartDate');
  if (!Number.isFinite(e)) i['schedule.end'] = t('model.chooseEndDate');
  if (Number.isFinite(s) && Number.isFinite(e)) {
    const lim = dayLimits(d, ctx.pkg);
    const days = Math.ceil((e - s) / DAY_MS);
    if (ctx.isNew && s < Date.now() - 3_600_000) i['schedule.start'] = t('model.startTodayLater');
    if (e <= s) i['schedule.end'] = t('model.endAfterStartDate');
    else if (ctx.event && e > Date.parse(ctx.event.startsAt)) i['schedule.end'] = t('model.campaignMustEndBefore');
    else if (days < lim.min || days > lim.max) i['schedule.end'] = `${isPostpaid(d) ? t('model.paySalesCampaignsRun') : `${ctx.pkg?.name ?? t('model.package')} runs`} for ${lim.min}–${lim.max} days (this is ${days})`;
  }
  if (d.where === 'radius') {
    const lat = Number(d.radius.lat);
    const lng = Number(d.radius.lng);
    if (d.radius.lat === '' || !(lat >= -90 && lat <= 90)) i['targeting.radius.lat'] = t('model.enterLatitudeBetween90');
    if (d.radius.lng === '' || !(lng >= -180 && lng <= 180)) i['targeting.radius.lng'] = t('model.enterLongitudeBetween180');
  }
  const fb = d.facebook.enabled && ctx.allowed.facebook;
  const ig = d.instagram.enabled && ctx.allowed.instagram;
  const st = d.starticks.enabled && ctx.allowed.starticks;
  if (!fb && !ig && !st) i.channels = t('model.turnLeastOneChannel');
  else if (st && !d.starticks.placements.length) i['channels.starticks'] = t('model.pickLeastOneStarticks');
  else if (fb && !d.facebook.positions.length) i['channels.facebook'] = t('model.pickLeastOneFacebook');
  else if (ig && !d.instagram.positions.length) i['channels.instagram'] = t('model.pickLeastOneInstagram');
  else if (!fb && !ig && !isPostpaid(d) && ctx.pkg && allocation(d, ctx.pkg).meta > 0 && (ctx.allowed.facebook || ctx.allowed.instagram))
    i.channels = `${ctx.pkg.name} includes ${usd(allocation(d, ctx.pkg).meta)} for Facebook and Instagram. Turn on at least one, or choose Marketplace Boost.`;
  const c = d.creative;
  if (c.headline.trim().length < 3) i['creative.headline'] = t('model.addHeadline');
  else if (c.headline.trim().length > 40) i['creative.headline'] = t('model.keepHeadlineUnder40');
  if (c.primaryText.trim().length < 10) i['creative.primaryText'] = t('model.addAdTextLeast');
  else if (c.primaryText.trim().length > 500) i['creative.primaryText'] = t('model.keepTextUnder500');
  if (c.description.trim().length > 60) i['creative.description'] = t('model.keepDescriptionUnder60');
  for (const a of ASPECT_RATIOS) {
    const img = c.images[a.id];
    const err = img && validateAspect(a.id, img);
    if (err) i[`creative.images.${a.id}`] = err;
  }
  if ((fb || ig) && !c.images.square && !c.images.portrait) i['creative.images.square'] ??= 'Facebook and Instagram feeds need a square (1:1) or portrait (4:5) image';
  if (((fb && d.facebook.positions.some((p) => p !== 'feed')) || (ig && d.instagram.positions.some((p) => p !== 'feed'))) && !c.images.vertical)
    i['creative.images.vertical'] ??= 'Stories and Reels need a vertical (9:16) image, or turn those placements off';
  return i;
}

/** Rough coordinates for common cities, so a radius can start from the event's city without a geocoder. */
export const CITY_POINTS: Record<string, [number, number]> = {
  'new york': [40.7128, -74.006],
  brooklyn: [40.6782, -73.9442],
  'los angeles': [34.0522, -118.2437],
  chicago: [41.8781, -87.6298],
  'san francisco': [37.7749, -122.4194],
  austin: [30.2672, -97.7431],
  seattle: [47.6062, -122.3321],
  boston: [42.3601, -71.0589],
  miami: [25.7617, -80.1918],
  denver: [39.7392, -104.9903],
  atlanta: [33.749, -84.388],
  portland: [45.5152, -122.6784],
  nashville: [36.1627, -86.7816],
  'washington': [38.9072, -77.0369],
  philadelphia: [39.9526, -75.1652],
  london: [51.5074, -0.1278],
  toronto: [43.6532, -79.3832],
};
export const pointFor = (city?: string) => (city ? CITY_POINTS[city.trim().toLowerCase()] : undefined);
