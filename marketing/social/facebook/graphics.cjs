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

  // ---- Month 3 ----
  'spring-org': page(`<div style="position:absolute;inset:0;background:url(${f('assets/photos/confetti.jpg')}) center/cover"></div>
    <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.25),rgba(0,0,0,.88))"></div>
    <div class="c">${logo()}<div style="margin-top:auto;margin-bottom:120px"><div class="eyebrow" style="color:#FFC32C">For organizers · Organisateurs</div>
      <h1 style="font-size:116px;margin-top:26px">Spring events sell <span style="color:#FFC32C">early.</span></h1>
      <p class="fr" style="font-size:44px;margin-top:22px;opacity:.9">Les événements du printemps se vendent tôt.</p>
      <p style="font-size:34px;font-weight:600;margin-top:40px;line-height:1.35">Publish yours today.<br><span style="opacity:.75">Publiez le vôtre dès aujourd’hui.</span></p></div>
      <div class="foot"><span class="pill">organizer.starticks.com</span></div></div>`),
  'cat-a-0': catCover('What’s your vibe?', 'C’est quoi votre ambiance ?', 'Ten categories on Starticks · Dix catégories sur Starticks'),
  'cat-a-1': cat('music', 'Music', 'Musique', 'Concerts, DJ sets, live bands.', 'Concerts, DJ sets, groupes live.', 1),
  'cat-a-2': cat('nightlife', 'Nightlife', 'Vie nocturne', 'Clubs, rooftops, parties.', 'Clubs, rooftops, soirées.', 2),
  'cat-a-3': cat('food-drink', 'Food & drink', 'Gastronomie', 'Tastings, dinners, food festivals.', 'Dégustations, dîners, festivals culinaires.', 3),
  'cat-a-4': cat('performing-arts', 'Performing arts', 'Spectacles', 'Comedy, theatre, dance.', 'Humour, théâtre, danse.', 4),
  'cat-b-1': cat('sports-fitness', 'Sports & fitness', 'Sport', 'Runs, classes, games.', 'Courses, cours, matchs.', 1),
  'cat-b-2': cat('family', 'Family', 'Famille', 'Days out for all ages.', 'Des sorties pour tous les âges.', 2),
  'cat-b-3': cat('community', 'Community', 'Communauté', 'Markets, meetups, causes.', 'Marchés, rencontres, associations.', 3),
  'cat-b-4': cat('hobbies', 'Hobbies', 'Loisirs', 'Workshops, paint & sip, crafts.', 'Ateliers, peinture, création.', 4),
  'fill-blank': page(`<div class="c" style="background:#000">${logo()}
    <div style="margin-top:auto;margin-bottom:auto"><h1 style="font-size:104px">My perfect Friday night is <span style="display:inline-block;width:420px;border-bottom:12px solid #FFC32C;transform:translateY(-14px)"></span></h1>
    <p class="fr" style="font-size:46px;margin-top:40px">Mon vendredi soir idéal, c’est ______.</p></div>
    <div class="foot"><span style="color:#FFC32C">Finish the sentence in the comments · Complétez en commentaire</span></div></div>`),
  'attendees': tipShot('Know exactly who’s coming.', 'Sachez exactement qui vient.', 'Tickets sold, check-ins and every guest in one list.', 'Billets vendus, entrées et chaque invité dans une seule liste.', 'video/shots/org-en-attendees.png'),
  'group': page(`<div style="position:absolute;inset:0;background:url(${f('assets/photos/crowd.jpg')}) center/cover"></div>
    <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.3),rgba(0,0,0,.88))"></div>
    <div class="c">${logo()}<div style="margin-top:auto;margin-bottom:120px">
      <h1 style="font-size:128px">Going with <span style="color:#FFC32C">friends?</span></h1>
      <p class="fr" style="font-size:48px;margin-top:20px;opacity:.9">${nbsp('Vous sortez entre amis ?')}</p>
      <p style="font-size:34px;font-weight:600;margin-top:40px;line-height:1.35">One order. One QR code per guest.<br><span style="opacity:.75">Une commande. Un code QR par invité.</span></p></div>
      <div class="foot"><span class="pill">starticks.com</span></div></div>`),
  'stpatricks': page(`<div class="c" style="background:#0B5D3B">${logo()}
    <div style="margin-top:auto;margin-bottom:120px"><div class="eyebrow" style="color:#9BE7B4">Wednesday, March 17 · Mercredi 17 mars</div>
      <h1 style="font-size:132px;margin-top:26px">St. Patrick’s <span style="color:#FFC32C">week.</span></h1>
      <p class="fr" style="font-size:46px;margin-top:22px;opacity:.9">La semaine de la Saint-Patrick.</p>
      <p style="font-size:34px;font-weight:600;margin-top:40px;line-height:1.35">Parties, live music and pub nights near you.<br><span style="opacity:.75">Soirées, musique live et pubs près de chez vous.</span></p></div>
    <div style="position:absolute;right:-120px;top:120px;width:620px;height:620px;border-radius:50%;background:radial-gradient(circle,#1E8A57,transparent 70%)"></div>
    <div class="foot"><span class="pill">Open Starticks · Ouvrez Starticks</span></div></div>`, '#0B5D3B'),
  'orders': tipShot('Every order in one place.', 'Toutes vos commandes au même endroit.', 'Search buyers and export to CSV anytime.', 'Cherchez un acheteur et exportez en CSV quand vous voulez.', 'video/shots/org-en-orders.png'),
  'spring-att': page(`<div style="position:absolute;inset:0;background:url(${f('assets/photos/food.jpg')}) center/cover"></div>
    <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.2),rgba(0,0,0,.85))"></div>
    <div class="c">${logo()}<div style="margin-top:auto;margin-bottom:120px"><div class="eyebrow" style="color:#FFC32C">March 20 · 20 mars</div>
      <h1 style="font-size:128px;margin-top:26px">First weekend of <span style="color:#FFC32C">spring.</span></h1>
      <p class="fr" style="font-size:46px;margin-top:22px;opacity:.9">Premier week-end du printemps.</p>
      <p style="font-size:34px;font-weight:600;margin-top:40px;line-height:1.35">Where are you going?<br><span style="opacity:.75">${nbsp('Vous allez où ?')}</span></p></div>
      <div class="foot"><span class="pill">starticks.com</span></div></div>`),
  'francophonie': page(`<div class="c" style="background:#FFC32C;color:#000">${logo('#000')}
    <div style="margin-top:auto;margin-bottom:auto"><div class="eyebrow" style="color:#000">20 mars · March 20</div>
      <h1 style="font-size:128px;margin-top:28px">${nbsp('Bonne Journée de la Francophonie !')}</h1>
      <p style="font-size:44px;font-weight:700;margin-top:30px;opacity:.75">Happy International Francophonie Day.</p>
      <p style="font-size:36px;font-weight:700;margin-top:56px;line-height:1.35">Starticks parle français.<br><span style="opacity:.7">And English, too.</span></p></div>
    <div class="foot" style="color:#000"><span>Français · English</span><span>starticks.com</span></div></div>`, '#FFC32C', '#000'),

  // ---- Organizer recruitment series ----
  'rec-1': page(`<div style="position:absolute;inset:0;background:url(${f('assets/photos/crowd.jpg')}) center/cover"></div>
    <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.2),rgba(0,0,0,.9) 70%)"></div>
    <div class="c">${logo()}<div style="margin-top:auto;margin-bottom:130px"><div class="eyebrow" style="color:#FFC32C">New York · New Jersey</div>
      <h1 style="font-size:124px;margin-top:26px">We’re looking for <span style="color:#FFC32C">organizers.</span></h1>
      <p class="fr" style="font-size:44px;margin-top:22px;opacity:.9">Nous cherchons des organisateurs.</p>
      <p style="font-size:32px;font-weight:600;margin-top:36px;line-height:1.35">Concerts, parties, comedy, workshops, food, community.<br><span style="opacity:.75">Concerts, soirées, humour, ateliers, gastronomie, communauté.</span></p></div>
      <div class="foot"><span class="pill">organizer.starticks.com</span></div></div>`),
  'rec-2': page(`<div class="c" style="background:#FFC32C;color:#000">${logo('#000')}
    <h1 style="font-size:92px;margin-top:60px">Made for the people who make nights happen.</h1>
    <p class="fr" style="font-size:36px;margin-top:16px">Pour celles et ceux qui font vivre nos soirées.</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:auto;margin-bottom:120px">${[
      ['music', 'DJs & promoters', 'DJ et promoteurs'], ['nightlife', 'Venues & bars', 'Salles et bars'], ['performing-arts', 'Comedy & theatre', 'Humour et théâtre'], ['food-drink', 'Food pop-ups', 'Pop-ups culinaires'],
      ['hobbies', 'Workshops', 'Ateliers'], ['sports-fitness', 'Run clubs & classes', 'Clubs de course et cours'], ['community', 'Community groups', 'Associations'], ['family', 'Family events', 'Sorties en famille'],
    ].map(([i, en, fr]) => `<div style="background:#fff;border-radius:24px;padding:16px 20px;display:flex;gap:16px;align-items:center"><img src="${f('assets/icons/' + i + '.png')}" style="width:72px;height:72px"><div><b style="font-size:28px;display:block;line-height:1.1">${en}</b><span style="font-size:22px;opacity:.65;font-weight:600">${fr}</span></div></div>`).join('')}</div>
    <div class="foot" style="color:#000"><span>organizer.starticks.com</span></div></div>`, '#FFC32C', '#000'),
  'rec-3': page(`<div class="c" style="background:#000">${logo()}
    <div style="margin-top:56px"><div class="eyebrow" style="color:#FFC32C">For organizers · Organisateurs</div>
    <h1 style="font-size:100px;margin-top:24px">On sale in <span style="color:#FFC32C">5 steps.</span></h1><p class="fr" style="font-size:40px;margin-top:14px">En vente en 5 étapes.</p>
    <p style="font-size:28px;font-weight:700;margin-top:26px;opacity:.9">Basics · Date & location · Details · Tickets · Publish</p>
    <p class="fr" style="font-size:24px;margin-top:6px">L’essentiel · Date et lieu · Détails · Billets · Publication</p></div>
    <div class="shot" style="margin-top:auto;margin-bottom:110px">${img('video/shots/org-en-new.png')}</div>
    <div class="foot"><span style="color:#FFC32C">organizer.starticks.com</span></div></div>`),
  'rec-4': page(`<div class="c" style="background:#0D3B2C">${logo()}
    <div style="margin-top:auto;margin-bottom:auto"><div class="eyebrow" style="color:#00D9C5">Payments · Paiements</div>
      <h1 style="font-size:120px;margin-top:26px">Get paid, <span style="color:#00D9C5">simply.</span></h1>
      <p class="fr" style="font-size:44px;margin-top:18px">Soyez payé, tout simplement.</p>
      <ul style="list-style:none;margin-top:60px">${[
        ['Secure checkout powered by Stripe', 'Paiement sécurisé par Stripe'],
        ['A payout for each event, 3 business days after it ends', 'Un versement par événement, 3 jours ouvrés après la fin'],
        ['Watch your sales as they happen', 'Suivez vos ventes en direct'],
      ].map(([en, fr]) => `<li style="display:flex;gap:18px;margin-top:30px"><span style="color:#00D9C5;font-size:36px;font-weight:800">✓</span><div><b style="font-size:34px;display:block">${en}</b><span style="font-size:27px;opacity:.7;font-weight:600">${fr}</span></div></li>`).join('')}</ul></div>
    <div class="foot"><span style="color:#00D9C5">organizer.starticks.com</span></div></div>`, '#0D3B2C'),
  'rec-5': page(`<div class="c" style="background:#000">${logo()}
    <div style="margin-top:auto;margin-bottom:auto"><div style="display:inline-flex;background:#1c1c1c;border-radius:999px;padding:10px;gap:8px"><span style="background:#00D9C5;color:#000;font-weight:800;font-size:48px;padding:14px 44px;border-radius:999px">EN</span><span style="background:#FFC32C;color:#000;font-weight:800;font-size:48px;padding:14px 44px;border-radius:999px">FR</span></div>
      <h1 style="font-size:116px;margin-top:56px">Two languages. <span style="color:#FFC32C">One audience.</span></h1>
      <p class="fr" style="font-size:44px;margin-top:20px">Deux langues. Un seul public.</p>
      <p style="font-size:32px;font-weight:600;margin-top:44px;line-height:1.4">Your buyers use Starticks in English or French.<br><span style="opacity:.7">Vos acheteurs utilisent Starticks en anglais ou en français.</span></p></div>
    <div class="foot"><span style="color:#FFC32C">organizer.starticks.com</span></div></div>`),
  'rec-6': split('#FFC32C', '#000', 'At the door · À l’entrée', 'Your team, your roles.', 'Votre équipe, vos rôles.', ['Owner, admin and finance', 'Event manager', 'Door staff: scanning only'], 'assets/phones/en-scanner.jpg', '#000'),
  'rec-faq-1': faq(1, 'Do my buyers need an account?', 'Mes acheteurs doivent-ils créer un compte ?', 'No. They can buy as a guest in a few taps.', 'Non. Ils peuvent acheter en invité, en quelques gestes.'),
  'rec-faq-2': faq(2, 'Can I print tickets for the door?', 'Puis-je imprimer des billets pour l’entrée ?', 'Yes. Design them in the print studio, then print.', 'Oui. Créez-les dans le studio d’impression, puis imprimez.'),
  'rec-faq-3': faq(3, 'Can my team scan tickets?', 'Mon équipe peut-elle scanner les billets ?', 'Yes. Give them the door staff role and the Starticks app.', 'Oui. Donnez-leur le rôle « Personnel d’accueil » et l’app Starticks.'),
  'rec-faq-4': faq(4, 'How do I get paid?', 'Comment suis-je payé ?', 'Through Stripe, with a payout for each event.', 'Par Stripe, avec un versement pour chaque événement.'),
  'rec-8': page(`<div class="c" style="background:#FFC32C;color:#000">${logo('#000')}
    <div style="margin-top:80px"><h1 style="font-size:128px">List your spring event.</h1>
    <p class="fr" style="font-size:46px;margin-top:20px">Publiez votre événement du printemps.</p>
    <p style="font-size:32px;font-weight:700;margin-top:40px;line-height:1.4">Questions? Send us a message.<br><span style="opacity:.65">${nbsp('Des questions ? Écrivez-nous.')}</span></p></div>
    <div style="margin-top:auto;margin-bottom:120px;display:flex;align-items:center;gap:40px"><div style="background:#fff;padding:24px;border-radius:28px;width:300px;height:300px">${qrSvg('https://organizer.starticks.com')}</div>
      <div><b style="font-size:40px;display:block">Scan to start selling</b><span style="font-size:30px;font-weight:600;opacity:.7">Scannez pour commencer à vendre</span><p style="font-size:30px;font-weight:800;margin-top:20px">organizer.starticks.com</p></div></div>
    <div class="foot" style="color:#000"><span>New York · New Jersey</span></div></div>`, '#FFC32C', '#000'),

  // ---- Daily posts (Dec 29 – Mar 31) ----
  'd-ask-2027': ask('Your turn · À vous', 'What’s the first event on your 2027 list?', 'Quel est le premier événement de votre liste 2027 ?', '#FFC32C', '#000'),
  'd-nye': photo('confetti.jpg', 'Dec 31 · 31 déc.', 'Happy New Year.', 'Bonne année.', 'See you out there in 2027.', 'On se voit dehors en 2027.', '#FFC32C'),
  'd-resolution': ask('2027', 'Resolution: go out more.', 'Résolution : sortir plus.', '#000', '#fff', '#FFC32C'),
  'd-calendar': split('#FFC32C', '#000', 'Tip · Astuce', 'Add it to your calendar.', 'Ajoutez-le à votre agenda.', ['One click on starticks.com', 'Works with any calendar app', 'Never double-book again'], 'assets/phones/en-event.jpg', '#000'),
  'd-ask-friday': ask('Friday · Vendredi', 'Friday night: in or out?', 'Vendredi soir : on sort ou on reste ?', '#00D9C5', '#000'),
  'd-offline': split('#000', '#fff', 'Tip · Astuce', 'Your ticket works offline.', 'Votre billet marche hors ligne.', ['Open your tickets once', 'No signal needed at the door', 'One QR code per guest'], 'assets/phones/en-ticket.jpg', '#FFC32C'),
  'd-share': split('#0D3B2C', '#fff', 'Tip · Astuce', 'Going? Bring the crew.', 'Vous y allez ? Emmenez la bande.', ['Share any event in one tap', 'Send it to the group chat', 'Everyone gets their own ticket'], 'assets/phones/en-event.jpg', '#00D9C5'),
  'd-ask-emoji': ask('Your turn · À vous', 'Your perfect weekend, in three emoji.', 'Votre week-end idéal, en trois emoji.', '#FFC32C', '#000'),
  'd-refund': split('#FFC32C', '#000', 'Good to know · Bon à savoir', 'Check the refund policy first.', 'Lisez la politique de remboursement.', ['Shown on every event page', 'Set by the organizer', 'Read it before you buy'], 'assets/phones/en-event.jpg', '#000'),
  'd-rate': split('#000', '#fff', 'After the show · Après', 'Loved it? Rate the organizer.', 'Vous avez aimé ? Notez l’organisateur.', ['Tap a star to rate', 'Help others choose', 'Organizers see your feedback'], 'assets/phones/en-event.jpg', '#FFC32C'),
  'd-bhm': ask('February · Février', 'Black History Month.', 'Mois de l’histoire des Noirs.', '#000', '#fff', '#FFC32C', 'Celebrating the artists, promoters and communities who shape our nights.', 'Hommage aux artistes, promoteurs et communautés qui font nos soirées.'),
  'd-countries': list('For organizers · Organisateurs', 'Any country. Any currency.', 'Tous les pays. Toutes les devises.', [['Choose the country for each event', 'Choisissez le pays de chaque événement'], ['Sell in the currency your buyers use', 'Vendez dans la devise de vos acheteurs'], ['Set it when you create the event', 'Réglez-le à la création']], '#0D3B2C', '#fff', '#00D9C5'),
  'd-ask-concert': ask('Your turn · À vous', 'What was your first concert?', 'Quel a été votre premier concert ?', '#00D9C5', '#000'),
  'd-saved': split('#00D9C5', '#000', 'Tip · Astuce', 'Save it for later.', 'Gardez-le pour plus tard.', ['Save events you like', 'Find them in your profile', 'Decide when you’re ready'], 'assets/phones/en-home.jpg', '#000'),
  'd-reviews': tipShot('See what your guests thought.', 'Découvrez l’avis de vos invités.', 'Ratings and reviews for your events, in one place.', 'Les notes et avis de vos événements, au même endroit.', 'video/shots/org-en-reviews.png'),
  'd-edit': tipShot('Update your event anytime.', 'Modifiez votre événement à tout moment.', 'Change the details after it’s live.', 'Changez les détails même après publication.', 'video/shots/org-en-edit.png'),
  'd-ask-date': ask('Date night · En amoureux', 'Comedy, dinner or live music?', 'Humour, dîner ou concert ?', '#FFC32C', '#000', '#000', 'What’s the best date night?', 'C’est quoi, la soirée en amoureux idéale ?'),
  'd-love': photo('lights.jpg', 'Feb 14 · 14 févr.', 'Happy Valentine’s Day.', 'Joyeuse Saint-Valentin.', 'However you celebrate tonight.', 'Quelle que soit votre façon de fêter ça.', '#FFC32C'),
  'd-payouts': tipShot('Track every payout.', 'Suivez chaque versement.', 'See what’s been paid and what’s coming next.', 'Voyez ce qui est versé et ce qui arrive.', 'video/shots/org-en-payouts.png'),
  'd-events': tipShot('All your events, one dashboard.', 'Tous vos événements, un seul tableau de bord.', 'Drafts, live and past events side by side.', 'Brouillons, en vente et passés, côte à côte.', 'video/shots/org-en-events.png'),
  'd-ask-crew': ask('Weekend · Week-end', 'Who’s your going-out crew?', 'Qui est votre bande de sortie ?', '#000', '#fff', '#FFC32C', 'Tag them below.', 'Identifiez-les en commentaire.'),
  'd-language': split('#000', '#fff', 'Tip · Astuce', 'English or French. Your call.', 'Anglais ou français. À vous de choisir.', ['Pick your language at first launch', 'Change it anytime in settings', 'The whole app follows'], 'assets/phones/fr-home.jpg', '#00D9C5'),
  'd-print': tipShot('Print tickets for the door.', 'Imprimez des billets pour l’entrée.', 'Print batches of tickets, each with its own QR code.', 'Imprimez des lots de billets, chacun avec son QR code.', 'video/shots/org-en-print.png'),
  'd-ask-genre': ask('Pick one · Choisissez', 'Jazz, hip-hop, afrobeats or house?', 'Jazz, hip-hop, afrobeats ou house ?', '#00D9C5', '#000'),
  'd-search': split('#FFC32C', '#000', 'Tip · Astuce', 'Search by vibe.', 'Cherchez par ambiance.', ['Filter by category', 'Pick a date', 'Browse by city'], 'assets/phones/en-search.jpg', '#000'),
  'd-whm': ask('March · Mars', 'Women’s History Month.', 'Mois de l’histoire des femmes.', '#000', '#fff', '#00D9C5', 'To the women who build stages, scenes and communities.', 'Aux femmes qui créent des scènes et des communautés.'),
  'd-checkin': tipShot('Scan from any phone.', 'Scannez depuis n’importe quel téléphone.', 'Check guests in with your camera, right in the browser.', 'Contrôlez les entrées avec l’appareil photo, dans le navigateur.', 'video/shots/org-en-checkin.png'),
  'd-ask-spring': ask('Spring · Printemps', 'First event you’ll go to this spring?', 'Votre premier événement du printemps ?', '#FFC32C', '#000'),
  'd-trending': split('#0D3B2C', '#fff', 'Discover · Découvrir', 'See what’s selling fast.', 'Voyez ce qui part vite.', ['Trending events on the home screen', 'Selling fast alerts', 'Get yours before they’re gone'], 'assets/phones/en-home.jpg', '#00D9C5'),
  'd-iwd': ask('March 8 · 8 mars', 'International Women’s Day.', 'Journée internationale des droits des femmes.', '#FFC32C', '#000', '#000', 'Here’s to every woman on stage, behind the bar and at the door.', 'À toutes les femmes sur scène, au bar et à l’entrée.'),
  'd-sold-0': list('For organizers · Organisateurs', '3 habits of sold-out events.', '3 habitudes des événements complets.', [['Publish early', 'Publiez tôt'], ['Use a great cover photo', 'Choisissez une belle photo'], ['Share your link everywhere', 'Partagez votre lien partout']], '#FFC32C', '#000', '#000', 'Swipe · Glissez →'),
  'd-sold-1': step(1, 3, 'Publish early.', 'Publiez tôt.', 'People plan ahead. The sooner it’s live, the more time they have to buy.', 'Les gens s’organisent à l’avance. Plus c’est tôt, plus ils ont le temps d’acheter.'),
  'd-sold-2': step(2, 3, 'Use a great cover photo.', 'Choisissez une belle photo.', 'It’s the first thing buyers see on the event card.', 'C’est la première chose que voient les acheteurs.'),
  'd-sold-3': step(3, 3, 'Share your link everywhere.', 'Partagez votre lien partout.', 'Stories, group chats, flyers, your bio. Every share counts.', 'Stories, groupes, flyers, votre bio. Chaque partage compte.'),
  'd-ask-roof': ask('Pick one · Choisissez', 'Rooftop or dance floor?', 'Rooftop ou piste de danse ?', '#000', '#fff', '#FFC32C'),
  'd-dst': ask('March 14 · 14 mars', 'More daylight. More plans.', 'Plus de soleil. Plus de sorties.', '#00D9C5', '#000', '#000', 'Clocks spring forward today.', 'On avance l’heure aujourd’hui.'),
  'd-april': photo('confetti.jpg', 'For organizers · Organisateurs', 'April events: list them now.', 'Événements d’avril : publiez-les maintenant.', 'Give people time to find you.', 'Laissez au public le temps de vous trouver.', '#FFC32C'),
  'd-checklist': list('Event day · Jour J', 'Your door checklist.', 'Votre liste pour l’entrée.', [['Starticks app on your phone', 'L’app Starticks sur votre téléphone'], ['Door staff invited to your team', 'Le personnel d’accueil invité'], ['Printed tickets, if you sell at the door', 'Billets imprimés, si vous en vendez sur place'], ['Guest list exported, just in case', 'Liste des invités exportée, au cas où']], '#000', '#fff', '#FFC32C'),
  'd-ask-mood': ask('Tonight · Ce soir', 'Chill, loud or fancy?', 'Tranquille, festif ou chic ?', '#FFC32C', '#000', '#000', 'Pick tonight’s mood.', 'Choisissez l’ambiance de ce soir.'),
  'd-first': ask('For organizers · Organisateurs', 'Your first event doesn’t need to be big.', 'Votre premier événement n’a pas besoin d’être grand.', '#0D3B2C', '#fff', '#00D9C5', 'Start small. Start now.', 'Commencez petit. Commencez maintenant.'),
  'd-tiers': list('For organizers · Organisateurs', 'Early bird, general, VIP.', 'Prévente, standard, VIP.', [['Several ticket types per event', 'Plusieurs types de billets par événement'], ['A price and capacity for each', 'Un prix et une jauge pour chacun'], ['A limit per order, if you want one', 'Une limite par commande, si besoin']], '#FFC32C', '#000', '#000'),
  'd-preview': ask('For organizers · Organisateurs', 'See it before you publish.', 'Voyez-le avant de publier.', '#000', '#fff', '#FFC32C', 'A live preview of your event card while you build it.', 'Un aperçu en direct de votre événement pendant la création.'),
  'd-ask-hood': ask('Your turn · À vous', 'Brooklyn, Manhattan, Jersey City or Newark?', 'Brooklyn, Manhattan, Jersey City ou Newark ?', '#00D9C5', '#000', '#000', 'Where’s your go-to night out?', 'Où sortez-vous le plus ?'),
  'd-weekend': photo('crowd.jpg', 'Weekend · Week-end', 'Weekend loading.', 'Le week-end arrive.', 'Find your plans on Starticks.', 'Trouvez vos sorties sur Starticks.', '#FFC32C'),
  'd-directions': split('#000', '#fff', 'Tip · Astuce', 'Find the venue fast.', 'Trouvez la salle rapidement.', ['The address on every event page', 'Directions in one tap', 'Add it to your calendar'], 'assets/phones/en-event.jpg', '#FFC32C'),
  'd-ask-best': ask('Your turn · À vous', 'Best event you went to this month?', 'Le meilleur événement de votre mois ?', '#FFC32C', '#000'),
  'd-ask-org': ask('For organizers · Organisateurs', 'Questions about selling tickets?', 'Des questions sur la vente de billets ?', '#000', '#fff', '#FFC32C', 'Ask us in the comments.', 'Posez-les en commentaire.'),
};

function ask(eyebrow, en, fr, bg, color, accent, sub = '', subFr = '') {
  accent = accent || color;
  return page(`<div class="c" style="background:${bg};color:${color}">${logo(color, '#000')}
    <div style="margin-top:auto;margin-bottom:auto"><div class="eyebrow" style="color:${accent}">${eyebrow}</div>
    <h1 style="font-size:118px;margin-top:30px">${en}</h1><p class="fr" style="font-size:48px;margin-top:22px">${nbsp(fr)}</p>
    ${sub ? `<p style="font-size:36px;font-weight:700;margin-top:48px;line-height:1.3">${sub}</p><p class="fr" style="font-size:31px;margin-top:10px">${nbsp(subFr)}</p>` : ''}</div>
    <div class="foot"><span style="color:${accent}">starticks.com</span></div></div>`, bg, color);
}
function photo(file, eyebrow, en, fr, sub, subFr, accent) {
  return page(`<div style="position:absolute;inset:0;background:url(${f('assets/photos/' + file)}) center/cover"></div>
    <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.15),rgba(0,0,0,.88) 72%)"></div>
    <div class="c">${logo()}<div style="margin-top:auto;margin-bottom:130px"><div class="eyebrow" style="color:${accent}">${eyebrow}</div>
      <h1 style="font-size:120px;margin-top:26px">${en}</h1><p class="fr" style="font-size:48px;margin-top:18px">${nbsp(fr)}</p>
      <p style="font-size:34px;font-weight:700;margin-top:34px">${sub}</p><p class="fr" style="font-size:30px;margin-top:8px">${nbsp(subFr)}</p></div>
      <div class="foot"><span class="pill">starticks.com</span></div></div>`);
}
function list(eyebrow, en, fr, items, bg, color, accent, foot = '') {
  return page(`<div class="c" style="background:${bg};color:${color}">${logo(color, '#000')}
    <div style="margin-top:auto;margin-bottom:auto"><div class="eyebrow" style="color:${accent}">${eyebrow}</div>
    <h1 style="font-size:104px;margin-top:28px">${en}</h1><p class="fr" style="font-size:44px;margin-top:18px">${nbsp(fr)}</p>
    <ul style="list-style:none;margin-top:56px">${items.map(([a, b]) => `<li style="display:flex;gap:20px;margin-top:30px"><span style="color:${accent};font-size:38px;font-weight:800">✓</span><div><b style="font-size:36px;display:block">${a}</b><span style="font-size:28px;opacity:.7;font-weight:600">${nbsp(b)}</span></div></li>`).join('')}</ul></div>
    <div class="foot"><span style="color:${accent}">starticks.com</span><span>${foot}</span></div></div>`, bg, color);
}
function step(n, total, en, fr, sub, subFr) {
  return page(`<div class="c" style="background:#000">${logo()}
    <div style="margin-top:auto;margin-bottom:auto"><div class="num" style="color:#FFC32C;font-size:220px">${n}</div>
    <h1 style="font-size:110px;margin-top:40px">${en}</h1><p class="fr" style="font-size:46px;margin-top:18px">${nbsp(fr)}</p>
    <p style="font-size:36px;font-weight:700;margin-top:48px;line-height:1.35">${sub}</p><p class="fr" style="font-size:30px;margin-top:12px">${nbsp(subFr)}</p></div>
    <div class="foot"><span style="color:#FFC32C">organizer.starticks.com</span><span style="opacity:.6">${n}/${total}</span></div></div>`);
}
function faq(n, q, qFr, a, aFr) {
  return page(`<div class="c" style="background:#000">${logo()}
    <div class="eyebrow" style="color:#FFC32C;margin-top:70px">Organizer FAQ · FAQ organisateurs</div>
    <h1 style="font-size:100px;margin-top:30px">${q}</h1><p class="fr" style="font-size:40px;margin-top:18px">${nbsp(qFr)}</p>
    <div style="margin-top:auto;margin-bottom:130px;background:#FFC32C;color:#000;border-radius:36px;padding:44px 48px"><b style="font-size:46px;display:block;line-height:1.15">${a}</b><span style="font-size:32px;font-weight:600;opacity:.7;display:block;margin-top:14px">${nbsp(aFr)}</span></div>
    <div class="foot"><span style="color:#FFC32C">organizer.starticks.com</span><span style="opacity:.6">${n}/4</span></div></div>`);
}
function qrSvg(url) {
  const QR = require(path.join(M, '../apps/api/node_modules/qrcode'));
  const m = QR.create(url, { errorCorrectionLevel: 'M' }).modules, n = m.size;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m.data[y * n + x]) d += `M${x} ${y}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n} ${n}" width="100%" height="100%" shape-rendering="crispEdges"><path d="${d}" fill="#000"/></svg>`;
}
function catCover(en, fr, foot) {
  const icons = ['music', 'nightlife', 'food-drink', 'performing-arts', 'sports-fitness', 'family', 'community', 'hobbies', 'business', 'tech'];
  return page(`<div class="c" style="background:#FFC32C;color:#000">${logo('#000')}
    <h1 style="font-size:130px;margin-top:110px">${en}</h1><p class="fr" style="font-size:46px;margin-top:16px">${nbsp(fr)}</p>
    <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:28px;margin-top:auto;margin-bottom:150px">${icons.map((i) => `<div style="background:#fff;border-radius:32px;aspect-ratio:1;display:flex;align-items:center;justify-content:center"><img src="${f('assets/icons/' + i + '.png')}" style="width:74%"></div>`).join('')}</div>
    <div class="foot" style="color:#000"><span>${foot}</span><span>Swipe · Glissez →</span></div></div>`, '#FFC32C', '#000');
}
function cat(icon, en, fr, sub, subFr, n) {
  return page(`<div class="c" style="background:#000">${logo()}
    <div style="margin:auto auto 0;width:560px;height:560px;border-radius:120px;background:#FFC32C;display:flex;align-items:center;justify-content:center"><img src="${f('assets/icons/' + icon + '.png')}" style="width:76%"></div>
    <h1 style="font-size:104px;margin-top:70px;text-align:center">${en}</h1><p class="fr" style="font-size:46px;margin-top:8px;text-align:center">${fr}</p>
    <p style="font-size:34px;font-weight:700;margin-top:34px;text-align:center">${sub}</p><p class="fr" style="font-size:30px;margin-top:8px;text-align:center;margin-bottom:auto">${nbsp(subFr)}</p>
    <div class="foot"><span style="color:#FFC32C">starticks.com</span><span style="opacity:.6">${n}/4</span></div></div>`);
}
function tipShot(en, fr, sub, subFr, shot) {
  return page(`<div class="c" style="background:#000">${logo()}
    <div style="margin-top:60px"><div class="eyebrow" style="color:#FFC32C">For organizers · Organisateurs</div>
    <h1 style="font-size:88px;margin-top:24px">${en}</h1><p class="fr" style="font-size:38px;margin-top:16px">${nbsp(fr)}</p>
    <p style="font-size:30px;font-weight:700;margin-top:26px;opacity:.9">${sub}</p><p class="fr" style="font-size:26px;margin-top:6px">${nbsp(subFr)}</p></div>
    <div class="shot" style="margin-top:auto;margin-bottom:110px">${img(shot)}</div>
    <div class="foot"><span style="color:#FFC32C">organizer.starticks.com</span></div></div>`);
}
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
