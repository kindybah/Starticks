import { ConditionalCheckFailedException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { GetCommand, PutCommand, QueryCommand, ScanCommand, TransactWriteCommand, UpdateCommand, type DynamoDBDocumentClient, type QueryCommandInput } from '@aws-sdk/lib-dynamodb';
import type { AdActivity, AdCampaign, AdChannel, AdPackage, Attribution, LedgerEntry, ReportSnapshot } from '@starticks/shared';
import type { AdClick, AdCounter, AdDailyRow, AdJob, AdsStore, AuditEntry } from './ads-types';
import { ConflictError } from './types';

/**
 * Ads items in the same single table:
 *
 *  item           PK                    SK                                   GSI1PK / GSI1SK            GSI2PK / GSI2SK
 *  package ver    ADPKG#key             V#000003
 *  campaign       ADCMP#id              META                                                            ADORG#orgId / createdAt
 *  ledger entry   ADCMP#id              LEDGER#createdAt#id
 *  ledger key     ADLKEY#idempotency    LOCK
 *  counter        ADCMP#id              CTR#channel
 *  daily stats    ADCMP#id              DAY#date#channel#key#creative
 *  snapshot       ADCMP#id              SNAP#date#channel#v0003
 *  activity       ADCMP#id              ACT#at#id
 *  bump           ADBUMP#key            X                                    (ttl)
 *  click          ADCLICK#id            META                                 USERCLICKS#uid / at (ttl 30 days)
 *  attribution    ADATTR#orderId        META                                                            ADCMPATTR#campaignId / orderedAt
 *  audit          ADAUDIT               at#id
 *  job            ADJOB#id              META                                 ADJOBS#pending / runAt (only while pending)
 */
export class DynamoAdsStore implements AdsStore {
  constructor(private table: string, private db: DynamoDBDocumentClient) {}

  private strip<T>(item: Record<string, unknown> | undefined): T | null {
    if (!item) return null;
    const { PK, SK, GSI1PK, GSI1SK, GSI2PK, GSI2SK, type, ttl, ...rest } = item;
    return rest as T;
  }
  private async query<T>(input: Omit<QueryCommandInput, 'TableName'>): Promise<T[]> {
    const out: T[] = [];
    let ExclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const r = await this.db.send(new QueryCommand({ TableName: this.table, ...input, ExclusiveStartKey }));
      out.push(...(r.Items ?? []).map((i) => this.strip<T>(i)!));
      ExclusiveStartKey = r.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return out;
  }
  private async scan<T>(type: string): Promise<T[]> {
    const out: T[] = [];
    let ExclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const r = await this.db.send(
        new ScanCommand({ TableName: this.table, FilterExpression: '#t = :t', ExpressionAttributeNames: { '#t': 'type' }, ExpressionAttributeValues: { ':t': type }, ExclusiveStartKey }),
      );
      out.push(...(r.Items ?? []).map((i) => this.strip<T>(i)!));
      ExclusiveStartKey = r.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return out;
  }
  private part = (pk: string, prefix: string) =>
    this.query<Record<string, unknown>>({ KeyConditionExpression: 'PK = :pk AND begins_with(SK, :p)', ExpressionAttributeValues: { ':pk': pk, ':p': prefix } });

  // ---------------- Packages ----------------
  async listPackages() {
    return this.scan<AdPackage>('adPackage');
  }
  async putPackage(p: AdPackage) {
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: { PK: `ADPKG#${p.key}`, SK: `V#${String(p.version).padStart(6, '0')}`, type: 'adPackage', ...p },
          ConditionExpression: 'attribute_not_exists(PK)',
        }),
      );
    } catch (e) {
      if (e instanceof ConditionalCheckFailedException) throw new ConflictError('Package version exists');
      throw e;
    }
  }

  // ---------------- Campaigns ----------------
  async getCampaign(id: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `ADCMP#${id}`, SK: 'META' } }));
    return this.strip<AdCampaign>(r.Item);
  }
  async putCampaign(c: AdCampaign) {
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: { PK: `ADCMP#${c.id}`, SK: 'META', type: 'adCampaign', GSI2PK: `ADORG#${c.orgId}`, GSI2SK: c.createdAt, ...c },
          ConditionExpression: c.version === 1 ? 'attribute_not_exists(PK)' : '#v = :prev',
          ExpressionAttributeNames: c.version === 1 ? undefined : { '#v': 'version' },
          ExpressionAttributeValues: c.version === 1 ? undefined : { ':prev': c.version - 1 },
        }),
      );
    } catch (e) {
      if (e instanceof ConditionalCheckFailedException) throw new ConflictError('Campaign changed; reload and try again');
      throw e;
    }
  }
  async listOrgCampaigns(orgId: string) {
    const items = await this.query<AdCampaign>({ IndexName: 'GSI2', KeyConditionExpression: 'GSI2PK = :pk', ExpressionAttributeValues: { ':pk': `ADORG#${orgId}` }, ScanIndexForward: false });
    return items;
  }
  async listAllCampaigns() {
    return (await this.scan<AdCampaign>('adCampaign')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // ---------------- Ledger ----------------
  async addLedger(e: LedgerEntry) {
    try {
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: [
            { Put: { TableName: this.table, Item: { PK: `ADLKEY#${e.idempotencyKey}`, SK: 'LOCK', type: 'adLedgerKey' }, ConditionExpression: 'attribute_not_exists(PK)' } },
            { Put: { TableName: this.table, Item: { PK: `ADCMP#${e.campaignId}`, SK: `LEDGER#${e.createdAt}#${e.id}`, ...e, type: 'adLedger', ledgerType: e.type } } },
          ],
        }),
      );
      return true;
    } catch (err) {
      if (err instanceof TransactionCanceledException && err.CancellationReasons?.[0]?.Code === 'ConditionalCheckFailed') return false;
      throw err;
    }
  }
  // The entry's own `type` is stored as `ledgerType` (`type` is the table's item discriminator).
  private fromLedger = (r: Record<string, unknown>) => {
    const { ledgerType, ...rest } = r;
    return { ...rest, type: ledgerType } as LedgerEntry;
  };
  async listLedger(campaignId: string) {
    return (await this.part(`ADCMP#${campaignId}`, 'LEDGER#')).map(this.fromLedger);
  }
  async listAllLedger() {
    return (await this.scan<Record<string, unknown>>('adLedger')).map(this.fromLedger);
  }

  // ---------------- Counters & daily stats ----------------
  async addSpend(campaignId: string, channel: AdChannel, micros: number, capMicros: number) {
    try {
      await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { PK: `ADCMP#${campaignId}`, SK: `CTR#${channel}` },
          UpdateExpression: 'SET #ch = :ch, #t = :t ADD spentMicros :m',
          ConditionExpression: 'attribute_not_exists(spentMicros) OR spentMicros <= :limit',
          ExpressionAttributeNames: { '#ch': 'channel', '#t': 'type' },
          ExpressionAttributeValues: { ':m': micros, ':limit': capMicros - micros, ':ch': channel, ':t': 'adCounter' },
        }),
      );
      return micros <= capMicros;
    } catch (e) {
      if (e instanceof ConditionalCheckFailedException) return false;
      throw e;
    }
  }
  async getCounters(campaignId: string) {
    return (await this.part(`ADCMP#${campaignId}`, 'CTR#')).map((r) => ({ channel: r.channel as AdChannel, spentMicros: Number(r.spentMicros ?? 0), postedCents: Number(r.postedCents ?? 0) })) as AdCounter[];
  }
  async setPosted(campaignId: string, channel: AdChannel, postedCents: number) {
    await this.db.send(
      new UpdateCommand({
        TableName: this.table,
        Key: { PK: `ADCMP#${campaignId}`, SK: `CTR#${channel}` },
        UpdateExpression: 'SET postedCents = :p, #ch = :ch, #t = :t',
        ExpressionAttributeNames: { '#ch': 'channel', '#t': 'type' },
        ExpressionAttributeValues: { ':p': postedCents, ':ch': channel, ':t': 'adCounter' },
      }),
    );
  }
  async bumpDaily(row: Omit<AdDailyRow, 'impressions' | 'clicks' | 'spendMicros' | 'unbilled'>, inc: Partial<Pick<AdDailyRow, 'impressions' | 'clicks' | 'spendMicros' | 'unbilled'>>) {
    await this.db.send(
      new UpdateCommand({
        TableName: this.table,
        Key: { PK: `ADCMP#${row.campaignId}`, SK: `DAY#${row.date}#${row.channel}#${row.key}#${row.creativeId ?? ''}` },
        UpdateExpression: 'SET campaignId = :c, #d = :d, #ch = :ch, #k = :k, creativeId = :cr, #t = :t ADD impressions :i, clicks :cl, spendMicros :s, unbilled :u',
        ExpressionAttributeNames: { '#d': 'date', '#ch': 'channel', '#k': 'key', '#t': 'type' },
        ExpressionAttributeValues: {
          ':c': row.campaignId,
          ':d': row.date,
          ':ch': row.channel,
          ':k': row.key,
          ':cr': row.creativeId ?? '',
          ':t': 'adDaily',
          ':i': inc.impressions ?? 0,
          ':cl': inc.clicks ?? 0,
          ':s': inc.spendMicros ?? 0,
          ':u': inc.unbilled ?? 0,
        },
      }),
    );
  }
  async listDaily(campaignId: string) {
    return ((await this.part(`ADCMP#${campaignId}`, 'DAY#')) as unknown as AdDailyRow[]).map((r) => ({ ...r, creativeId: r.creativeId || undefined }));
  }

  async bump(key: string, limit: number, ttlSeconds: number) {
    try {
      await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { PK: `ADBUMP#${key}`, SK: 'X' },
          UpdateExpression: 'SET #ttl = if_not_exists(#ttl, :ttl), #t = :t ADD n :one',
          ConditionExpression: 'attribute_not_exists(n) OR n < :limit',
          ExpressionAttributeNames: { '#ttl': 'ttl', '#t': 'type' },
          ExpressionAttributeValues: { ':one': 1, ':limit': limit, ':ttl': Math.floor(Date.now() / 1000) + ttlSeconds, ':t': 'adBump' },
        }),
      );
      return true;
    } catch (e) {
      if (e instanceof ConditionalCheckFailedException) return false;
      throw e;
    }
  }

  // ---------------- Clicks & attribution ----------------
  async putClick(c: AdClick) {
    await this.db.send(
      new PutCommand({
        TableName: this.table,
        Item: {
          PK: `ADCLICK#${c.id}`,
          SK: 'META',
          type: 'adClick',
          ...(c.userId ? { GSI1PK: `USERCLICKS#${c.userId}`, GSI1SK: c.at } : {}),
          ttl: Math.floor(Date.parse(c.at) / 1000) + 30 * 86_400,
          ...c,
        },
      }),
    );
  }
  async getClick(id: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `ADCLICK#${id}`, SK: 'META' } }));
    return this.strip<AdClick>(r.Item);
  }
  async listUserClicks(userId: string) {
    return this.query<AdClick>({ IndexName: 'GSI1', KeyConditionExpression: 'GSI1PK = :pk', ExpressionAttributeValues: { ':pk': `USERCLICKS#${userId}` } });
  }
  async putAttribution(a: Attribution, opts: { overwrite?: boolean } = {}) {
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: { PK: `ADATTR#${a.orderId}`, SK: 'META', type: 'adAttribution', GSI2PK: `ADCMPATTR#${a.campaignId}`, GSI2SK: a.orderedAt, ...a },
          ConditionExpression: opts.overwrite ? undefined : 'attribute_not_exists(PK)',
        }),
      );
      return true;
    } catch (e) {
      if (e instanceof ConditionalCheckFailedException) return false;
      throw e;
    }
  }
  async getAttribution(orderId: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `ADATTR#${orderId}`, SK: 'META' } }));
    return this.strip<Attribution>(r.Item);
  }
  async listAttributions(campaignId: string) {
    return this.query<Attribution>({ IndexName: 'GSI2', KeyConditionExpression: 'GSI2PK = :pk', ExpressionAttributeValues: { ':pk': `ADCMPATTR#${campaignId}` } });
  }

  // ---------------- Snapshots, activity, audit ----------------
  async putSnapshot(s: ReportSnapshot) {
    await this.db.send(
      new PutCommand({ TableName: this.table, Item: { PK: `ADCMP#${s.campaignId}`, SK: `SNAP#${s.date}#${s.channel}#v${String(s.version).padStart(4, '0')}`, type: 'adSnapshot', ...s } }),
    );
  }
  async listSnapshots(campaignId: string) {
    return (await this.part(`ADCMP#${campaignId}`, 'SNAP#')) as unknown as ReportSnapshot[];
  }
  async putActivity(a: AdActivity) {
    await this.db.send(new PutCommand({ TableName: this.table, Item: { PK: `ADCMP#${a.campaignId}`, SK: `ACT#${a.at}#${a.id}`, type: 'adActivity', ...a } }));
  }
  async listActivity(campaignId: string) {
    return ((await this.part(`ADCMP#${campaignId}`, 'ACT#')) as unknown as AdActivity[]).reverse();
  }
  async putAudit(a: AuditEntry) {
    await this.db.send(new PutCommand({ TableName: this.table, Item: { PK: 'ADAUDIT', SK: `${a.at}#${a.id}`, type: 'adAudit', ...a } }));
  }
  async listAudit(limit: number) {
    const r = await this.db.send(new QueryCommand({ TableName: this.table, KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': 'ADAUDIT' }, ScanIndexForward: false, Limit: limit }));
    return (r.Items ?? []).map((i) => this.strip<AuditEntry>(i)!);
  }

  // ---------------- Jobs ----------------
  async putJob(j: AdJob) {
    await this.db.send(
      new PutCommand({
        TableName: this.table,
        Item: { PK: `ADJOB#${j.id}`, SK: 'META', ...(j.status === 'pending' ? { GSI1PK: 'ADJOBS#pending', GSI1SK: j.runAt } : {}), ...j, type: 'adJob', jobType: j.type },
      }),
    );
  }
  // The job's own `type` is stored as `jobType`.
  private fromJob = (r: Record<string, unknown> | null) => {
    if (!r) return null;
    const { jobType, ...rest } = r;
    return { ...rest, type: jobType } as AdJob;
  };
  async getJob(id: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `ADJOB#${id}`, SK: 'META' } }));
    return this.fromJob(this.strip<Record<string, unknown>>(r.Item));
  }
  async listDueJobs(nowIso: string, limit: number) {
    const r = await this.db.send(
      new QueryCommand({
        TableName: this.table,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :pk AND GSI1SK <= :now',
        ExpressionAttributeValues: { ':pk': 'ADJOBS#pending', ':now': nowIso },
        Limit: limit,
      }),
    );
    return (r.Items ?? []).map((i) => this.fromJob(this.strip<Record<string, unknown>>(i))!);
  }
  async listJobs(campaignId?: string) {
    const all = (await this.scan<Record<string, unknown>>('adJob')).map((r) => this.fromJob(r)!);
    return campaignId ? all.filter((j) => j.campaignId === campaignId) : all;
  }
}
