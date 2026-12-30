import { DynamoDBClient, TransactionCanceledException, ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  BatchWriteCommand,
  type ScanCommandInput,
  TransactWriteCommand,
  UpdateCommand,
  type QueryCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { normalizeTemplate } from '@starticks/shared';
import type { EventPayout, PaymentAuditEntry, PaymentLedgerEntry, ScanRecord, TeamMember } from '@starticks/shared';
import type { AppNotification, HelpArticle, Order, OrganizerRating, OrganizerVerification, Payout, SiteSettings, SupportMessage, SupportTicket, Ticket, TicketTemplate, VerificationStatus } from '@starticks/shared';
import {
  ConflictError,
  SoldOutError,
  type Reservation,
  type SocketConnection,
  type Store,
  type StoredEvent,
  type StoredUser,
  type UserPatch,
} from './types';
import { DynamoAdsStore } from './ads-dynamo';

/**
 * Single-table design. Access patterns and keys:
 *
 *  item          PK                 SK            GSI1PK / GSI1SK                 GSI2PK / GSI2SK
 *  user          USER#id            PROFILE
 *  email lock    EMAIL#email        EMAIL                (userId attr)
 *  event         EVENT#id           META          EVENTS#<status> / startsAt      ORG#orgId / createdAt
 *  order         ORDER#id           META          USERORDERS#uid / createdAt      EVENTORDERS#eid / createdAt
 *  ticket        TICKET#code        TICKET                                        EVENTTICKETS#eid / code
 *  like          USER#uid           LIKE#eid
 *  template      TEMPLATE#id        META                                          ORGTPL#orgId / updatedAt
 *  site settings SITE               SETTINGS
 *  meta record   META#key           META
 *  notification  USER#uid           NOTIF#createdAt#id
 *  payout        PAYOUT#id          META                                          ORGPAYOUT#orgId / createdAt
 *  verification  USER#orgId         VERIFICATION                                  VERIFQ#<status> / updatedAt
 *  follow        USER#uid           FOLLOW#orgId                                  FOLLOWERS#orgId / uid
 *  rating        ORGRATINGS#orgId   RATING#uid
 *  support tkt   SUPPORT#id         META          USERSUPPORT#uid / lastMsgAt     SUPPORTQ#<status> / lastMsgAt
 *  support msg   SUPPORT#ticketId   MSG#createdAt#id
 *  help article  HELP#id            META
 *  team member   ORG#orgId          MEMBER#id     MEMBERUSER#uid / orgId (active only)
 *  ws connection WSCONN#connId      META          USERWS#uid / connectedAt        AGENTWS / connId     (ttl)
 *  pay ledger    PLEDGER#id         META          PLEDGERORG#orgId / createdAt    PLEDGEREVT#eid / createdAt
 *  event payout  EVPAYOUT#eid       META                                          ORGEVPAYOUT#orgId / eid
 *  pay audit     PAUDIT#eid         AUDIT#at#id
 *  claim / lock  CLAIM#key          CLAIM         (ttl; expiresAt also checked in the condition)
 *
 *  Admin listings (all users / events / orders) use a filtered Scan on `type`; fine at MVP scale.
 */
export class DynamoStore implements Store {
  private db: DynamoDBDocumentClient;
  readonly ads: DynamoAdsStore;
  constructor(private table: string, client = new DynamoDBClient({})) {
    this.db = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });
    this.ads = new DynamoAdsStore(table, this.db);
  }

  private async queryAll<T>(input: Omit<QueryCommandInput, 'TableName'>): Promise<T[]> {
    const out: T[] = [];
    let ExclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const r = await this.db.send(new QueryCommand({ TableName: this.table, ...input, ExclusiveStartKey }));
      out.push(...((r.Items ?? []) as T[]));
      ExclusiveStartKey = r.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return out;
  }

  private async scanType<T>(type: string): Promise<T[]> {
    const out: T[] = [];
    let ExclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const input: ScanCommandInput = {
        TableName: this.table,
        FilterExpression: '#t = :t',
        ExpressionAttributeNames: { '#t': 'type' },
        ExpressionAttributeValues: { ':t': type },
        ExclusiveStartKey,
      };
      const r = await this.db.send(new ScanCommand(input));
      out.push(...((r.Items ?? []).map((i) => DynamoStore.strip<T>(i)!)));
      ExclusiveStartKey = r.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return out;
  }

  private static strip<T>(item: Record<string, unknown> | undefined): T | null {
    if (!item) return null;
    const { PK, SK, GSI1PK, GSI1SK, GSI2PK, GSI2SK, type, ...rest } = item;
    return rest as T;
  }

  private eventItem(e: StoredEvent) {
    return {
      PK: `EVENT#${e.id}`,
      SK: 'META',
      type: 'event',
      GSI1PK: `EVENTS#${e.status}`,
      GSI1SK: e.startsAt,
      GSI2PK: `ORG#${e.organizerId}`,
      GSI2SK: e.createdAt,
      ...e,
    };
  }

  async createUser(u: StoredUser) {
    try {
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.table,
                Item: { PK: `EMAIL#${u.email}`, SK: 'EMAIL', type: 'email', userId: u.id },
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
            { Put: { TableName: this.table, Item: { PK: `USER#${u.id}`, SK: 'PROFILE', type: 'user', ...u } } },
          ],
        }),
      );
    } catch (err) {
      if (err instanceof TransactionCanceledException) throw new ConflictError('Email already registered');
      throw err;
    }
  }
  async getUser(id: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `USER#${id}`, SK: 'PROFILE' } }));
    return DynamoStore.strip<StoredUser>(r.Item);
  }
  async getUserByEmail(email: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `EMAIL#${email}`, SK: 'EMAIL' } }));
    const userId = r.Item?.userId as string | undefined;
    return userId ? this.getUser(userId) : null;
  }
  async setOrganizerName(id: string, organizerName: string) {
    await this.db.send(
      new UpdateCommand({
        TableName: this.table,
        Key: { PK: `USER#${id}`, SK: 'PROFILE' },
        UpdateExpression: 'SET organizerName = :n',
        ExpressionAttributeValues: { ':n': organizerName },
      }),
    );
  }

  async createEvent(e: StoredEvent) {
    await this.db.send(
      new PutCommand({ TableName: this.table, Item: this.eventItem(e), ConditionExpression: 'attribute_not_exists(PK)' }),
    );
  }
  async replaceEvent(e: StoredEvent) {
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: this.eventItem(e),
          ConditionExpression: 'version = :prev',
          ExpressionAttributeValues: { ':prev': e.version - 1 },
        }),
      );
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) throw new ConflictError('Event changed, retry');
      throw err;
    }
  }
  async getEvent(id: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `EVENT#${id}`, SK: 'META' } }));
    return DynamoStore.strip<StoredEvent>(r.Item);
  }
  async deleteEvent(id: string) {
    await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `EVENT#${id}`, SK: 'META' } }));
  }
  async listPublishedEvents() {
    const items = await this.queryAll<Record<string, unknown>>({
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': 'EVENTS#published' },
    });
    return items.map((i) => DynamoStore.strip<StoredEvent>(i)!);
  }
  async listOrganizerEvents(organizerId: string) {
    const items = await this.queryAll<Record<string, unknown>>({
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk',
      ExpressionAttributeValues: { ':pk': `ORG#${organizerId}` },
      ScanIndexForward: false,
    });
    return items.map((i) => DynamoStore.strip<StoredEvent>(i)!);
  }

  async createOrder(order: Order, event: StoredEvent, reservations: Reservation[], opts: { writeTickets?: boolean; onlyNew?: boolean } = {}) {
    const names: Record<string, string> = {};
    const values: Record<string, unknown> = { ':one': 1 };
    const sets: string[] = [];
    const conds: string[] = [];
    reservations.forEach((r, n) => {
      const idx = event.tiers.findIndex((t) => t.id === r.tierId);
      const tier = event.tiers[idx];
      if (!tier) throw new SoldOutError('Unknown ticket type');
      // Guard against concurrent sales (sold) and against a concurrent tier reorder (id).
      sets.push(`tiers[${idx}].sold = tiers[${idx}].sold + :q${n}`);
      conds.push(`tiers[${idx}].id = :id${n} AND tiers[${idx}].sold <= :max${n}`);
      values[`:q${n}`] = r.quantity;
      values[`:id${n}`] = r.tierId;
      values[`:max${n}`] = tier.capacity - r.quantity;
    });
    try {
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.table,
                Key: { PK: `EVENT#${event.id}`, SK: 'META' },
                UpdateExpression: `SET ${sets.join(', ')}, version = version + :one`,
                ConditionExpression: `#status = :published AND ${conds.join(' AND ')}`,
                ExpressionAttributeNames: { ...names, '#status': 'status' },
                ExpressionAttributeValues: { ...values, ':published': 'published' },
              },
            },
            {
              Put: {
                TableName: this.table,
                Item: {
                  PK: `ORDER#${order.id}`,
                  SK: 'META',
                  type: 'order',
                  GSI1PK: `USERORDERS#${order.userId}`,
                  GSI1SK: order.createdAt,
                  GSI2PK: `EVENTORDERS#${order.eventId}`,
                  GSI2SK: order.createdAt,
                  ...order,
                },
                ...(opts.onlyNew ? { ConditionExpression: 'attribute_not_exists(PK)' } : {}),
              },
            },
            ...(opts.writeTickets === false ? [] : order.tickets).map((t) => ({
              Put: {
                TableName: this.table,
                Item: {
                  PK: `TICKET#${t.code}`,
                  SK: 'TICKET',
                  type: 'ticket',
                  GSI2PK: `EVENTTICKETS#${t.eventId}`,
                  GSI2SK: t.code,
                  ...t,
                },
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            })),
          ],
        }),
      );
    } catch (err) {
      if (err instanceof TransactionCanceledException) throw new SoldOutError('Not enough tickets left');
      throw err;
    }
  }
  async listUserOrders(userId: string) {
    const items = await this.queryAll<Record<string, unknown>>({
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': `USERORDERS#${userId}` },
      ScanIndexForward: false,
    });
    return items.map((i) => DynamoStore.strip<Order>(i)!);
  }
  async listEventOrders(eventId: string) {
    const items = await this.queryAll<Record<string, unknown>>({
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk',
      ExpressionAttributeValues: { ':pk': `EVENTORDERS#${eventId}` },
    });
    return items.map((i) => DynamoStore.strip<Order>(i)!);
  }
  async listEventTickets(eventId: string) {
    const items = await this.queryAll<Record<string, unknown>>({
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk',
      ExpressionAttributeValues: { ':pk': `EVENTTICKETS#${eventId}` },
    });
    return items.map((i) => DynamoStore.strip<Ticket>(i)!);
  }
  async getTicket(code: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `TICKET#${code}`, SK: 'TICKET' } }));
    return DynamoStore.strip<Ticket>(r.Item);
  }
  async checkIn(code: string, at: string, by?: string) {
    try {
      const r = await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { PK: `TICKET#${code}`, SK: 'TICKET' },
          UpdateExpression: by ? 'SET checkedInAt = :at, checkedInBy = :by' : 'SET checkedInAt = :at',
          ConditionExpression: 'attribute_exists(PK) AND attribute_not_exists(checkedInAt)',
          ExpressionAttributeValues: by ? { ':at': at, ':by': by } : { ':at': at },
          ReturnValues: 'ALL_NEW',
        }),
      );
      return DynamoStore.strip<Ticket>(r.Attributes)!;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) throw new ConflictError('Already checked in');
      throw err;
    }
  }

  async setLike(userId: string, eventId: string, liked: boolean) {
    const Key = { PK: `USER#${userId}`, SK: `LIKE#${eventId}` };
    if (liked) await this.db.send(new PutCommand({ TableName: this.table, Item: { ...Key, type: 'like', eventId } }));
    else await this.db.send(new DeleteCommand({ TableName: this.table, Key }));
  }
  async listLikes(userId: string) {
    const items = await this.queryAll<{ eventId: string }>({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :like)',
      ExpressionAttributeValues: { ':pk': `USER#${userId}`, ':like': 'LIKE#' },
    });
    return items.map((i) => i.eventId);
  }

  async updateUser(id: string, patch: UserPatch) {
    const sets: string[] = [];
    const removes: string[] = [];
    const names: Record<string, string> = {};
    const values: Record<string, unknown> = {};
    let n = 0;
    const set = (attr: string, v: unknown) => {
      n++;
      names[`#a${n}`] = attr;
      if (v === undefined || v === null) removes.push(`#a${n}`);
      else {
        values[`:v${n}`] = v;
        sets.push(`#a${n} = :v${n}`);
      }
    };
    for (const k of ['role', 'emailVerified', 'stripeAccountId', 'stripeConnect', 'tokenVersion', 'passwordHash', 'suspended', 'name', 'organizerProfile', 'organizerVerification', 'adminPermissions', 'theme', 'language', 'blockedOrganizerIds'] as const)
      if (patch[k] !== undefined) set(k, patch[k]);
    if (patch.organizerName !== undefined) set('organizerName', patch.organizerName);
    if (patch.profile)
      for (const k of ['avatarUrl', 'phone', 'bio', 'city', 'country', 'birthday', 'interests'] as const) set(k, patch.profile[k]);
    if (!sets.length && !removes.length) return;
    await this.db.send(
      new UpdateCommand({
        TableName: this.table,
        Key: { PK: `USER#${id}`, SK: 'PROFILE' },
        UpdateExpression: [sets.length ? `SET ${sets.join(', ')}` : '', removes.length ? `REMOVE ${removes.join(', ')}` : ''].join(' ').trim(),
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: Object.keys(values).length ? values : undefined,
      }),
    );
  }
  async deleteUser(id: string) {
    const u = await this.getUser(id);
    if (!u) return;
    // Likes, follows, notifications and the verification record live under the user's partition; remove them with the account.
    for (const prefix of ['LIKE#', 'NOTIF#', 'FOLLOW#', 'VERIFICATION']) {
      const rows = await this.queryAll<{ SK: string }>({
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :p)',
        ExpressionAttributeValues: { ':pk': `USER#${id}`, ':p': prefix },
      });
      for (const r of rows) await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `USER#${id}`, SK: r.SK } }));
    }
    await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `EMAIL#${u.email}`, SK: 'EMAIL' } }));
    await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `USER#${id}`, SK: 'PROFILE' } }));
  }
  async listUsers() {
    return this.scanType<StoredUser>('user');
  }
  async listAllEvents() {
    return this.scanType<StoredEvent>('event');
  }
  async listAllOrders() {
    return this.scanType<Order>('order');
  }
  async deleteOrder(order: Order) {
    for (const t of order.tickets) await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `TICKET#${t.code}`, SK: 'TICKET' } }));
    await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `ORDER#${order.id}`, SK: 'META' } }));
  }

  async getSiteSettings() {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: 'SITE', SK: 'SETTINGS' } }));
    return DynamoStore.strip<SiteSettings>(r.Item);
  }
  async putSiteSettings(settings: SiteSettings) {
    await this.db.send(new PutCommand({ TableName: this.table, Item: { PK: 'SITE', SK: 'SETTINGS', type: 'site', ...settings } }));
  }

  async listTemplates(organizerId: string) {
    const items = await this.queryAll<Record<string, unknown>>({
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk',
      ExpressionAttributeValues: { ':pk': `ORGTPL#${organizerId}` },
      ScanIndexForward: false,
    });
    return items.map((i) => normalizeTemplate(DynamoStore.strip<TicketTemplate>(i)!));
  }
  async getTemplate(id: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `TEMPLATE#${id}`, SK: 'META' } }));
    const t = DynamoStore.strip<TicketTemplate>(r.Item);
    return t ? normalizeTemplate(t) : null;
  }
  async putTemplate(t: TicketTemplate) {
    await this.db.send(
      new PutCommand({
        TableName: this.table,
        Item: { PK: `TEMPLATE#${t.id}`, SK: 'META', type: 'template', GSI2PK: `ORGTPL#${t.organizerId}`, GSI2SK: t.updatedAt, ...t },
      }),
    );
  }
  async deleteTemplate(id: string) {
    await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `TEMPLATE#${id}`, SK: 'META' } }));
  }

  async getMeta<T>(key: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `META#${key}`, SK: 'META' } }));
    return (r.Item?.value as T | undefined) ?? null;
  }
  async putMeta<T>(key: string, value: T) {
    await this.db.send(new PutCommand({ TableName: this.table, Item: { PK: `META#${key}`, SK: 'META', type: 'meta', value } }));
  }
  async deleteMeta(key: string) {
    await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `META#${key}`, SK: 'META' } }));
  }

  async putNotification(n: AppNotification) {
    await this.db.send(
      new PutCommand({ TableName: this.table, Item: { PK: `USER#${n.userId}`, SK: `NOTIF#${n.createdAt}#${n.id}`, type: 'notification', ...n } }),
    );
  }
  async listNotifications(userId: string, limit: number) {
    const r = await this.db.send(
      new QueryCommand({
        TableName: this.table,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :n)',
        ExpressionAttributeValues: { ':pk': `USER#${userId}`, ':n': 'NOTIF#' },
        ScanIndexForward: false,
        Limit: limit,
      }),
    );
    return (r.Items ?? []).map((i) => DynamoStore.strip<AppNotification>(i)!);
  }
  async markNotificationsRead(userId: string, ids: string[] | 'all', at: string) {
    const unread = (await this.listNotifications(userId, 200)).filter((n) => !n.readAt && (ids === 'all' || ids.includes(n.id)));
    for (const n of unread)
      await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { PK: `USER#${userId}`, SK: `NOTIF#${n.createdAt}#${n.id}` },
          UpdateExpression: 'SET readAt = :at',
          ExpressionAttributeValues: { ':at': at },
        }),
      );
  }

  private orderItem(order: Order) {
    return {
      PK: `ORDER#${order.id}`,
      SK: 'META',
      type: 'order',
      GSI1PK: `USERORDERS#${order.userId}`,
      GSI1SK: order.createdAt,
      GSI2PK: `EVENTORDERS#${order.eventId}`,
      GSI2SK: order.createdAt,
      ...order,
    };
  }
  async getOrder(id: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `ORDER#${id}`, SK: 'META' } }));
    return DynamoStore.strip<Order>(r.Item);
  }
  async updateOrder(order: Order) {
    await this.db.send(new PutCommand({ TableName: this.table, Item: this.orderItem(order) }));
  }
  async transitionOrder(order: Order, from: Order['status']) {
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: this.orderItem(order),
          ConditionExpression: '#status = :from',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: { ':from': from },
        }),
      );
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  }
  /** Batched writes (25 per request, a few in parallel) so large print runs finish well inside the Lambda timeout. */
  private async batchWrite(requests: Record<string, unknown>[]) {
    const chunks: Record<string, unknown>[][] = [];
    for (let i = 0; i < requests.length; i += 25) chunks.push(requests.slice(i, i + 25));
    for (let i = 0; i < chunks.length; i += 4) {
      await Promise.all(
        chunks.slice(i, i + 4).map(async (chunk) => {
          let pending: Record<string, unknown>[] | undefined = chunk;
          for (let attempt = 0; pending?.length && attempt < 6; attempt++) {
            if (attempt) await new Promise((r) => setTimeout(r, 50 * 2 ** attempt));
            const r: { UnprocessedItems?: Record<string, Record<string, unknown>[]> } = await this.db.send(new BatchWriteCommand({ RequestItems: { [this.table]: pending as never } }));
            pending = r.UnprocessedItems?.[this.table];
          }
          if (pending?.length) throw new Error(`DynamoDB batch write left ${pending.length} items unprocessed`);
        }),
      );
    }
  }
  async putTickets(tickets: Ticket[]) {
    await this.batchWrite(tickets.map((t) => ({ PutRequest: { Item: { PK: `TICKET#${t.code}`, SK: 'TICKET', type: 'ticket', GSI2PK: `EVENTTICKETS#${t.eventId}`, GSI2SK: t.code, ...t } } })));
  }
  async deleteTickets(codes: string[]) {
    await this.batchWrite(codes.map((c) => ({ DeleteRequest: { Key: { PK: `TICKET#${c}`, SK: 'TICKET' } } })));
  }
  async releaseInventory(eventId: string, reservations: Reservation[]) {
    // Re-read each attempt so tier positions are current; the id + sold guards make it safe against concurrent edits.
    for (let attempt = 0; attempt < 3; attempt++) {
      const e = await this.getEvent(eventId);
      if (!e) return;
      const sets: string[] = [];
      const conds: string[] = [];
      const values: Record<string, unknown> = { ':one': 1 };
      reservations.forEach((r, n) => {
        const idx = e.tiers.findIndex((t) => t.id === r.tierId);
        if (idx < 0) return;
        const q = Math.min(r.quantity, e.tiers[idx]!.sold);
        if (q <= 0) return;
        sets.push(`tiers[${idx}].sold = tiers[${idx}].sold - :q${n}`);
        conds.push(`tiers[${idx}].id = :id${n} AND tiers[${idx}].sold >= :q${n}`);
        values[`:q${n}`] = q;
        values[`:id${n}`] = r.tierId;
      });
      if (!sets.length) return;
      try {
        await this.db.send(
          new UpdateCommand({
            TableName: this.table,
            Key: { PK: `EVENT#${eventId}`, SK: 'META' },
            UpdateExpression: `SET ${sets.join(', ')}, version = version + :one`,
            ConditionExpression: conds.join(' AND '),
            ExpressionAttributeValues: values,
          }),
        );
        return;
      } catch (err) {
        if (!(err instanceof ConditionalCheckFailedException)) throw err;
      }
    }
  }

  async putPayout(p: Payout) {
    await this.db.send(
      new PutCommand({ TableName: this.table, Item: { PK: `PAYOUT#${p.id}`, SK: 'META', type: 'payout', GSI2PK: `ORGPAYOUT#${p.organizerId}`, GSI2SK: p.createdAt, ...p } }),
    );
  }
  async listPayouts(organizerId?: string) {
    const rows = organizerId
      ? (
          await this.queryAll<Record<string, unknown>>({
            IndexName: 'GSI2',
            KeyConditionExpression: 'GSI2PK = :pk',
            ExpressionAttributeValues: { ':pk': `ORGPAYOUT#${organizerId}` },
            ScanIndexForward: false,
          })
        ).map((i) => DynamoStore.strip<Payout>(i)!)
      : await this.scanType<Payout>('payout');
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // ---------------- Organizer verification ----------------
  async getVerification(organizerId: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `USER#${organizerId}`, SK: 'VERIFICATION' } }));
    return DynamoStore.strip<OrganizerVerification>(r.Item);
  }
  async putVerification(v: OrganizerVerification) {
    await this.db.send(
      new PutCommand({
        TableName: this.table,
        Item: { PK: `USER#${v.organizerId}`, SK: 'VERIFICATION', type: 'verification', GSI2PK: `VERIFQ#${v.status}`, GSI2SK: v.updatedAt, ...v },
      }),
    );
  }
  async listVerifications(status?: VerificationStatus) {
    if (!status) return this.scanType<OrganizerVerification>('verification');
    const items = await this.queryAll<Record<string, unknown>>({
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk',
      ExpressionAttributeValues: { ':pk': `VERIFQ#${status}` },
    });
    return items.map((i) => DynamoStore.strip<OrganizerVerification>(i)!);
  }

  // ---------------- Follows ----------------
  async setFollow(userId: string, organizerId: string, following: boolean, at: string) {
    const Key = { PK: `USER#${userId}`, SK: `FOLLOW#${organizerId}` };
    if (following)
      await this.db.send(
        new PutCommand({ TableName: this.table, Item: { ...Key, type: 'follow', userId, organizerId, createdAt: at, GSI2PK: `FOLLOWERS#${organizerId}`, GSI2SK: userId } }),
      );
    else await this.db.send(new DeleteCommand({ TableName: this.table, Key }));
  }
  async listFollowing(userId: string) {
    const items = await this.queryAll<{ organizerId: string }>({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :f)',
      ExpressionAttributeValues: { ':pk': `USER#${userId}`, ':f': 'FOLLOW#' },
    });
    return items.map((i) => i.organizerId);
  }
  async listFollowers(organizerId: string) {
    const items = await this.queryAll<{ userId: string }>({
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk',
      ExpressionAttributeValues: { ':pk': `FOLLOWERS#${organizerId}` },
    });
    return items.map((i) => i.userId);
  }
  async countFollowers(organizerId: string) {
    let count = 0;
    let ExclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const r = await this.db.send(
        new QueryCommand({
          TableName: this.table,
          IndexName: 'GSI2',
          KeyConditionExpression: 'GSI2PK = :pk',
          ExpressionAttributeValues: { ':pk': `FOLLOWERS#${organizerId}` },
          Select: 'COUNT',
          ExclusiveStartKey,
        }),
      );
      count += r.Count ?? 0;
      ExclusiveStartKey = r.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return count;
  }

  // ---------------- Ratings ----------------
  async putRating(r: OrganizerRating) {
    await this.db.send(new PutCommand({ TableName: this.table, Item: { PK: `ORGRATINGS#${r.organizerId}`, SK: `RATING#${r.userId}`, type: 'rating', ...r } }));
  }
  async getRating(organizerId: string, userId: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `ORGRATINGS#${organizerId}`, SK: `RATING#${userId}` } }));
    return DynamoStore.strip<OrganizerRating>(r.Item);
  }
  async deleteRating(organizerId: string, userId: string) {
    await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `ORGRATINGS#${organizerId}`, SK: `RATING#${userId}` } }));
  }
  async listRatings(organizerId: string) {
    const items = await this.queryAll<Record<string, unknown>>({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :r)',
      ExpressionAttributeValues: { ':pk': `ORGRATINGS#${organizerId}`, ':r': 'RATING#' },
    });
    return items.map((i) => DynamoStore.strip<OrganizerRating>(i)!).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async listAllRatings() {
    return (await this.scanType<OrganizerRating>('rating')).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  // ---------------- Support ----------------
  async putSupportTicket(t: SupportTicket) {
    await this.db.send(
      new PutCommand({
        TableName: this.table,
        Item: {
          PK: `SUPPORT#${t.id}`,
          SK: 'META',
          type: 'supportTicket',
          GSI1PK: `USERSUPPORT#${t.userId}`,
          GSI1SK: t.lastMessageAt,
          GSI2PK: `SUPPORTQ#${t.status}`,
          GSI2SK: t.lastMessageAt,
          ...t,
        },
      }),
    );
  }
  async getSupportTicket(id: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `SUPPORT#${id}`, SK: 'META' } }));
    return DynamoStore.strip<SupportTicket>(r.Item);
  }
  async listUserSupportTickets(userId: string) {
    const items = await this.queryAll<Record<string, unknown>>({
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': `USERSUPPORT#${userId}` },
      ScanIndexForward: false,
    });
    return items.map((i) => DynamoStore.strip<SupportTicket>(i)!);
  }
  async listSupportTickets(status?: SupportTicket['status']) {
    const statuses = status ? [status] : (['open', 'pending', 'resolved'] as const);
    const all: SupportTicket[] = [];
    for (const st of statuses) {
      const items = await this.queryAll<Record<string, unknown>>({
        IndexName: 'GSI2',
        KeyConditionExpression: 'GSI2PK = :pk',
        ExpressionAttributeValues: { ':pk': `SUPPORTQ#${st}` },
        ScanIndexForward: false,
      });
      all.push(...items.map((i) => DynamoStore.strip<SupportTicket>(i)!));
    }
    return all.sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  }
  async putSupportMessage(m: SupportMessage) {
    await this.db.send(
      new PutCommand({ TableName: this.table, Item: { PK: `SUPPORT#${m.ticketId}`, SK: `MSG#${m.createdAt}#${m.id}`, type: 'supportMessage', ...m } }),
    );
  }
  async listSupportMessages(ticketId: string) {
    const items = await this.queryAll<Record<string, unknown>>({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :m)',
      ExpressionAttributeValues: { ':pk': `SUPPORT#${ticketId}`, ':m': 'MSG#' },
    });
    return items.map((i) => DynamoStore.strip<SupportMessage>(i)!);
  }

  // ---------------- Help centre ----------------
  async listHelpArticles() {
    return this.scanType<HelpArticle>('help');
  }
  async getHelpArticle(id: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `HELP#${id}`, SK: 'META' } }));
    return DynamoStore.strip<HelpArticle>(r.Item);
  }
  async putHelpArticle(a: HelpArticle) {
    await this.db.send(new PutCommand({ TableName: this.table, Item: { PK: `HELP#${a.id}`, SK: 'META', type: 'help', ...a } }));
  }
  async deleteHelpArticle(id: string) {
    await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `HELP#${id}`, SK: 'META' } }));
  }

  // ---------------- Realtime connections ----------------
  async putConnection(c: SocketConnection) {
    await this.db.send(
      new PutCommand({
        TableName: this.table,
        Item: {
          PK: `WSCONN#${c.connectionId}`,
          SK: 'META',
          type: 'socket',
          GSI1PK: `USERWS#${c.userId}`,
          GSI1SK: c.connectedAt,
          ...(c.agent ? { GSI2PK: 'AGENTWS', GSI2SK: c.connectionId } : {}),
          ...c,
        },
      }),
    );
  }
  async getConnection(connectionId: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `WSCONN#${connectionId}`, SK: 'META' } }));
    const c = DynamoStore.strip<SocketConnection>(r.Item);
    return c && c.ttl > Date.now() / 1000 ? c : null;
  }
  async deleteConnection(connectionId: string) {
    await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `WSCONN#${connectionId}`, SK: 'META' } }));
  }
  async listUserConnections(userId: string) {
    const items = await this.queryAll<Record<string, unknown>>({
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': `USERWS#${userId}` },
    });
    const now = Date.now() / 1000;
    return items.map((i) => DynamoStore.strip<SocketConnection>(i)!).filter((c) => c.ttl > now);
  }
  async listAgentConnections() {
    const items = await this.queryAll<Record<string, unknown>>({
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk',
      ExpressionAttributeValues: { ':pk': 'AGENTWS' },
    });
    const now = Date.now() / 1000;
    return items.map((i) => DynamoStore.strip<SocketConnection>(i)!).filter((c) => c.ttl > now);
  }

  // ---------------- Team members ----------------
  async putTeamMember(m: TeamMember) {
    await this.db.send(
      new PutCommand({
        TableName: this.table,
        Item: { PK: `ORG#${m.orgId}`, SK: `MEMBER#${m.id}`, type: 'teamMember', ...(m.userId && m.status === 'active' ? { GSI1PK: `MEMBERUSER#${m.userId}`, GSI1SK: m.orgId } : {}), ...m },
      }),
    );
  }
  async getTeamMember(orgId: string, id: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `ORG#${orgId}`, SK: `MEMBER#${id}` } }));
    return DynamoStore.strip<TeamMember>(r.Item);
  }
  async listTeamMembers(orgId: string) {
    const items = await this.queryAll<Record<string, unknown>>({ KeyConditionExpression: 'PK = :pk AND begins_with(SK, :m)', ExpressionAttributeValues: { ':pk': `ORG#${orgId}`, ':m': 'MEMBER#' } });
    return items.map((i) => DynamoStore.strip<TeamMember>(i)!).sort((a, b) => a.invitedAt.localeCompare(b.invitedAt));
  }
  async deleteTeamMember(orgId: string, id: string) {
    await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `ORG#${orgId}`, SK: `MEMBER#${id}` } }));
  }
  async listUserMemberships(userId: string) {
    const items = await this.queryAll<Record<string, unknown>>({ IndexName: 'GSI1', KeyConditionExpression: 'GSI1PK = :pk', ExpressionAttributeValues: { ':pk': `MEMBERUSER#${userId}` } });
    return items.map((i) => DynamoStore.strip<TeamMember>(i)!).filter((m) => m.status === 'active');
  }

  // ---------------- Door scan history ----------------
  async putScan(r: ScanRecord) {
    // Kept for a year after the scan.
    const ttl = Math.floor(Date.parse(r.scannedAt) / 1000) + 365 * 86_400;
    await this.db.send(new PutCommand({ TableName: this.table, Item: { PK: `SCANS#${r.eventId}`, SK: `SCAN#${r.scannedAt}#${r.id}`, type: 'scan', ttl, ...r } }));
  }
  async listScans(eventId: string, limit: number) {
    const r = await this.db.send(
      new QueryCommand({ TableName: this.table, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :s)', ExpressionAttributeValues: { ':pk': `SCANS#${eventId}`, ':s': 'SCAN#' }, ScanIndexForward: false, Limit: limit }),
    );
    return (r.Items ?? []).map((i) => {
      const { ttl: _ttl, ...rest } = DynamoStore.strip<ScanRecord & { ttl?: number }>(i)!;
      return rest as ScanRecord;
    });
  }

  // ---------------- Admin: data purge & account edits ----------------
  async deleteSupportTicket(id: string) {
    const rows = await this.queryAll<{ SK: string }>({ KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': `SUPPORT#${id}` } });
    for (const r of rows) await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `SUPPORT#${id}`, SK: r.SK } }));
  }
  async changeEmail(id: string, email: string) {
    const u = await this.getUser(id);
    if (!u || u.email === email) return;
    try {
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: [
            { Put: { TableName: this.table, Item: { PK: `EMAIL#${email}`, SK: 'EMAIL', type: 'email', userId: id }, ConditionExpression: 'attribute_not_exists(PK)' } },
            { Delete: { TableName: this.table, Key: { PK: `EMAIL#${u.email}`, SK: 'EMAIL' } } },
            { Update: { TableName: this.table, Key: { PK: `USER#${id}`, SK: 'PROFILE' }, UpdateExpression: 'SET email = :e', ExpressionAttributeValues: { ':e': email } } },
          ],
        }),
      );
    } catch (err) {
      if (err instanceof TransactionCanceledException) throw new ConflictError('Email already registered');
      throw err;
    }
  }
  async deleteNotifications(userId: string, list: AppNotification[]) {
    for (const n of list) await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `USER#${userId}`, SK: `NOTIF#${n.createdAt}#${n.id}` } }));
  }
  async deleteScans(list: ScanRecord[]) {
    for (const r of list) await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `SCANS#${r.eventId}`, SK: `SCAN#${r.scannedAt}#${r.id}` } }));
  }

  // ---------------- Marketplace payments ----------------
  async putLedgerEntry(e: PaymentLedgerEntry) {
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: { PK: `PLEDGER#${e.id}`, SK: 'META', type: 'pledger', GSI1PK: `PLEDGERORG#${e.organizerId}`, GSI1SK: e.createdAt, GSI2PK: `PLEDGEREVT#${e.eventId}`, GSI2SK: e.createdAt, ...e },
          ConditionExpression: 'attribute_not_exists(PK)',
        }),
      );
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  }
  async listLedger(f: { organizerId?: string; eventId?: string; from?: string; to?: string } = {}) {
    const rows = f.eventId
      ? (await this.queryAll<Record<string, unknown>>({ IndexName: 'GSI2', KeyConditionExpression: 'GSI2PK = :pk', ExpressionAttributeValues: { ':pk': `PLEDGEREVT#${f.eventId}` } })).map((i) => DynamoStore.strip<PaymentLedgerEntry>(i)!)
      : f.organizerId
        ? (await this.queryAll<Record<string, unknown>>({ IndexName: 'GSI1', KeyConditionExpression: 'GSI1PK = :pk', ExpressionAttributeValues: { ':pk': `PLEDGERORG#${f.organizerId}` } })).map((i) => DynamoStore.strip<PaymentLedgerEntry>(i)!)
        : await this.scanType<PaymentLedgerEntry>('pledger');
    return rows
      .filter((e) => (!f.organizerId || e.organizerId === f.organizerId) && (!f.from || e.createdAt >= f.from) && (!f.to || e.createdAt < f.to))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }
  async getEventPayout(eventId: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `EVPAYOUT#${eventId}`, SK: 'META' } }));
    return DynamoStore.strip<EventPayout>(r.Item);
  }
  async putEventPayout(p: EventPayout) {
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: { PK: `EVPAYOUT#${p.eventId}`, SK: 'META', type: 'evpayout', GSI2PK: `ORGEVPAYOUT#${p.organizerId}`, GSI2SK: p.eventId, ...p },
          ConditionExpression: p.version === 1 ? 'attribute_not_exists(PK)' : '#v = :prev',
          ExpressionAttributeNames: p.version === 1 ? undefined : { '#v': 'version' },
          ExpressionAttributeValues: p.version === 1 ? undefined : { ':prev': p.version - 1 },
        }),
      );
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) throw new ConflictError('Payout changed, retry');
      throw err;
    }
  }
  async listEventPayouts(organizerId?: string) {
    if (!organizerId) return this.scanType<EventPayout>('evpayout');
    const items = await this.queryAll<Record<string, unknown>>({ IndexName: 'GSI2', KeyConditionExpression: 'GSI2PK = :pk', ExpressionAttributeValues: { ':pk': `ORGEVPAYOUT#${organizerId}` } });
    return items.map((i) => DynamoStore.strip<EventPayout>(i)!);
  }
  async putPaymentAudit(a: PaymentAuditEntry) {
    await this.db.send(new PutCommand({ TableName: this.table, Item: { PK: `PAUDIT#${a.eventId}`, SK: `AUDIT#${a.at}#${a.id}`, type: 'paudit', ...a } }));
  }
  async listPaymentAudit(eventId?: string) {
    const rows = eventId
      ? (await this.queryAll<Record<string, unknown>>({ KeyConditionExpression: 'PK = :pk AND begins_with(SK, :p)', ExpressionAttributeValues: { ':pk': `PAUDIT#${eventId}`, ':p': 'AUDIT#' } })).map((i) => DynamoStore.strip<PaymentAuditEntry>(i)!)
      : await this.scanType<PaymentAuditEntry>('paudit');
    return rows.sort((a, b) => b.at.localeCompare(a.at));
  }
  async claim(key: string, ttlSeconds: number) {
    const nowSec = Math.floor(Date.now() / 1000);
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: { PK: `CLAIM#${key}`, SK: 'CLAIM', type: 'claim', expiresAt: nowSec + ttlSeconds, ttl: nowSec + ttlSeconds },
          // DynamoDB TTL deletes lazily, so an expired claim may still exist: treat it as free.
          ConditionExpression: 'attribute_not_exists(PK) OR expiresAt < :now',
          ExpressionAttributeValues: { ':now': nowSec },
        }),
      );
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  }
  async release(key: string) {
    await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `CLAIM#${key}`, SK: 'CLAIM' } }));
  }
  async reserveInventory(eventId: string, reservations: Reservation[]) {
    const e = await this.getEvent(eventId);
    if (!e) throw new SoldOutError('Event not found');
    const sets: string[] = [];
    const conds: string[] = [];
    const values: Record<string, unknown> = { ':one': 1 };
    reservations.forEach((r, n) => {
      const idx = e.tiers.findIndex((t) => t.id === r.tierId);
      const tier = e.tiers[idx];
      if (!tier) throw new SoldOutError('Unknown ticket type');
      sets.push(`tiers[${idx}].sold = tiers[${idx}].sold + :q${n}`);
      conds.push(`tiers[${idx}].id = :id${n} AND tiers[${idx}].sold <= :max${n}`);
      values[`:q${n}`] = r.quantity;
      values[`:id${n}`] = r.tierId;
      values[`:max${n}`] = tier.capacity - r.quantity;
    });
    try {
      await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { PK: `EVENT#${eventId}`, SK: 'META' },
          UpdateExpression: `SET ${sets.join(', ')}, version = version + :one`,
          ConditionExpression: conds.join(' AND '),
          ExpressionAttributeValues: values,
        }),
      );
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) throw new SoldOutError('Not enough tickets left');
      throw err;
    }
  }

  // ---------------- Full reset ----------------
  async wipeAll(o: { keepUserId: string; keepSettings: boolean; deadline: number }) {
    const keepUser = await this.getUser(o.keepUserId);
    const kept = (pk: string, sk: string) =>
      (pk === `USER#${o.keepUserId}` && sk === 'PROFILE') ||
      (!!keepUser && pk === `EMAIL#${keepUser.email}`) ||
      (o.keepSettings && (pk === 'SITE' || pk.startsWith('META#') || pk.startsWith('ADPKG#')));
    let deleted = 0;
    let start: Record<string, unknown> | undefined;
    do {
      const r = await this.db.send(new ScanCommand({ TableName: this.table, ProjectionExpression: 'PK, SK', ExclusiveStartKey: start, Limit: 500 }));
      const doomed = (r.Items ?? []).filter((it) => !kept(String(it.PK), String(it.SK)));
      await this.batchWrite(doomed.map((it) => ({ DeleteRequest: { Key: { PK: it.PK, SK: it.SK } } })));
      deleted += doomed.length;
      start = r.LastEvaluatedKey;
      if (Date.now() > o.deadline) return { done: false, deleted };
    } while (start);
    return { done: true, deleted };
  }

  /** Scans the table and deletes (or, dry run, counts) every item `match` selects, until `deadline`. */
  private async purgeMatching(match: (pk: string, sk: string) => boolean, o: { dryRun: boolean; deadline: number }) {
    let count = 0;
    let start: Record<string, unknown> | undefined;
    do {
      const r = await this.db.send(new ScanCommand({ TableName: this.table, ProjectionExpression: 'PK, SK', ExclusiveStartKey: start, Limit: 1000 }));
      const hits = (r.Items ?? []).filter((it) => match(String(it.PK), String(it.SK)));
      if (!o.dryRun) await this.batchWrite(hits.map((it) => ({ DeleteRequest: { Key: { PK: it.PK, SK: it.SK } } })));
      count += hits.length;
      start = r.LastEvaluatedKey;
      if (Date.now() > o.deadline) return { done: false, count };
    } while (start);
    return { done: true, count };
  }
  async purgeAllOrders(o: { dryRun: boolean; deadline: number }) {
    return this.purgeMatching((pk) => pk.startsWith('ORDER#') || pk.startsWith('TICKET#') || pk.startsWith('SCANS#'), o);
  }
  async purgeAllTransactions(o: { dryRun: boolean; deadline: number }) {
    return this.purgeMatching(
      (pk, sk) => pk.startsWith('PLEDGER#') || pk.startsWith('PAYOUT#') || pk.startsWith('EVPAYOUT#') || pk.startsWith('PAUDIT#') || pk.startsWith('ADLKEY#') || (pk.startsWith('ADCMP#') && sk.startsWith('LEDGER#')),
      o,
    );
  }
}
