import { createHash } from 'node:crypto';
import type { Order } from '@starticks/shared';
import type { GraphTransport } from './meta';

/** Shared with the browser Pixel (fbq('track','Purchase',{…},{eventID})) so Meta deduplicates the two reports. */
export const purchaseEventId = (orderId: string) => `order_${orderId}`;

const sha256 = (v: string) => createHash('sha256').update(v.trim().toLowerCase()).digest('hex');

/**
 * Conversions API sender. Only used when ADS_META_PIXEL is on, a Pixel id is configured, and the buyer consented to
 * marketing measurement (the checkout records consent on the order). Best effort: never blocks or fails an order.
 */
export class ConversionsApi {
  constructor(private t: GraphTransport, private pixelId: string, private testEventCode?: string) {}
  async purchase(o: Order, ctx: { eventUrl: string; ip?: string; userAgent?: string; fbc?: string; fbp?: string }) {
    const body = {
      data: [
        {
          event_name: 'Purchase',
          event_time: Math.floor(Date.parse(o.paidAt ?? o.createdAt) / 1000),
          event_id: purchaseEventId(o.id),
          action_source: 'website',
          event_source_url: ctx.eventUrl,
          user_data: {
            em: [sha256(o.buyerEmail)],
            external_id: [sha256(o.userId)],
            ...(ctx.ip ? { client_ip_address: ctx.ip } : {}),
            client_user_agent: ctx.userAgent ?? 'unknown',
            ...(ctx.fbc ? { fbc: ctx.fbc } : {}),
            ...(ctx.fbp ? { fbp: ctx.fbp } : {}),
          },
          custom_data: { currency: o.currency, value: o.subtotal / 100, num_items: o.tickets.length, order_id: o.id },
        },
      ],
      ...(this.testEventCode ? { test_event_code: this.testEventCode } : {}),
    };
    await this.t.call('POST', `${this.pixelId}/events`, body);
    return body;
  }
}
