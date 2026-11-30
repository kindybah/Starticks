# Profiles, organizer verification, follows, ratings and support

## Profiles
Every account has an optional profile: a photo, phone, bio, city, country, birthday and interests. The **completion score**
(`profileCompletion()` in `packages/shared/src/community.ts`) counts eight items: name, confirmed email, photo, phone, bio,
city, birthday and interests. Every app uses the same rule.

Profile photos and organizer logos and covers are public images in the media bucket, served at `/media/*`.

## Organizer verification
An organizer can create and preview drafts at any time. **An event can go live only after the organizer is verified.**
Until then, publishing returns `403` with `issues.verification` set to the current status.

| Status | Meaning |
|---|---|
| `unverified` | Nothing submitted yet. The organizer can save a draft. |
| `pending` | Submitted. Waiting for an admin to review. |
| `approved` | Verified. The organizer can publish, and their page shows the verified badge. |
| `rejected` | An admin asked for changes and gave a reason. The organizer fixes the details and submits again. |

What organizers submit (Organizer app → **Verification**):
- **Business:** legal name, DBA, entity type, EIN, formation state and date, address, phone, email, website, and what events they run.
- **Person of contact:** full legal name, title, email, phone, date of birth.
- **Documents:** government ID (front, plus an optional back), the formation document (for an LLC, the Articles of
  Organization) and an optional IRS EIN letter. PDF, JPG or PNG, 10 MB each.
- **Attestation** that the information is accurate.

Admins review in **Admin → Verifications**: they read the details, open the documents, then approve or reject with a reason.
Both outcomes send the organizer an in-app notification and an email.

### How documents are protected
- They're stored in a **separate private S3 bucket** (`VerificationDocs`). It's encrypted, accepts HTTPS only, blocks all
  public access, keeps old versions and is retained even if the stack is deleted. CloudFront never serves it.
- Uploads go straight from the browser to S3 with a 5-minute presigned POST. That POST only allows PDF, JPG or PNG up to
  10 MB, inside `verification/<organizerId>/`.
- The API refuses document keys outside the organizer's own folder and checks that each file exists before accepting a
  submission.
- Admins open documents through **links that expire after 5 minutes**. Organizers and the public never get a link.
- Deleting an account removes the verification record. Policy decision for the owner: how long to keep the files in S3.
  Set a lifecycle rule on the bucket once you've decided on a retention period (for example, 2 years after approval).

> Alternative to consider later: **Stripe Identity** (about $1.50 per check). It handles ID capture, liveness and matching, so
> Starticks wouldn't store government IDs at all.

## Follows
Anyone signed in can follow an organizer. The **first** time one of the organizer's events goes live, every follower gets
an in-app notification, delivered live when they're online. Re-publishing after edits doesn't notify followers again. The
organizer is notified about new followers.

## Ratings
- Only people who held a ticket to one of the organizer's events, **after the event started**, can rate. That blocks
  fake reviews.
- One rating per person per organizer, from 1 to 5 stars with an optional comment. People can edit or delete their own.
- Organizers can reply once per review (the reply is editable).
- Admins can hide or delete a review (**Admin → Reviews**). Hidden reviews don't count toward the average.

## In-app support
- Customers and organizers open requests from **Help & support** in every app: web, organizer and mobile.
- Statuses: `open` (waiting on Starticks), `pending` (Starticks replied and is waiting on the customer) and `resolved`.
  A customer reply reopens a resolved request.
- Agents work in **Admin → Support**: an inbox, internal notes the customer never sees, **saved replies** with
  `{{firstName}}`, `{{name}}`, `{{ref}}` and `{{agent}}` placeholders, assignment, priority and customer context such as
  recent orders.
- When an agent replies, the customer gets an in-app notification. They're **emailed only if they aren't connected**
  right now.
- After a request is resolved, customers can rate the support they got (👍/👎).

### Realtime
```
browser / app ──POST /api/realtime/ticket──▶ single-use 60 s ticket
      │
      └──wss://…execute-api.eu-west-1.amazonaws.com/live?ticket=…──▶ API Gateway WebSocket API ──▶ RealtimeFn (connect/disconnect/ping/typing)
                                                                             ▲                       │
REST API (ApiFn) ── PostToConnection (support messages, notifications) ─────┘        connections in DynamoDB (TTL)
```
- The ticket keeps the session token out of URLs, because URLs end up in logs.
- Pushed events are `support.message`, `support.ticket`, `support.typing` and `notification`.
- `connectRealtime()` in `packages/client/src/realtime.ts` handles reconnecting with backoff, pings every 5 minutes and
  a planned reconnect before API Gateway's 2-hour limit.
- **The REST API is always the source of truth.** Every screen polls while the socket is down, so nothing is lost if
  real-time is unavailable.
- Locally, `pnpm dev` runs an equivalent WebSocket server on the API port + 1.
- Cost at Starticks' scale should be cents a month: API Gateway charges about $1 per million messages plus
  $0.25 per million connection-minutes.

## Help centre
- Articles are written in simple Markdown: paragraphs, `- ` bullets, `1. ` steps, `**bold**` and `[links](https://…)`.
- Each article is shown to everyone, attendees only or organizers only.
- Admins edit articles in **Admin → Help centre**. Ten starter articles are created the first time the help centre is
  opened. Deleting them all doesn't bring them back.
- Readers can mark an article helpful or not, and admins see the counts.
