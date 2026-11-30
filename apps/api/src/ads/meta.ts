import type { AdChannel, AdObjective, AdTargeting, ChannelDayMetrics, CreativeVersion, MetaPosition } from '@starticks/shared';

/* ============================================================================ Transport & errors */

export type MetaErrorKind = 'rate_limit' | 'auth' | 'validation' | 'timeout' | 'transient' | 'unknown';

export class MetaError extends Error {
  constructor(
    public kind: MetaErrorKind,
    message: string,
    public code?: number,
    public subcode?: number,
    /** Suggested wait before retrying (rate limits). */
    public retryAfterMs?: number,
  ) {
    super(message);
  }
}

const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80000, 80001, 80002, 80003, 80004, 80005, 80006, 80008, 80009, 80014]);

/** Maps a Graph API error payload (+ usage header) to a MetaError. */
export function classifyGraphError(err: { code?: number; error_subcode?: number; message?: string; is_transient?: boolean; error_user_msg?: string }, usageHeader?: string | null): MetaError {
  const code = err.code;
  const msg = err.error_user_msg || err.message || 'Meta API error';
  if (code === 190 || code === 102) return new MetaError('auth', msg, code, err.error_subcode);
  if (code !== undefined && RATE_LIMIT_CODES.has(code)) {
    let retryAfterMs: number | undefined;
    try {
      // X-Business-Use-Case-Usage: {"<id>":[{"estimated_time_to_regain_access": minutes, ...}]}
      const parsed = usageHeader ? (JSON.parse(usageHeader) as Record<string, { estimated_time_to_regain_access?: number }[]>) : {};
      const mins = Math.max(0, ...Object.values(parsed).flat().map((u) => u.estimated_time_to_regain_access ?? 0));
      if (mins > 0) retryAfterMs = mins * 60_000;
    } catch {
      /* header absent or malformed: use backoff */
    }
    return new MetaError('rate_limit', msg, code, err.error_subcode, retryAfterMs);
  }
  if (err.is_transient || code === 1 || code === 2) return new MetaError('transient', msg, code, err.error_subcode);
  if (code === 100 || code === 200 || code === 294 || code === 2635 || (code !== undefined && code >= 1_487_000)) return new MetaError('validation', msg, code, err.error_subcode);
  return new MetaError('unknown', msg, code, err.error_subcode);
}

/** One Graph API call. Implementations: HTTP (live) and the in-memory fixture. */
export interface GraphTransport {
  call<T = any>(method: 'GET' | 'POST' | 'DELETE', path: string, params?: Record<string, unknown>): Promise<T>;
}

/** Live Graph API over HTTPS. Params are sent as JSON-encoded form fields (Graph's documented convention). */
export class HttpGraphTransport implements GraphTransport {
  constructor(private o: { version: string; token: () => Promise<string>; timeoutMs?: number; fetch?: typeof fetch }) {}
  async call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params: Record<string, unknown> = {}): Promise<T> {
    const form = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined) form.set(k, typeof v === 'string' ? v : JSON.stringify(v));
    form.set('access_token', await this.o.token());
    const base = `https://graph.facebook.com/${this.o.version}/${path.replace(/^\//, '')}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.o.timeoutMs ?? 20_000);
    let res: Response;
    try {
      res = await (this.o.fetch ?? fetch)(method === 'GET' ? `${base}?${form}` : base, {
        method,
        body: method === 'GET' ? undefined : form,
        headers: method === 'GET' ? undefined : { 'content-type': 'application/x-www-form-urlencoded' },
        signal: ctrl.signal,
      });
    } catch (e) {
      // The request may or may not have reached Meta: callers must inspect before retrying a create.
      throw new MetaError('timeout', `No response from Meta (${e instanceof Error ? e.message : 'network error'})`);
    } finally {
      clearTimeout(timer);
    }
    const json = (await res.json().catch(() => ({}))) as { error?: Parameters<typeof classifyGraphError>[0] } & T;
    if (!res.ok || json.error) throw classifyGraphError(json.error ?? { message: `HTTP ${res.status}` }, res.headers.get('x-business-use-case-usage'));
    return json;
  }
}

/* ============================================================================ Provider */

export interface MetaConfig {
  mode: 'live' | 'fixture';
  apiVersion: string;
  adAccountId: string; // without act_
  pageId: string;
  instagramUserId?: string;
  pixelId?: string;
}

export interface MetaSpec {
  campaignId: string;
  name: string;
  objective: AdObjective;
  start: string;
  end: string;
  targeting: AdTargeting;
  /** Platforms with their budgets (split mode) — or a shared pool. */
  platforms: { channel: 'facebook' | 'instagram'; budgetCents: number; positions: MetaPosition[] }[];
  budgetMode: 'shared' | 'split';
  sharedBudgetCents: number;
  creative: CreativeVersion;
  link: string;
  urlTags: string;
  pixelEnabled: boolean;
}

export interface MetaObjects {
  campaignId?: string;
  /** combined = one ad set for both platforms (when Meta won't restrict placements per ad set). */
  structure?: 'per_platform' | 'combined';
  adSets: Partial<Record<'facebook' | 'instagram' | 'combined', string>>;
  imageHash?: string;
  creativeId?: string;
  ads: Partial<Record<'facebook' | 'instagram' | 'combined', string>>;
  /** Ads replaced by a newer approved creative; paused before the new ones go live. */
  retiredAds?: string[];
}

const FB_POSITIONS: Record<MetaPosition, string> = { feed: 'feed', story: 'story', reels: 'facebook_reels' };
const IG_POSITIONS: Record<MetaPosition, string> = { feed: 'stream', story: 'story', reels: 'reels' };

/** Starticks objective → Meta objective / optimization / billing (see docs/META_RESEARCH.md). */
export function metaObjective(o: AdObjective, pixelEnabled: boolean) {
  if (o === 'awareness') return { objective: 'OUTCOME_AWARENESS', optimization_goal: 'REACH', billing_event: 'IMPRESSIONS', minKey: 'min_daily_budget_imp' as const };
  if (o === 'ticket_sales' && pixelEnabled) return { objective: 'OUTCOME_SALES', optimization_goal: 'OFFSITE_CONVERSIONS', billing_event: 'IMPRESSIONS', minKey: 'min_daily_budget_low_freq' as const };
  return { objective: 'OUTCOME_TRAFFIC', optimization_goal: 'LINK_CLICKS', billing_event: 'IMPRESSIONS', minKey: 'min_daily_budget_high_freq' as const };
}

const tagOf = (spec: { campaignId: string }, step: string) => `stx:${spec.campaignId}:${step}`;

export interface MetaStatus {
  channel: 'facebook' | 'instagram';
  effectiveStatus: string;
  configuredStatus?: string;
  /** Organizer-facing reason when DISAPPROVED / WITH_ISSUES. */
  reason?: string;
}

export class MetaProvider {
  constructor(private t: GraphTransport, public cfg: MetaConfig) {}
  private act = () => `act_${this.cfg.adAccountId}`;

  /** Checks account health, identities and the account-specific minimum budget for the objective and schedule. */
  async validate(spec: Pick<MetaSpec, 'objective' | 'start' | 'end' | 'platforms' | 'budgetMode' | 'sharedBudgetCents' | 'pixelEnabled'>): Promise<{ ok: boolean; issues: string[]; minDailyCents: number; days: number }> {
    const issues: string[] = [];
    if (!this.cfg.adAccountId || !this.cfg.pageId) issues.push('Starticks hasn’t connected its Meta ad account and Page yet.');
    if (spec.platforms.some((p) => p.channel === 'instagram') && !this.cfg.instagramUserId) issues.push('Instagram isn’t connected to the Starticks Meta account yet.');
    const account = await this.t.call<{ account_status?: number; currency?: string; disable_reason?: number }>('GET', this.act(), { fields: 'account_status,currency,disable_reason' });
    if (account.account_status !== undefined && account.account_status !== 1) issues.push('The Starticks Meta ad account isn’t active right now.');
    // Response shape varies between a bare object and {data:[{currency,…}]}; accept both.
    const mins = await this.t.call<{ data?: Record<string, unknown>[] } & Record<string, unknown>>('GET', `${this.act()}/minimum_budgets`);
    const row = (Array.isArray(mins.data) ? (mins.data.find((d) => d.currency === 'USD') ?? mins.data[0]) : mins) as Record<string, unknown> | undefined;
    const { minKey } = metaObjective(spec.objective, spec.pixelEnabled);
    const minDailyCents = Number(row?.[minKey] ?? row?.min_daily_budget_imp ?? 100);
    const days = Math.max(1, Math.ceil((Date.parse(spec.end) - Date.parse(spec.start)) / 86_400_000));
    const pools = spec.budgetMode === 'shared' ? [{ label: 'Facebook and Instagram', cents: spec.sharedBudgetCents }] : spec.platforms.map((p) => ({ label: p.channel === 'facebook' ? 'Facebook' : 'Instagram', cents: p.budgetCents }));
    for (const pool of pools) {
      if (pool.cents / days < minDailyCents) {
        const maxDays = Math.floor(pool.cents / minDailyCents);
        issues.push(
          maxDays >= 1
            ? `${pool.label} needs at least $${(minDailyCents / 100).toFixed(2)} a day. Shorten the schedule to ${maxDays} day${maxDays > 1 ? 's' : ''} or less, or choose a larger package.`
            : `${pool.label} needs at least $${(minDailyCents / 100).toFixed(2)} a day. Choose a larger package.`,
        );
      }
    }
    return { ok: issues.length === 0, issues, minDailyCents, days };
  }

  /** Finds an object we created earlier (after a timeout) by the tag embedded in its name. */
  private async findTagged(edge: string, tag: string): Promise<string | undefined> {
    const r = await this.t.call<{ data: { id: string; name: string }[] }>('GET', `${this.act()}/${edge}`, {
      fields: 'id,name',
      filtering: [{ field: 'name', operator: 'CONTAIN', value: tag }],
      limit: 5,
    });
    return r.data.find((o) => o.name.includes(tag))?.id;
  }
  /** Idempotent create: inspect first, create only when nothing with this tag exists. */
  private async ensure(edge: string, tag: string, params: Record<string, unknown>): Promise<string> {
    const existing = await this.findTagged(edge, tag);
    if (existing) return existing;
    const r = await this.t.call<{ id: string }>('POST', `${this.act()}/${edge}`, params);
    return r.id;
  }

  private targeting(spec: MetaSpec, platforms: ('facebook' | 'instagram')[]) {
    const positions = [...new Set(spec.platforms.filter((p) => platforms.includes(p.channel)).flatMap((p) => p.positions))];
    const geo = spec.targeting.radius
      ? { custom_locations: [{ latitude: spec.targeting.radius.lat, longitude: spec.targeting.radius.lng, radius: Math.min(80, Math.max(1, spec.targeting.radius.km)), distance_unit: 'kilometer' }] }
      : { countries: ['US'] }; // City keys need a Meta lookup; the adapter narrows by radius when provided.
    return {
      geo_locations: geo,
      age_min: spec.targeting.ageMin,
      publisher_platforms: platforms,
      ...(platforms.includes('facebook') ? { facebook_positions: positions.map((p) => FB_POSITIONS[p]) } : {}),
      ...(platforms.includes('instagram') ? { instagram_positions: positions.map((p) => IG_POSITIONS[p]) } : {}),
    };
  }

  /**
   * One provisioning step. Each call is safe to repeat: it inspects Meta for an object carrying the step's tag before
   * creating. Everything is created PAUSED. Returns the updated object map; `done` when every object exists.
   */
  async provisionStep(spec: MetaSpec, objs: MetaObjects): Promise<{ objs: MetaObjects; done: boolean; step: string }> {
    const o: MetaObjects = { ...objs, adSets: { ...objs.adSets }, ads: { ...objs.ads } };
    const obj = metaObjective(spec.objective, spec.pixelEnabled);
    const platforms = spec.platforms.map((p) => p.channel);

    if (!o.campaignId) {
      const tag = tagOf(spec, 'campaign');
      o.campaignId = await this.ensure('campaigns', tag, {
        name: `${spec.name} [${tag}]`,
        objective: obj.objective,
        status: 'PAUSED',
        special_ad_categories: [],
        buying_type: 'AUCTION',
        ...(spec.budgetMode === 'shared' ? { lifetime_budget: spec.sharedBudgetCents, bid_strategy: 'LOWEST_COST_WITHOUT_CAP' } : {}),
      });
      return { objs: o, done: false, step: 'campaign' };
    }

    const adSetParams = (key: 'facebook' | 'instagram' | 'combined', pl: ('facebook' | 'instagram')[]) => ({
      name: `${spec.name} · ${key} [${tagOf(spec, `adset:${key}`)}]`,
      campaign_id: o.campaignId,
      status: 'PAUSED',
      optimization_goal: obj.optimization_goal,
      billing_event: obj.billing_event,
      start_time: spec.start,
      end_time: spec.end,
      targeting: this.targeting(spec, pl),
      ...(obj.objective === 'OUTCOME_SALES' && this.cfg.pixelId ? { promoted_object: { pixel_id: this.cfg.pixelId, custom_event_type: 'PURCHASE' } } : {}),
      ...(spec.budgetMode === 'split'
        ? { lifetime_budget: spec.platforms.filter((p) => pl.includes(p.channel)).reduce((n, p) => n + p.budgetCents, 0), is_adset_budget_sharing_enabled: false }
        : {}),
    });

    if (o.structure !== 'combined') {
      for (const p of platforms) {
        if (o.adSets[p]) continue;
        try {
          o.adSets[p] = await this.ensure('adsets', tagOf(spec, `adset:${p}`), adSetParams(p, [p]));
          o.structure = 'per_platform';
        } catch (e) {
          // Meta may refuse single-platform placement restrictions for some objectives (2026 placement-control changes).
          if (e instanceof MetaError && e.kind === 'validation' && /placement|publisher_platforms|position/i.test(e.message) && platforms.length > 1 && spec.budgetMode === 'shared') {
            o.structure = 'combined';
            o.adSets = {};
            break;
          }
          throw e;
        }
        return { objs: o, done: false, step: `adset:${p}` };
      }
    }
    if (o.structure === 'combined' && !o.adSets.combined) {
      o.adSets.combined = await this.ensure('adsets', tagOf(spec, 'adset:combined'), adSetParams('combined', platforms));
      return { objs: o, done: false, step: 'adset:combined' };
    }

    const image = spec.creative.images.square ?? spec.creative.images.portrait ?? spec.creative.images.vertical;
    if (!o.imageHash && image) {
      const r = await this.t.call<{ images: Record<string, { hash: string }> }>('POST', `${this.act()}/adimages`, { url: image.url });
      o.imageHash = Object.values(r.images)[0]?.hash;
      return { objs: o, done: false, step: 'image' };
    }
    if (!o.creativeId) {
      const tag = tagOf(spec, `creative:v${spec.creative.version}`);
      o.creativeId = await this.ensure('adcreatives', tag, {
        name: `${spec.name} · creative v${spec.creative.version} [${tag}]`,
        object_story_spec: {
          page_id: this.cfg.pageId,
          ...(this.cfg.instagramUserId ? { instagram_user_id: this.cfg.instagramUserId } : {}),
          link_data: {
            link: spec.link,
            message: spec.creative.primaryText,
            name: spec.creative.headline,
            ...(spec.creative.description ? { description: spec.creative.description } : {}),
            ...(o.imageHash ? { image_hash: o.imageHash } : {}),
            call_to_action: { type: spec.creative.cta, value: { link: spec.link } },
          },
        },
        url_tags: spec.urlTags,
      });
      return { objs: o, done: false, step: 'creative' };
    }
    const keys = (o.structure === 'combined' ? ['combined'] : platforms) as ('facebook' | 'instagram' | 'combined')[];
    for (const k of keys) {
      if (o.ads[k]) continue;
      const adTag = tagOf(spec, `ad:${k}:v${spec.creative.version}`);
      o.ads[k] = await this.ensure('ads', adTag, { name: `${spec.name} · ${k} [${adTag}]`, adset_id: o.adSets[k], creative: { creative_id: o.creativeId }, status: 'PAUSED' });
      return { objs: o, done: false, step: `ad:${k}` };
    }
    return { objs: o, done: true, step: 'done' };
  }

  private targetsFor(objs: MetaObjects, channel: 'facebook' | 'instagram') {
    const k = objs.structure === 'combined' ? 'combined' : channel;
    return { adSetId: objs.adSets[k], adId: objs.ads[k] };
  }

  async setStatus(objs: MetaObjects, channel: 'facebook' | 'instagram', status: 'ACTIVE' | 'PAUSED') {
    const { adSetId, adId } = this.targetsFor(objs, channel);
    if (status === 'ACTIVE' && objs.campaignId) await this.t.call('POST', objs.campaignId, { status: 'ACTIVE' });
    if (adSetId) await this.t.call('POST', adSetId, { status });
    if (adId) await this.t.call('POST', adId, { status });
    // Combined structure: pausing one platform pauses both (documented to the organizer).
  }
  async pauseAds(ids: string[]) {
    for (const id of ids) await this.t.call('POST', id, { status: 'PAUSED' });
  }
  /** Stop = pause everything and leave objects in place for reporting. */
  async stop(objs: MetaObjects) {
    if (objs.campaignId) await this.t.call('POST', objs.campaignId, { status: 'PAUSED' });
  }
  /** Raises the lifetime budget after a top-up (shared → campaign; split → the platform's ad set). */
  async updateBudget(objs: MetaObjects, mode: 'shared' | 'split', budgets: { shared?: number; facebook?: number; instagram?: number }) {
    if (mode === 'shared' && objs.campaignId && budgets.shared) await this.t.call('POST', objs.campaignId, { lifetime_budget: budgets.shared });
    for (const ch of ['facebook', 'instagram'] as const) {
      const id = objs.adSets[ch];
      if (mode === 'split' && id && budgets[ch]) await this.t.call('POST', id, { lifetime_budget: budgets[ch] });
    }
  }

  async getStatus(objs: MetaObjects, channel: 'facebook' | 'instagram'): Promise<MetaStatus> {
    const { adId } = this.targetsFor(objs, channel);
    if (!adId) return { channel, effectiveStatus: 'NOT_CREATED' };
    const r = await this.t.call<{ effective_status: string; configured_status?: string; ad_review_feedback?: Record<string, Record<string, string>>; issues_info?: { error_summary?: string; error_message?: string }[] }>('GET', adId, {
      fields: 'effective_status,configured_status,ad_review_feedback,issues_info',
    });
    let reason: string | undefined;
    if (r.effective_status === 'DISAPPROVED') reason = Object.values(r.ad_review_feedback?.global ?? r.ad_review_feedback ?? {}).flatMap((v) => (typeof v === 'string' ? [v] : Object.values(v))).join(' ') || 'Meta rejected this ad.';
    if (r.effective_status === 'WITH_ISSUES') reason = r.issues_info?.map((i) => i.error_message ?? i.error_summary).filter(Boolean).join(' ') || 'Meta reported an issue with this ad.';
    return { channel, effectiveStatus: r.effective_status, configuredStatus: r.configured_status, reason };
  }

  /** Daily insights per platform (and position), for a date range. Spend is converted to cents. */
  async getInsights(objs: MetaObjects, channel: 'facebook' | 'instagram', since: string, until: string): Promise<{ date: string; metrics: ChannelDayMetrics; raw: unknown }[]> {
    const { adSetId } = this.targetsFor(objs, channel);
    if (!adSetId) return [];
    const r = await this.t.call<{ data: Record<string, any>[] }>('GET', `${adSetId}/insights`, {
      fields: 'spend,impressions,reach,inline_link_clicks,actions',
      time_increment: 1,
      time_range: { since, until },
      breakdowns: 'publisher_platform,platform_position',
      limit: 500,
    });
    const days = new Map<string, { date: string; metrics: ChannelDayMetrics; raw: unknown[] }>();
    for (const row of r.data) {
      if (row.publisher_platform && row.publisher_platform !== channel) continue;
      const date = row.date_start as string;
      const d = days.get(date) ?? { date, metrics: { impressions: 0, clicks: 0, spendCents: 0, reach: 0, providerConversions: 0, byPosition: {} }, raw: [] };
      const spendCents = Math.round(parseFloat(row.spend ?? '0') * 100);
      const impressions = Number(row.impressions ?? 0);
      const clicks = Number(row.inline_link_clicks ?? 0);
      const purchases = (row.actions as { action_type: string; value: string }[] | undefined)?.filter((a) => a.action_type === 'offsite_conversion.fb_pixel_purchase' || a.action_type === 'purchase').reduce((n, a) => n + Number(a.value), 0) ?? 0;
      d.metrics.impressions += impressions;
      d.metrics.clicks += clicks;
      d.metrics.spendCents += spendCents;
      // Reach can't be summed across positions; keep the largest position reach as a lower bound (labelled per platform).
      d.metrics.reach = Math.max(d.metrics.reach ?? 0, Number(row.reach ?? 0));
      d.metrics.providerConversions = (d.metrics.providerConversions ?? 0) + purchases;
      const pos = String(row.platform_position ?? 'feed');
      const key: MetaPosition = /story/.test(pos) ? 'story' : /reels/.test(pos) ? 'reels' : 'feed';
      const b = (d.metrics.byPosition![key] ??= { impressions: 0, clicks: 0, spendCents: 0 });
      b.impressions += impressions;
      b.clicks += clicks;
      b.spendCents += spendCents;
      d.raw.push(row);
      days.set(date, d);
    }
    return [...days.values()];
  }

  /** Token / account check for the admin health page. */
  async health(): Promise<{ ok: boolean; message?: string }> {
    try {
      await this.t.call('GET', this.act(), { fields: 'account_status' });
      return { ok: true };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : 'Unknown error' };
    }
  }
}

export const channelPlatform = (c: AdChannel): 'facebook' | 'instagram' => (c === 'instagram' ? 'instagram' : 'facebook');
