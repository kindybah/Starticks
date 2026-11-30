import { MetaError, type GraphTransport } from './meta';

interface FixtureObject {
  id: string;
  kind: 'campaign' | 'adset' | 'adcreative' | 'ad' | 'image';
  name: string;
  status: 'ACTIVE' | 'PAUSED';
  effectiveStatus?: string;
  reviewFeedback?: Record<string, string>;
  params: Record<string, unknown>;
}

type Fault =
  | { kind: 'timeout_after_create'; match: RegExp }
  | { kind: 'timeout'; match: RegExp }
  | { kind: 'rate_limit'; match: RegExp; minutes?: number }
  | { kind: 'auth'; match: RegExp }
  | { kind: 'placement_rejected'; match: RegExp }
  | { kind: 'error'; match: RegExp; code: number; message: string };

/**
 * In-memory stand-in for the Graph API used in tests and whenever ADS_META_LIVE is off. Responses follow the shapes the
 * live adapter parses. Faults are one-shot (consumed when they fire) unless `sticky`.
 */
export class MetaFixture implements GraphTransport {
  objects = new Map<string, FixtureObject>();
  calls: { method: string; path: string; params?: Record<string, unknown> }[] = [];
  private faults: (Fault & { sticky?: boolean })[] = [];
  /** Per ad set and day: insights rows (by platform/position). */
  insights = new Map<string, Record<string, unknown>[]>();
  minimumBudgets = { min_daily_budget_imp: 100, min_daily_budget_high_freq: 500, min_daily_budget_low_freq: 4000, min_daily_budget_video_views: 100 };
  accountStatus = 1;
  /** When true, ads start in PENDING_REVIEW on activation and become ACTIVE on the next status read (simulates review). */
  reviewOnActivate = true;
  private n = 1000;

  fail(f: Fault, opts: { sticky?: boolean } = {}) {
    this.faults.push({ ...f, sticky: opts.sticky });
  }
  clearFaults() {
    this.faults = [];
  }
  reject(adId: string, feedback = 'Your ad doesn’t follow our Advertising Standards on misleading claims.') {
    const o = this.objects.get(adId);
    if (o) Object.assign(o, { effectiveStatus: 'DISAPPROVED', reviewFeedback: { 'Misleading claims': feedback } });
  }
  setInsights(adSetId: string, rows: { date: string; platform: 'facebook' | 'instagram'; position?: string; spendCents: number; impressions: number; clicks: number; reach?: number; purchases?: number }[]) {
    this.insights.set(
      adSetId,
      rows.map((r) => ({
        date_start: r.date,
        date_stop: r.date,
        publisher_platform: r.platform,
        platform_position: r.position ?? 'feed',
        spend: (r.spendCents / 100).toFixed(2),
        impressions: String(r.impressions),
        reach: String(r.reach ?? Math.round(r.impressions * 0.7)),
        inline_link_clicks: String(r.clicks),
        actions: r.purchases ? [{ action_type: 'offsite_conversion.fb_pixel_purchase', value: String(r.purchases) }] : [],
      })),
    );
  }
  byKind(kind: FixtureObject['kind']) {
    return [...this.objects.values()].filter((o) => o.kind === kind);
  }

  private take(method: string, path: string): (Fault & { sticky?: boolean }) | undefined {
    const key = `${method} ${path}`;
    const i = this.faults.findIndex((f) => f.match.test(key));
    if (i < 0) return undefined;
    const f = this.faults[i]!;
    if (!f.sticky) this.faults.splice(i, 1);
    return f;
  }

  async call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params: Record<string, unknown> = {}): Promise<T> {
    this.calls.push({ method, path, params: structuredClone(params) });
    const fault = this.take(method, path);
    if (fault?.kind === 'timeout') throw new MetaError('timeout', 'No response from Meta (fixture timeout)');
    if (fault?.kind === 'rate_limit') throw new MetaError('rate_limit', 'User request limit reached', 80004, undefined, (fault.minutes ?? 0) * 60_000 || undefined);
    if (fault?.kind === 'auth') throw new MetaError('auth', 'Error validating access token: Session has expired', 190, 463);
    if (fault?.kind === 'error') throw new MetaError('validation', fault.message, fault.code);
    if (fault?.kind === 'placement_rejected' && Array.isArray((params.targeting as { publisher_platforms?: string[] } | undefined)?.publisher_platforms) && (params.targeting as { publisher_platforms: string[] }).publisher_platforms.length === 1)
      throw new MetaError('validation', 'Placement selection not allowed: publisher_platforms must include all platforms for this objective', 100);

    const result = this.handle(method, path, params) as T;
    if (fault?.kind === 'timeout_after_create') throw new MetaError('timeout', 'No response from Meta (fixture timeout after create)');
    return result;
  }

  private handle(method: string, path: string, params: Record<string, unknown>): unknown {
    const parts = path.split('/');
    // act_x
    if (method === 'GET' && parts.length === 1 && path.startsWith('act_')) return { id: path, account_status: this.accountStatus, currency: 'USD' };
    if (method === 'GET' && parts[1] === 'minimum_budgets') return { data: [{ currency: 'USD', ...this.minimumBudgets }] };
    const edgeKind: Record<string, FixtureObject['kind']> = { campaigns: 'campaign', adsets: 'adset', adcreatives: 'adcreative', ads: 'ad' };
    if (parts[0]?.startsWith('act_') && parts[1] && edgeKind[parts[1]]) {
      const kind = edgeKind[parts[1]]!;
      if (method === 'GET') {
        const f = (params.filtering as { value: string }[] | undefined)?.[0]?.value;
        return { data: this.byKind(kind).filter((o) => !f || o.name.includes(f)).map((o) => ({ id: o.id, name: o.name })) };
      }
      const id = `${++this.n}${kind === 'campaign' ? '0' : kind === 'adset' ? '1' : kind === 'adcreative' ? '2' : '3'}`;
      this.objects.set(id, { id, kind, name: String(params.name ?? id), status: (params.status as 'PAUSED') ?? 'PAUSED', params: structuredClone(params) });
      return { id };
    }
    if (parts[1] === 'adimages' && method === 'POST') {
      const hash = `hash${++this.n}`;
      return { images: { img: { hash } } };
    }
    if (parts[1] === 'insights' && method === 'GET') {
      const range = params.time_range as { since: string; until: string };
      return { data: (this.insights.get(parts[0]!) ?? []).filter((r) => (r.date_start as string) >= range.since && (r.date_start as string) <= range.until) };
    }
    const obj = this.objects.get(parts[0]!);
    if (!obj) throw new MetaError('validation', `Unsupported get request. Object with ID '${parts[0]}' does not exist`, 100);
    if (method === 'POST') {
      if (params.status) {
        obj.status = params.status as 'ACTIVE' | 'PAUSED';
        if (obj.kind === 'ad' && obj.effectiveStatus !== 'DISAPPROVED') obj.effectiveStatus = obj.status === 'ACTIVE' ? (this.reviewOnActivate && !obj.effectiveStatus ? 'PENDING_REVIEW' : 'ACTIVE') : 'PAUSED';
      }
      Object.assign(obj.params, params);
      return { success: true };
    }
    // GET ad status
    if (obj.kind === 'ad') {
      let eff = obj.effectiveStatus ?? (obj.status === 'ACTIVE' ? 'ACTIVE' : 'PAUSED');
      if (eff === 'PENDING_REVIEW') {
        obj.effectiveStatus = 'ACTIVE'; // review completes by the next read
        eff = 'PENDING_REVIEW';
      }
      return { id: obj.id, effective_status: eff, configured_status: obj.status, ad_review_feedback: obj.reviewFeedback ? { global: obj.reviewFeedback } : undefined };
    }
    return { id: obj.id, name: obj.name, status: obj.status };
  }
}
