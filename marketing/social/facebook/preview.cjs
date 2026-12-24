// Builds an HTML preview of every calendar post: node preview.cjs OUT_DIR [scheduled ids, comma-separated]
// Images are downscaled into OUT_DIR/img; videos get a poster frame.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const posts = require('./posts.cjs');
const OUT = path.resolve(process.argv[2] || 'preview');
const SCHED = new Set((process.argv[3] || '').split(',').filter(Boolean).map(Number));
fs.mkdirSync(path.join(OUT, 'img'), { recursive: true });
const thumb = (m) => {
  const src = path.resolve(__dirname, m), name = path.basename(m).replace(/\.mp4$/, '.jpg'), dst = path.join(OUT, 'img', name);
  if (!fs.existsSync(dst)) {
    if (m.endsWith('.mp4')) execFileSync('ffmpeg', ['-nostdin', '-y', '-loglevel', 'error', '-ss', '2', '-i', src, '-frames:v', '1', '-vf', 'scale=540:-1', '-q:v', '4', dst]);
    else execFileSync('convert', [src, '-resize', '540x', '-quality', '80', dst]);
  }
  return name;
};
const nbsp = (s) => s.replace(/ ([?!:;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const auto = (d) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - 28); return x.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); };
const wk = (d) => Math.floor((new Date(`${d}T12:00:00Z`) - new Date('2026-12-28T00:00:00Z')) / 6048e5) + 1;
const glyph = `<svg viewBox="0 0 64 64" width="40" height="40" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#000"/><path d="M17 18h30a5 5 0 0 1 5 5v5a4 4 0 0 0 0 8v5a5 5 0 0 1-5 5H17a5 5 0 0 1-5-5v-5a4 4 0 0 0 0-8v-5a5 5 0 0 1 5-5Z" fill="#FFC32C"/><path d="M26 22.5c.9 5.2 3.8 8.6 9 9.5-5.2.9-8.1 4.3-9 9.5-.9-5.2-3.8-8.6-9-9.5 5.2-.9 8.1-4.3 9-9.5Z" fill="#000"/><circle cx="44.5" cy="32" r="2.6" fill="#00D9C5" stroke="#000" stroke-width="1.5"/></svg>`;
const weeks = {};
for (const p of posts) (weeks[wk(p.date)] ??= []).push(p);
const card = (p) => {
  const imgs = p.media.map((m) => `<div class="sl">${p.type === 'reel' ? '<span class="play">▶ Video</span>' : ''}<img src="img/${esc(thumb(m))}" alt="" loading="lazy"></div>`).join('');
  const ok = SCHED.has(p.id);
  return `<article class="post" id="post-${p.id}"><header><span class="av">${glyph}</span><div><b>Starticks</b><small>${esc(fmt(p.date))} · ${p.time} New York</small></div>
  <span class="st ${ok ? 'ok' : 'wait'}">${ok ? 'Scheduled on Facebook' : 'Auto-schedules ' + auto(p.date)}</span></header>
  <p class="cap">${esc(p.en)}</p><p class="cap fr">🇫🇷 ${esc(nbsp(p.fr))}</p><p class="tags">${esc(p.tags)}</p>
  <div class="media">${imgs}</div>${p.media.length > 1 ? `<p class="hint">${p.media.length} photos · swipe →</p>` : ''}
  <footer><span>#${p.id}</span><span>${esc(p.audience)}</span><span>${p.type === 'reel' ? 'Video' : p.media.length + ' photo' + (p.media.length > 1 ? 's' : '')}</span></footer></article>`;
};
const n = posts.length, s = posts.filter((p) => SCHED.has(p.id)).length;
const first = fmt(posts[0].date).replace(/^\w+, /, ''), last = fmt(posts.at(-1).date).replace(/^\w+, /, '');
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Starticks Facebook posts</title>
<meta name="claude:search" content="A preview of a three-month Facebook posting calendar for an event ticketing app, shown as a feed of post cards with images, bilingual English and French captions, dates and scheduling status. Bold yellow and black brand look, like a social media content planner.">
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap" rel="stylesheet">
<style>
:root{color-scheme:light dark;--bg:light-dark(#f4f2ec,#0c0c0c);--card:light-dark(#fff,#181818);--ink:light-dark(#111,#f2f2f2);--mut:light-dark(#666,#9a9a9a);--line:light-dark(#e6e2d8,#2a2a2a)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 'Plus Jakarta Sans',system-ui,sans-serif;overflow-x:clip}
.hero{background:#FFC32C;color:#000;padding:40px 20px 28px}.wrap{max-width:1240px;margin:0 auto;padding:0 20px}.hero .wrap{padding:0}
.brand{display:flex;align-items:center;gap:10px;font-weight:800;font-size:22px;letter-spacing:-.02em}
h1{font-size:clamp(32px,5vw,50px);line-height:1.05;letter-spacing:-.035em;margin:18px 0 10px;max-width:900px}.hero p{margin:0;max-width:720px;font-weight:500}
.kpis{display:flex;flex-wrap:wrap;gap:12px;margin-top:22px}.kpi{background:#000;color:#fff;border-radius:14px;padding:12px 18px}.kpi b{display:block;font-size:28px;line-height:1.1;color:#FFC32C}.kpi span{font-size:14px}
nav{position:sticky;top:0;z-index:5;background:#000;display:flex;gap:6px;overflow-x:auto;padding:10px 20px}
nav a{flex:none;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:8px 14px;border-radius:999px;background:#1f1f1f}nav a:hover,nav a:focus-visible{background:#FFC32C;color:#000}
html{scroll-padding-top:64px}section{padding:28px 0 8px}h2{font-size:26px;letter-spacing:-.02em;margin:0 0 16px}h2 span{font-size:15px;color:var(--mut);font-weight:600;margin-left:8px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));gap:18px;align-items:start}
.post{background:var(--card);border:1px solid var(--line);border-radius:16px;overflow:hidden}
.post header{display:flex;align-items:center;gap:10px;padding:14px 14px 6px;flex-wrap:wrap}.av{flex:none;display:flex}.post header b{display:block;font-size:15px}.post header small{color:var(--mut);font-size:13px}
.st{margin-left:auto;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px}.st.ok{background:#d9f7f3;color:#00594f}.st.wait{background:light-dark(#fff3cf,#3a2f0f);color:light-dark(#7a5a00,#ffd36a)}
.cap{margin:6px 14px 0;font-size:15px}.cap.fr{color:var(--mut)}.tags{margin:6px 14px 10px;font-size:14px;color:#1d6fe0}
.media{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;background:#000}.sl{flex:0 0 100%;scroll-snap-align:start;position:relative}.sl img{display:block;width:100%;aspect-ratio:4/5;object-fit:cover}
.sl img[src*="9x16"]{aspect-ratio:9/16}.play{position:absolute;left:12px;top:12px;background:#000;color:#FFC32C;font-weight:800;font-size:13px;padding:6px 12px;border-radius:999px}
.hint{margin:8px 14px 0;font-size:13px;color:var(--mut)}.post footer{display:flex;gap:14px;padding:10px 14px 14px;font-size:13px;color:var(--mut);font-weight:600}.note{color:var(--mut);font-size:14px;padding:24px 0 40px}
</style></head><body>
<div class="hero"><div class="wrap"><div class="brand">${glyph}starticks</div>
<h1>${n} posts for the Starticks Facebook Page, ${first} to ${last}</h1>
<p>Three posts a week, captions in English then French. Weeks 1–4 use the flyers and 40-second videos; later weeks use new bilingual graphics and 15-second cuts.</p>
<div class="kpis"><div class="kpi"><b>${s}</b><span>scheduled on Facebook now</span></div><div class="kpi"><b>${n - s}</b><span>auto-schedule 28 days ahead</span></div><div class="kpi"><b>Daily</b><span>comment check, 1:41 pm ET</span></div></div></div></div>
<nav>${Object.keys(weeks).map((w) => `<a href="#week-${w}">Week ${w}</a>`).join('')}</nav>
<main class="wrap">${Object.entries(weeks).map(([w, ps]) => `<section id="week-${w}"><h2>Week ${w} <span>${esc(fmt(ps[0].date))} – ${esc(fmt(ps.at(-1).date))}</span></h2><div class="grid">${ps.map(card).join('')}</div></section>`).join('')}
<p class="note">App screens in the graphics show sample events. Times are New York time.</p></main></body></html>`;
fs.writeFileSync(path.join(OUT, 'index.html'), html);
console.log(`OK: ${n} posts, ${s} scheduled → ${OUT}`);
