// Starticks promo videos: 40 s, vertical 1080×1920, 30 fps, EN + FR, for the attendee app and for organizers.
// Every frame is drawn deterministically from time t, captured with Playwright and encoded with ffmpeg.
// Usage: node marketing/video/video.cjs [attendee|organizer] [en|fr]   (no args = all four)
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { chromium } = require('playwright');

const W = 1080, H = 1920, FPS = 30, DUR = 40;
const ROOT = path.join(__dirname, '..');
const BUILD = path.join(__dirname, 'build');
const OUT = path.join(__dirname, 'out');
const F = (p) => 'file://' + path.join(ROOT, p);
const glyph = `<svg viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#000"/><path d="M17 18h30a5 5 0 0 1 5 5v5a4 4 0 0 0 0 8v5a5 5 0 0 1-5 5H17a5 5 0 0 1-5-5v-5a4 4 0 0 0 0-8v-5a5 5 0 0 1 5-5Z" fill="#FFC32C"/><path d="M40 21.5v21" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-dasharray="0.5 4.2"/><path d="M26 22.5c.9 5.2 3.8 8.6 9 9.5-5.2.9-8.1 4.3-9 9.5-.9-5.2-3.8-8.6-9-9.5 5.2-.9 8.1-4.3 9-9.5Z" fill="#000"/><circle cx="44.5" cy="32" r="2.6" fill="#00D9C5" stroke="#000" stroke-width="1.5"/></svg>`;

// Screen crops in screenshot pixels (2880×1800): camera moves from rect a to rect b (same aspect).
const SHOT = {
  new: { a: { x: 560, y: 100, w: 2300, h: 1400 }, b: { x: 1420, y: 100, w: 1460 } },
  studio: { a: { x: 560, y: 180, w: 2300, h: 1240 }, b: { x: 1560, y: 170, w: 1300 } },
  dashboard: { a: { x: 560, y: 180, w: 2300, h: 1620 }, b: { x: 560, y: 880, w: 1300 } },
  events: { a: { x: 560, y: 150, w: 2300, h: 1620 }, b: { x: 560, y: 150, w: 1400 } },
};

const T = {
  attendee: {
    music: 'music-attendee.wav',
    en: {
      scenes: [
        { type: 'hook', from: 0, to: 4, photo: 'lights', lines: ['Nothing planned', '<em>tonight?</em>'] },
        { type: 'logo', from: 4, to: 8, pre: 'Think again.', tag: 'Find events. Get tickets.' },
        { type: 'phone', from: 8, to: 13, img: 'home', cap: 'Discover what’s on <em>near you.</em>', icons: true, bg: 'teal' },
        { type: 'phone', from: 13, to: 18, img: 'search', cap: 'Search by vibe. <em>Music, nightlife, food…</em>', bg: 'yellow' },
        { type: 'photo', from: 18, to: 22, photo: 'confetti', badge: '🔥 Selling fast', cap: 'Catch it <em>before it sells out.</em>' },
        { type: 'phone', from: 22, to: 27, img: 'checkout', cap: 'Tickets in a few taps. <em>Even as a guest.</em>', bg: 'teal' },
        { type: 'phone', from: 27, to: 32, img: 'ticket', cap: 'Your QR ticket, <em>always in your pocket.</em>', bg: 'yellow' },
        { type: 'lang', from: 32, to: 36, cap: 'In English <em>& en français.</em>', order: ['EN', 'FR'] },
        { type: 'end', from: 36, to: 40, tag: 'Find events. Get tickets.', cta: 'Download on the App Store', url: 'starticks.com', note: 'Apple and App Store are trademarks of Apple Inc. Screens show sample events.' },
      ],
    },
    fr: {
      scenes: [
        { type: 'hook', from: 0, to: 4, photo: 'lights', lines: ['Rien de prévu', '<em>ce soir ?</em>'] },
        { type: 'logo', from: 4, to: 8, pre: 'Détrompez-vous.', tag: 'Trouvez. Réservez. Sortez.' },
        { type: 'phone', from: 8, to: 13, img: 'home', cap: 'Découvrez ce qui se passe <em>près de chez vous.</em>', icons: true, bg: 'teal' },
        { type: 'phone', from: 13, to: 18, img: 'search', cap: 'Cherchez par ambiance. <em>Musique, soirées, gastronomie…</em>', bg: 'yellow' },
        { type: 'photo', from: 18, to: 22, photo: 'confetti', badge: '🔥 Ça part vite', cap: 'Réservez <em>avant que ce soit complet.</em>' },
        { type: 'phone', from: 22, to: 27, img: 'checkout', cap: 'Vos billets en quelques gestes. <em>Même sans compte.</em>', bg: 'teal' },
        { type: 'phone', from: 27, to: 32, img: 'ticket', cap: 'Votre billet QR, <em>toujours dans votre poche.</em>', bg: 'yellow' },
        { type: 'lang', from: 32, to: 36, cap: 'En français <em>& in English.</em>', order: ['FR', 'EN'] },
        { type: 'end', from: 36, to: 40, tag: 'Trouvez. Réservez. Sortez.', cta: 'Téléchargez sur l’App Store', url: 'starticks.com', note: 'Apple et App Store sont des marques d’Apple Inc. Écrans avec des événements d’exemple.' },
      ],
    },
  },
  organizer: {
    music: 'music-organizer.wav',
    en: {
      scenes: [
        { type: 'hook', from: 0, to: 4, photo: 'crowd', lines: ['Hosting an', '<em>event?</em>'] },
        { type: 'logo', from: 4, to: 8, pre: 'Sell it out with', chip: 'for organizers', tag: 'Everything from the first ticket to the last scan.' },
        { type: 'screen', from: 8, to: 13, shot: 'new', cap: 'Create your event <em>in minutes.</em>', bg: 'yellow' },
        { type: 'screen', from: 13, to: 18, shot: 'studio', cap: 'Design tickets <em>people keep.</em>', bg: 'teal' },
        { type: 'screen', from: 18, to: 23, shot: 'dashboard', cap: 'Watch your sales <em>as they happen.</em>', bg: 'yellow' },
        { type: 'phone', from: 23, to: 28, img: 'scanner', cap: 'Scan guests in, <em>one by one.</em>', bg: 'green' },
        { type: 'screen', from: 28, to: 32, shot: 'events', cap: 'Every event, <em>one dashboard.</em>', bg: 'teal' },
        { type: 'points', from: 32, to: 36, cap: 'Get paid, <em>event by event.</em>', points: ['Secure checkout by Stripe', 'Payouts after each event', 'Printed tickets for the door'] },
        { type: 'end', from: 36, to: 40, chip: 'for organizers', tag: 'Start selling today.', cta: 'organizer.starticks.com', url: 'Scan at the door with the Starticks app', note: 'Screens show sample data.' },
      ],
    },
    fr: {
      scenes: [
        { type: 'hook', from: 0, to: 4, photo: 'crowd', lines: ['Vous organisez', '<em>un événement ?</em>'] },
        { type: 'logo', from: 4, to: 8, pre: 'Faites salle comble avec', chip: 'organisateurs', tag: 'Tout, du premier billet au dernier scan.' },
        { type: 'screen', from: 8, to: 13, shot: 'new', cap: 'Créez votre événement <em>en quelques minutes.</em>', bg: 'yellow' },
        { type: 'screen', from: 13, to: 18, shot: 'studio', cap: 'Des billets <em>qu’on a envie de garder.</em>', bg: 'teal' },
        { type: 'screen', from: 18, to: 23, shot: 'dashboard', cap: 'Suivez vos ventes <em>en direct.</em>', bg: 'yellow' },
        { type: 'phone', from: 23, to: 28, img: 'scanner', cap: 'Scannez vos invités, <em>un par un.</em>', bg: 'green' },
        { type: 'screen', from: 28, to: 32, shot: 'events', cap: 'Tous vos événements, <em>au même endroit.</em>', bg: 'teal' },
        { type: 'points', from: 32, to: 36, cap: 'Soyez payé, <em>événement par événement.</em>', points: ['Paiement sécurisé par Stripe', 'Versements après chaque événement', 'Billets imprimés pour l’entrée'] },
        { type: 'end', from: 36, to: 40, chip: 'organisateurs', tag: 'Commencez à vendre aujourd’hui.', cta: 'organizer.starticks.com', url: 'Scannez à l’entrée avec l’app Starticks', note: 'Écrans avec des données d’exemple.' },
      ],
    },
  },
};

const nbsp = (v) => (typeof v === 'string' ? v.replace(/ ([?!:;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0') : Array.isArray(v) ? v.map(nbsp) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, nbsp(x)])) : v);
function html(video, lang) {
  const cfg = lang === 'fr' ? nbsp(T[video][lang]) : T[video][lang];
  const data = {
    scenes: cfg.scenes,
    shots: SHOT,
    img: {
      photo: (n) => F(`assets/photos/${n}.jpg`),
    },
  };
  const photos = Object.fromEntries(['lights', 'crowd', 'confetti', 'phone'].map((n) => [n, F(`assets/photos/${n}.jpg`)]));
  const phones = Object.fromEntries(['home', 'search', 'checkout', 'ticket', 'scanner', 'onboarding'].map((n) => [n, F(`assets/phones/${lang}-${n}.jpg`)]));
  const shots = Object.fromEntries(Object.keys(SHOT).map((n) => [n, F(`video/shots/org-${lang}-${n}.png`)]));
  const icons = ['music', 'nightlife', 'food-drink', 'performing-arts', 'sports-fitness', 'community'].map((n) => F(`assets/icons/${n}.png`));
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap');
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden;background:#000;font-family:'Plus Jakarta Sans',sans-serif;color:#fff}
.sc{position:absolute;inset:0;overflow:hidden;opacity:0}
.cap{position:absolute;left:84px;right:84px;top:250px;font-weight:800;font-size:96px;line-height:1.02;letter-spacing:-3px}
.cap em{font-style:normal;color:var(--acc,#FFC32C)}
.w{display:inline-block;will-change:transform,opacity}
.logo{display:inline-flex;align-items:center;gap:.3em;font-weight:800;letter-spacing:-.03em;line-height:1}
.logo .g{width:1.15em;height:1.15em}.logo svg{width:100%;height:100%;display:block}
.phone{position:absolute;left:50%;width:700px;margin-left:-350px;border-radius:70px 70px 0 0;overflow:hidden;border:12px solid #111;border-bottom:0;box-shadow:0 40px 120px rgba(0,0,0,.5);background:#111}
.phone img{width:100%;display:block}
.card{position:absolute;left:60px;width:960px;border-radius:36px;overflow:hidden;background:#f6f6f7;box-shadow:0 40px 120px rgba(0,0,0,.45)}
.card .bar{height:56px;background:#e9e9ec;display:flex;align-items:center;gap:12px;padding:0 24px}
.card .bar i{width:16px;height:16px;border-radius:50%;background:#c9c9cf;display:block}
.card .bar span{margin-left:16px;font-size:22px;color:#666;font-weight:600}
.card .vp{position:relative;overflow:hidden}
.card .vp img{position:absolute;left:0;top:0;transform-origin:0 0}
.pill{display:inline-block;border-radius:999px;font-weight:800}
.glow{position:absolute;border-radius:50%;filter:blur(140px)}
</style></head><body><div id="root"></div>
<script>
const D=${JSON.stringify(data.scenes)}, SHOT=${JSON.stringify(SHOT)}, P=${JSON.stringify(photos)}, PH=${JSON.stringify(phones)}, SH=${JSON.stringify(shots)}, IC=${JSON.stringify(icons)};
const G=${JSON.stringify(glyph)};
const BG={teal:'#00D9C5',yellow:'#FFC32C',green:'#0d3b2c',black:'#000'};
const FG={teal:'#000',yellow:'#000',green:'#fff',black:'#fff'};
const ACC={teal:'#fff',yellow:'#fff',green:'#00D9C5',black:'#FFC32C'};
const cl=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)), oc=(x)=>1-Math.pow(1-cl(x),3), io=(x)=>{x=cl(x);return x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2};
const back=(x)=>{x=cl(x);const c1=1.70158,c3=c1+1;return 1+c3*Math.pow(x-1,3)+c1*Math.pow(x-1,2)};
const logo=(px,color='#fff')=>'<span class="logo" style="font-size:'+px+'px;color:'+color+'"><span class="g">'+G+'</span>starticks</span>';
const words=(h)=>h.replace(/(<em>|<\\/em>)/g,' $1 ').split(/ +/).filter(Boolean).reduce((a,w)=>{if(w==='<em>'){a.em=true;return a}if(w==='</em>'){a.em=false;return a}a.out.push('<span class="w">'+(a.em?'<em>'+w+'</em>':w)+'</span>');return a},{out:[],em:false}).out.join(' ');
const root=document.getElementById('root');
D.forEach((s,i)=>{const el=document.createElement('div');el.className='sc';el.id='s'+i;let h='';
 const bg=BG[s.bg||'black'], fg=FG[s.bg||'black'];
 if(s.type==='hook'){h='<div class="bgp" style="position:absolute;inset:-60px;background:url('+P[s.photo]+') center/cover"></div><div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.2),rgba(0,0,0,.25) 40%,rgba(0,0,0,.85))"></div><div class="cap" style="top:auto;bottom:520px;font-size:132px;letter-spacing:-5px">'+s.lines.map(l=>'<div class="ln">'+l+'</div>').join('')+'</div>';}
 if(s.type==='logo'){h='<div class="glow" style="width:900px;height:900px;background:#00D9C5;left:-400px;top:900px;opacity:.45"></div><div class="glow" style="width:800px;height:800px;background:#FFC32C;right:-380px;top:100px;opacity:.35"></div><div class="pre" style="position:absolute;left:0;right:0;top:640px;text-align:center;font-weight:800;font-size:78px;letter-spacing:-2px">'+s.pre+'</div><div class="lg" style="position:absolute;left:0;right:0;top:820px;text-align:center">'+logo(150)+'</div>'+(s.chip?'<div class="chip" style="position:absolute;left:0;right:0;top:1030px;text-align:center"><span class="pill" style="background:#FFC32C;color:#000;font-size:44px;padding:14px 36px">'+s.chip+'</span></div>':'')+'<div class="tag" style="position:absolute;left:120px;right:120px;top:'+(s.chip?1160:1040)+'px;text-align:center;font-weight:700;font-size:48px;line-height:1.25;color:#00D9C5">'+s.tag+'</div>';}
 if(s.type==='phone'){h='<div style="position:absolute;inset:0;background:'+bg+'"></div><div class="cap" style="color:'+fg+';--acc:'+ACC[s.bg]+'">'+words(s.cap)+'</div><div class="phone" style="top:760px"><img src="'+PH[s.img]+'"></div>'+(s.icons?IC.map((u,k)=>'<img class="ic" src="'+u+'" style="position:absolute;width:170px;filter:drop-shadow(0 20px 30px rgba(0,0,0,.3))">').join(''):'');}
 if(s.type==='screen'){const r=SHOT[s.shot].a, ch=Math.round(960*r.h/r.w);h='<div style="position:absolute;inset:0;background:'+bg+'"></div><div class="cap" style="color:'+fg+';--acc:'+ACC[s.bg]+'">'+words(s.cap)+'</div><div class="card" style="top:'+(1180-ch/2)+'px"><div class="bar"><i></i><i></i><i></i><span>organizer.starticks.com</span></div><div class="vp" style="height:'+ch+'px"><img src="'+SH[s.shot]+'"></div></div>';}
 if(s.type==='photo'){h='<div class="bgp" style="position:absolute;inset:-60px;background:url('+P[s.photo]+') center/cover"></div><div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.7),rgba(0,0,0,.1) 45%,rgba(0,0,0,.75))"></div><div class="cap">'+words(s.cap)+'</div><div class="badge" style="position:absolute;left:84px;top:1200px"><span class="pill" style="background:#fff;color:#000;font-size:64px;padding:22px 48px">'+s.badge+'</span></div>';}
 if(s.type==='lang'){h='<div class="glow" style="width:900px;height:900px;background:#2b59ff;left:-420px;top:900px;opacity:.4"></div><div class="glow" style="width:900px;height:900px;background:#e23a3a;right:-420px;top:1000px;opacity:.35"></div><div class="cap" style="--acc:#00D9C5">'+words(s.cap)+'</div><div style="position:absolute;left:50%;top:1050px;transform:translateX(-50%);display:flex;background:#1c1c1f;border-radius:999px;padding:16px;font-weight:800;font-size:96px"><div class="knob" style="position:absolute;top:16px;left:16px;width:260px;height:150px;border-radius:999px;background:#00D9C5"></div>'+s.order.map((x,k)=>'<span class="opt" style="position:relative;width:260px;height:150px;display:grid;place-items:center">'+x+'</span>').join('')+'</div>';}
 if(s.type==='points'){h='<div style="position:absolute;inset:0;background:#000"></div><div class="glow" style="width:900px;height:900px;background:#00D9C5;right:-450px;top:1100px;opacity:.35"></div><div class="cap" style="--acc:#FFC32C">'+words(s.cap)+'</div><div style="position:absolute;left:84px;right:84px;top:900px;display:grid;gap:40px">'+s.points.map(p=>'<div class="pt" style="display:flex;align-items:center;gap:32px;font-weight:700;font-size:56px;background:#151518;border-radius:32px;padding:36px 40px"><span style="flex:none;width:72px;height:72px;border-radius:50%;background:#FFC32C;display:grid;place-items:center"><svg viewBox="0 0 24 24" width="44" height="44"><path d="M6 12.5l4 4 8-9" fill="none" stroke="#000" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>'+p+'</div>').join('')+'</div>';}
 if(s.type==='end'){h='<div style="position:absolute;inset:0;background:#FFC32C"></div><div class="lg" style="position:absolute;left:0;right:0;top:600px;text-align:center">'+logo(150,'#000')+'</div>'+(s.chip?'<div class="chip" style="position:absolute;left:0;right:0;top:800px;text-align:center"><span class="pill" style="background:#000;color:#FFC32C;font-size:44px;padding:14px 36px">'+s.chip+'</span></div>':'')+'<div class="tag" style="position:absolute;left:80px;right:80px;top:'+(s.chip?930:850)+'px;text-align:center;font-weight:800;font-size:92px;line-height:1.02;letter-spacing:-3px;color:#000">'+s.tag+'</div><div class="cta" style="position:absolute;left:0;right:0;top:1220px;text-align:center"><span class="pill" style="background:#000;color:#fff;font-size:52px;padding:30px 56px">'+s.cta+'</span></div><div class="url" style="position:absolute;left:80px;right:80px;top:1390px;text-align:center;font-weight:700;font-size:44px;color:#000">'+s.url+'</div><div class="note" style="position:absolute;left:100px;right:100px;bottom:120px;text-align:center;font-size:22px;color:rgba(0,0,0,.6);font-weight:500">'+s.note+'</div>';}
 el.innerHTML=h;root.appendChild(el);});

function reveal(sc,t,start){sc.querySelectorAll('.w').forEach((w,k)=>{const p=oc((t-start-k*0.07)/0.45);w.style.opacity=p;w.style.transform='translateY('+((1-p)*60)+'px)';});}
function kb(img,a,b,p,cw,ch){const asp=a.w/a.h;const r={x:a.x+(b.x-a.x)*p,y:a.y+(b.y-a.y)*p,w:a.w+(b.w-a.w)*p};const s=cw/r.w;img.style.transform='translate('+(-r.x*s)+'px,'+(-r.y*s)+'px) scale('+s+')';}
window.seek=(t)=>{D.forEach((s,i)=>{const sc=document.getElementById('s'+i);const lt=t-s.from,dur=s.to-s.from;
  const inP=s.from===0?1:oc(lt/0.35), outP=i===D.length-1?1:1-cl((t-(s.to-0.25))/0.25);
  const vis=t>=s.from-0.01&&t<s.to+0.01; sc.style.opacity=vis?Math.min(inP,outP):0; if(!vis)return;
  // whole-scene push in
  sc.style.transform='scale('+(1+0.04*(1-inP))+')';
  const pr=cl(lt/dur);
  sc.querySelectorAll('.bgp').forEach(b=>b.style.transform='scale('+(1.04+0.12*pr)+') translateY('+(-20*pr)+'px)');
  if(s.type==='hook'){sc.querySelectorAll('.ln').forEach((l,k)=>{const p=back((lt-0.25-k*0.55)/0.5);l.style.opacity=cl((lt-0.25-k*0.55)/0.25);l.style.transform='translateY('+((1-p)*90)+'px) scale('+(0.92+0.08*p)+')';});}
  if(s.type==='logo'){const pre=sc.querySelector('.pre'),lg=sc.querySelector('.lg'),tg=sc.querySelector('.tag'),cp=sc.querySelector('.chip');pre.style.opacity=oc(lt/0.4);pre.style.transform='translateY('+(1-oc(lt/0.4))*40+'px)';const lp=back((lt-0.5)/0.6);lg.style.opacity=cl((lt-0.5)/0.3);lg.style.transform='scale('+(0.6+0.4*lp)+')';if(cp){const c=back((lt-1.0)/0.5);cp.style.opacity=cl((lt-1.0)/0.3);cp.style.transform='scale('+(0.5+0.5*c)+')';}tg.style.opacity=oc((lt-1.4)/0.5);tg.style.transform='translateY('+(1-oc((lt-1.4)/0.5))*30+'px)';}
  if(s.type==='phone'){reveal(sc,lt,0.15);const ph=sc.querySelector('.phone');const p=oc((lt-0.1)/0.8);ph.style.transform='translateY('+((1-p)*900+(-60*pr))+'px) rotate('+((1-p)*4)+'deg)';
    sc.querySelectorAll('.ic').forEach((ic,k)=>{const pos=[[40,900],[870,960],[30,1300],[880,1380],[60,1680],[860,1740]][k];const q=back((lt-0.6-k*0.12)/0.5);ic.style.left=pos[0]+'px';ic.style.top=(pos[1]+Math.sin(t*2+k)*14)+'px';ic.style.opacity=cl((lt-0.6-k*0.12)/0.2);ic.style.transform='scale('+q+') rotate('+((k%2?1:-1)*8)+'deg)';});}
  if(s.type==='screen'){reveal(sc,lt,0.15);const c=sc.querySelector('.card');const p=oc((lt-0.1)/0.7);c.style.transform='translateY('+((1-p)*700)+'px) scale('+(0.9+0.1*p)+')';const sh=SHOT[s.shot];const a=sh.a,b=Object.assign({},sh.b);b.h=b.w*a.h/a.w;const img=c.querySelector('img');const ch=Math.round(960*a.h/a.w);kb(img,a,b,io((lt-1.2)/(dur-1.6)),960,ch);}
  if(s.type==='photo'){reveal(sc,lt,0.15);const bd=sc.querySelector('.badge');const q=back((lt-0.9)/0.5);bd.style.opacity=cl((lt-0.9)/0.2);bd.style.transform='scale('+q+') rotate('+(-3*q)+'deg)';}
  if(s.type==='lang'){reveal(sc,lt,0.15);const k=sc.querySelector('.knob');const p=io((lt-1.6)/0.5);k.style.transform='translateX('+(p*260)+'px)';sc.querySelectorAll('.opt').forEach((o,j)=>{o.style.color=(j===0?(p<.5):(p>=.5))?'#000':'#888';});}
  if(s.type==='points'){reveal(sc,lt,0.15);sc.querySelectorAll('.pt').forEach((x,k)=>{const q=oc((lt-0.7-k*0.35)/0.5);x.style.opacity=q;x.style.transform='translateX('+((1-q)*-120)+'px)';});}
  if(s.type==='end'){const lg=sc.querySelector('.lg');const lp=back(lt/0.6);lg.style.transform='scale('+(0.6+0.4*lp)+')';lg.style.opacity=cl(lt/0.3);const cp=sc.querySelector('.chip');if(cp){cp.style.opacity=cl((lt-0.4)/0.3);}
    ['tag','cta','url','note'].forEach((c,k)=>{const e=sc.querySelector('.'+c);const q=oc((lt-0.5-k*0.25)/0.5);e.style.opacity=q;e.style.transform='translateY('+((1-q)*40)+'px)';});
    const cta=sc.querySelector('.cta .pill');cta.style.transform='scale('+(1+0.03*Math.sin((lt)*6))+')';}
 });};
</script></body></html>`;
}

async function renderOne(browser, video, lang) {
  fs.mkdirSync(BUILD, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(BUILD, `${video}-${lang}.html`);
  fs.writeFileSync(file, html(video, lang));
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto('file://' + file, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  const out = path.join(OUT, `starticks-${video}-${lang}-40s-9x16.mp4`);
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-i', path.join(BUILD, T[video].music),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const frames = FPS * DUR;
  for (let f = 0; f < frames; f++) {
    await page.evaluate((t) => window.seek(t), f / FPS);
    const buf = await page.screenshot({ type: 'jpeg', quality: 92 });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % 300 === 0) console.log(video, lang, `${Math.round((f / frames) * 100)}%`);
  }
  ff.stdin.end();
  await new Promise((r, j) => ff.on('close', (c) => (c === 0 ? r() : j(new Error('ffmpeg ' + c)))));
  await page.close();
  console.log('✓', out);
  return out;
}

module.exports = { html, T };
if (require.main === module) {
  (async () => {
    const [v, l] = process.argv.slice(2);
    const jobs = [];
    for (const video of v ? [v] : ['attendee', 'organizer']) for (const lang of l ? [l] : ['en', 'fr']) jobs.push([video, lang]);
    const browser = await chromium.launch();
    if (process.argv.includes('--stills')) {
      for (const [video, lang] of jobs) {
        const file = path.join(BUILD, `${video}-${lang}.html`);
        fs.mkdirSync(BUILD, { recursive: true });
        fs.writeFileSync(file, html(video, lang));
        const page = await browser.newPage({ viewport: { width: W, height: H } });
        await page.goto('file://' + file, { waitUntil: 'networkidle' });
        await page.evaluate(() => document.fonts.ready);
        for (const s of T[video][lang].scenes) {
          await page.evaluate((t) => window.seek(t), Math.min(s.to - 0.4, s.from + 2.6));
          await page.screenshot({ path: path.join(BUILD, `still-${video}-${lang}-${String(s.from).padStart(2, '0')}.jpg`), type: 'jpeg', quality: 80 });
        }
        await page.close();
      }
    } else {
      await Promise.all(jobs.map(([video, lang]) => renderOne(browser, video, lang)));
    }
    await browser.close();
  })().catch((e) => { console.error(e); process.exit(1); });
}
