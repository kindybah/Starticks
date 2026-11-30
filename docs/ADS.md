# Starticks Ads: product specification

Status: **v1 spec**, drafted from the product brief. Monetary amounts are integer cents (USD at launch). In this document,
"organization" means the organizer account: `orgId = organizer user id`. Every access check is keyed by `orgId`, so team
organizations can be added later without moving campaigns.

## 1. Inventory and channels

| Channel | Inventory | Who serves | Billing basis |
|---|---|---|---|
| `starticks` | Search results, Discovery (home), Category pages, Related events (event page) | Starticks ad server (first-party) | Qualified impressions (CPM per placement) |
| `facebook` | Feed, Stories, Reels (where eligible) | Meta | Provider-reported spend |
| `instagram` | Feed, Stories, Reels (where eligible) | Meta | Provider-reported spend |

### 1.1 Sponsored label
Every sponsored unit on Starticks inventory shows a visible **"Sponsored"** label next to the title (never hidden behind a
tooltip). The card links through a signed click URL. Screen readers announce "Sponsored". On Meta, Meta's own "Sponsored"
label applies.

### 1.2 Placements (admin-configurable)
Each placement has: `enabled`, `cpmCents` (price per 1,000 qualified impressions), `maxSlots` per page, `positions`
(e.g. search: 1 and 6) and `minRelevance`.

Defaults:

| Placement | CPM | Slots | Positions |
|---|---|---|---|
| Search | $8.00 | 2 | 1, 6 |
| Discovery | $6.00 | 2 | 2, 7 |
| Category | $6.00 | 2 | 1, 7 |
| Related events | $4.00 | 1 | 1 |

Sponsored units never exceed 25% of the visible results and never duplicate an organic card on the same page. An organic
duplicate is removed in favour of the sponsored card.

## 2. Targeting (Starticks inventory)
- **Location:** a list of cities (exact match on the viewer's selected city or the search city), or a center point plus a
  radius of 5–200 km (matched against the viewer's city coordinates when known). Default: the event's city.
- **Dates:** the window in which the campaign may serve (within the event's on-sale period and ending at the event's start
  at the latest).
- **Categories (optional):** viewers browsing these categories. Default: the event's category.
- **Audience summary:** an estimate of eligible daily impressions, from the last 14 days of page views matching the
  targeting. Shown as a range and labelled "estimate".

## 3. Eligibility and review
A campaign channel can deliver only when **all** of these are true. The ad server checks them on every request, and the
worker checks them before any provider activation.
1. The campaign is approved by a moderator (creative and copy review), and on Meta the ad is approved by Meta.
2. Funding is confirmed: prepaid payment confirmed server-side by the Stripe webhook, or a postpaid authorization is
   recorded.
3. The organizer is verified (`organizerVerification = approved`).
4. The event is published, not cancelled, not sold out, and has not started.
5. Now is inside the campaign schedule.
6. The channel's remaining budget is greater than zero, and pacing allows serving.
7. The admin kill switch for that channel is **off** (`starticks`, `facebook`, `instagram` are independent).
8. The provider feature flag allows it: `ADS_META_LIVE` for Meta. Without it, Meta runs in fixture mode, which never
   touches a real account.

**Review:** submitting a campaign puts each creative version in the moderation queue. Moderators approve, or reject with a
reason. Editing copy or images creates a new creative version, which needs review again. The approved version keeps
serving until the new one is approved.

## 4. Qualified impressions and billing (Starticks channel)
- A **served** unit carries a signed impression token (HMAC). The token covers campaign, channel, placement, viewer key,
  served time and nonce.
- An impression is **qualified** when the client reports that the unit was **at least 50% visible for at least 1
  continuous second**, and the server accepts the token:
  - the signature is valid
  - the token is less than 30 minutes old
  - the viewer is not the campaign's own organizer
  - the viewer is not a known bot user agent
  - it isn't a duplicate: at most one qualified impression per viewer per campaign per hour
  - the frequency cap isn't exceeded: by default 6 per viewer per campaign per day
- **Price:** the placement CPM at serve time, stored in micro-cents (1 cent = 10,000 micros) so fractions aren't lost.
- **Budget cap:** each qualified impression atomically increments the channel's `spentMicros`, but only while
  `spentMicros + price ≤ budgetMicros`. If it would exceed the cap, the impression is recorded as unbilled and serving
  stops. The organizer is never charged above the cap.
- **Pacing:** daily target = remaining budget ÷ remaining days. A campaign stops serving for the day once today's spend
  reaches 120% of the target, and is boosted in ranking when it's under 50% of the target by mid-day.
- **Ranking:** score = relevance (query, category and city match, plus event popularity) × pacing factor. The top
  `maxSlots` eligible campaigns that pass `minRelevance` are served.
- **Posting:** spend accrues in counters. The worker posts `media_spend` ledger entries for the starticks channel every
  hour and at the end of the campaign, so the ledger isn't written on every impression.

## 5. Clicks, links and attribution
- **Starticks units** link to `/api/ads/c/{token}`. **Meta ads** link to
  `https://starticks.com/api/ads/m/{campaignLinkId}?src={{site_source_name}}&pl={{placement}}`.
  - The server records a click (one per viewer per campaign per 30 minutes), mints a signed `clickId`, and redirects to the
    public event page with `?sc={clickId}`.
  - The event page offers "Open in the app" through `starticks://event/{id}?sc=…`. The web page is the fallback.
- The web and mobile apps keep the most recent `clickId` per event for **7 days**, and send it with
  `POST /orders` as `attributionClickId`.
- **Rule: seven-day last eligible click, same event.** When an order becomes paid (or a free order completes), it's credited
  to the latest valid click for that event within 7 days before the order was created. Valid clicks come from the order's
  `attributionClickId`, or from clicks by the same signed-in user.
- **Credit once:** each order gets at most one attribution record (a conditional write) across Starticks, Facebook and
  Instagram.
- **Refunds** reduce the attributed net revenue. The order count stays, with the order marked refunded; "net orders"
  excludes fully refunded orders.
- **Reporting:**
  - **Attributed orders and net ticket revenue** are Starticks-measured.
  - **"Meta-reported conversions"** come from Meta insights. They're labelled separately and are **never added** to
    Starticks orders.
  - **Total event sales** is shown as its own number.
  - **Reach** is shown per platform only. It's never summed across channels.
- **Net ticket revenue** = the ticket subtotal of attributed orders minus refunded amounts, excluding fees and tax.
  **ROAS** = net ticket revenue ÷ media spend.

## 6. Packages and funding

### 6.1 Packages (versioned, admin-editable)
Editing a package creates a new **version**. Purchases snapshot the version, and existing campaigns never change.

Seed defaults:

| Package | Price | Starticks media | Meta media | Fee | Channels |
|---|---|---|---|---|---|
| Marketplace Boost | $25 | $25 | $0 | $0 | starticks |
| Social Boost | $99 | $25 | $60 | $14 | starticks, facebook, instagram |
| Pro Campaign | $249 | $50 | $165 | $34 | starticks, facebook, instagram, plus experiments and suggestions |
| Managed Campaign | from $499 | $75 | $350 | $74 (at base) | all channels, plus experiments, suggestions and a managed review |

Managed Campaign above the base price scales the extra amount pro rata: 15% Starticks, 70% Meta, 15% fee, rounded to the
cent, with the fee absorbing rounding.

The **snapshot** stored on the campaign contains the package id and version, the name, the price, the allocations by
channel, the fee, the currency, the features, the allowed channels and placements, and the terms version and text. The
snapshot is immutable.

### 6.2 Funding models
Each campaign has **exactly one** funding model:
- **`prepaid`** (packages): collected up front with Stripe Checkout on the Starticks account.
- **`postpaid`** (marketplace only, Starticks channel only): the organizer authorizes a cap, and qualified-impression spend
  is deducted from their **ticket-sales payout balance** (the existing payout flow). Spend can never exceed the authorized
  cap. Meta channels can't be postpaid.

### 6.3 Prepaid ledger
These are append-only ledger entries with idempotency keys. Balances are always derived from the entries.

| Entry | When |
|---|---|
| `cash_received` | The Stripe webhook confirms payment. One entry per payment (package or top-up). |
| `service_fee` | The same webhook. Earned by Starticks. Not refundable after delivery starts (see terms). |
| `media_reserve` | The same webhook. One entry per channel, for that channel's allocation. |
| `media_spend` | Starticks: hourly posting from qualified impressions. Meta: from provider reconciliation, as daily snapshot deltas. |
| `adjustment` | A late correction from a provider, or an admin adjustment (finance role, with a reason). |
| `release` | After settlement, unused media moves from reserved to refundable or credit. |
| `refund` | A Stripe refund issued to the card. |
| `credit` | Unused media kept as Starticks Ads credit, if the terms say credit. |
| `overage_review` | Provider spend above the reserved amount. Absorbed by the platform and queued for review. Never charged to the organizer. |

**Derived values per channel:**
- `approved` = the reserve
- `posted` = the sum of spend
- `estimatedUnposted` = for Meta, spend rate × hours since the last snapshot
- `remaining` = approved − posted − estimatedUnposted

**Stopping Meta with lag in mind:** when `posted + estimatedUnposted ≥ 95% of approved`, the worker requests a pause.
Meta-side `lifetime_budget` is also set to the approved amount, as a provider-enforced cap.

### 6.4 Top-ups
The organizer picks the amounts per channel and must tick **explicit consent**. A Stripe Checkout session is created, and
only after the webhook confirms payment are the reserves increased and the provider budgets updated.

### 6.5 Settlement
Settlement runs once delivery has ended and `settlementDays` have passed (default 3) since the end, so Meta's numbers
stabilise.
- **Unused media** per channel = reserved − posted. Per the published terms (default: **refund to the original card**), the
  worker writes `release` and then `refund` entries and issues partial Stripe refunds, newest payment first.
- **Underspend** is refunded as above.
- **Late costs** that arrive after settlement are recorded as `adjustment` entries. If they push spend above the reserve,
  they become an `overage_review` entry.
- **The organizer is never charged more than they authorized.** Any additional charge requires a new top-up with consent.

## 7. Meta integration

### 7.1 Operating models
- **Managed (launch):** delivery runs in the Starticks Business Manager's ad account, with a system-user token. Starticks
  collects the package payment and pays Meta. Each campaign promotes the event through the **Starticks Page and Instagram
  account**, with the organizer named in the ad copy ("Presented by …").
- **Organizer-owned (later):** the organizer authorizes their own ad account, Page and Instagram account through Facebook
  Login for Business. **Meta bills the organizer directly**, and Starticks never collects that Meta media budget in Stripe.
  Only the fee is collected.

### 7.2 Object mapping
Each Starticks campaign with Meta channels gets one Meta **campaign**, with these settings:
- Starticks objective `ticket_sales` maps to **OUTCOME_TRAFFIC** (link clicks), or to OUTCOME_SALES when a verified Pixel
  is available.
- **Shared budget:** campaign-level budget (Advantage campaign budget), with a lifetime budget equal to the Meta reserve.
- **Separate caps:** an ad-set lifetime budget per platform.

Under the campaign there's one **ad set per platform**: `publisher_platforms=[facebook]` and `[instagram]`, with positions
feed, story and reels. Each ad set has one **creative** and one **ad**. Separate ad sets per platform give per-platform
status (an Instagram rejection is visible on its own) and per-platform spend.

The `meta_objects` record stores the Starticks campaign id, the channel, the Meta campaign, ad set, creative and ad ids,
and the job state.

### 7.3 Creation job (durable, idempotent)
The job runs these steps in order:

`validate → create_campaign(PAUSED) → create_adset[fb|ig](PAUSED) → upload_image → create_creative → create_ad(PAUSED) → await_funding_and_approval → activate`

- Each provider object's **name embeds a tag**, `stx:{campaignId}:{channel}:{step}`. That keeps retries safe.
- After a timeout or unknown result, the job first **lists provider objects filtered by that tag**, adopts any it finds,
  and only creates the object if none exists.
- **Rate limits** (codes 4, 17, 32, 613, 80000–80014) use exponential backoff with jitter, and honour the
  `estimated_time_to_regain_access` header.
- **Token errors** (code 190) put the channel in `error` with an organizer-facing reason. The provider-health check alerts
  admins.

### 7.4 Status and pause
- Organizer pause or cancel: **local delivery stops immediately**. Meta channels go to `pause_requested`, the worker sends
  the pause, and the channel becomes `paused` once a status read from Meta confirms it.
- **Per-ad rejection:** `effective_status = DISAPPROVED` makes that channel `rejected`, with Meta's review feedback shown
  as the reason. Other channels keep running.

### 7.5 Reporting
- The worker pulls insights **daily with `time_increment=1`**, broken down by publisher platform and position. It also
  re-pulls the last 7 days, so restated numbers are caught.
- Each pull stores a **snapshot version** per day and channel. Spend deltas between versions become ledger entries
  (`media_spend` or `adjustment`).
- Each channel shows its **last successful sync** and its **reporting lag**.

## 8. Experiments
- An experiment compares **two creative versions that differ in exactly one variable**: image, headline, primary text or
  CTA. The server checks this.
- Settings: a primary metric (CTR, click-to-order rate or cost per attributed order), an allocation (50/50 or 70/30), and
  start and end dates.
- **Starticks inventory:** viewers are randomly assigned by a stable hash of viewer key and experiment id. This is a true
  randomized test.
- **Meta:** uses a Meta split test when it's available and enabled. Otherwise both ads run in the ad set, and the result is
  labelled **"Observational: Meta optimised delivery between versions; not a randomized test"**.
- **Result states:** `running`, `insufficient_data`, `inconclusive` or `winner`.
  - Sample sufficiency requires at least 1,000 impressions and 30 clicks per arm, or at least 20 orders per arm for order
    metrics.
  - A winner requires a two-sided p < 0.05 (two-proportion z-test). Otherwise the result is inconclusive.

## 9. Suggestions
Suggestions are enabled only when the campaign has:
- at least 3 days of delivery
- at least 2,000 impressions
- at least 50 clicks
- an attribution window that has matured for the days evaluated

Types:
- **Creative refresh:** CTR has dropped 30% or more from the first 3 days, or frequency is above 4.
- **Schedule:** there's a strong day-of-week skew.
- **Budget shift:** one channel's cost per attributed order is at least 40% lower.

Any budget increase or cross-channel reallocation **needs organizer approval**, unless the organizer saved an explicit rule
(for example, "allow reallocation up to 20% between Meta platforms").

## 10. Admin operations and roles
Admin users get permissions on top of the `admin` role:
- **`finance`:** adjustments, refunds, settlement, package pricing
- **`moderation`:** creative review
- **`ops`:** campaign overrides, kill switches, provider health, placements

Existing admins get all three. Every admin action writes an **audit entry** recording who, what, before and after, the
reason, and when.

**Kill switches:** `starticks`, `facebook` and `instagram`, independent of each other.
- Switching one on **blocks activation** and **stops delivery**: the ad server stops serving at once, and the worker sends
  pause requests to Meta.
- Switching it off doesn't resume campaigns automatically. Admins resume them, or organizers press Resume.

## 11. Feature flags

| Flag | Default | Effect |
|---|---|---|
| `ADS_ENABLED` | on | Ads UI and APIs |
| `ADS_LIVE_CHARGES` | **off** | Allows package checkout when Stripe is in **live** mode. Test mode is always allowed. |
| `ADS_META_LIVE` | **off** | Real Graph API calls. When off, the Meta adapter uses fixtures. |
| `ADS_META_PIXEL` | **off** | Browser Pixel and Conversions API. Also requires the visitor's consent and updated privacy policy wording. |
