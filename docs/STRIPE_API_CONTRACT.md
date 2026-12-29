# Stripe marketplace API contract (phase 1, server side)

For the UI worker building `apps/web`, `apps/organizer` and `apps/admin`. Types live in `packages/shared/src/marketplace.ts`
(re-exported from `@starticks/shared`); client methods are in `packages/client` (`createClient(...)`). Plan and owner decisions:
`docs/STRIPE_PLAN.md`.

**Scope.** USD events use the custom checkout (Checkout Sessions, `ui_mode: 'elements'`), Stripe Tax (Starticks liable) and
per-event transfers to the organizer's Stripe Connect account. **Non-USD events keep hosted Checkout (`POST /orders`) and manual
payouts, unchanged.** `POST /orders` and `POST /orders/guest` still work for every currency (mobile uses them until phase 3).

Errors everywhere: `{ error: string, issues?: Record<string, unknown> }` with the HTTP status. Money is integer cents.

---

## 1. Checkout (web, buyer)

### `POST /api/checkout/sessions` · client `createCheckoutSession(body)`

Signed in: send the bearer token. Guest: no token (needs the `guestCheckout` feature; 20 orders/hour/IP).

Request (`CheckoutSessionInput`):

```ts
{
  eventId: string;
  items: { tierId: string; quantity: number }[];   // ≤ 10 tickets per order
  buyer: { name: string; email: string };
  returnUrl?: string;   // Starticks origin only. Placeholders: {ORDER_ID}, {GUEST_TOKEN}, and Stripe's {CHECKOUT_SESSION_ID}.
                        // Default: https://starticks.com/checkout/complete?order={ORDER_ID}&session_id={CHECKOUT_SESSION_ID}[&token={GUEST_TOKEN}]
  successUrl?: string; cancelUrl?: string;          // only used if the API falls back to hosted Checkout
  attributionClickId?: string; marketingConsent?: boolean; fbc?: string; fbp?: string;
}
```

Response `201` (`CheckoutSessionResult`), one of:

| `paymentFlow` | Fields | What the UI does |
|---|---|---|
| `elements` | `orderId`, `clientSecret`, `expiresAt`, `publishableKey?`, `simulated?`, `summary`, `guestToken?` | Mount Stripe's Checkout Elements (below). If `simulated` is true (local dev, no Stripe key), show a fake "Pay" button instead (section 3). |
| `hosted` | `orderId`, `checkoutUrl`, `expiresAt`, `reason` (`currency` \| `venue_address_incomplete`), `summary`, `guestToken?` | Redirect to `checkoutUrl` (today's flow). |
| `free` | `orderId`, `status: 'paid'`, `guestToken?` | Go straight to the confirmation. |

`summary` (`CheckoutSummary`): `{ currency, subtotal, fees, expectedAmount, feePaidBy, lines[{tierId,name,unitAmount,quantity}], taxCalculatedBy: 'stripe'|'none' }`.
`expectedAmount = subtotal + fees` is computed on the server; Stripe adds tax on top.

The seats are held until `expiresAt` (31 minutes; the Stripe session expires at the same time).

Errors: `400` validation / event ended / payments off / Stripe couldn't start the payment · `403` `{issues.featureId}` feature
off, `{issues.email:'unverified'}`, `{issues.code:'organizer_onboarding_required'}` (only when the admin flag
`requireOnboardingToSell` is on) · `404` event not found/unpublished · `409` sold out / only N left · `429` guest rate limit ·
`503` maintenance.

### Client flow (Stripe.js, verified against `stripe docs /checkout/custom/quickstart`)

Packages: `@stripe/stripe-js` and, for React, `@stripe/react-stripe-js` (import from `@stripe/react-stripe-js/checkout`).

1. Call `createCheckoutSession`. Keep `orderId` (and `guestToken` for guests).
2. React: `<CheckoutElementsProvider stripe={loadStripe(publishableKey)} options={{ clientSecret }}>` and `useCheckoutElements()`.
   HTML: `const checkout = stripe.initCheckoutElementsSdk({ clientSecret })`, then `checkout.createPaymentElement().mount(...)`.
   Add the Express Checkout Element for Apple Pay / Google Pay. The email is fixed by the server (`customer_email`).
3. Show the **server's** `summary` lines and fee. **Tax comes from Stripe**: read `session.total.taxExclusive.minorUnitsAmount`
   and `session.total.total.minorUnitsAmount` (also `session.tax.status`: `ready` / `requires_billing_address`) from the Checkout
   SDK session object (`checkout.session()` / the `change` event / `useCheckoutElements()`); you can't pass a display total to
   Stripe. In-person tickets are taxed at the venue, so tax may be known before the buyer types an address; online events need
   the billing address. Show "Tax calculated at payment" until `tax.status === 'ready'`. US all-in pricing: show
   ticket price + mandatory fee wherever a price is shown (`computeTotals` with `/pricing`).
4. Confirm: React `checkout.confirm()`; HTML `const { actions } = await checkout.loadActions(); const r = await actions.confirm();`.
   Show `r.error.message` if any. On success Stripe redirects to `returnUrl` only for redirect-based methods; otherwise navigate
   to your confirmation page yourself.
5. Confirmation page polls `GET /api/orders/:id/status` (every 2 s, up to ~60 s) until `status` is `paid`, `expired` or
   `refunded`. Fulfilment is driven by the webhook; the poll asks Stripe directly if the webhook is late.

To abandon: `POST /api/me/orders/:id/cancel` (signed in) or `POST /api/guest/orders/:id/cancel?token=` (guest) releases the seats
and expires the Stripe session.

### `GET /api/orders/:id/status[?token=<guestToken>]` · client `orderStatus(id, guestToken?)`

Owner's bearer token, or the guest token. `404` otherwise. Response (`OrderPaymentStatus`):

```ts
{ orderId, status: 'pending'|'paid'|'expired'|'refunded', paymentFlow: 'hosted'|'elements'|'payment_intent'|'free',
  checkout?: 'open'|'complete'|'expired', currency, subtotal, fees, tax, total, ticketCount, expiresAt?, refundReason? }
```

`refundReason: 'sold_out_after_expiry'`: the buyer paid after the hold lapsed and the seats had sold out, so the payment was
refunded automatically (buyer is notified and emailed). Show that message. Tickets: use the existing `GET /me/orders/:id` or
`GET /guest/orders/:id?token=`.

---

## 1b. Checkout (iOS / Android app, native Payment Sheet)

`POST /checkout/payment-sheet` takes the same body as `POST /checkout/sessions` and holds the seats the same way. USD events
with Stripe Tax off get `paymentFlow: 'payment_intent'`:

```ts
{ paymentFlow: 'payment_intent', orderId, paymentIntentClientSecret, publishableKey, expiresAt,
  merchantCountry /* Apple Pay / Google Pay merchantCountryCode */, total /* = summary.expectedAmount + tax */, tax,
  summary, simulated?, guestToken? }
```

- One PaymentIntent per order: `amount` = subtotal + fees + the admin flat tax, `transfer_group` `event:<eventId>`,
  `metadata.orderId` / `tax`, `automatic_payment_methods` on (Apple Pay, Google Pay, cards). Idempotency key
  `payment-sheet-<orderId>`.
- The app calls `initStripe` + `initPaymentSheet({ paymentIntentClientSecret, applePay: { merchantCountryCode } })` and
  `presentPaymentSheet()`; closing the sheet cancels the order (`POST /me/orders/:id/cancel` cancels the PaymentIntent and
  releases the seats).
- Fulfilment: `payment_intent.succeeded` (or the `GET /orders/:id/status` poll, which asks Stripe) runs the same
  fulfilment as web orders (amount check against `expectedAmount` + tax, late-payment refund, ledger, per-event payouts).
- Falls back to `paymentFlow: 'hosted'` (with `checkoutUrl`) for non-USD events (`reason: 'currency'`), while Stripe Tax is
  on (`'automatic_tax'`: Stripe Tax needs a Checkout Session), or when Stripe refuses the PaymentIntent (`'not_configured'`).
- Apple Pay needs the Apple merchant ID `merchant.com.starticks.app` and the Apple Pay certificate from Stripe
  (Dashboard → Settings → Payment methods → Apple Pay → iOS certificates).

## 2. Organizer: payouts and onboarding (`apps/organizer`, `finance` permission)

### `POST /api/organizer/payouts/account-session` · client `organizer.payoutsAccountSession()`

Creates the organizer's connected account on first use (controller properties: Starticks pays Stripe fees and owns losses,
Express dashboard, Stripe collects requirements, `transfers` capability), then a fresh Account Session.

Response (`AccountSessionResult`): `{ clientSecret, expiresAt, accountId, publishableKey?, components: ['account_onboarding','notification_banner','payouts','account_management'], onboarding }`.
Errors: `400` payouts unavailable / Stripe error · `403` email unverified or role lacks `finance`.

Connect.js (verified: `stripe docs /connect/get-started-connect-embedded-components`): packages `@stripe/connect-js` and
`@stripe/react-connect-js`.

```ts
const connect = loadConnectAndInitialize({
  publishableKey,
  // Must create a NEW Account Session each time (client secrets are single use); Connect.js calls it again when one expires.
  fetchClientSecret: async () => (await api.organizer.payoutsAccountSession()).clientSecret,
});
// React: <ConnectComponentsProvider connectInstance={connect}><ConnectNotificationBanner /><ConnectAccountOnboarding onExit={refresh} /></ConnectComponentsProvider>
// After onboarding: <ConnectPayouts /> and <ConnectAccountManagement />.
```

Always render the notification banner on the payouts page. The hosted-link fallback `POST /organizer/payouts/connect`
(`connectPayouts`) still returns a Stripe-hosted onboarding URL.

### `GET /api/organizer/payouts` (existing) · `organizer.payouts()`

Unchanged shape plus `onboarding: { status: 'not_started'|'in_progress'|'action_required'|'complete', accountId?, requirementsDue: string[], transfersActive, payoutsEnabled, disabledReason? }`.
The legacy `balance` now excludes custom-checkout orders (they are paid per event, below).

### `GET /api/organizer/earnings` · `organizer.earnings()`

```ts
OrganizerEarnings {
  currency: 'USD',
  events: EventEarningsRow[], totals: { gross, refunds, fees, tax, held, net, transferred, dueNow },
  onboarding: OnboardingView, settings: { payoutDelayBusinessDays, autoPayouts }
}
EventEarningsRow {
  eventId, title, endsAt, currency,
  gross,        // ticket face value sold
  refunds, fees /* Starticks fee deducted from the organizer; 0 if buyers pay it */, tax /* info only */, held /* disputes */,
  net, transferred, dueNow,
  status: 'pending'|'eligible'|'on_hold'|'onboarding_required'|'transfer_pending'|'transferred'|'failed'|'nothing_due'|'owed',
  eligibleOn,   // endsAt + N US business days (weekends and federal holidays skipped)
  holdReason?, transferId?, transferredAt?, failureReason?
}
```

Copy hints: `pending` "Available on {eligibleOn}" · `eligible` "Scheduled" · `on_hold` "On hold: {holdReason}" ·
`onboarding_required` "Finish Stripe setup to get paid" · `transfer_pending` "Sending" · `transferred` "Sent {transferredAt}" ·
`failed` "Delayed, we're on it" · `owed` "Refunds exceeded this event's balance; recovered from future events".
After a transfer, Stripe pays the organizer's bank on the account's automatic schedule (see the `payouts` component).

**Selling before onboarding.** Default: allowed. Starticks holds the funds and transfers once onboarding completes. The admin
flag `requireOnboardingToSell` blocks new paid USD orders and publishing paid USD events with `403 {issues.code:'organizer_onboarding_required'}`.

**Venue address.** Stripe Tax taxes in-person tickets where the event happens, which needs the venue's **postal code** (and
state). `Venue` gained optional `region` (US state, e.g. `NY`) and `postalCode`; set the event `country` to `US`. Without them,
checkout falls back to hosted Checkout (`reason: 'venue_address_incomplete'`). Make both required in the organizer event form
for US in-person events.

---

## 3. Local development (no Stripe)

`pnpm dev` uses `FakePayments`. `POST /checkout/sessions` returns `simulated: true` and no `publishableKey`.

- `POST /api/dev/checkout/:orderId/simulate` body `{ tax?: number }` · client `devSimulatePayment(orderId, tax)`: marks the
  session paid (Stripe Tax simulated as `tax` cents) and runs the same fulfilment as the webhook. Returns `{ result, status }`.
  Then navigate to the return page as Stripe would. Only registered when payments are fake.
- Hosted flows keep using the existing `/api/dev-checkout/:sid` page.

---

## 4. Admin (`apps/admin`, admin role)

| Method | Path | Client | Body / query | Response |
|---|---|---|---|---|
| GET | `/admin/payouts/events` | `admin.payoutEvents(q)` | `?status&organizerId&eventId` | `AdminPayoutEventRow[]` (row + `organizerId`, `organizerName`, `attempt`, `pendingSince?`, `destination?`, `transfersActive`) |
| POST | `/admin/payouts/events/:eventId/hold` | `admin.holdEventPayout(id, reason)` | `{ reason }` (3–300 chars) | row; `409` if a transfer is in progress |
| POST | `/admin/payouts/events/:eventId/release` | `admin.releaseEventPayout(id, reason)` | `{ reason }` | row. Removes the hold **and transfers now if eligible** (this is the manual release when `autoPayouts` is off) |
| POST | `/admin/payouts/events/:eventId/retry` | `admin.retryEventPayout(id, reason)` | `{ reason }` | row; `409` unless `failed` or `transfer_pending` |
| GET | `/admin/payouts/audit` | `admin.payoutAudit(eventId?)` | `?eventId` | `PaymentAuditEntry[]` (hold, release, retry, adjustment, transfer, transfer_failed) |
| POST | `/admin/ledger/adjustments` | `admin.ledgerAdjustment(b)` | `{ eventId, amount (signed cents, ≠0), reason }` | `PaymentLedgerEntry` (201) |
| GET | `/admin/ledger/export` | `admin.ledgerExport(from?, to?)` | `?from=2026-12-01&to=2027-01-01` (from inclusive, to exclusive) | `text/csv`; `400` for bad dates |
| GET/PUT | `/admin/finance/settings` | `financeSettings()` / `saveFinanceSettings()` | new optional keys below | settings |

Every hold/release/retry/adjustment requires a reason and is audited (`console.info` + audit store).

New finance settings (all optional in PUT; **omitted keys keep their stored value**):

| Key | Default | Meaning |
|---|---|---|
| `payoutDelayBusinessDays` | 3 | Event eligible this many US business days after it ends |
| `autoPayouts` | false | Worker transfers eligible events automatically; off = admin releases each |
| `requireOnboardingToSell` | false | See section 2 |
| `automaticTax` | true | Stripe Tax on the custom checkout. Stripe rejects sessions until the platform's Stripe Tax head office is set |
| `serviceFeeTaxCode` | unset (`null` clears) | `txcd_…` for the service-fee line; unset = account preset. Ask the tax advisor |

CSV columns: `id,createdAt,kind,organizerId,eventId,orderId,amount,currency,grossAmount,checkoutSessionId,paymentIntentId,chargeId,refundId,disputeId,transferId,balanceTransactionId,createdBy,note`.
Ledger kinds and signs: organizer side `ticket_revenue` (+share), `refund` (−), `dispute_hold` (−), `dispute_released` (+),
`dispute_lost` (−), `transfer` (−), `transfer_reversal` (+), `adjustment` (±); platform side `platform_fee` (±),
`tax_collected` (±, Starticks liability, never transferred), `stripe_fee` (− processing cost).

The existing whole-balance manual payouts (`/admin/payouts`, `/admin/payouts/balances`) stay for non-USD and pre-existing
hosted orders.

---

## 5. Server behaviour the UI can rely on

- **Fulfilment** (webhook `checkout.session.completed` / `async_payment_succeeded` with `payment_status: paid`, the status poll,
  and the hold sweep share one handler): verifies session id ↔ order, currency, and `amount_total − amount_tax === expectedAmount`;
  issues tickets once; records ledger entries with deterministic ids. A mismatch is never fulfilled: the order stays `pending`
  with `paymentIssue` for an admin (the webhook answers 200 so Stripe doesn't retry forever).
- **Late payment** (paid after the hold expired): re-reserves the seats atomically and fulfils; if sold out, refunds with
  idempotency key `refund-late-<orderId>` and marks the order `refunded` / `sold_out_after_expiry`.
- **Webhook dedupe** by Stripe event id (7 days). A processing error returns 500 and un-marks the id so Stripe's retry runs.
- **Payout worker** (`lambda.workerHandler`, every minute; real work at most every ~5 min): recovers `transfer_pending` rows older
  than 5 minutes (looks the transfer up by `transfer_group`, else replays the same idempotency key), then, if `autoPayouts`,
  transfers eligible events. Per-organizer lock; a `transfer_pending` row is written before calling Stripe. Transfers:
  `POST /v1/transfers` `{amount, currency: usd, destination, transfer_group: 'event:<id>', metadata: {eventId, organizerId, attempt, kind: 'event_payout'}}`,
  `idempotency-key: event-payout-<eventId>-<attempt>`. Unknown outcome (network/5xx) → stays pending, same key next time;
  Stripe error → `failed`, retry uses attempt + 1. Auto-retry of failed transfers after 6 h, max 5 attempts.
  No `source_transaction`: one transfer per event spans many charges, and payouts happen days after card funds settle.

---

## 6. Environment

| Variable | Where | Notes |
|---|---|---|
| `STRIPE_SECRET_ID` | Lambda env → Secrets Manager `starticks/stripe-secret-key` | existing; `sk_`/`rk_` test or live key |
| `STRIPE_WEBHOOK_SECRET_ID` | → `starticks/stripe-webhook-secret` | existing; platform endpoint signing secret |
| `STRIPE_CONNECT_WEBHOOK_SECRET_ID` | → e.g. `starticks/stripe-connect-webhook-secret` | **new**; Connect endpoint signing secret. Needs a CDK grant + env var (infra) |
| `STRIPE_PUBLISHABLE_KEY` | plain Lambda env var | **new**; `pk_test_…`/`pk_live_…`, returned to clients. Needs adding to `infra/lib/app-stack.ts` |

See `apps/api/.env.stripe.example`. Restricted key permissions needed (in addition to `docs/PAYMENTS.md`): Checkout Sessions
write, **PaymentIntents write** (app Payment Sheet; without it the app falls back to hosted Checkout), Charges/Balance transactions read, Refunds write, Tax calculations & **Tax locations write**, Connect
**Accounts write** (`connected_account_write`), **Account Sessions write**, **Transfers write** (`transfer_write`), Events read.

## 7. Webhook events to subscribe

Platform endpoint `https://starticks.com/api/stripe/webhook`:
`checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`,
`checkout.session.expired`, `charge.refunded`, `charge.updated` (Stripe fee once the balance transaction settles),
`charge.dispute.created`, `charge.dispute.closed`, `transfer.created`, `transfer.updated`, `transfer.reversed`,
`payment_intent.succeeded` and `payment_intent.canceled` (app Payment Sheet; the status poll also confirms if these are late).

Connect endpoint (same URL, "Events on connected accounts", its own signing secret): `account.updated`, `payout.paid`,
`payout.failed`.
