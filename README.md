# Starticks

**Find something to do tonight, or sell out your next event.** Starticks is an event discovery and ticketing platform with
three parts:

| App | What it is | Local URL |
| --- | --- | --- |
| `apps/web` | **Customer app.** Discover events by city, date, category and price; event pages; checkout with a hold timer; QR tickets; likes | http://localhost:5173 |
| `apps/organizer` | **Organizer app.** Sales dashboard, guided event builder with live preview, ticket tiers, attendees and CSV export, door check-in (code or camera) | http://localhost:5174 |
| `apps/api` | **Backend.** Hono + TypeScript. Runs on AWS Lambda with DynamoDB in production and in memory locally | http://localhost:4000/api/health |

Shared packages: `packages/shared` (domain types, zod validation, formatters), `packages/ui` (Starticks design system: tokens,
components, icons), `packages/client` (typed API client). Infrastructure lives in `infra` (AWS CDK).

## Run it

```bash
corepack enable          # pnpm 10
pnpm install
pnpm dev                 # API + both apps, with demo data
```

Demo logins (local only):
- Attendee: `demo@starticks.dev` / `starticks-demo`
- Organizer: `organizer@starticks.dev` / `starticks-demo`

```bash
pnpm typecheck && pnpm test && pnpm build
```

## Architecture

```
yourdomain.com ───────┐                          ┌ /*        → S3: customer SPA
organizer.yourdomain ─┴→ CloudFront (per site) ──┼ /api/*    → API Gateway (HTTP) → Lambda (Node 22, arm64) → DynamoDB
                                                 └ /media/*  → S3: uploaded cover images (presigned POST, 5 MB max)
```

- **Same-origin API** under `/api` on both sites: no CORS and one certificate.
- **No overselling:** a purchase is a single DynamoDB transaction conditioned on `sold ≤ capacity − qty` per tier.
  Organizer edits use optimistic locking (`version`), so they never overwrite sales.
- **Auth:** scrypt password hashes plus 30-day HS256 JWTs. The signing key is generated in Secrets Manager.
- **Single-table DynamoDB:** the key design is documented at the top of `apps/api/src/store/dynamo.ts`.

## Deploy

See **[docs/DEPLOY.md](docs/DEPLOY.md)**. In short: `AWS_REGION=<your-region> scripts/deploy.sh --domain yourdomain.com`.
Paste the printed nameservers into Namecheap, then run it again.

## Status and next steps

- Payments are **simulated**. Integrate Stripe before selling paid tickets.
- No transactional email yet (order confirmations). Use Amazon SES.
- Search filters in the API layer, which is fine for thousands of events. Move to OpenSearch or a GSI per city at scale.
