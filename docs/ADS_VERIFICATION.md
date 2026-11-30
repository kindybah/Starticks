# Starticks Ads: verification results (2026-11-30)

## Automated tests: `apps/api/test/ads.test.ts`
There are 21 ads tests. With the 29 existing API tests that makes 50, and all pass, run four times. They use the real API
code, the in-memory store, the fake Stripe client and the Meta test double (`apps/api/src/ads/meta-fixture.ts`), which
returns responses shaped like the Graph API and can inject faults.

### Flows from the brief

| Flow | Result |
|---|---|
| Buy a package (Stripe test-mode webhook), approve it, and serve a sponsored Starticks placement | ✅ The unit carries the "Sponsored" label. Only qualified impressions are billed: duplicates, impressions from other viewers, bots and the organizer's own views are rejected. |
| Facebook and Instagram campaign | ✅ Against the fixture: objects are created **paused**, activated only after payment and approval, and synced through Meta review. Instagram rejected, Facebook paused and Starticks running each show separately. **Live Meta not verified** (see below). |
| Timeout after creation | ✅ A timeout after the campaign and the ads were created leads to exactly 1 campaign, 2 ad sets and 2 ads: no duplicates. |
| Ad rejection | ✅ The channel shows "rejected" with Meta's feedback and an action for the organizer. |
| Token expiry | ✅ The channel goes to error with an organizer-facing message, provider health shows "down" (code 190), and the job is marked failed. |
| Rate limits | ✅ The job is rescheduled for at least the suggested wait, the organizer sees "Meta is limiting requests", and the job completes later. |
| Reporting lag | ✅ Daily snapshots are versioned, restatements become ledger deltas (+250, then −150), and the last sync and lag are shown. |
| Payment retries | ✅ An expired checkout can be retried, and a duplicate Stripe webhook is idempotent: one charge. |
| Event cancelled during delivery | ✅ Delivery ends immediately, Meta gets a stop request (the campaign is then paused on Meta), and serving stops. |
| Event sold out during delivery | ✅ The campaign ends. Nothing was delivered, so it's fully refunded at once. |
| Ticket bought after a sponsored click, then refunded | ✅ Last click wins (a Starticks click after an Instagram click) and each order is credited once. An order 8 days after the click isn't credited. The refund sets net revenue to 0. Other organizations get 404 and non-admins get 403. |
| Meta underspends | ✅ A $99 package with $35 of Meta spend gets $50 of unused media refunded after settlement; the $14 fee is kept. |
| Meta reports costs late | ✅ Restatements after settlement are recorded, and spend beyond what's left is absorbed by Starticks (`overage_review`). There are no new charges. |
| Meta exceeds the reserve | ✅ $70 reported against a $60 reserve: $10 is absorbed by Starticks and a pause is requested. Refunds never exceed what was paid, and organizer charges never exceed what they authorized. |
| Kill switches | ✅ Engaging one blocks activation of a paid, approved campaign whose start arrives later, pauses live Meta delivery, stops Starticks serving at once, blocks new social checkouts and blocks organizer resume. Each change is audited. |

### Other rules covered
- **Versioned packages:** editing a package doesn't change snapshots already purchased, and pricing needs the finance permission.
- **Managed pricing:** the scaling keeps the total exact.
- **Meta budget check:** the minimum daily budget is checked **before** charging ("Shorten the schedule to 12 days").
- **Creative rules:** aspect-ratio validation, and Stories/Reels need a 9:16 image.
- **No unusable media:** a package with social budget can't be bought with social channels turned off.
- **Live payments flag:** checkout in Stripe live mode is blocked while `ADS_LIVE_CHARGES` is off.
- **Budget cap and pacing:** the cap is never exceeded, and the daily target holds day one to about 120% of an even share.
- **Pay from ticket sales:** spend is capped by the authorized limit and deducted from payouts. There are no cash entries, because a campaign has exactly one funding model.
- **Experiments:** exactly one variable may change, insufficient data is reported honestly, and Meta results are labelled observational.
- **Conversions API:** sent only when the flag is on and the buyer consented, with the shared `order_{id}` event id and a hashed email.
- **Fallback:** a combined Facebook + Instagram ad set is used when Meta refuses single-platform placements.

### Bugs the tests found (fixed)
1. **Pacing:** the daily target shrank as the day's spend grew, so day one stopped at about 71% of target.
2. **Overage:** late Meta costs after settlement weren't flagged as absorbed by Starticks.
3. **Delivered vs active:** a channel that was switched on but spent nothing counted as delivered, so it didn't get the immediate full refund.
4. **Provider errors on campaign-wide jobs:** an expired token didn't show on the channels.
5. **Dynamo attribute clash:** the job and ledger `type` fields collided with the table's own `type` attribute (caught by TypeScript).
6. **Ledger author:** `createdBy` was overwritten by undefined.

## UI: browser checks (Playwright, desktop 1440 and phone 390)
Screenshots are in `docs/screenshots/ads-*`.
- **Organizer:**
  - The campaign list with filters, compare and CSV export.
  - The Boost buttons on events, the builder and the dashboard.
  - The six-step wizard, ending in a full prepaid purchase through the dev checkout page, and a pay-from-sales submit with consent.
  - The eight-tab workspace: per-channel pause and resume, a new creative version, an experiment, a top-up with consent, and receipt download.
- **Admin:**
  - Kill switches (serving stopped while engaged).
  - A new package version.
  - Moderation: approve and reject.
  - Overrides, adjustments and refunds, all capped.
  - Settle now, job retry, and permission gating (a moderation-only admin).
- **Web and app:**
  - Sponsored units on Home, Search and Event pages: billed impressions went up (+4 on web, +3 on the app).
  - Click to purchase: attributed orders went up on both.
  - The consent banner and Pixel, with Meta's script stubbed: nothing loads before the visitor accepts, and nothing loads when the flag is off.

## Production (eu-west-1, after deploy)
- **Deploy:** the CI and Deploy workflows succeeded.
- **Packages:** live at $25, $99, $249 and $499 from.
- **Flags:** `payments: test` and `meta: off`, so social shows as unavailable.
- **Checkout:** a Marketplace Boost draft created a **real Stripe test-mode Checkout session**, and the campaign was then cancelled (no test data left behind).
- **Serving:** `/ads/serve` returns no units, because nothing is paid and approved yet.

## Not verified (needs accounts or approvals)
1. **Live Meta API:** creating objects, review, insights, budget minimums and placement rules against a real (or sandbox) ad account. No Meta business, app or system user exists yet, and developers.facebook.com couldn't be reached from the build environment. Every "unconfirmed" item in `docs/META_RESEARCH.md` needs checking. The steps are in `docs/ADS_SETUP.md` §2.4.
2. **A completed Stripe test payment in production:** finishing it needs a card typed on Stripe's page. The webhook path for `adpay_` payments is covered by tests, and in production it shares the same signed webhook as ticket orders.
3. **Meta Pixel and Conversions API with Meta:** they're off, and need privacy policy wording and a Pixel id first.
4. **Native app:** a real deep link on iOS/Android. The app was tested through its web build only.
5. **Organizer-owned Meta accounts:** designed in `docs/ADS.md` §7.1, not built.
