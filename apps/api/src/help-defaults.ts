import type { HelpArticleInput, SavedReplyInput } from '@starticks/shared';

/** Starter help-centre articles, created the first time the help centre is opened. Admins edit them in the CMS. */
export const DEFAULT_HELP_ARTICLES: HelpArticleInput[] = [
  {
    title: 'Where are my tickets?',
    category: 'orders',
    audience: 'attendees',
    published: true,
    position: 10,
    body: `Your tickets live in **Tickets** on starticks.com and in the Starticks app, as soon as your payment is confirmed.

- We also email them to the address you used at checkout. Check your spam folder if you can't find the email.
- Each ticket has its own QR code. Show it on your phone at the door, or print it.
- If you paid but the order still says "Awaiting payment", wait a minute and refresh. Payment confirmations can take a few seconds.

Still missing? Open a support request from this page and include your order number.`,
  },
  {
    title: 'How do refunds work?',
    category: 'payments',
    audience: 'attendees',
    published: true,
    position: 20,
    body: `Each organizer sets their own refund policy, shown on the event page under **Refund policy**.

1. Contact the organizer or open a support request with your order number.
2. If the refund is approved, it goes back to the card you paid with.
3. Banks usually show the refund within 5–10 business days.

If an event is cancelled, you're refunded automatically and we email you.`,
  },
  {
    title: 'I didn’t get my verification code',
    category: 'account',
    audience: 'everyone',
    published: true,
    position: 30,
    body: `Codes arrive within a minute from **no-reply@starticks.com**.

- Check spam, promotions and other folders.
- Tap **Send a new code**. You can request a new one every minute (up to 5 a day).
- Codes expire after 10 minutes. Always use the latest one.

Still nothing? Open a support request and tell us the email address you signed up with.`,
  },
  {
    title: 'Reset your password',
    category: 'account',
    audience: 'everyone',
    published: true,
    position: 40,
    body: `1. On the log-in screen, choose **Forgot password?**
2. Enter your email. We send a 6-digit code.
3. Enter the code and pick a new password (8+ characters).

For your security, resetting signs you out on your other devices.`,
  },
  {
    title: 'Why do I need to verify my organizer account?',
    category: 'verification',
    audience: 'organizers',
    published: true,
    position: 50,
    body: `To keep buyers safe, every organizer is verified before their events can go live.

We ask for:
- A government-issued photo ID of the person responsible for the account
- The business formation document (for an LLC, the Articles of Organization)
- The legal business name, address, EIN and a contact person

Your documents are stored encrypted in a private vault. Only the Starticks review team can open them, and they're never shown publicly. Most reviews take 1–2 business days. You can create and preview drafts while you wait.`,
  },
  {
    title: 'My verification was rejected. What now?',
    category: 'verification',
    audience: 'organizers',
    published: true,
    position: 60,
    body: `Open **Verification** in the organizer dashboard. The reason is shown at the top.

Common fixes:
- The ID photo is blurry, cropped or expired. Upload a clear photo of the whole card.
- The name on the formation document doesn't match the legal business name you entered.
- The document isn't a formation document (for example, a business licence instead of Articles of Organization).

Fix the details and choose **Submit for review** again.`,
  },
  {
    title: 'When do I get paid?',
    category: 'payouts',
    audience: 'organizers',
    published: true,
    position: 70,
    body: `Ticket earnings become **available** a couple of days after your event ends. That buffer covers refunds and disputes.

1. Connect your bank account under **Payouts** (it's done securely on Stripe).
2. Once your available balance reaches the minimum, Starticks sends a payout.
3. Stripe deposits it to your bank, usually within 2 business days.

You can see every payout and its status under **Payouts**.`,
  },
  {
    title: 'How fees work',
    category: 'payments',
    audience: 'everyone',
    published: true,
    position: 80,
    body: `Starticks charges a service fee on paid tickets. Free tickets are always free.

- The fee is shown at checkout before you pay, along with any sales tax.
- Organizers can choose to absorb the fee, in which case the ticket price includes it.

Organizers can see the exact fee on the **Payouts** page.`,
  },
  {
    title: 'Publishing your first event',
    category: 'events',
    audience: 'organizers',
    published: true,
    position: 90,
    body: `1. Make sure your organizer account is **verified**. Check **Verification** in the dashboard.
2. Choose **Create event**, then add a title, date, location and at least one ticket type.
3. Add a cover image. Events with images sell far better.
4. Preview it, then choose **Publish**.

Your followers get notified when a new event goes live.`,
  },
  {
    title: 'Following organizers and rating events',
    category: 'other',
    audience: 'attendees',
    published: true,
    position: 100,
    body: `Tap **Follow** on any organizer's page to hear about their new events first.

After you attend an event, you can rate the organizer from 1 to 5 stars and leave a review. Reviews help other people find great events. You can edit or delete your review at any time.`,
  },
];

/** Starter saved replies for support agents. Placeholders: {{firstName}}, {{name}}, {{ref}}, {{agent}}. */
export const DEFAULT_SAVED_REPLIES: SavedReplyInput[] = [
  {
    title: 'Greeting',
    body: `Hi {{firstName}},

Thanks for reaching out to Starticks support. I'm looking into this now and will update you here shortly.

{{agent}}`,
  },
  {
    title: 'Tickets: resend',
    category: 'orders',
    body: `Hi {{firstName}},

Your tickets are in the Tickets tab on starticks.com and in the Starticks app. I've also checked that your order is confirmed. If you still can't see them, please sign out and back in with the email you used at checkout.

Let me know if that helps!
{{agent}}`,
  },
  {
    title: 'Refund issued',
    category: 'payments',
    body: `Hi {{firstName}},

I've issued a full refund for your order. It goes back to your original payment method, and banks usually show it within 5–10 business days. You'll also get a confirmation email.

{{agent}}`,
  },
  {
    title: 'Refund: organizer policy',
    category: 'payments',
    body: `Hi {{firstName}},

Refunds for this event follow the organizer's refund policy, shown on the event page. I've passed your request to the organizer, and we'll update you here as soon as they respond.

{{agent}}`,
  },
  {
    title: 'Verification: blurry ID',
    category: 'verification',
    body: `Hi {{firstName}},

Thanks for submitting your verification. The ID photo is a little blurry, so we can't confirm the details. Please upload a clear photo of the whole card (all four corners visible, no glare) under Verification and submit again.

{{agent}}`,
  },
  {
    title: 'Verification: approved',
    category: 'verification',
    body: `Hi {{firstName}},

Good news: your organizer account is verified ✓. You can now publish events, and your page shows the verified badge.

{{agent}}`,
  },
  {
    title: 'Payout timing',
    category: 'payouts',
    body: `Hi {{firstName}},

Earnings become available 2 days after the event ends, and we send payouts once your available balance reaches the minimum. Make sure your bank account is connected under Payouts. Stripe then deposits the money, usually within 2 business days.

{{agent}}`,
  },
  {
    title: 'Closing',
    body: `Glad we could help, {{firstName}}! I'll mark this request ({{ref}}) as resolved. If anything else comes up, just reply here and it reopens automatically.

{{agent}}`,
  },
];
