# Starticks Ads: setup, feature flags and go-live checklist

Starticks Ads ships with **live charges, Meta delivery and the Meta Pixel all switched off**. Starticks marketplace placements
work today with Stripe in **test mode**. This guide covers what has to happen before each switch is turned on.

## 1. Feature flags
Flags are Lambda environment variables, set in `infra/lib/app-stack.ts` under `apiEnv`. They're shared by the API and the
ads worker. To change one, edit the value and push to `main`; the GitHub Actions deploy applies it.

| Flag | Now | What it does |
|---|---|---|
| `ADS_ENABLED` | `on` | Ads APIs and screens |
| `ADS_LIVE_CHARGES` | `off` | Allows package checkout when the Stripe key is **live** (`sk_live_…`). With a test key, checkout always works and no real money moves. |
| `ADS_META_LIVE` | `off` | Real Meta Graph API calls. While it's off, Facebook and Instagram show as "Coming soon" and nobody can buy social budget. |
| `ADS_META_PIXEL` | `off` | Browser Pixel and Conversions API. Also needs the visitor's consent and updated privacy policy wording (§4). |
| `ADS_META_SPLIT_TESTS` | `off` | Uses Meta split tests for experiments. While it's off, Meta experiment results are labelled observational. |
| `ADS_SETTLEMENT_DAYS` | `3` | Days after a campaign ends before unused media is settled (refunded or credited) |

**Kill switches** are separate from flags. Admins with the `ops` permission engage them in **Admin → Ads**, with
independent switches for Starticks, Facebook and Instagram. A switch takes effect immediately: it blocks activation, stops
delivery and is recorded in the audit log.

## 2. Meta setup (operating model: managed by Starticks)
Social ads run in a **Starticks-owned** Meta business and ad account. Starticks collects the package price through Stripe and
pays Meta. Before turning on `ADS_META_LIVE`, confirm that Meta permits this model for your account: see §2.5.

### 2.1 Meta business and assets
1. **Business portfolio:** create or confirm the Starticks business portfolio in Meta Business Settings, and complete
   **Business Verification**.
2. **Facebook Page:** use the official Starticks Page.
3. **Instagram:** connect the professional Starticks Instagram account to the business portfolio.
4. **Ad account:**
   - Create a dedicated ad account (USD, time zone America/New_York).
   - Add a payment method.
   - Set an **account spending limit** a little above your expected monthly Meta media. This is a hard backstop on top of
     per-campaign budgets.

### 2.2 App and access
1. **App:** create a Meta app of type **Business**, owned by the Starticks business, and add the **Marketing API** product.
2. **System user:** in Business Settings → System users, create a system user (Admin).
   - Give it roles on the ad account (Advertise or Manage) and on the Page and Instagram account.
   - Generate a token for the app with these permissions:
     - `ads_management` and `ads_read`
     - `business_management`
     - `pages_read_engagement` and `pages_manage_ads`
     - `instagram_basic`
     - check whether `instagram_manage_ads` is needed too (currently unconfirmed)
3. **Access level:** standard Marketing API access is enough for our own ad account. Request higher access only if call
   volume needs it.

### 2.3 Store the token (encrypted, server-side)
1. In the AWS Management Console, select your Region (**eu-west-1**) and open **Secrets Manager**.
2. Create a secret named **`starticks/meta-system-user-token`** of type "Other". Paste the token as plaintext, once, with no
   quotes or spaces.
   - Secrets Manager encrypts it at rest. Only the API and the worker can read it, and it's never sent to a browser or app.
   - Don't paste it into chat, a ticket or a repository.
3. Set these in `apiEnv`:

| Variable | Value |
|---|---|
| `META_AD_ACCOUNT_ID` | numbers only, without `act_` |
| `META_PAGE_ID` | the Starticks Page id |
| `META_IG_USER_ID` | the Instagram account id used as `instagram_user_id` |
| `META_API_VERSION` | `v27.0` by default; check that it's still current |

### 2.4 Verify before going live
Work through this list while `ADS_META_LIVE` is still off, using the **sandbox ad account** from the app dashboard (Marketing
API → Tools) for API-only testing.
1. **API facts.** Re-check everything marked "unconfirmed" in `docs/META_RESEARCH.md` against the current Meta docs:
   - the objective / optimization goal / billing event combinations
   - placement controls for Facebook-only and Instagram-only ad sets
   - whether lifetime budgets are a hard cap
   - the review and restatement windows
2. **Account minimums.** Call `GET act_{id}/minimum_budgets` and confirm the values. The adapter reads them at runtime.
3. **Turn live calls on.** Set `ADS_META_LIVE=on`, but keep `ADS_LIVE_CHARGES=off` (Stripe test key).
4. **Create a test campaign.** Buy a Social Boost with a test card, approve it in Admin → Ads → Moderation, and check:
   - Meta objects are created **paused**: campaign, then ad sets per platform, then creative, then ads.
   - Their ids appear on the campaign in Admin → Ads → Campaigns.
   - Activation happens only after payment and approval, and Meta review shows as "Pending review".
5. **Pause and resume.** Pause from the organizer workspace. It shows "Pause requested", then "Paused" once Meta confirms.
6. **Spend.** Insights arrive with the expected lag. In Admin → Ads → Spend, raw provider spend equals ledger spend.
7. **Settlement.** End the campaign. After the settlement window, unused media is refunded in Stripe test mode, and the
   ledger shows `release` and `refund` entries.
8. **Rejection.** Use deliberately non-compliant text, and check that one platform shows **Rejected** with Meta's reason
   while the other channels keep running.

### 2.5 Policy confirmation (owner)
Running ads for third-party event organizers from the Starticks ad account is an **agency-style model**. Before launch:
- **Model:** confirm with Meta (your Meta rep, or the Business Help Center) that promoting organizers' events from the
  Starticks ad account and Page is allowed, and how the advertiser identity and the "Paid for by" / beneficiary disclosure
  should read.
- **Ad copy:** the ads run under the Starticks Page with the organizer named in the copy.
- **EU audiences:** EU targeting needs `dsa_beneficiary` and `dsa_payor`. Starticks targets the US only for now.

## 3. Stripe
- **Checkout:** package and top-up payments use Stripe Checkout on the existing Starticks account. The payment ids start
  with `adpay_`, and the existing webhook endpoint handles them.
- **Test mode:** works now with the `sk_test_` key.
- **Live mode:** needs **`ADS_LIVE_CHARGES=on`** in addition to the live key and the live webhook. Turn it on only after the
  reconciliation checks in §2.4 pass and finance has reviewed the ledger reports.
- **Refunds of unused media:** issued automatically by the worker after settlement, as partial refunds, newest payment
  first. They appear in the ledger and in Stripe.

## 4. Meta Pixel and Conversions API (off)
Turning these on needs three things:
1. **Privacy policy:** update `apps/web/src/pages/Legal.tsx`. It currently says "we don't use third-party advertising
   trackers". The new wording should describe the Meta Pixel and Conversions API, the data shared (hashed email, purchase
   value, browser ids) and how to opt out.
2. **Pixel id:** set `META_PIXEL_ID`, and `ADS_META_PIXEL=on`.
3. **Consent:** the web app then shows a consent banner. The Pixel loads, and purchases are sent to the Conversions API, only
   for visitors who accept. Both reports share the event id `order_{orderId}`, so Meta deduplicates them.

Optimizing Meta campaigns for purchases (`OUTCOME_SALES`) also needs the Pixel. Until it's on, "Ticket sales" campaigns
optimize for link clicks (`OUTCOME_TRAFFIC`).

## 5. Roles
Admin permissions are set in Admin → Ads (permissions). Existing admins have all three.

| Permission | Can do |
|---|---|
| `finance` | Package pricing (new versions), spend adjustments, refunds, settle now |
| `moderation` | Approve or reject creatives |
| `ops` | Kill switches, placements, campaign overrides, provider checks, job retries, run worker |

## 6. Where things run (eu-west-1)
- **API Lambda** (`ApiFn`): ad serving, tracking, organizer and admin APIs, and the Stripe webhook.
- **Ads worker Lambda** (`AdsWorkerFn`): runs every minute from EventBridge, one at a time.
  - Activation and schedule transitions.
  - Meta provisioning, status sync and insights, with backoff and timeout recovery.
  - Starticks spend posting and settlement.
- **DynamoDB:** the existing table holds campaigns, an append-only ledger with idempotency locks, snapshots, jobs, clicks and
  attributions.
- **Meta:** called only from the API and worker, with the token kept in Secrets Manager.
