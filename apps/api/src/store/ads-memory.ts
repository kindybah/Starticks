import type { AdActivity, AdCampaign, AdChannel, AdPackage, Attribution, LedgerEntry, ReportSnapshot } from '@starticks/shared';
import type { AdClick, AdCounter, AdDailyRow, AdJob, AdsStore, AuditEntry } from './ads-types';
import { ConflictError } from './types';

const clone = <T>(v: T): T => structuredClone(v);

export class MemoryAdsStore implements AdsStore {
  packages = new Map<string, AdPackage>();
  campaigns = new Map<string, AdCampaign>();
  ledger: LedgerEntry[] = [];
  ledgerKeys = new Set<string>();
  counters = new Map<string, AdCounter>(); // `${campaignId}#${channel}`
  daily = new Map<string, AdDailyRow>();
  bumps = new Map<string, { n: number; exp: number }>();
  clicks = new Map<string, AdClick>();
  attributions = new Map<string, Attribution>();
  snapshots: ReportSnapshot[] = [];
  activity: AdActivity[] = [];
  audit: AuditEntry[] = [];
  jobs = new Map<string, AdJob>();
  /** Test hook: wall clock used for bump expiry. */
  now = () => Date.now();

  async listPackages() {
    return [...this.packages.values()].map(clone);
  }
  async putPackage(p: AdPackage) {
    if (this.packages.has(p.id)) throw new ConflictError('Package version exists');
    this.packages.set(p.id, clone(p));
  }

  async getCampaign(id: string) {
    const c = this.campaigns.get(id);
    return c ? clone(c) : null;
  }
  async putCampaign(c: AdCampaign) {
    const cur = this.campaigns.get(c.id);
    if ((cur?.version ?? 0) !== c.version - 1) throw new ConflictError('Campaign changed; reload and try again');
    this.campaigns.set(c.id, clone(c));
  }
  async listOrgCampaigns(orgId: string) {
    return [...this.campaigns.values()].filter((c) => c.orgId === orgId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(clone);
  }
  async listAllCampaigns() {
    return [...this.campaigns.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(clone);
  }

  async addLedger(e: LedgerEntry) {
    if (this.ledgerKeys.has(e.idempotencyKey)) return false;
    this.ledgerKeys.add(e.idempotencyKey);
    this.ledger.push(clone(e));
    return true;
  }
  async listLedger(campaignId: string) {
    return this.ledger.filter((e) => e.campaignId === campaignId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(clone);
  }
  async listAllLedger() {
    return this.ledger.map(clone);
  }

  private ctr(campaignId: string, channel: AdChannel) {
    const k = `${campaignId}#${channel}`;
    let c = this.counters.get(k);
    if (!c) this.counters.set(k, (c = { channel, spentMicros: 0, postedCents: 0 }));
    return c;
  }
  async addSpend(campaignId: string, channel: AdChannel, micros: number, capMicros: number) {
    const c = this.ctr(campaignId, channel);
    if (c.spentMicros + micros > capMicros) return false;
    c.spentMicros += micros;
    return true;
  }
  async getCounters(campaignId: string) {
    return [...this.counters.entries()].filter(([k]) => k.startsWith(`${campaignId}#`)).map(([, v]) => clone(v));
  }
  async setPosted(campaignId: string, channel: AdChannel, postedCents: number) {
    this.ctr(campaignId, channel).postedCents = postedCents;
  }
  async bumpDaily(row: Omit<AdDailyRow, 'impressions' | 'clicks' | 'spendMicros' | 'unbilled'>, inc: Partial<Pick<AdDailyRow, 'impressions' | 'clicks' | 'spendMicros' | 'unbilled'>>) {
    const k = `${row.campaignId}#${row.date}#${row.channel}#${row.key}#${row.creativeId ?? ''}`;
    const cur = this.daily.get(k) ?? { ...row, impressions: 0, clicks: 0, spendMicros: 0, unbilled: 0 };
    cur.impressions += inc.impressions ?? 0;
    cur.clicks += inc.clicks ?? 0;
    cur.spendMicros += inc.spendMicros ?? 0;
    cur.unbilled += inc.unbilled ?? 0;
    this.daily.set(k, cur);
  }
  async listDaily(campaignId: string) {
    return [...this.daily.values()].filter((r) => r.campaignId === campaignId).map(clone);
  }

  async bump(key: string, limit: number, ttlSeconds: number) {
    const cur = this.bumps.get(key);
    const t = this.now();
    if (cur && cur.exp > t) {
      if (cur.n >= limit) return false;
      cur.n++;
      return true;
    }
    this.bumps.set(key, { n: 1, exp: t + ttlSeconds * 1000 });
    return true;
  }

  async putClick(c: AdClick) {
    this.clicks.set(c.id, clone(c));
  }
  async getClick(id: string) {
    const c = this.clicks.get(id);
    return c ? clone(c) : null;
  }
  async listUserClicks(userId: string) {
    return [...this.clicks.values()].filter((c) => c.userId === userId).map(clone);
  }

  async putAttribution(a: Attribution, opts: { overwrite?: boolean } = {}) {
    if (this.attributions.has(a.orderId) && !opts.overwrite) return false;
    this.attributions.set(a.orderId, clone(a));
    return true;
  }
  async getAttribution(orderId: string) {
    const a = this.attributions.get(orderId);
    return a ? clone(a) : null;
  }
  async listAttributions(campaignId: string) {
    return [...this.attributions.values()].filter((a) => a.campaignId === campaignId).map(clone);
  }

  async putSnapshot(s: ReportSnapshot) {
    this.snapshots.push(clone(s));
  }
  async listSnapshots(campaignId: string) {
    return this.snapshots.filter((s) => s.campaignId === campaignId).map(clone);
  }

  async putActivity(a: AdActivity) {
    this.activity.push(clone(a));
  }
  async listActivity(campaignId: string) {
    return this.activity.filter((a) => a.campaignId === campaignId).sort((a, b) => b.at.localeCompare(a.at)).map(clone);
  }

  async putAudit(a: AuditEntry) {
    this.audit.push(clone(a));
  }
  async listAudit(limit: number) {
    return [...this.audit].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit).map(clone);
  }

  async putJob(j: AdJob) {
    this.jobs.set(j.id, clone(j));
  }
  async getJob(id: string) {
    const j = this.jobs.get(id);
    return j ? clone(j) : null;
  }
  async listDueJobs(nowIso: string, limit: number) {
    return [...this.jobs.values()]
      .filter((j) => j.status === 'pending' && j.runAt <= nowIso)
      .sort((a, b) => a.runAt.localeCompare(b.runAt))
      .slice(0, limit)
      .map(clone);
  }
  async listJobs(campaignId?: string) {
    return [...this.jobs.values()].filter((j) => !campaignId || j.campaignId === campaignId).map(clone);
  }
}
