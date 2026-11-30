# Meta Marketing API notes (research snapshot, 2026-11-30)

The research session could not reach developers.facebook.com (blocked by the sandbox network). These facts come from search
excerpts of Meta's pages, and anything marked **unconfirmed** must be re-checked against the live docs, or by calling the API
with `status=PAUSED`, before `ADS_META_LIVE` is turned on.

| Topic | What the integration uses | Confidence |
|---|---|---|
| API version | `v27.0` (released 2026-11-04), configurable through `META_API_VERSION`. v25 is supported until 2027-02-23. | excerpt |
| Ticket sales without a Pixel | `OUTCOME_TRAFFIC`, `optimization_goal=LINK_CLICKS`, `billing_event=IMPRESSIONS` | goal confirmed; pairing unconfirmed |
| Ticket sales with a Pixel (later) | `OUTCOME_SALES`, `OFFSITE_CONVERSIONS`, `promoted_object={pixel_id, custom_event_type:PURCHASE}` | goal confirmed; promoted_object unconfirmed |
| Awareness | `OUTCOME_AWARENESS`, `REACH`, `IMPRESSIONS` | goal confirmed |
| Special ad categories | `special_ad_categories: []` is required on every campaign | excerpt |
| Shared budget | Campaign-level budget (Advantage campaign budget) with `lifetime_budget` | excerpt |
| Split budgets | Ad-set `lifetime_budget`, plus `is_adset_budget_sharing_enabled=false` (required since v24, error 4834011) | excerpt |
| Platforms and positions | `publisher_platforms` facebook / instagram. `facebook_positions`: feed, story, facebook_reels. `instagram_positions`: stream, story, reels | mostly excerpt |
| Placement controls | Reports say ad-set placement exclusions are being removed (Sales/Leads, from about 2026-08). **Unconfirmed.** The adapter falls back to one combined ad set if Meta rejects platform-restricted ad sets. | unconfirmed |
| Minimum budgets | `GET act_{id}/minimum_budgets` returns `min_daily_budget_imp`, `min_daily_budget_high_freq`, `min_daily_budget_low_freq` in minor units. Checked before charging. | excerpt |
| Instagram identity | `object_story_spec.instagram_user_id`. `instagram_actor_id` is deprecated from v22. | excerpt |
| CTA | `BUY_TICKETS` and `LEARN_MORE` confirmed | excerpt |
| URL macros | `{{site_source_name}}` (fb, ig, msg, an), `{{placement}}`, `{{campaign.id}}`, `{{ad.id}}` | secondary |
| Review | `effective_status` values: PENDING_REVIEW, DISAPPROVED, WITH_ISSUES, IN_PROCESS, ACTIVE, PAUSED, CAMPAIGN_PAUSED, ADSET_PAUSED. Rejection reasons are in `ad_review_feedback`; other problems in `issues_info`. | excerpt |
| Insights | `/{id}/insights` with spend, impressions, reach, inline_link_clicks, actions, `breakdowns=publisher_platform,platform_position`, `time_increment=1`. 7d_view and 28d_view windows were removed on 2026-01-12. | partly unconfirmed |
| Restatement | **Unconfirmed.** Re-pull the last 7 days on every sync, and the whole flight at settlement. | design choice |
| Token errors | code 190, subcodes 458, 460, 463, 464, 467, 492. Terminal: needs a new token. | excerpt |
| Rate limits | 80000, 80003, 80004, 80014 confirmed. 4, 17, 32, 613 from earlier docs. Back off using `estimated_time_to_regain_access` from the `X-Business-Use-Case-Usage` header. | mixed |
| Auth | System-user token from the Starticks business. `ads_management` and `ads_read`; standard access is enough for our own ad account. | excerpt |
| A/B tests | `POST /{campaign}/ad_studies`. Creative tests use `SPLIT_TEST_V2` with `creative_test_config`. Minimum 10% per cell. | excerpt; minimum budgets unconfirmed |
| Conversions API | `POST /{pixel_id}/events`. `action_source=website`, `event_source_url` and `client_user_agent` required. SHA-256 for em/ph. Deduplication by the same `event_name` + `event_id`. | excerpt |
| Sandbox | One sandbox ad account per app. No funding source and no delivery. Whether it can create ads is unclear. | excerpt |
