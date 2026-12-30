# Partner API

Lets a trusted service, such as the Wontanara wallet, show an organizer's events and sell its tickets. The buyer pays the
partner. **It is off until `PARTNER_KEYS` is set.** Code: `apps/api/src/partner.ts`, tests: `apps/api/test/partner.test.ts`.

## Before you switch it on

- **Money:** the partner collects it and settles with the organizer outside Starticks. These orders carry zero Stripe money, so they
  never add to sales totals, balances or payouts. What the buyer paid is in `order.partner`. Agree in writing who pays the
  organizer, when, and who keeps the service fee.
- **Organizers:** list only organizers who agreed that the partner may sell for them.
- **Refunds:** an admin refund, or a cancelled event, is seen by the partner the next time it reads the order. The partner
  returns the money.

## Make a key

```bash
KEY="stk_live_$(openssl rand -hex 24)"; echo "$KEY"          # give this to the partner's server, once, by a safe route
printf %s "$KEY" | sha256sum | cut -d' ' -f1                 # keyHash: the only part Starticks keeps
```

Put the list in `infra/cdk.json` → `context.partnerKeys` as a JSON string, then deploy:

```json
[{"id":"wontanara","name":"Wontanara","mode":"live","keyHash":"<64 hex>","organizerIds":["<organizer id>"],"currency":"GNF"}]
```

`mode: "test"` with a `stk_test_…` key can read events and prices but can never hold or sell a ticket. A mistake in the list keeps
the whole partner API off. To revoke a key, remove it and deploy.

## Requests

Send `Authorization: Bearer <key>`, server to server only. 120 requests a minute for each partner. Amounts are integers in the currency's
minor unit (GNF has none: 50000 is 50 000 GNF). Errors are `{ "error": "…", "issues": { "code": "…" } }`.

| Request | What it does |
| --- | --- |
| `GET /api/partner/v1/events` | Events on sale. `tiers[].price` includes fees and tax |
| `POST /api/partner/v1/quotes` `{eventId, items:[{tierId, quantity}]}` | The exact total |
| `POST /api/partner/v1/orders` `{ref, eventId, items, buyerName, expectedTotal}` | Holds the seats for 15 minutes. No codes yet |
| `POST /api/partner/v1/orders/{ref}/confirm` | The buyer has paid: returns the ticket codes |
| `GET /api/partner/v1/orders/{ref}` | `pending`, `paid`, `expired` or `refunded`, and `eventStatus` |
| `POST /api/partner/v1/orders/{ref}/cancel` | Frees the seats and voids the codes |

`ref` is the partner's own order number. Every request can be repeated with the same `ref` without selling twice; the same `ref` with
other contents is refused (`ref_used`). Cancelling works until 24 hours before the start, or at any time if the event is cancelled, and never
after a ticket was scanned. Put the plain `code` in the QR code: the organizer app scans it like any other ticket.

| Code | Meaning |
| --- | --- |
| `key_invalid` 401, `test_key` 403, `rate_limited` 429 | The key |
| `event_not_found` 404/409, `event_started` 409, `tier_not_found` 404 | Not for sale |
| `sold_out` 409, `too_many` 400, `price_changed` 409 | The order cannot be made as asked |
| `order_expired` 409, `order_refunded` 409, `too_late` 409, `already_used` 409 | Too late for this step |
