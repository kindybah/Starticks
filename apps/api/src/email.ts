import { COMPANY, formatDateRange, formatMoney, type Order, type PublicEvent, type EventRecord } from '@starticks/shared';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Short preview line shown next to the subject in most inboxes. */
  tag?: string;
}

export interface Mailer {
  send(msg: EmailMessage): Promise<void>;
}

/** Sends through Resend's HTTP API from noreply@starticks.com. */
export class ResendMailer implements Mailer {
  constructor(private apiKey: () => Promise<string>, private from = 'Starticks <noreply@starticks.com>') {}
  async send(msg: EmailMessage) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${await this.apiKey()}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: this.from,
        to: [msg.to],
        reply_to: COMPANY.supportEmail,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        tags: msg.tag ? [{ name: 'category', value: msg.tag }] : undefined,
      }),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

/** Local development and tests: keeps messages in memory and logs them. */
export class MemoryMailer implements Mailer {
  sent: EmailMessage[] = [];
  constructor(private log = false) {}
  async send(msg: EmailMessage) {
    this.sent.push(msg);
    if (this.log) console.log(`✉️  to ${msg.to}: ${msg.subject}\n${msg.text.split('\n').slice(0, 8).join('\n')}\n`);
  }
}

/* ------------------------------------------------------------------ Templates */

export interface EmailContext {
  /** Public site origin for links and hosted images, e.g. https://starticks.com */
  site: string;
  /** Public API origin for ticket QR images, e.g. https://starticks.com/api */
  api: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const FONT = "'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function button(href: string, label: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 8px"><tr><td style="border-radius:10px;background:#000000">
<a href="${esc(href)}" style="display:inline-block;padding:14px 26px;font:700 15px ${FONT};color:#ffffff;text-decoration:none;border-radius:10px">${esc(label)}</a></td></tr></table>`;
}

/**
 * Branded, client-safe layout: 600px table, inline styles, hosted PNG logo (SVG isn't supported by Gmail/Outlook),
 * light colour scheme pinned so dark-mode clients don't invert the brand colours, and the CAN-SPAM postal address.
 */
function layout(ctx: EmailContext, o: { preheader: string; heading: string; body: string; reason: string }) {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${esc(o.heading)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(o.preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f5"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden">
  <tr><td style="background:#000000;padding:22px 32px">
    <a href="${ctx.site}" style="text-decoration:none"><img src="${ctx.site}/email/logo-lockup-white.png" width="166" height="44" alt="Starticks" style="display:block;border:0;width:166px;height:44px"></a>
  </td></tr>
  <tr><td style="height:4px;line-height:4px;font-size:0;background:linear-gradient(90deg,#FFC32C,#00D9C5);background-color:#FFC32C">&nbsp;</td></tr>
  <tr><td style="padding:36px 32px 12px;font:400 16px/1.6 ${FONT};color:#3d3d42">
    <h1 style="margin:0 0 16px;font:800 26px/1.25 ${FONT};letter-spacing:-0.02em;color:#000000">${esc(o.heading)}</h1>
    ${o.body}
  </td></tr>
  <tr><td style="padding:24px 32px 32px;font:400 14px/1.6 ${FONT};color:#6b6b73">
    Questions? Reply to this email or write to <a href="mailto:${COMPANY.supportEmail}" style="color:#00796d">${COMPANY.supportEmail}</a>.
  </td></tr>
</table>
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px"><tr><td style="padding:24px 32px;font:400 12px/1.6 ${FONT};color:#8a8a93;text-align:center">
  <img src="${ctx.site}/email/logo-mark.png" width="28" height="28" alt="" style="display:inline-block;border:0;margin-bottom:8px"><br>
  ${esc(o.reason)}<br>
  <strong style="color:#6b6b73">${COMPANY.legalName}</strong> · ${COMPANY.address.map(esc).join(' · ')}<br>
  <a href="${ctx.site}/privacy" style="color:#8a8a93">Privacy</a> &nbsp;·&nbsp; <a href="${ctx.site}/terms" style="color:#8a8a93">Terms</a> &nbsp;·&nbsp; <a href="${ctx.site}" style="color:#8a8a93">starticks.com</a>
</td></tr></table>
</td></tr></table></body></html>`;
  return html;
}

const footerText = (reason: string) => `\n\n—\n${reason}\n${COMPANY.legalName}, ${COMPANY.address.join(', ')}\nPrivacy: https://starticks.com/privacy`;

export function verificationEmail(ctx: EmailContext, name: string, code: string): Omit<EmailMessage, 'to'> {
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  const reason = 'You received this email because someone used this address to create a Starticks account.';
  return {
    tag: 'verify_email',
    subject: `${code} is your Starticks verification code`,
    html: layout(ctx, {
      preheader: `Your code is ${code}. It expires in 10 minutes.`,
      heading: 'Confirm your email',
      reason,
      body: `<p style="margin:0 0 20px">Hi ${esc(name.split(' ')[0] ?? name)}, welcome to Starticks. Enter this code to confirm your email address:</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 20px"><tr><td style="background:#f6f6f7;border:1px solid #e7e7ea;border-radius:12px;padding:18px 28px">
<span style="font:800 34px/1 'SFMono-Regular',Menlo,Consolas,monospace;letter-spacing:0.18em;color:#000000">${spaced}</span></td></tr></table>
<p style="margin:0">The code expires in <strong>10 minutes</strong>. If you didn't create an account, you can ignore this email.</p>`,
    }),
    text: `Hi ${name}, welcome to Starticks.\n\nYour verification code is: ${code}\n\nIt expires in 10 minutes. If you didn't create an account, ignore this email.${footerText(reason)}`,
  };
}

export function welcomeEmail(ctx: EmailContext, name: string): Omit<EmailMessage, 'to'> {
  const reason = 'You received this email because you created a Starticks account.';
  return {
    tag: 'welcome',
    subject: 'Welcome to Starticks 🎟️',
    html: layout(ctx, {
      preheader: 'Your account is ready. Find something great to do tonight.',
      heading: `You're in, ${name.split(' ')[0] ?? name}!`,
      reason,
      body: `<p style="margin:0 0 12px">Your email is confirmed and your Starticks account is ready.</p>
<p style="margin:0">Discover concerts, comedy, food, workshops and more near you. Your tickets live in the app with a QR code that's scanned at the door.</p>
${button(`${ctx.site}/search`, 'Find events')}
<p style="margin:16px 0 0;font-size:14px;color:#6b6b73">Hosting something? <a href="${ctx.site.replace('://', '://organizer.')}" style="color:#00796d;font-weight:700">Create your event on Starticks</a>.</p>`,
    }),
    text: `You're in, ${name}! Your Starticks account is ready.\n\nFind events: ${ctx.site}/search${footerText(reason)}`,
  };
}

type EventLike = Pick<EventRecord, 'title' | 'startsAt' | 'endsAt' | 'timezone' | 'venue' | 'format' | 'onlineUrl' | 'organizerName'>;

const where = (e: EventLike) => (e.format === 'online' ? 'Online event' : [e.venue?.name, e.venue?.city].filter(Boolean).join(', '));
const groupCode = (c: string) => c.replace(/(.{4})(.{4})(.*)/, '$1-$2-$3');

export function orderConfirmationEmail(ctx: EmailContext, order: Order, event: EventLike): Omit<EmailMessage, 'to'> {
  const reason = `You received this email because you bought tickets on Starticks (order ${order.id}).`;
  const tickets = order.tickets
    .map(
      (t, i) => `<tr><td style="padding:16px 0;border-top:1px solid #e7e7ea">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="top" style="font:400 14px/1.5 ${FONT};color:#3d3d42">
  <div style="font:700 12px ${FONT};letter-spacing:0.08em;text-transform:uppercase;color:#6b6b73">Ticket ${i + 1} of ${order.tickets.length}</div>
  <div style="font:700 16px ${FONT};color:#000;margin-top:4px">${esc(t.tierName)} · ${esc(formatMoney(t.price, order.currency))}</div>
  <div>${esc(t.holderName)}</div>
  <div style="font:700 15px 'SFMono-Regular',Menlo,Consolas,monospace;letter-spacing:0.08em;color:#000;margin-top:8px">${groupCode(t.code)}</div>
</td>
<td width="120" align="right" valign="top"><img src="${ctx.api}/qr.png?d=${encodeURIComponent(t.code)}" width="112" height="112" alt="Ticket QR code ${groupCode(t.code)}" style="display:block;border:0;width:112px;height:112px"></td>
</tr></table></td></tr>`,
    )
    .join('');
  return {
    tag: 'order_confirmation',
    subject: `Your tickets for ${event.title}`,
    html: layout(ctx, {
      preheader: `${order.tickets.length} ticket${order.tickets.length > 1 ? 's' : ''} · ${formatDateRange(event.startsAt, event.endsAt, event.timezone)}`,
      heading: "You're going! 🎉",
      reason,
      body: `<p style="margin:0 0 20px">Your order is confirmed. Show the QR code on each ticket at the entrance. You'll also find them under <strong>Tickets</strong> in the app.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#000;border-radius:12px"><tr><td style="padding:20px 22px;font:400 14px/1.5 ${FONT};color:#d4d4d8">
  <div style="font:800 19px/1.3 ${FONT};color:#ffffff">${esc(event.title)}</div>
  <div style="color:#FFC32C;font-weight:700;margin-top:6px">${esc(formatDateRange(event.startsAt, event.endsAt, event.timezone))}</div>
  <div>${esc(where(event))}</div>
  <div style="color:#a1a1aa;margin-top:4px">By ${esc(event.organizerName)}</div>
</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px">${tickets}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:2px solid #000;font:400 14px/1.8 ${FONT};color:#3d3d42">
  <tr><td style="padding-top:10px">Subtotal</td><td align="right" style="padding-top:10px">${esc(formatMoney(order.subtotal, order.currency))}</td></tr>
  <tr><td>Service fees</td><td align="right">${esc(formatMoney(order.fees, order.currency))}</td></tr>
  <tr><td style="font-weight:800;color:#000">Total</td><td align="right" style="font-weight:800;color:#000">${esc(formatMoney(order.total, order.currency))}</td></tr>
</table>
${button(`${ctx.site}/tickets`, 'View my tickets')}
<p style="margin:12px 0 0;font-size:13px;color:#8a8a93">Order ${esc(order.id)}</p>`,
    }),
    text:
      `You're going to ${event.title}!\n${formatDateRange(event.startsAt, event.endsAt, event.timezone)}\n${where(event)}\n\n` +
      order.tickets.map((t, i) => `Ticket ${i + 1}: ${t.tierName} — ${t.holderName} — ${groupCode(t.code)}`).join('\n') +
      `\n\nTotal: ${formatMoney(order.total, order.currency)}\nView your tickets: ${ctx.site}/tickets\nOrder ${order.id}${footerText(reason)}`,
  };
}

export function eventCancelledEmail(ctx: EmailContext, name: string, event: EventLike | PublicEvent): Omit<EmailMessage, 'to'> {
  const reason = 'You received this email because you hold tickets for this event on Starticks.';
  return {
    tag: 'event_cancelled',
    subject: `Cancelled: ${event.title}`,
    html: layout(ctx, {
      preheader: `${event.title} has been cancelled.`,
      heading: 'Event cancelled',
      reason,
      body: `<p style="margin:0 0 12px">Hi ${esc(name.split(' ')[0] ?? name)}, we're sorry: <strong>${esc(event.title)}</strong> (${esc(formatDateRange(event.startsAt, event.endsAt, event.timezone))}) has been cancelled.</p>
<p style="margin:0">The organizer, ${esc(event.organizerName)}, will be in touch about refunds under their refund policy. Your order details stay in your account.</p>
${button(`${ctx.site}/tickets`, 'View my orders')}`,
    }),
    text: `Hi ${name}, ${event.title} (${formatDateRange(event.startsAt, event.endsAt, event.timezone)}) has been cancelled.\nThe organizer (${event.organizerName}) will contact you about refunds.\nYour orders: ${ctx.site}/tickets${footerText(reason)}`,
  };
}

export function passwordResetEmail(ctx: EmailContext, name: string, code: string): Omit<EmailMessage, 'to'> {
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  const reason = 'You received this email because a password reset was requested for your Starticks account.';
  return {
    tag: 'password_reset',
    subject: `${code} is your Starticks password reset code`,
    html: layout(ctx, {
      preheader: `Your reset code is ${code}. It expires in 15 minutes.`,
      heading: 'Reset your password',
      reason,
      body: `<p style="margin:0 0 20px">Hi ${esc(name.split(' ')[0] ?? name)}, use this code to choose a new password:</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 20px"><tr><td style="background:#f6f6f7;border:1px solid #e7e7ea;border-radius:12px;padding:18px 28px">
<span style="font:800 34px/1 'SFMono-Regular',Menlo,Consolas,monospace;letter-spacing:0.18em;color:#000000">${spaced}</span></td></tr></table>
<p style="margin:0 0 8px">The code expires in <strong>15 minutes</strong>. Resetting signs you out on your other devices.</p>
<p style="margin:0;font-size:14px;color:#6b6b73">Didn't ask for this? Ignore this email; your password won't change.</p>`,
    }),
    text: `Hi ${name}, your Starticks password reset code is ${code}. It expires in 15 minutes.\nDidn't ask for this? Ignore this email.${footerText(reason)}`,
  };
}

export function refundEmail(ctx: EmailContext, order: Order, event: EventLike): Omit<EmailMessage, 'to'> {
  const reason = `You received this email because order ${order.id} on Starticks was refunded.`;
  const amount = formatMoney(order.refundedAmount ?? order.total, order.currency);
  return {
    tag: 'refund',
    subject: `Refund issued: ${event.title}`,
    html: layout(ctx, {
      preheader: `${amount} is on its way back to you.`,
      heading: 'Your refund is on its way',
      reason,
      body: `<p style="margin:0 0 12px">We've refunded <strong>${esc(amount)}</strong> for your order for <strong>${esc(event.title)}</strong>. Depending on your bank it can take 5–10 business days to appear.</p>
<p style="margin:0">The tickets from this order are no longer valid.</p>
${button(`${ctx.site}/tickets`, 'View my orders')}
<p style="margin:12px 0 0;font-size:13px;color:#8a8a93">Order ${esc(order.id)}</p>`,
    }),
    text: `We've refunded ${amount} for your order for ${event.title} (order ${order.id}). It can take 5–10 business days to appear. The tickets are no longer valid.${footerText(reason)}`,
  };
}

export function payoutEmail(ctx: EmailContext, name: string, amount: number, currency: string): Omit<EmailMessage, 'to'> {
  const reason = 'You received this email because you sell tickets on Starticks.';
  const money = formatMoney(amount, currency);
  return {
    tag: 'payout',
    subject: `Payout sent: ${money}`,
    html: layout(ctx, {
      preheader: `${money} is on its way to your bank account.`,
      heading: 'Payout sent 💸',
      reason,
      body: `<p style="margin:0 0 12px">Hi ${esc(name.split(' ')[0] ?? name)}, we've sent <strong>${esc(money)}</strong> to your connected Stripe account. Stripe deposits it to your bank on your payout schedule.</p>
${button(`${ctx.site.replace('://', '://organizer.')}/payouts`, 'View payouts')}`,
    }),
    text: `Hi ${name}, we've sent ${money} to your connected Stripe account.\nPayouts: ${ctx.site.replace('://', '://organizer.')}/payouts${footerText(reason)}`,
  };
}

const organizerSite = (ctx: EmailContext) => ctx.site.replace('://', '://organizer.');

export function verificationApprovedEmail(ctx: EmailContext, name: string, organizerName: string): Omit<EmailMessage, 'to'> {
  const reason = 'You received this email because you applied to sell tickets on Starticks.';
  return {
    tag: 'organizer_verified',
    subject: `${organizerName} is verified ✓`,
    html: layout(ctx, {
      preheader: 'Your organizer account is verified. You can publish events now.',
      heading: 'You’re verified ✓',
      reason,
      body: `<p style="margin:0 0 12px">Hi ${esc(name.split(' ')[0] ?? name)}, we've reviewed your details and <strong>${esc(organizerName)}</strong> is now a verified organizer. Your events can go live, and your page shows the verified badge.</p>
${button(`${organizerSite(ctx)}/events`, 'Publish an event')}`,
    }),
    text: `Hi ${name}, ${organizerName} is now a verified organizer. Publish your events: ${organizerSite(ctx)}/events${footerText(reason)}`,
  };
}

export function verificationRejectedEmail(ctx: EmailContext, name: string, reasonText: string): Omit<EmailMessage, 'to'> {
  const reason = 'You received this email because you applied to sell tickets on Starticks.';
  return {
    tag: 'verification_rejected',
    subject: 'Action needed: your organizer verification',
    html: layout(ctx, {
      preheader: 'We need a few changes before we can verify your account.',
      heading: 'We need a few changes',
      reason,
      body: `<p style="margin:0 0 12px">Hi ${esc(name.split(' ')[0] ?? name)}, we couldn't verify your organizer account yet. Here's what to fix:</p>
<p style="margin:0 0 16px;padding:12px 14px;background:#FFF6DD;border-radius:10px">${esc(reasonText)}</p>
<p style="margin:0 0 12px">Update your details and submit again. Most reviews take 1–2 business days.</p>
${button(`${organizerSite(ctx)}/verification`, 'Update and resubmit')}`,
    }),
    text: `Hi ${name}, we couldn't verify your organizer account yet.\n\n${reasonText}\n\nUpdate and resubmit: ${organizerSite(ctx)}/verification${footerText(reason)}`,
  };
}

export function supportReplyEmail(ctx: EmailContext, o: { name: string; ref: string; subject: string; preview: string; organizer: boolean }): Omit<EmailMessage, 'to'> {
  const reason = 'You received this email because you contacted Starticks support.';
  const url = `${o.organizer ? organizerSite(ctx) : ctx.site}/support`;
  return {
    tag: 'support_reply',
    subject: `Re: ${o.subject} [${o.ref}]`,
    html: layout(ctx, {
      preheader: o.preview.slice(0, 120),
      heading: 'Support replied',
      reason,
      body: `<p style="margin:0 0 12px">Hi ${esc(o.name.split(' ')[0] ?? o.name)}, there's a new reply on your request <strong>${esc(o.ref)}</strong>:</p>
<p style="margin:0 0 16px;padding:12px 14px;background:#F4F4F5;border-radius:10px;white-space:pre-wrap">${esc(o.preview.slice(0, 600))}${o.preview.length > 600 ? '…' : ''}</p>
${button(url, 'Open the conversation')}`,
    }),
    text: `Hi ${o.name}, new reply on ${o.ref}:\n\n${o.preview}\n\nReply in the app: ${url}${footerText(reason)}`,
  };
}

export function teamInviteEmail(ctx: EmailContext, o: { orgName: string; inviter: string; roleLabel: string; link: string; expiresAt: string }): Omit<EmailMessage, 'to'> {
  const reason = 'You received this email because someone invited this address to their Starticks organizer team.';
  return {
    tag: 'team_invite',
    subject: `${o.orgName} invited you to their Starticks team`,
    html: layout(ctx, {
      preheader: `Join ${o.orgName} as ${o.roleLabel}.`,
      heading: `Join ${esc(o.orgName)}`,
      reason,
      body: `<p style="margin:0 0 12px">${esc(o.inviter)} invited you to help run events for <strong>${esc(o.orgName)}</strong> on Starticks, as <strong>${esc(o.roleLabel)}</strong>.</p>
<p style="margin:0 0 16px">Sign in (or create a free account) with this email address to accept. The invite expires on ${esc(new Date(o.expiresAt).toUTCString().slice(0, 16))}.</p>
${button(o.link, 'Accept invite')}`,
    }),
    text: `${o.inviter} invited you to join ${o.orgName} on Starticks as ${o.roleLabel}.\nAccept: ${o.link}\n(Expires ${o.expiresAt.slice(0, 10)})${footerText(reason)}`,
  };
}
