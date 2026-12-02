# Stripe integration plan — custom checkout, Stripe Tax and per-event organizer payouts

Generated with Stripe's implementation planner (`stripe tools plan`, guide `iguide_61VrfG1AcLzKYXAzx41Eqohi6jSOX`, status **accepted**) on 2026-12-02, then checked against the Stripe agent skills (`stripe-best-practices`: payments, connect, tax) and the current Starticks code.

## Stripe account

Starticks runs on the Stripe account **Starticks US** (`acct_1UiH0RRFGZGkIjmQ`, chosen by the owner on 2026-12-02), in **test mode** for phase 1.

- Test: the restricted test secret key is the cloud environment's network secret for `api.stripe.com`; the matching `pk_test_51UiH0RR…` publishable key is still needed.
- Live (go-live release only): publishable key `pk_live_51UiH0RRFGZGkIjmQqaiczcbKMvl5xLgwX5RwXBXByJVkswlTYeTAr4QwOeQPFhp0dJKK4HoeznVMokNlDCPk9wLm00wDCDB6ip` (public by design). The live secret key in AWS Secrets Manager (`starticks/stripe-secret-key`) and both webhook endpoints must belong to this same account.
- Earlier keys from other accounts (`acct_1UhHxc…` “Starticks.com”, `acct_1UiH1F…`, `acct_1UXidg…`) are not used.
- Status (2026-12-02, test mode): Stripe Tax **active** with head office; **no registrations** yet (calculations return `not_collecting`). **Connect not activated** yet (account creation refused).

## Decisions (confirmed with the owner)

| Decision | Choice | Why |
|---|---|---|
| Platform model | **Marketplace** (Connect) | Two-sided: attendees buy from independent organizers through Starticks; Starticks takes a per-ticket fee. |
| Charge type | **Separate charges and transfers** | Starticks must hold proceeds until *event end + N business days* (default 3). The planner: “Do NOT use destination charges for hold-and-release — destination charges transfer automatically and cannot hold funds.” With separate charges, each event’s exact net is transferred once it’s eligible, so multi-event balances never mix. |
| Starticks fee | **Transfer less** than the charge | `application_fee_amount` is not compatible with separate charges and transfers. The per-order fee policy (buyer-paid or organizer-paid, rates) is snapshotted on the order. |
| Merchant of record / risk | **Starticks** (platform owns pricing and loss liability; no `on_behalf_of`) | Required for marketplaces using separate charges. Starticks handles disputes and fraud (Radar). |
| Connected accounts | **Recipient configuration** (`stripe_transfers` on `stripe_balance`), **Express dashboard**, **embedded onboarding**, controller properties — **not** the legacy `type: 'express'` | Planner leaf `do_not_use_legacy_type`. Marketplace accounts don’t need `card_payments`. |
| Sales-tax liability | **Starticks** (`automatic_tax.liability = self`) | Marketplace-facilitator rules in most US states. **Confirm with a tax advisor.** |
| Launch scope | USD · US organizers · promptly-confirming payment methods | Other currencies keep today’s hosted Checkout + manual payouts until each country is added. |
| Web checkout | **Checkout Sessions with Elements** (custom UI): Payment Element + Express Checkout Element (Apple Pay / Google Pay) inside Starticks’ own multi-step checkout | Planner leaves `custom_multi_step`, `sigm_express_checkout_element`. Starticks owns ticket selection, attendees, promo codes and summary; Stripe owns payment fields, Link, wallets and tax calculation. |
| Mobile checkout | **PaymentSheet** with a server-created PaymentIntent (IntentConfiguration + server confirmation) | Planner leaves `quick_or_single_tap`, `sigm_payment_sheet`. Tax on mobile uses the **simplified Stripe Tax integration for PaymentIntents** (Checkout-only `automatic_tax` isn’t available on PaymentIntents). |

## Review of the current integration (what changes)

| Today | Gap vs. plan | Change |
|---|---|---|
| Hosted Stripe Checkout redirect (`payments.ts → createCheckout`) | Redirect; no Payment Element; no wallets/Link tuning; tax not enabled | Checkout Sessions with custom UI on web, PaymentSheet on mobile. Keep hosted Checkout only for non-USD events. |
| API version pinned `2025-03-31.basil`, fetch client | Must verify Checkout Sessions custom-UI parameters, account controller/recipient config and Tax fields against the pinned version | Re-verify each request against docs for the pinned version; upgrade the pin deliberately in its own change if needed. |
| Connect accounts created with `type: 'express'` + `transfers` capability, hosted Account Links | Legacy type; onboarding by redirect | Controller properties (platform-owned pricing/losses, Express dashboard) requesting transfers; **embedded onboarding** (Account Sessions + Connect.js) in the organizer app; sync `account.updated`. |
| Platform keeps funds; an **admin** sends a manual transfer of an organizer’s *whole* available balance | Not per event; no eligibility clock; manual | **Per-event payout worker** (business-day delay, holds), idempotent transfers with `transfer_group = event:<id>`, organizer accounts on Stripe’s automatic bank payouts. Admin keeps hold / release / retry controls. |
| Webhooks: `checkout.session.*`, `charge.refunded` | No `charge.dispute.*`, `transfer.*`, `account.updated`, `payment_intent.*` (mobile), `payout.*` (organizer accounts, informational) | Shared idempotent fulfillment for web (Checkout Session) and mobile (PaymentIntent); event-id dedupe; out-of-order safe. |
| Fees computed in `computeTotals` (buyer-paid / organizer-paid) | Fee policy not snapshotted separately; tax not included | Snapshot fee policy + amounts + tax per order; “all-in price” display for US live-event ticket advertising rules. |
| Orders hold inventory 30 min, expired by a sweep | Late payment after expiry isn’t refunded automatically | Late-payment handler: fulfil if inventory still available, otherwise idempotent refund with visible status. |
| Stripe Tax: account status **pending**, no head office, **no registrations**, default code `txcd_20030000` (General – Services) | Would silently collect $0 tax | Owner adds head office + state registrations; per-category ticket tax codes (below); verify with a sandbox Tax Calculation (`taxability_reason` ≠ `not_collecting`). |

### Proposed ticket tax codes (confirm with a tax advisor)

| Starticks category / format | Tax code |
|---|---|
| Music, nightlife, performing arts, comedy, food & drink, family, community (in person) | `txcd_50010003` Admission to Amusement, Entertainment & Recreation Venues – Spectator (In-Person) |
| Hobbies / workshops where people participate | `txcd_50010001` … – Participant |
| Sports & fitness (spectator) | `txcd_50012001` Admission to Sporting Events – Spectator (In-Person) |
| Business, tech (conferences, networking) | `txcd_50013001` Admission to Professional Events (In-Person) |
| Online events | `txcd_50010005` (entertainment, virtual) / `txcd_50013002` (professional, virtual) |
| Starticks service fee line | Separate line; its own code (ask the tax advisor: many states tax mandatory fees on taxable admissions) |

## Money flow (separate charges and transfers)

1. **Charge** (platform): Checkout Session / PaymentIntent in USD on the Starticks account, `transfer_group = event:<eventId>`, metadata `orderId`, `eventId`, `organizerId`. Tax calculated with Starticks as liable.
2. **Ledger** per organizer × event: ticket revenue (organizer share), Starticks fee, tax collected (platform liability, never transferred), Stripe processing fee (platform cost, recorded separately), refunds, disputes, transfer reversals, adjustments — each with Stripe IDs, reconciled against balance transactions.
3. **Eligibility**: `eventEnd + N business days` (default 3, configurable) with no open hold (event cancellation, open dispute, admin hold). Net = organizer share − refunds − dispute holds − prior transfers.
4. **Transfer**: one idempotent transfer per event payout attempt (`idempotency-key = event-payout-<eventId>-<attempt>`), serialized per organizer, recorded before and after the API call so a crash between the two is recoverable by idempotency + `transfer_group` lookup.
5. **Bank payout**: organizer’s connected account pays out on Stripe’s automatic schedule. Starticks shows transfer + payout status (`payout.*` events on the connected account).
6. **Refund after transfer**: refund from the platform; reverse the organizer’s share with a transfer reversal; if the organizer’s balance can’t cover it, record a recovery amount owed (negative ledger) and net it from the next event.

## Phases

1. **Core (API + web)** — order model (reservation ↔ payment attempt), Checkout Sessions custom UI + Payment Element + Express Checkout on web, Stripe Tax (liability self, ticket tax codes), shared idempotent fulfillment (amount/currency/identity checks, late-payment refund), ledger, Connect recipient accounts + embedded onboarding, per-event transfer worker, admin holds/release/retry/export, organizer earnings view. Unit + integration tests with Stripe fixtures; sandbox run with real Stripe.js.
2. **Refunds, cancellations, disputes** — partial/full refunds per ticket with QR invalidation; event-cancellation workflow (pause payouts, batched retryable refunds, recovery report); dispute holds; reversal recovery tracking.
3. **Mobile** — `@stripe/stripe-react-native` PaymentSheet + server PaymentIntent with the simplified Stripe Tax integration. This adds a native module: it needs a **new App Store build**, not an over-the-air update.
4. **Go-live (separate release)** — live keys, live webhook endpoint, tax registrations, Connect platform profile (accept loss liability), Radar rules, statement descriptor.

## Owner setup needed in the Stripe Dashboard (test mode first)

- **Tax**: head office address, then registrations for the states where Starticks must collect. Without a registration Stripe Tax returns $0 with no error.
- **Connect**: platform profile → accept platform loss liability; Express dashboard branding; enable embedded components.
- **Payment methods**: cards, Apple Pay (domain verification for starticks.com), Google Pay, Link.
- **Webhooks**: one endpoint `https://starticks.com/api/stripe/webhook` (platform events) and one Connect endpoint (connected-account events), secrets stored in AWS Secrets Manager.

## Open items to verify during build

- Exact Checkout Sessions custom-UI parameter names (`ui_mode`) and Express Checkout support for the pinned API version.
- Stripe limits on how long a platform may hold funds before transferring with separate charges, for events sold far in advance.
- Advertised all-in pricing rules for US live-event tickets (FTC junk-fees rule) — show the total including mandatory fees wherever a ticket price is shown.
