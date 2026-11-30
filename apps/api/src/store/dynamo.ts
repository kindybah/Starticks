import { DynamoDBClient, TransactionCanceledException, ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  type ScanCommandInput,
  TransactWriteCommand,
  UpdateCommand,
  type QueryCommandInput,
} from '@aws-sdk/lib-dynamodb';
import type { AppNotification, Order, Payout, SiteSettings, Ticket, TicketTemplate } from '@starticks/shared';
import {
  ConflictError,
  SoldOutError,
  type Reservation,
  type Store,
  type StoredEvent,
  type StoredUser,
  type UserPatch,
} from './types';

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
 *
 *  Admin listings (all users / events / orders) use a filtered Scan on `type`; fine at MVP scale.
 */
export class DynamoStore implements Store {
  private db: DynamoDBDocumentClient;
  constructor(private table: string, client = new DynamoDBClient({})) {
    this.db = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });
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

  async createOrder(order: Order, event: StoredEvent, reservations: Reservation[], opts: { writeTickets?: boolean } = {}) {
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
  async checkIn(code: string, at: string) {
    try {
      const r = await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { PK: `TICKET#${code}`, SK: 'TICKET' },
          UpdateExpression: 'SET checkedInAt = :at',
          ConditionExpression: 'attribute_exists(PK) AND attribute_not_exists(checkedInAt)',
          ExpressionAttributeValues: { ':at': at },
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
    const values: Record<string, unknown> = {};
    if (patch.role !== undefined) {
      sets.push('#role = :role');
      values[':role'] = patch.role;
    }
    if (patch.emailVerified !== undefined) {
      sets.push('emailVerified = :ev');
      values[':ev'] = patch.emailVerified;
    }
    if (patch.stripeAccountId !== undefined) {
      sets.push('stripeAccountId = :sa');
      values[':sa'] = patch.stripeAccountId;
    }
    if (patch.tokenVersion !== undefined) {
      sets.push('tokenVersion = :tv');
      values[':tv'] = patch.tokenVersion;
    }
    if (patch.passwordHash !== undefined) {
      sets.push('passwordHash = :ph');
      values[':ph'] = patch.passwordHash;
    }
    if (patch.suspended !== undefined) {
      sets.push('suspended = :s');
      values[':s'] = patch.suspended;
    }
    if (patch.organizerName === null) removes.push('organizerName');
    else if (patch.organizerName !== undefined) {
      sets.push('organizerName = :o');
      values[':o'] = patch.organizerName;
    }
    if (!sets.length && !removes.length) return;
    await this.db.send(
      new UpdateCommand({
        TableName: this.table,
        Key: { PK: `USER#${id}`, SK: 'PROFILE' },
        UpdateExpression: [sets.length ? `SET ${sets.join(', ')}` : '', removes.length ? `REMOVE ${removes.join(', ')}` : ''].join(' ').trim(),
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeNames: patch.role !== undefined ? { '#role': 'role' } : undefined,
        ExpressionAttributeValues: Object.keys(values).length ? values : undefined,
      }),
    );
  }
  async deleteUser(id: string) {
    const u = await this.getUser(id);
    if (!u) return;
    // Likes and notifications live under the user's partition; remove them with the account.
    for (const prefix of ['LIKE#', 'NOTIF#']) {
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
    return items.map((i) => DynamoStore.strip<TicketTemplate>(i)!);
  }
  async getTemplate(id: string) {
    const r = await this.db.send(new GetCommand({ TableName: this.table, Key: { PK: `TEMPLATE#${id}`, SK: 'META' } }));
    return DynamoStore.strip<TicketTemplate>(r.Item);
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
  async putTickets(tickets: Ticket[]) {
    for (const t of tickets)
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: { PK: `TICKET#${t.code}`, SK: 'TICKET', type: 'ticket', GSI2PK: `EVENTTICKETS#${t.eventId}`, GSI2SK: t.code, ...t },
        }),
      );
  }
  async deleteTickets(codes: string[]) {
    for (const c of codes) await this.db.send(new DeleteCommand({ TableName: this.table, Key: { PK: `TICKET#${c}`, SK: 'TICKET' } }));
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
}
