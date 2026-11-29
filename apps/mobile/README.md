# Starticks mobile (iOS + Android)

React Native app built with Expo SDK 58 and expo-router. It talks to the same Node.js backend as the web apps
(`apps/api`, production `https://starticks.com/api`), so accounts, events, orders and tickets are shared.

## Screens

- **Discover**: hero with the CMS headline, announcement and search, category row, featured events, browse list with
  Today / This weekend / Free / Online filters, and pull to refresh.
- **Search**: keyword search plus category, date and price/format filters.
- **Tickets**: upcoming and past orders. Each order opens full-screen QR tickets with the grouped ticket ID
  (`ABCD-EFGH-JK`), and the screen stays awake.
- **Likes**: saved events. Hearts sync with the web.
- **Account**: log in or sign up, profile, organizer links, log out.
- **Event**: cover, date, location with directions, about, refund policy, tags, related events, and a sticky
  "Get tickets" bar.
- **Checkout**: ticket-type steppers (respecting per-order limits, remaining stock and 10 per order), service fees, a
  10-minute hold timer, contact details, then QR tickets on confirmation. Payments are **simulated**.
- **Organizer tools** (organizer accounts only): live events with sold/check-in stats, and a camera QR scanner
  (`expo-camera`). Results show as teal (valid), yellow (already used) or red (invalid), with haptics, manual code
  entry and a recent-scans list.

## Run locally

```bash
pnpm install                                   # from the repo root
pnpm --filter @starticks/api dev               # local API on :4000 with demo data
cd apps/mobile
EXPO_PUBLIC_API_URL=http://<your-LAN-IP>:4000/api npx expo start
```

Scan the QR with Expo Go, or press `i` / `a`. Without `EXPO_PUBLIC_API_URL` the app uses production.
Local demo logins (password `starticks-demo`): `demo@starticks.com`, `demo-organizer@starticks.com`.
In production, demo passwords live in AWS Secrets Manager.

Checks: `npx tsc --noEmit`, `npx expo export --platform android|ios|web`.

## Builds (EAS)

The EAS project is created on the first `eas build` / `eas init` by whichever Expo account runs it (it writes `extra.eas.projectId`, `owner` and `updates.url` into app.json; commit those changes).

| Profile | What it makes | Command |
| --- | --- | --- |
| `preview` | Android **APK** you can install directly, and an iOS **simulator** build (no Apple account needed) | `eas build -p android --profile preview` / `eas build -p ios --profile preview` |
| `development` | Dev client for debugging native code | `eas build --profile development` |
| `production` | Play Store **AAB** / App Store build, auto-incremented version code | `eas build -p all --profile production` |

> Billing: EAS builds beyond your plan's included credits are charged pay-as-you-go. Check
> your Expo account's billing page before starting many builds.

## Over-the-air updates (EAS Update)

JavaScript and asset changes ship without a store release. Each build profile listens to its own channel
(`development`, `preview`, `production`). The runtime version follows the app version (`runtimeVersion.policy = appVersion`).

```bash
eas update --branch preview -m "What changed"
eas update --branch production -m "What changed"
```

Native changes (new native modules, permissions, icon) need a new build.

## Publishing to the stores

These steps need the owner's accounts and can't be automated without them.

**App Store (iOS)**
1. Join the Apple Developer Program ($99/year) and create the app in App Store Connect with bundle ID `com.starticks.app`.
2. Put its numeric Apple ID into `eas.json → submit.production.ios.ascAppId`.
3. Run `eas build -p ios --profile production`. EAS asks you to sign in to Apple once and manages certificates.
4. Run `eas submit -p ios --profile production` to send it to TestFlight, then submit for review in App Store Connect.

**Google Play (Android)**
1. Create a Play Console account ($25 one-time) and an app with package `com.starticks.app`.
2. Create a service account with release permissions, download its JSON key as
   `apps/mobile/google-play-service-account.json` (git-ignored; never commit it).
3. Upload the first AAB manually once (Play requires this), then run
   `eas build -p android --profile production && eas submit -p android --profile production`.
   It goes to the **internal** track as a draft.

Store listing needs: app name "Starticks", the icon in `assets/icon.png`, screenshots (see `docs/screenshots/mobile-*.png`),
a privacy policy URL, and the camera permission reason, which is already in `app.json`.
