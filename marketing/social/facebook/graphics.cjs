// February Facebook graphics: 1080x1350 (4:5), bilingual on the image (English headline, French under it).
// Usage: node marketing/social/facebook/graphics.cjs  → marketing/social/facebook/images/feb/*.jpg
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const M = path.join(__dirname, '../..');
const OUT = path.join(__dirname, 'images/feb');
const f = (p) => 'file://' + path.join(M, p);
const nbsp = (s) => s.replace(/ ([?!:;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');

const glyph = (tile = '#000', ticket = '#FFC32C', ink = '#000') =>
  `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><rect width="64" height="64" rx="16" fill="${tile}"/><path d="M17 18h30a5 5 0 0 1 5 5v5a4 4 0 0 0 0 8v5a5 5 0 0 1-5 5H17a5 5 0 0 1-5-5v-5a4 4 0 0 0 0-8v-5a5 5 0 0 1 5-5Z" fill="${ticket}"/><path d="M40 21.5v21" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-dasharray="0.5 4.2"/><path d="M26 22.5c.9 5.2 3.8 8.6 9 9.5-5.2.9-8.1 4.3-9 9.5-.9-5.2-3.8-8.6-9-9.5 5.2-.9 8.1-4.3 9-9.5Z" fill="${ink}"/><circle cx="44.5" cy="32" r="2.6" fill="#00D9C5" stroke="${ink}" stroke-width="1.5"/></svg>`;
const logo = (color = '#fff', tile = '#000') => `<div class="logo" style="color:${color}"><span class="glyph">${glyph(tile)}</span>starticks</div>`;

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap');
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1080px;height:1350px;font-family:'Plus Jakarta Sans',system-ui,sans-serif;overflow:hidden}
.c{position:relative;width:1080px;height:1350px;padding:80px;display:flex;flex-direction:column}
.logo{display:flex;align-items:center;gap:16px;font-weight:800;font-size:46px;letter-spacing:-.03em}
.glyph svg{width:58px;height:58px;display:block}
.eyebrow{font-weight:800;text-transform:uppercase;letter-spacing:.2em;font-size:24px;display:flex;align-items:center;gap:12px}
.eyebrow:before{content:'';width:16px;height:16px;border-radius:50%;background:currentColor}
h1{font-weight:800;letter-spacing:-.04em;line-height:1.02}
.fr{font-weight:600;opacity:.75;letter-spacing:-.01em;line-height:1.25}
.foot{position:absolute;left:80px;right:80px;bottom:64px;display:flex;justify-content:space-between;align-items:flex-end;font-weight:700;font-size:26px}
.phone{border-radius:56px;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.45);border:10px solid #111;background:#111}
.phone img{display:block;width:100%}
.c{overflow:hidden}
.shot{width:1180px;margin-right:-260px;border-radius:22px;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,.35);border:6px solid #111}
.shot img{display:block;width:100%}
.num{font-weight:800;font-size:150px;line-height:.8;letter-spacing:-.05em}
.pill{display:inline-block;background:#000;color:#FFC32C;border-radius:999px;padding:14px 28px;font-weight:800;font-size:28px}
`;
const page = (body, bg = '#000', color = '#fff') => `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body style="background:${bg};color:${color}">${body}</body></html>`;

const G = {
  // 14: organizer tips carousel (cover + 3)
  'tips-0': page(`<div class="c" style="background:#FFC32C">${logo('#000')}
    <div style="margin-top:auto;margin-bottom:auto"><div class="eyebrow" style="color:#000">For organizers · Organisateurs</div>
    <h1 style="font-size:132px;margin-top:34px">3 ways to sell out your event.</h1>
    <p class="fr" style="font-size:44px;margin-top:30px">${nbsp('3 façons de remplir votre événement.')}</p></div>
    <div class="foot" style="color:#000"><span>organizer.starticks.com</span><span>Swipe · Glissez →</span></div></div>`, '#FFC32C', '#000'),
  'tips-1': tip(1, 'Publish early, then watch sales live.', 'Publiez tôt, puis suivez vos ventes en direct.', 'video/shots/org-en-dashboard.png'),
  'tips-2': tip(2, 'Design tickets people want to keep.', 'Créez des billets qu’on a envie de garder.', 'video/shots/org-en-studio.png'),
  'tips-3': tip(3, 'Check guests in fast at the door.', 'Accueillez vos invités vite, à l’entrée.', 'video/shots/org-en-checkin.png'),
  // 15: how it works carousel (3)
  'how-1': how(1, 'Find', 'Trouvez', 'Search by vibe, date or city.', 'Cherchez par ambiance, date ou ville.', 'assets/phones/en-search.jpg'),
  'how-2': how(2, 'Book', 'Réservez', 'Pay securely in a few taps. No account needed.', 'Paiement sécurisé en quelques gestes. Sans compte.', 'assets/phones/en-checkout.jpg'),
  'how-3': how(3, 'Go', 'Sortez', 'Show your QR ticket at the door.', 'Montrez votre billet QR à l’entrée.', 'assets/phones/en-ticket.jpg'),
  // 16: engagement
  'this-or-that': page(`<div style="position:absolute;inset:0;display:grid;grid-template-rows:1fr 1fr">
      <div style="background:url(${f('assets/photos/crowd.jpg')}) center/cover"></div><div style="background:url(${f('assets/photos/food.jpg')}) center/cover"></div></div>
    <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.55),rgba(0,0,0,.1) 30%,rgba(0,0,0,.1) 70%,rgba(0,0,0,.6))"></div>
    <div class="c">${logo()}
      <div style="position:absolute;left:80px;top:300px"><h1 style="font-size:120px">Concert</h1><p class="fr" style="font-size:40px;opacity:.9">Concert</p></div>
      <div style="position:absolute;left:50%;top:675px;transform:translate(-50%,-50%);background:#FFC32C;color:#000;width:150px;height:150px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:48px">or<br></div>
      <div style="position:absolute;left:80px;top:860px"><h1 style="font-size:120px">Dinner?</h1><p class="fr" style="font-size:40px;opacity:.9">${nbsp('Ou dîner ?')}</p></div>
      <div class="foot"><span>Tell us in the comments · Dites-le en commentaire</span></div></div>`),
  // 17: scanner
  'scanner': split('#0D3B2C', '#fff', 'At the door · À l’entrée', 'Check-in on your phone.', 'Le contrôle des billets sur votre téléphone.', ['Valid or already used, instantly', 'A history of every scan', 'Your team as door staff'], 'assets/phones/en-scanner.jpg', '#00D9C5'),
  // 18: weekend
  'weekend': page(`<div style="position:absolute;inset:0;background:url(${f('assets/photos/lights.jpg')}) center/cover"></div>
    <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.35),rgba(0,0,0,.85))"></div>
    <div class="c">${logo()}<div style="margin-top:auto;margin-bottom:120px">
      <h1 style="font-size:150px">This weekend<span style="color:#FFC32C">?</span></h1>
      <p class="fr" style="font-size:52px;margin-top:20px;opacity:.9">${nbsp('Ce week-end ?')}</p>
      <p style="font-size:36px;font-weight:600;margin-top:44px;line-height:1.35">Concerts, parties, food, culture.<br><span style="opacity:.75">${nbsp('Concerts, soirées, gastronomie, culture.')}</span></p></div>
      <div class="foot"><span class="pill">Open Starticks · Ouvrez Starticks</span></div></div>`),
  // 20: ticket studio
  'studio': page(`<div class="c" style="background:#000">${logo()}
    <div style="margin-top:56px"><div class="eyebrow" style="color:#FFC32C">For organizers · Organisateurs</div>
    <h1 style="font-size:84px;margin-top:24px">Tickets that look like <span style="color:#FFC32C">your event.</span></h1>
    <p class="fr" style="font-size:38px;margin-top:22px">Des billets à l’image de votre événement.</p></div>
    <div class="shot" style="margin-top:auto;margin-bottom:110px;width:1060px">${img('video/shots/org-en-studio.png')}</div>
    <div class="foot"><span style="color:#FFC32C">organizer.starticks.com</span></div></div>`),
  // 21: Valentine's
  'valentine': page(`<div style="position:absolute;inset:0;background:url(${f('assets/photos/food.jpg')}) center/cover"></div>
    <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.3),rgba(40,0,10,.88))"></div>
    <div class="c">${logo()}<div style="margin-top:auto;margin-bottom:120px">
      <div class="eyebrow" style="color:#FF6B8A">Feb 14 · 14 février</div>
      <h1 style="font-size:138px;margin-top:26px">Date night, <span style="color:#FFC32C">sorted.</span> ❤️</h1>
      <p class="fr" style="font-size:48px;margin-top:22px;opacity:.9">${nbsp('Votre soirée à deux : c’est réglé.')}</p>
      <p style="font-size:34px;font-weight:600;margin-top:40px;line-height:1.35">Dinners, concerts and shows near you.<br><span style="opacity:.75">Dîners, concerts et spectacles près de chez vous.</span></p></div>
      <div class="foot"><span class="pill">starticks.com</span></div></div>`),
  // 22: guest checkout
  'guest': split('#FFC32C', '#000', 'Attend · Sortir', 'No account? No problem.', 'Pas de compte ? Pas de souci.', ['Buy as a guest in a few taps', 'One QR code per guest', 'Tickets saved in the app'], 'assets/phones/en-ticket.jpg', '#000'),
  // 24: follow organizers
  'follow': split('#000', '#fff', 'Discover · Découvrir', 'Follow the organizers you love.', 'Suivez vos organisateurs préférés.', ['Never miss their next event', 'See what’s selling fast', 'Ten categories to explore'], 'assets/phones/en-event.jpg', '#FFC32C'),
};

function img(p) { return `<img src="${f(p)}">`; }
function tip(n, en, fr, shot) {
  return page(`<div class="c" style="background:#000">${logo()}
    <div style="margin-top:70px;display:flex;gap:36px;align-items:flex-start"><div class="num" style="color:#FFC32C">${n}</div>
    <div><h1 style="font-size:78px">${en}</h1><p class="fr" style="font-size:36px;margin-top:18px">${nbsp(fr)}</p></div></div>
    <div class="shot" style="margin-top:auto;margin-bottom:auto">${img(shot)}</div>
    <div class="foot"><span style="color:#FFC32C">organizer.starticks.com</span><span style="opacity:.6">${n}/3</span></div></div>`);
}
function how(n, en, fr, sub, subFr, phone) {
  return page(`<div class="c" style="background:#FFC32C;color:#000">${logo('#000')}
    <div style="position:absolute;left:80px;top:250px;width:480px"><div class="num">${n}</div>
      <h1 style="font-size:120px;margin-top:30px">${en}.</h1><p class="fr" style="font-size:52px;margin-top:6px">${fr}.</p>
      <p style="font-size:34px;font-weight:700;margin-top:48px;line-height:1.3">${sub}</p><p class="fr" style="font-size:30px;margin-top:12px">${nbsp(subFr)}</p></div>
    <div class="phone" style="position:absolute;right:60px;top:180px;width:450px">${img(phone)}</div>
    <div class="foot" style="color:#000"><span>How it works · Comment ça marche</span><span>${n}/3</span></div></div>`, '#FFC32C', '#000');
}
function split(bg, color, eyebrow, en, fr, points, phone, accent) {
  return page(`<div class="c" style="background:${bg};color:${color}">${logo(color, color === '#000' ? '#000' : '#000')}
    <div style="position:absolute;left:80px;top:330px;width:460px"><div class="eyebrow" style="color:${accent}">${eyebrow}</div>
      <h1 style="font-size:80px;margin-top:26px">${en}</h1><p class="fr" style="font-size:38px;margin-top:18px">${nbsp(fr)}</p>
      <ul style="list-style:none;margin-top:50px">${points.map((p) => `<li style="font-size:28px;font-weight:700;margin-top:20px;display:flex;gap:14px"><span style="color:${accent}">✓</span>${p}</li>`).join('')}</ul></div>
    <div class="phone" style="position:absolute;right:60px;top:210px;width:440px">${img(phone)}</div>
    <div class="foot"><span style="color:${accent}">starticks.com</span></div></div>`, bg, color);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1080, height: 1350 } });
  for (const [name, html] of Object.entries(G)) {
    const file = path.join(M, '.build', `fb-${name}.html`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, html);
    await p.goto('file://' + file, { waitUntil: 'networkidle' });
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 90 });
  }
  await b.close();
  console.log(`OK: ${Object.keys(G).length} graphics in ${OUT}`);
})();
