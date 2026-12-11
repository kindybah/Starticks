// Starticks marketing package generator: flyers, tri-fold brochure, business cards, brand sheet.
// Usage: node marketing/build.cjs   → marketing/out/{pdf,png}
// Print PDFs include a 0.125in bleed on every side; keep the trim size in mind when ordering.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const QRCode = require(path.join(__dirname, '../apps/api/node_modules/qrcode'));
// French typography: non-breaking space before ? ! : ; » and after «, so punctuation never wraps alone.
const nbsp = (v) => (typeof v === 'string' ? v.replace(/ ([?!:;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0') : Array.isArray(v) ? v.map(nbsp) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, nbsp(x)])) : v);
const COPY = (({ en, fr }) => ({ en, fr: nbsp(fr) }))(require('./copy.cjs'));
const CARDS = require('./cards.json');

// Where the QR codes point. Swap APP_URL for the App Store link (https://apps.apple.com/app/id…) when you have it.
const APP_URL = process.env.APP_URL || 'https://starticks.com';
const ORG_URL = process.env.ORG_URL || 'https://organizer.starticks.com';

const ROOT = __dirname;
const OUT = path.join(ROOT, 'out');
const HTML = path.join(ROOT, '.build');
const A = (p) => 'file://' + path.join(ROOT, 'assets', p);
const BLEED = 0.125;

const qrCache = {};
async function qr(url, dark = '#000000', light = '#FFFFFF') {
  const k = url + dark + light;
  if (!qrCache[k]) qrCache[k] = await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark, light } });
  return qrCache[k];
}

const glyph = (tile = '#000', ticket = '#FFC32C', ink = '#000') =>
  `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><rect width="64" height="64" rx="16" fill="${tile}"/><path d="M17 18h30a5 5 0 0 1 5 5v5a4 4 0 0 0 0 8v5a5 5 0 0 1-5 5H17a5 5 0 0 1-5-5v-5a4 4 0 0 0 0-8v-5a5 5 0 0 1 5-5Z" fill="${ticket}"/><path d="M40 21.5v21" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-dasharray="0.5 4.2"/><path d="M26 22.5c.9 5.2 3.8 8.6 9 9.5-5.2.9-8.1 4.3-9 9.5-.9-5.2-3.8-8.6-9-9.5 5.2-.9 8.1-4.3 9-9.5Z" fill="${ink}"/><circle cx="44.5" cy="32" r="2.6" fill="#00D9C5" stroke="${ink}" stroke-width="1.5"/></svg>`;
const logo = (size, color = '#fff', tile) =>
  `<span class="logo" style="font-size:${size};color:${color}"><span class="glyph">${glyph(tile)}</span>starticks</span>`;

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;0,800;1,800&display=swap');
:root{--black:#000;--white:#fff;--yellow:#FFC32C;--teal:#00D9C5;--ink:#00796d;--soft:#e0faf7;--grey:#9CA3AF}
*{box-sizing:border-box;margin:0;padding:0}
html,body{font-family:'Plus Jakarta Sans',system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{position:relative;overflow:hidden;page-break-after:always;break-after:page}
.page:last-child{page-break-after:auto;break-after:auto}
.logo{display:inline-flex;align-items:center;gap:.32em;font-weight:800;letter-spacing:-.03em;line-height:1}
.logo .glyph{width:1.15em;height:1.15em;display:inline-block}.logo .glyph svg{width:100%;height:100%;display:block}
h1{font-weight:800;letter-spacing:-.035em;line-height:.98}
h1 em{font-style:normal;color:var(--accent,var(--yellow))}
.eyebrow{display:inline-flex;align-items:center;gap:.5em;font-weight:800;text-transform:uppercase;letter-spacing:.22em;font-size:.16in}
.eyebrow::before{content:'';width:.14in;height:.14in;border-radius:50%;background:var(--accent,var(--yellow))}
.safe{position:absolute;inset:${BLEED + 0.45}in}
.phone{position:absolute;border-radius:.42in .42in 0 0;overflow:hidden;box-shadow:0 .2in .6in rgba(0,0,0,.45);border:.07in solid #111;border-bottom:0;background:#111}
.phone img{width:100%;display:block}
.points{list-style:none;display:grid;gap:.16in}
.points li{display:flex;gap:.14in;align-items:flex-start;font-weight:600;font-size:.22in;line-height:1.25}
.points li::before{content:'';flex:none;width:.24in;height:.24in;margin-top:.01in;border-radius:50%;background:var(--accent,var(--yellow)) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6 12.5l4 4 8-9' fill='none' stroke='black' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/70% no-repeat}
.foot{position:absolute;left:${BLEED + 0.45}in;right:${BLEED + 0.45}in;bottom:${BLEED + 0.4}in;display:flex;align-items:flex-end;justify-content:space-between;gap:.3in}
.qrbox{display:flex;align-items:center;gap:.18in}
.qr{width:1.05in;height:1.05in;padding:.08in;background:#fff;border-radius:.12in;flex:none}
.qr svg{width:100%;height:100%;display:block}
.qrtext b{display:block;font-size:.19in;font-weight:800;line-height:1.15}
.qrtext span{display:block;font-size:.13in;opacity:.75;margin-top:.04in;font-weight:500}
.tm{position:absolute;right:${BLEED + 0.45}in;bottom:${BLEED + 0.16}in;font-size:.075in;opacity:.55}
.glow{position:absolute;border-radius:50%;filter:blur(.9in);opacity:.55}
`;

const fit = (html, base, max = 34) => { const n = html.replace(/<[^>]+>/g, '').length; return (n > max ? base * Math.max(0.72, max / n + 0.12) : base).toFixed(3) + 'in'; };
const page = (w, h, style, inner) => `<div class="page" style="width:${w}in;height:${h}in;${style}">${inner}</div>`;
const doc = (title, w, h, pages) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>${CSS}@page{size:${w}in ${h}in;margin:0}</style></head><body>${pages.join('')}</body></html>`;

// ── Flyers (US Letter 8.5×11 trim) ────────────────────────────────────────────
const FW = 8.5 + 2 * BLEED, FH = 11 + 2 * BLEED;
async function footer(t, { url = APP_URL, label = t.scanApp, color = '#fff', logoColor, tile, onDark = true } = {}) {
  return `<div class="foot" style="color:${color}">
    <div>${logo('.42in', logoColor || color, tile)}<div style="margin-top:.12in;font-size:.15in;font-weight:600;opacity:.85">${t.store}<br><span style="font-weight:500;opacity:.8">${t.search}</span></div></div>
    <div class="qrbox"><div class="qrtext" style="text-align:right"><b>${label}</b><span>${url.replace('https://', '')}</span></div><div class="qr" style="${onDark ? '' : 'box-shadow:0 0 0 .02in #0002'}">${await qr(url)}</div></div>
  </div><div class="tm" style="color:${color}">${t.tm}</div>`;
}

const FLYERS = [
  // 1 — Discover (black, yellow/teal glow, home phone)
  ['01-discover', async (t, L) => page(FW, FH, 'background:#000;color:#fff', `
    <div class="glow" style="width:6in;height:6in;background:var(--teal);left:-2in;top:3.5in"></div>
    <div class="glow" style="width:5in;height:5in;background:var(--yellow);right:-2in;top:-1in;opacity:.35"></div>
    <div class="safe"><div class="eyebrow">${t.f1.eyebrow}</div>
      <h1 style="font-size:${fit(t.f1.title, .86)};margin-top:.25in;max-width:7.4in">${t.f1.title}</h1>
      <p style="font-size:.24in;line-height:1.4;margin-top:.25in;max-width:6.2in;opacity:.85;font-weight:500">${t.f1.sub}</p></div>
    <div class="phone" style="width:3.9in;left:2.42in;top:5.05in"><img src="${A(`phones/${L}-home.jpg`)}"></div>
    <div style="position:absolute;left:0;right:0;bottom:0;height:2.3in;background:linear-gradient(transparent,#000 45%)"></div>
    ${await footer(t)}`)],

  // 2 — Tickets in your pocket (teal)
  ['02-tickets', async (t, L) => page(FW, FH, 'background:var(--teal);color:#000;--accent:#000', `
    <div class="safe"><div class="eyebrow">${t.f2.eyebrow}</div>
      <h1 style="font-size:.8in;margin-top:.25in;max-width:7.4in">${t.f2.title.replace('<em>', '<em style="color:#fff">')}</h1>
      <ul class="points" style="margin-top:.45in;max-width:3.6in;--accent:#fff">${t.f2.points.map((p) => `<li>${p}</li>`).join('')}</ul></div>
    <div class="phone" style="width:3.6in;right:.55in;top:4.2in;border-color:#000"><img src="${A(`phones/${L}-ticket.jpg`)}"></div>
    <div style="position:absolute;left:0;right:0;bottom:0;height:2.1in;background:#000"></div>
    ${await footer(t)}`)],

  // 3 — Organizers: sell out (yellow + crowd photo)
  ['03-organizers', async (t) => page(FW, FH, 'background:var(--yellow);color:#000;--accent:#000', `
    <div style="position:absolute;left:0;right:0;top:0;height:5.1in;background:url(${A('photos/crowd.jpg')}) center 40%/cover"></div>
    <div style="position:absolute;left:0;right:0;top:3.2in;height:1.95in;background:linear-gradient(transparent,var(--yellow))"></div>
    <div class="safe" style="top:${BLEED + 0.45}in"><div class="eyebrow" style="color:#fff;--accent:var(--yellow)">${t.f3.eyebrow}</div></div>
    <div style="position:absolute;left:${BLEED + 0.45}in;right:${BLEED + 0.45}in;top:4.55in">
      <h1 style="font-size:${fit(t.f3.title, .88, 26)};line-height:1.14">${t.f3.title.replace('<em>', '<em style="color:#000;background:#fff;padding:0 .08in;border-radius:.08in;-webkit-box-decoration-break:clone;box-decoration-break:clone">')}</h1>
      <ul class="points" style="margin-top:.4in;grid-template-columns:1fr 1fr;gap:.2in .35in;--accent:#fff">${t.f3.points.map((p) => `<li>${p}</li>`).join('')}</ul></div>
    ${await footer(t, { url: ORG_URL, label: t.scanOrg, color: '#000', logoColor: '#000', onDark: false })}`)],

  // 4 — Door scanner (deep green like the in-app scanner)
  ['04-scanner', async (t, L) => page(FW, FH, 'background:#0d3b2c;color:#fff;--accent:var(--teal)', `
    <div class="glow" style="width:6in;height:6in;background:#1f8a5a;right:-2.5in;top:2in;opacity:.6"></div>
    <div class="safe"><div class="eyebrow">${t.f4.eyebrow}</div>
      <h1 style="font-size:.8in;margin-top:.25in;max-width:7.2in">${t.f4.title}</h1>
      <ul class="points" style="margin-top:.45in;max-width:3.5in">${t.f4.points.map((p) => `<li>${p}</li>`).join('')}</ul></div>
    <div class="phone" style="width:3.6in;right:.6in;top:4.1in"><img src="${A(`phones/${L}-scanner.jpg`)}"></div>
    <div style="position:absolute;left:0;right:0;bottom:0;height:2.2in;background:linear-gradient(transparent,#06201a 40%)"></div>
    ${await footer(t, { url: ORG_URL, label: t.scanOrg })}`)],

  // 5 — Categories grid (white)
  ['05-categories', async (t) => {
    const cats = Object.entries(t.categories);
    return page(FW, FH, 'background:#fff;color:#000;--accent:var(--yellow)', `
    <div class="safe"><div class="eyebrow">${t.f5.eyebrow}</div>
      <h1 style="font-size:${fit(t.f5.title, .84, 26)};line-height:1.16;margin-top:.25in;max-width:7.4in">${t.f5.title.replace('<em>', '<em style="color:#000;background:var(--yellow);padding:0 .1in;border-radius:.1in;-webkit-box-decoration-break:clone;box-decoration-break:clone">')}</h1>
      <p style="font-size:.23in;line-height:1.4;margin-top:.25in;max-width:6.4in;font-weight:500;color:#333">${t.f5.sub}</p>
      <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:.22in .15in;margin-top:.5in">${cats
        .map(([k, v]) => `<div style="text-align:center"><div style="width:1.15in;height:1.15in;margin:0 auto;border-radius:.3in;background:#f4f4f5;display:grid;place-items:center"><img src="${A(`icons/${k}.png`)}" style="width:.95in"></div><div style="font-weight:700;font-size:.16in;margin-top:.1in">${v}</div></div>`)
        .join('')}</div></div>
    <div style="position:absolute;left:0;right:0;bottom:0;height:2.15in;background:#000"></div>
    ${await footer(t)}`);
  }],

  // 6 — Selling fast (big type on yellow + confetti photo)
  ['06-selling-fast', async (t) => page(FW, FH, 'background:var(--yellow);color:#000', `
    <div class="safe">${logo('.42in', '#000')}
      <h1 style="font-size:1.32in;margin-top:.45in;letter-spacing:-.05em;line-height:.9">${t.f6.big}</h1>
      <div style="margin-top:.4in;height:3.7in;border-radius:.35in;background:url(${A('photos/confetti.jpg')}) center/cover;position:relative">
        <span style="position:absolute;left:.3in;top:.3in;background:#fff;border-radius:99px;padding:.07in .2in;font-weight:800;font-size:.18in">🔥 ${t.f6.title}</span></div>
      <p style="font-size:.28in;line-height:1.35;margin-top:.35in;max-width:6.6in;font-weight:700">${t.f6.sub}</p></div>
    <div style="position:absolute;left:0;right:0;bottom:0;height:2.15in;background:#000"></div>
    ${await footer(t)}`)],

  // 7 — Your language (black, EN/FR toggle)
  ['07-language', async (t, L) => page(FW, FH, 'background:#000;color:#fff;--accent:var(--teal)', `
    <div class="glow" style="width:5.5in;height:5.5in;background:#2b59ff;left:-2.4in;top:4in;opacity:.35"></div>
    <div class="glow" style="width:5in;height:5in;background:#e23a3a;right:-2.4in;top:5in;opacity:.3"></div>
    <div class="safe"><div class="eyebrow">${t.f7.eyebrow}</div>
      <h1 style="font-size:.86in;margin-top:.25in;max-width:7.2in">${t.f7.title}</h1>
      <p style="font-size:.23in;line-height:1.4;margin-top:.25in;max-width:3.7in;opacity:.85;font-weight:500">${t.f7.sub}</p>
      <div style="margin-top:.45in;display:inline-flex;background:#1c1c1f;border-radius:99px;padding:.07in;font-weight:800;font-size:.3in">
        ${['EN', 'FR'].map((x) => `<span style="padding:.1in .32in;border-radius:99px;${x.toLowerCase() === L ? 'background:var(--teal);color:#000' : 'color:#888'}">${x}</span>`).join('')}</div></div>
    <div class="phone" style="width:3.45in;right:.6in;top:4.35in"><img src="${A(`phones/${L}-onboarding.jpg`)}"></div>
    <div style="position:absolute;left:0;right:0;bottom:0;height:2.2in;background:linear-gradient(transparent,#000 40%)"></div>
    ${await footer(t)}`)],

  // 8 — Photo poster (full bleed)
  ['08-tonight', async (t) => page(FW, FH, `background:#000 url(${A('photos/lights.jpg')}) center/cover;color:#fff;--accent:var(--yellow)`, `
    <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.55),rgba(0,0,0,.05) 35%,rgba(0,0,0,.2) 55%,#000 88%)"></div>
    <div class="safe">${logo('.48in')}</div>
    <div style="position:absolute;left:${BLEED + 0.45}in;right:${BLEED + 0.45}in;bottom:2.75in">
      <h1 style="font-size:1.12in;letter-spacing:-.045em">${t.f8.title}</h1>
      <p style="font-size:.3in;margin-top:.2in;font-weight:700;color:var(--teal)">${t.f8.sub}</p></div>
    ${await footer(t)}`)],

  // 9 — Organizer tools (phone-in-hand photo, split)
  ['09-host-tools', async (t) => page(FW, FH, 'background:#fff;color:#000;--accent:var(--teal)', `
    <div style="position:absolute;right:0;top:0;bottom:0;width:3.7in;background:url(${A('photos/phone.jpg')}) 38% center/cover"></div>
    <div style="position:absolute;left:0;top:0;bottom:0;width:5.3in;background:#fff"></div>
    <div class="safe" style="right:4.1in"><div class="eyebrow">${t.f9.eyebrow}</div>
      <h1 style="font-size:.72in;margin-top:.25in">${t.f9.title.replace('<em>', '<em style="color:var(--ink)">')}</h1>
      <ul class="points" style="margin-top:.45in">${t.f9.points.map((p) => `<li>${p}</li>`).join('')}</ul>
      <p style="margin-top:.45in;font-weight:800;font-size:.24in;display:inline-block;background:#000;color:#fff;border-radius:99px;padding:.12in .3in">${t.f9.cta} →</p></div>
    <div style="position:absolute;left:0;right:0;bottom:0;height:2.15in;background:#000"></div>
    ${await footer(t, { url: ORG_URL, label: t.scanOrg })}`)],

  // 10 — Tear-off tabs (bulletin board)
  ['10-tear-off', async (t) => {
    const tabs = 8, tabH = 2.6, tabW = 8.5 / tabs;
    const tabSvg = await qr(APP_URL);
    return page(FW, FH, 'background:#fff;color:#000;--accent:var(--yellow)', `
    <div style="position:absolute;left:0;right:0;top:0;height:${FH - tabH - BLEED}in;background:#000;color:#fff">
      <div class="glow" style="width:5in;height:5in;background:var(--yellow);right:-1.8in;top:-1.5in;opacity:.4"></div>
      <div class="safe" style="bottom:auto">${logo('.46in')}
        <h1 style="font-size:.98in;margin-top:.55in;max-width:7.5in">${t.f10.title}</h1>
        <p style="font-size:.26in;line-height:1.4;margin-top:.3in;max-width:4.6in;opacity:.88;font-weight:500">${t.f10.sub}</p></div>
      <div style="position:absolute;right:${BLEED + 0.45}in;bottom:.45in;text-align:center">
        <div class="qr" style="width:1.9in;height:1.9in;padding:.14in">${tabSvg}</div>
        <div style="font-weight:800;font-size:.17in;margin-top:.12in">${t.scanApp}</div></div>
      <div style="position:absolute;left:${BLEED + 0.45}in;bottom:.5in;font-size:.15in;font-weight:600;opacity:.85">${t.store}<br><span style="opacity:.75;font-weight:500">${t.search}</span></div>
    </div>
    <div style="position:absolute;left:${BLEED}in;right:${BLEED}in;bottom:${BLEED}in;height:${tabH}in;display:flex">
      ${Array.from({ length: tabs }, () => `<div style="width:${tabW}in;border-left:.012in dashed #999;display:flex;align-items:center;justify-content:center"><div style="transform:rotate(-90deg);white-space:nowrap;text-align:center">
        <div style="display:flex;align-items:center;gap:.08in;font-weight:800;font-size:.17in"><span style="width:.22in;height:.22in;display:inline-block">${glyph()}</span>${t.f10.tab}</div>
        <div style="font-weight:700;font-size:.15in;color:var(--ink);margin-top:.03in">${t.f10.tabUrl}</div></div></div>`).join('')}</div>
    <div style="position:absolute;left:0;right:0;bottom:${tabH + BLEED}in;border-top:.015in dashed #999"></div>
    <div style="position:absolute;right:${BLEED + 0.1}in;bottom:${tabH + BLEED + 0.04}in;font-size:.075in;opacity:.55">${t.tm}</div>`);
  }],
];

// ── Tri-fold brochure (US Letter landscape, 3 panels of 11/3 in) ─────────────
const BW = 11 + 2 * BLEED, BH = 8.5 + 2 * BLEED, P = 11 / 3;
const panel = (i, style, inner) =>
  `<div style="position:absolute;overflow:hidden;top:0;bottom:0;left:${i === 0 ? 0 : BLEED + i * P}in;width:${(i === 0 || i === 2 ? BLEED : 0) + P}in;${style}"><div style="position:absolute;top:${BLEED + 0.4}in;bottom:${BLEED + 0.4}in;left:${(i === 0 ? BLEED : 0) + 0.35}in;right:${(i === 2 ? BLEED : 0) + 0.35}in">${inner}</div></div>`;
async function brochure(t, L) {
  const b = t.brochure;
  const outside = page(BW, BH, 'background:#fff', [
    // inside flap (folds in): organizers
    panel(0, 'background:var(--yellow);color:#000;--accent:#000', `<div class="eyebrow" style="font-size:.12in">${t.f3.eyebrow}</div>
      <h1 style="font-size:.42in;margin-top:.2in">${b.flapTitle}</h1><p style="font-size:.15in;line-height:1.45;margin-top:.2in;font-weight:500">${b.flapBody}</p>
      <ul class="points" style="margin-top:.3in;gap:.13in;--accent:#fff">${b.flapPoints.map((p) => `<li style="font-size:.15in">${p}</li>`).join('')}</ul>
      <div style="position:absolute;bottom:0;left:0;right:0;display:flex;align-items:center;gap:.15in"><div class="qr" style="width:.95in;height:.95in">${await qr(ORG_URL)}</div><div class="qrtext"><b style="font-size:.15in">${t.scanOrg}</b><span style="font-size:.12in">organizer.starticks.com</span></div></div>`),
    // back panel: contact
    panel(1, 'background:#000;color:#fff', `${logo('.36in')}
      <h1 style="font-size:.44in;margin-top:.55in">${b.backTitle}</h1>
      <div class="qr" style="width:1.6in;height:1.6in;margin-top:.3in;padding:.12in">${await qr(APP_URL)}</div>
      <p style="font-size:.14in;font-weight:600;margin-top:.2in;line-height:1.4">${t.store}<br><span style="opacity:.7;font-weight:500">${t.search}</span></p>
      <dl style="margin-top:.35in;display:grid;gap:.12in">${b.backLines.map(([k, v]) => `<div><dt style="font-size:.11in;text-transform:uppercase;letter-spacing:.16em;color:var(--teal);font-weight:800">${k}</dt><dd style="font-size:.16in;font-weight:700;margin-top:.02in">${v}</dd></div>`).join('')}</dl>
      <p style="position:absolute;bottom:0;font-size:.075in;opacity:.55">${t.tm}</p>`),
    // front cover
    panel(2, `background:#000 url(${A('photos/lights.jpg')}) 60% center/cover;color:#fff;--accent:var(--yellow)`, `<div style="position:absolute;inset:-1in;background:linear-gradient(180deg,rgba(0,0,0,.6),rgba(0,0,0,.1) 40%,#000 85%)"></div>
      <div style="position:relative">${logo('.4in')}</div>
      <div style="position:absolute;bottom:0;left:0;right:0"><h1 style="font-size:.6in">${b.coverTitle}</h1><p style="font-size:.16in;line-height:1.45;margin-top:.2in;font-weight:500;opacity:.9">${b.coverSub}</p>
      <p style="margin-top:.25in;font-size:.12in;font-weight:700;color:var(--teal)">${b.langNote}</p></div>`),
  ].join(''));
  const inside = page(BW, BH, 'background:#fff', [
    panel(0, 'background:#000;color:#fff;--accent:var(--yellow)', `<div class="eyebrow" style="font-size:.12in">01</div><h1 style="font-size:.5in;margin-top:.15in">${b.p1Title}</h1>
      <p style="font-size:.15in;line-height:1.45;margin-top:.18in;opacity:.88;font-weight:500">${b.p1Body}</p>
      <div class="phone" style="width:2.45in;left:.17in;top:2.75in;height:5in;border-radius:.3in .3in 0 0;border-width:.05in"><img src="${A(`phones/${L}-home.jpg`)}"></div>`),
    panel(1, 'background:var(--teal);color:#000;--accent:#fff', `<div class="eyebrow" style="font-size:.12in;--accent:#000">02</div><h1 style="font-size:.5in;margin-top:.15in">${b.p2Title}</h1>
      <ul class="points" style="margin-top:.25in;gap:.12in">${b.p2Points.map((p) => `<li style="font-size:.15in">${p}</li>`).join('')}</ul>
      <div class="phone" style="width:2.45in;left:.2in;top:3.55in;height:4.5in;border-radius:.3in .3in 0 0;border-width:.05in;border-color:#000"><img src="${A(`phones/${L}-ticket.jpg`)}"></div>`),
    panel(2, 'background:#0d3b2c;color:#fff;--accent:var(--teal)', `<div class="eyebrow" style="font-size:.12in">03</div><h1 style="font-size:.5in;margin-top:.15in">${b.p3Title}</h1>
      <p style="font-size:.15in;line-height:1.45;margin-top:.18in;opacity:.88;font-weight:500">${b.p3Body}</p>
      <div class="phone" style="width:2.45in;left:.17in;top:2.75in;height:5in;border-radius:.3in .3in 0 0;border-width:.05in"><img src="${A(`phones/${L}-scanner.jpg`)}"></div>`),
  ].join(''));
  return [outside, inside];
}

// ── Business cards (3.5×2 trim) ───────────────────────────────────────────────
const CW = 3.5 + 2 * BLEED, CH = 2 + 2 * BLEED, CS = BLEED + 0.18;
async function cards(t, c) {
  const vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:${c.name}\nTITLE:${c.title}\nORG:Starticks\nEMAIL:${c.email}\nTEL:${c.phone}\nURL:https://${c.website}\nEND:VCARD`;
  const info = (color, accent) => `<div style="font-weight:800;font-size:.17in;letter-spacing:-.01em">${c.name}</div><div style="font-size:.095in;font-weight:600;color:${accent};margin-top:.02in;text-transform:uppercase;letter-spacing:.12em">${c.title}</div>
    <div style="margin-top:.16in;display:grid;gap:.035in;font-size:.092in;font-weight:500;color:${color}">${[c.email, c.phone, c.website].map((x) => `<div>${x}</div>`).join('')}</div>`;
  const back = async (bg, color, accent, qrDark = '#000') => page(CW, CH, `background:${bg};color:${color}`, `
    <div style="position:absolute;left:${CS}in;top:${CS}in;bottom:${CS}in;right:1.3in">${info(color, accent)}
      <div style="position:absolute;bottom:0">${logo('.13in', color)}</div></div>
    <div style="position:absolute;right:${CS}in;top:50%;transform:translateY(-50%);width:.95in;height:.95in;background:#fff;padding:.06in;border-radius:.08in">${await qr(vcard, qrDark)}</div>`);
  return {
    black: [
      page(CW, CH, 'background:#000;color:#fff', `<div class="glow" style="width:2in;height:2in;background:var(--teal);right:-.9in;bottom:-1.1in;filter:blur(.5in);opacity:.5"></div>
        <div style="position:absolute;inset:0;display:grid;place-items:center">${logo('.36in')}</div>
        <div style="position:absolute;left:0;right:0;bottom:${CS}in;text-align:center;font-size:.085in;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:var(--yellow)">${t.card.tagline}</div>`),
      await back('#fff', '#000', 'var(--ink)'),
    ],
    yellow: [
      page(CW, CH, 'background:var(--yellow);color:#000', `<div style="position:absolute;left:${CS}in;top:${CS}in">${logo('.2in', '#000')}</div>
        <div style="position:absolute;left:${CS}in;right:${CS}in;bottom:${CS - 0.04}in;font-weight:800;font-size:.34in;letter-spacing:-.04em;line-height:.95">${t.card.tagline}</div>`),
      await back('#000', '#fff', 'var(--yellow)'),
    ],
    ticket: [
      page(CW, CH, 'background:var(--teal);color:#000', `<div style="position:absolute;inset:${BLEED + 0.12}in;background:#fff;border-radius:.12in;-webkit-mask:radial-gradient(circle .13in at 0 50%,transparent 98%,#000) left/51% 100% no-repeat,radial-gradient(circle .13in at 100% 50%,transparent 98%,#000) right/51% 100% no-repeat"></div>
        <div style="position:absolute;top:${BLEED + 0.22}in;bottom:${BLEED + 0.22}in;left:${BLEED + 2.45}in;border-left:.012in dashed #bbb"></div>
        <div style="position:absolute;left:${BLEED + 0.32}in;top:${BLEED + 0.3}in;width:2in">${logo('.19in', '#000')}<div style="margin-top:.42in;font-size:.085in;font-weight:800;text-transform:uppercase;letter-spacing:.16em;color:var(--ink)">Admit one</div><div style="font-weight:800;font-size:.2in;letter-spacing:-.02em;margin-top:.03in">${t.card.tagline}</div></div>
        <div style="position:absolute;left:${BLEED + 2.62}in;top:50%;transform:translateY(-50%);width:.62in;height:.62in">${await qr(APP_URL)}</div>`),
      await back('#fff', '#000', 'var(--ink)'),
    ],
  };
}

// ── Brand sheet ───────────────────────────────────────────────────────────────
function brandSheet() {
  const sw = (n, hex, note, fg = '#000') => `<div><div style="height:1.3in;border-radius:.18in;background:${hex};box-shadow:inset 0 0 0 .01in #0002;display:flex;align-items:flex-end;padding:.15in;color:${fg};font-weight:800;font-size:.2in">${n}</div><div style="margin-top:.08in;font-size:.13in;font-weight:700">${hex}</div><div style="font-size:.11in;color:#555">${note}</div></div>`;
  return page(FW, FH, 'background:#fff;color:#000', `<div class="safe">${logo('.5in', '#000')}
    <h1 style="font-size:.6in;margin-top:.4in">Brand essentials</h1>
    <p style="margin-top:.12in;font-size:.17in;color:#444;font-weight:500">Logo, colors and type used across the Starticks marketing package.</p>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:.2in;margin-top:.4in">
      <div style="background:#000;border-radius:.18in;height:1.4in;display:grid;place-items:center">${logo('.32in')}</div>
      <div style="background:var(--yellow);border-radius:.18in;height:1.4in;display:grid;place-items:center">${logo('.32in', '#000')}</div>
      <div style="background:#fff;box-shadow:inset 0 0 0 .01in #0003;border-radius:.18in;height:1.4in;display:grid;place-items:center">${logo('.32in', '#000')}</div></div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:.2in;margin-top:.4in">
      ${sw('Black', '#000000', 'Primary · text & backgrounds', '#fff')}${sw('Yellow', '#FFC32C', 'Ticket · highlights & fills')}${sw('Teal', '#00D9C5', 'Accent · fills, never text on white')}${sw('White', '#FFFFFF', 'Backgrounds')}</div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:.2in;margin-top:.25in">${sw('Teal ink', '#00796D', 'Teal for text on white', '#fff')}${sw('Teal soft', '#E0FAF7', 'Soft backgrounds')}${sw('Scanner green', '#0D3B2C', 'Door / check-in pieces', '#fff')}${sw('Grey', '#9CA3AF', 'Muted text on black')}</div>
    <h2 style="margin-top:.45in;font-size:.26in;font-weight:800">Typography · Plus Jakarta Sans</h2>
    <div style="margin-top:.15in;display:grid;gap:.08in"><div style="font-size:.5in;font-weight:800;letter-spacing:-.035em">ExtraBold 800 · Headlines</div><div style="font-size:.24in;font-weight:600">SemiBold 600 · Lists and buttons</div><div style="font-size:.18in;font-weight:500;color:#333">Medium 500 · Body text. Free from Google Fonts.</div></div>
    <p style="margin-top:.35in;font-size:.13in;color:#555;line-height:1.5">Keep clear space around the logo of at least the height of the ticket glyph. Don’t stretch, recolor or outline the logo. Yellow and teal are too light for text on white: use black or teal ink.</p></div>`);
}

// ── Render ────────────────────────────────────────────────────────────────────
async function render(browser, name, w, h, pages, { png = true } = {}) {
  const file = path.join(HTML, name.replace(/\//g, '__') + '.html');
  fs.writeFileSync(file, doc(name, w, h, pages));
  const p = await browser.newPage({ viewport: { width: Math.round(w * 96), height: Math.round(h * 96) }, deviceScaleFactor: 2 });
  await p.goto('file://' + file, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  const pdf = path.join(OUT, 'pdf', name + '.pdf');
  fs.mkdirSync(path.dirname(pdf), { recursive: true });
  await p.pdf({ path: pdf, width: `${w}in`, height: `${h}in`, printBackground: true, preferCSSPageSize: true });
  if (png) {
    const els = await p.$$('.page');
    for (let i = 0; i < els.length; i++) {
      const out = path.join(OUT, 'png', name + (els.length > 1 ? `-${i + 1}` : '') + '.png');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      await els[i].screenshot({ path: out });
    }
  }
  await p.close();
  console.log('✓', name);
}

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(HTML, { recursive: true });
  const browser = await chromium.launch();
  for (const L of ['en', 'fr']) {
    const t = COPY[L];
    for (const [id, fn] of FLYERS) await render(browser, `flyers/${L}/starticks-flyer-${id}-${L}`, FW, FH, [await fn(t, L)]);
    await render(browser, `brochure/starticks-brochure-trifold-${L}`, BW, BH, await brochure(t, L));
    for (const c of CARDS) {
      const set = await cards(t, c);
      for (const [style, pages] of Object.entries(set)) await render(browser, `business-cards/${L}/starticks-card-${style}-${c.file}-${L}`, CW, CH, pages);
    }
  }
  await render(browser, 'brand/starticks-brand-essentials', FW, FH, [brandSheet()]);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
