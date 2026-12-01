# Starticks — App Store submission package

Everything App Store Connect asks for, ready to paste. Bundle ID `com.starticks.app` · App Store Connect app ID `6840780318` · Version **1.0.1** (build 8 is in TestFlight).

```
store/
├── README.md                     ← this guide (answers for every App Store Connect form)
├── metadata/                     ← fastlane `deliver` layout, one folder per language
│   ├── en-US/  name, subtitle, promotional_text, description, keywords, release_notes, support/marketing/privacy URLs
│   ├── fr-FR/  same, in French
│   ├── primary_category.txt  secondary_category.txt  copyright.txt
└── screenshots/
    ├── en-US/iPhone-6.9in/  01…07.jpg  (1320 × 2868)
    ├── en-US/iPad-13in/     01…07.jpg  (2064 × 2752)
    ├── fr-FR/iPhone-6.9in/
    └── fr-FR/iPad-13in/
```

Screenshots are the real app (current build) inside a branded frame. Order: Discover · Explore · Event · Checkout · Ticket · Door scanner · For organizers. Apple scales the 6.9″ set down for smaller iPhones and the 13″ set for smaller iPads, so these two sizes cover every device.

---

## 1. App Information (App Store Connect → App Information)

| Field | Value |
|---|---|
| Name | **Starticks: Events & Tickets** (fr: **Starticks : Événements**) |
| Subtitle | Find events. Get tickets. (fr: Trouvez. Réservez. Sortez.) |
| Primary language | English (U.S.), with French (France) as an added localization |
| Primary category | **Entertainment** |
| Secondary category | **Lifestyle** |
| Content rights | No third-party content you don’t have rights to (event images are uploaded by organizers, who confirm they have the rights in the Terms) |
| Privacy Policy URL | https://starticks.com/privacy |
| Support URL | https://starticks.com/help |
| Marketing URL | https://starticks.com |
| Copyright | 2026 Starticks |
| Age rating | See §3 |
| Pricing | Free · all territories (or the countries you launch in) |

## 2. Version information (App Store Connect → iOS App → 1.0.1)

Copy each field from `metadata/en-US/*.txt` and `metadata/fr-FR/*.txt`. Lengths are within Apple’s limits (checked):

| Field | Limit | en-US | fr-FR |
|---|---|---|---|
| Name | 30 | 27 | 22 |
| Subtitle | 30 | 25 | 26 |
| Promotional text | 170 | 147 | 157 |
| Keywords | 100 bytes | 92 | 95 |
| Description | 4000 | 1546 | 1756 |
| What’s New | 4000 | 308 | 397 |

- **Build:** choose 1.0.1 (8), or the newest 1.0.1 build in TestFlight.
- **Sign-in required for review:** Yes. Use the demo accounts in §6.

## 3. Age rating questionnaire

Answer as follows (expected result: **13+**):

| Question | Answer | Why |
|---|---|---|
| Alcohol, tobacco or drug use or references | **Infrequent / mild** | Some event listings are bars, wine tastings and nightlife |
| Mature or suggestive themes | None | |
| Sexual content or nudity | None | |
| Profanity or crude humor | None | Organizers’ text is moderated through reports |
| Horror / fear, violence (cartoon, realistic, prolonged) | None | |
| Medical / treatment information | None | |
| Gambling, simulated gambling, contests | None | |
| Unrestricted web access | **No** | Links open specific pages (Stripe checkout, maps, organizer sites) |
| User-generated content | **Yes** | Organizers publish events; people post reviews. Report and block are built in (§5) |
| Messaging and chat | **No** (support chat with Starticks staff only, not between users) | |
| Advertising | **Yes** | Sponsored event listings from Starticks Ads (first-party, clearly labelled “Sponsored”) |
| Age assurance / parental controls | No | |

## 4. App Privacy (“nutrition label”)

**Tracking:** **No.** The app doesn’t link data with other companies’ data for advertising and doesn’t share data with data brokers. Sponsored listings are first-party and are not targeted with third-party data, so **no App Tracking Transparency prompt is needed**. The Meta Pixel and Conversions API run only on the website, never in the app.

**Data collected and linked to the user** (none is used for tracking):

| Data type | Collected | Purposes |
|---|---|---|
| Contact info → Name | Yes | App functionality (tickets, account) |
| Contact info → Email address | Yes | App functionality, customer support |
| Contact info → Phone number | Optional (profile) | App functionality |
| User content → Photos | Optional (profile photo) | App functionality |
| User content → Customer support | Yes (support requests, reports) | Customer support |
| User content → Other user content | Yes (reviews) | App functionality |
| Purchases → Purchase history | Yes (ticket orders) | App functionality |
| Identifiers → User ID | Yes | App functionality |
| Usage data → Product interaction | Yes (likes, follows, sponsored-listing views and taps) | App functionality, analytics (first-party ad reporting to organizers) |
| Other data → Date of birth, city, interests | Optional (profile) | App functionality / personalization |

**Not collected:** precise or coarse location, contacts, browsing history, search history (searches aren’t stored), health, financial info (cards are entered on Stripe’s page and never reach Starticks), sensitive info, diagnostics or crash data, audio, and the camera image. The camera is used only to read ticket QR codes on the device.

Payment data: card payments are processed by Stripe (a service provider) on Stripe-hosted pages.

## 5. Guideline checks (audit results, December 1, 2026)

| Guideline | Status |
|---|---|
| 2.1 App completeness | No crashes, screen failures or server errors across all main screens, signed out and signed in (attendee + organizer), in English and French. The launch crash in 1.0.1 (7) (Hermes has no `Intl.PluralRules`) is fixed in build 8. |
| 1.2 User-generated content | **Report** event / organizer / review (reasons + details → high-priority request in the admin support inbox, reviewed within 24 h) and **Block organizer** (hides their events everywhere; manage in Account → Blocked organizers). Published contact: support@starticks.com. |
| 3.1.1 / 3.1.3(e) Payments | Tickets are for real-world events, so card checkout through Stripe outside in-app purchase is allowed. No digital goods are sold in the app (Starticks Ads is sold on the organizer website only). |
| 4.8 Sign in with Apple | Not required: email sign-in only, no third-party social login. |
| 5.1.1(v) Account deletion | In app: Account → Delete account. |
| 5.1.1 Permissions | Camera: “Starticks uses the camera to scan ticket QR codes at the door.” Photos: “…so you can choose a profile photo.” Both shown only when the feature is used. |
| Export compliance | `ITSAppUsesNonExemptEncryption = false` (standard HTTPS only); no documents needed. |
| iPad | `supportsTablet: true`, so iPad screenshots are included and the layout adapts to tablets. |

## 6. App Review information

- **Contact:** your name, phone and email (App Store Connect only).
- **Demo accounts** (production): give App Review one **attendee** and one **organizer** login, typed into the App Review form only, never in this file or the repo:
  - Attendee: shows Home, Search, tickets (QR), checkout, report/block.
  - Organizer: Account → Organizer tools → choose an event → **Scan** (type a ticket ID from the attendee’s ticket screen to test the scanner without a second phone).
- **Notes for the reviewer** (paste, then add the logins):

> Starticks lets people discover local events and buy tickets; organizers use the same app to check guests in at the door.
>
> To try buying: open any event → Get tickets → Continue. Payments run in Stripe test mode for this review: use card 4242 4242 4242 4242, any future date, any CVC. Free events confirm instantly.
>
> To try the door scanner: sign in as the organizer account → Account → Organizer tools → pick an event → Scan. Use the camera on a ticket QR code, or type the ticket ID shown under the QR code in the attendee account.
>
> User-generated content: on any event or organizer page, tap ••• to Report or Block. Reports go to our moderation inbox (reviewed within 24 hours). Blocked organizers can be managed in Account → Blocked organizers.
>
> The app is available in English and French (Account → Language).

## 7. Before you press “Submit for Review”

- [ ] **Stripe is in test mode in production** (`/api/pricing` reports `"payments":"test"`). That works for App Review with the test card above, but real customers can’t pay. Switch the live Stripe secret key before the public release, and remove the test-card line from the review notes once you do.
- [ ] Make sure production has upcoming events (the reviewer needs something to open and buy). The current events are dated in December 2026, so add new ones if review happens later.
- [ ] Production demo accounts exist and can sign in. Their passwords go in the App Review form only.
- [ ] Upload screenshots: 6.9″ iPhone and 13″ iPad for **English (U.S.)** and **French (France)**.
- [ ] Fill the App Privacy, Age Rating and Pricing sections as above.
- [ ] Select the latest **1.0.1** build. If a newer build carries the Report/Block screens, use that one (see the main hand-off message).

### Upload with fastlane (optional)

```bash
cd apps/mobile/store
fastlane deliver --app-identifier com.starticks.app --metadata_path ./metadata --screenshots_path ./screenshots \
  --skip_binary_upload --force --api_key_path <your App Store Connect API key JSON>
```

(fastlane matches screenshots to devices by their pixel size, so the folder names are only for people.)
