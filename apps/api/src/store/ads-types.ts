import type { AdActivity, AdCampaign, AdChannel, AdPackage, Attribution, LedgerEntry, ReportSnapshot } from '@starticks/shared';

export type AdJobType = 'provision' | 'activate' | 'pause' | 'resume' | 'stop' | 'sync' | 'post_spend' | 'settle' | 'update_budget';

/** Durable background work. Deterministic ids make enqueueing idempotent (one live job per type/campaign/channel). */
export interface AdJob {
  id: string;
  type: AdJobType;
  campaignId: string;
  channel?: AdChannel;
  status: 'pending' | 'running' | 'done' | 'failed';
  runAt: string;
  attempts: number;
  lastError?: { at: string; code?: number; message: string; transient: boolean };
  /** Step-by-step progress for multi-step work (Meta provisioning). */
  state: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface AdClick {
  id: string;
  campaignId: string;
  orgId: string;
  eventId: string;
  channel: AdChannel;
  placement?: string;
  viewerKey: string;
  userId?: string;
  creativeId?: string;
  at: string;
}

export interface AdDailyRow {
  campaignId: string;
  date: string;
  channel: AdChannel;
  /** placement (starticks) or position (meta) or 'all' */
  key: string;
  creativeId?: string;
  impressions: number;
  clicks: number;
  spendMicros: number;
  /** Qualified impressions that arrived after the budget cap (never billed). */
  unbilled: number;
}

export interface AdCounter {
  channel: AdChannel;
  spentMicros: number;
  /** Cents already posted to the ledger as media_spend (Starticks channel). */
  postedCents: number;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  permission?: string;
  action: string;
  target: string;
  reason?: string;
  before?: unknown;
  after?: unknown;
}

export interface AdsStore {
  listPackages(): Promise<AdPackage[]>;
  /** ConflictError if this key+version exists (versions are immutable). */
  putPackage(p: AdPackage): Promise<void>;

  getCampaign(id: string): Promise<AdCampaign | null>;
  /** Optimistic locking: stored version must equal c.version - 1 (ConflictError otherwise). New campaigns use version 1. */
  putCampaign(c: AdCampaign): Promise<void>;
  listOrgCampaigns(orgId: string): Promise<AdCampaign[]>;
  listAllCampaigns(): Promise<AdCampaign[]>;

  /** Appends once per idempotencyKey. Returns false when the key was already used. */
  addLedger(e: LedgerEntry): Promise<boolean>;
  listLedger(campaignId: string): Promise<LedgerEntry[]>;
  listAllLedger(): Promise<LedgerEntry[]>;

  /** Atomically adds spend only while spentMicros + micros <= capMicros. Returns false at the cap. */
  addSpend(campaignId: string, channel: AdChannel, micros: number, capMicros: number): Promise<boolean>;
  getCounters(campaignId: string): Promise<AdCounter[]>;
  setPosted(campaignId: string, channel: AdChannel, postedCents: number): Promise<void>;
  bumpDaily(row: Omit<AdDailyRow, 'impressions' | 'clicks' | 'spendMicros' | 'unbilled'>, inc: Partial<Pick<AdDailyRow, 'impressions' | 'clicks' | 'spendMicros' | 'unbilled'>>): Promise<void>;
  listDaily(campaignId: string): Promise<AdDailyRow[]>;

  /** Counter with a limit (dedupe = limit 1). Keys include their time bucket. Returns false when at the limit. */
  bump(key: string, limit: number, ttlSeconds: number): Promise<boolean>;

  putClick(c: AdClick): Promise<void>;
  getClick(id: string): Promise<AdClick | null>;
  listUserClicks(userId: string): Promise<AdClick[]>;

  /** Credit-once: false when the order already has an attribution (unless overwrite). */
  putAttribution(a: Attribution, opts?: { overwrite?: boolean }): Promise<boolean>;
  getAttribution(orderId: string): Promise<Attribution | null>;
  listAttributions(campaignId: string): Promise<Attribution[]>;

  putSnapshot(s: ReportSnapshot): Promise<void>;
  listSnapshots(campaignId: string): Promise<ReportSnapshot[]>;

  putActivity(a: AdActivity): Promise<void>;
  listActivity(campaignId: string): Promise<AdActivity[]>;

  putAudit(a: AuditEntry): Promise<void>;
  listAudit(limit: number): Promise<AuditEntry[]>;

  putJob(j: AdJob): Promise<void>;
  getJob(id: string): Promise<AdJob | null>;
  listDueJobs(nowIso: string, limit: number): Promise<AdJob[]>;
  listJobs(campaignId?: string): Promise<AdJob[]>;
}
