# Payments, fees & payouts (Stripe)

Starticks takes card payments with **Stripe Checkout**. Organizers are paid through **Stripe Connect Express**, using transfers
that an admin approves. Everything runs in **test mode (sandbox)** until a live key is stored.

## How money flows

1. **Checkout:** the buyer picks tickets. The seats are **held for 30 minutes** and the buyer is sent to Stripe Checkout, which
   accepts cards, Apple Pay and Google Pay. Free tickets skip Stripe.
2. **Confirmation:** Stripe calls `POST https://starticks.com/api/stripe/webhook`. The webhook is signature-verified and safe to
   receive more than once.
   - On `checkout.session.completed`, the order becomes **paid**: tickets and QR codes are issued and the buyer and organizer
     are notified and emailed.
   - On `checkout.session.expired`, or when the buyer cancels, the order becomes **expired** and the seats are released.
   - If a payment arrives after its hold expired, it is **refunded automatically**, so a seat is never sold twice.
3. **Settlement:** the money lands in the **Starticks Stripe balance**. Starticks keeps the platform fee and the tax, which
   Starticks remits. The organizer's share is tracked as their balance.
4. **Payouts:** after the event ends plus the payout delay (default 2 days), the share becomes **available**. An admin clicks
   **Pay out**, which makes a Stripe transfer to the organizer's Connect account. Stripe then pays their bank on its schedule.
5. **Refunds:** an admin refunds the full order in Stripe. Its tickets are voided, the seats are released and the buyer is
   emailed. Refunds made in the Stripe dashboard are picked up too, through `charge.refunded`.

## Fees & tax (Admin → Finance → Fees & tax)

| Setting | Default | Notes |
|---|---|---|
| Platform fee | 3.5% + $0.99 per paid ticket | Optional cap per ticket |
| Who pays the fee | Buyer | Or "Organizer": deducted from their share, buyer sees "fees included" |
| Sales tax | 0% | Rate and label (e.g. "NY sales tax 8.875%"). Optionally taxes the fee too |
| Payout delay | 2 days after the event ends | Buffer for refunds and chargebacks |
| Minimum payout | $10 | |

The same calculation (`computeTotals` in `packages/shared/src/finance.ts`) runs in the API, the web checkout and the mobile app,
so the price the buyer sees is the price Stripe charges.

> Tax rules depend on where you sell. Have an accountant confirm the rate and whether fees are taxable. You can switch to Stripe
> Tax later.

## Keys and secrets (AWS Secrets Manager, eu-west-1)

| Secret | What | Who sets it |
|---|---|---|
| `starticks/stripe-secret-key` | Stripe API key (`sk_test_…` or a restricted `rk_test_…`) | **Owner**: paste it in the AWS console |
| `starticks/stripe-webhook-secret` | Webhook signing secret (`whsec_…`) | Already created along with the webhook endpoint |

Payments stay **off** until the key secret holds a real key. Paid checkout shows "Card payments aren't available yet", and free
events keep working. After changing the key, redeploy (push to `main`) so the API picks it up.

### If you use a restricted key (`rk_…`), grant these permissions (Write)

- Checkout Sessions
- Refunds
- Connected accounts (Accounts) and Account Links (needed for organizer payouts)
- Transfers
- Webhook Endpoints (only needed for setup)

## Testing (test mode)

- **Card:** `4242 4242 4242 4242`, any future expiry date, any CVC, any ZIP.
- **Declined card:** `4000 0000 0000 0002`. **Card that requires 3-D Secure:** `4000 0027 6000 3184`.
- **Instant available balance** (lets test payouts succeed straight away): `4000 0000 0000 0077`. Normal test charges take about
  2 days to become available, and until then a transfer can fail with "insufficient funds". The admin shows that message.
- **Connect onboarding in test mode:** use test data. Phone `000 000 0000`, SMS code `000000`, SSN `000-00-0000`, and routing
  number `110000000` with account number `000123456789`.

## Going live (later)

1. Activate the Stripe account (business details, bank account) and complete the **Connect platform profile**.
2. Put the **live** key in `starticks/stripe-secret-key`.
3. Create a **live-mode** webhook endpoint for the same URL and events, and store its `whsec_…` in `starticks/stripe-webhook-secret`.
4. Redeploy. The admin shows "Stripe live mode".
