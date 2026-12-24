// Builds CALENDAR.md and calendar.csv from posts.cjs, and checks every media file exists.
const fs = require('fs');
const path = require('path');
const posts = require('./posts.cjs');

const dir = __dirname;
// French typography: non-breaking space before ? ! : ; » and after «.
const nbsp = (s) => s.replace(/ ([?!:;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
const caption = (p) => `${p.en}\n\n🇫🇷 ${nbsp(p.fr)}\n\n${p.tags}`;
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

const missing = posts.flatMap((p) => p.media.filter((m) => !fs.existsSync(path.join(dir, m))));
if (missing.length) { console.error('Missing media:\n' + missing.join('\n')); process.exit(1); }

let md = `# Starticks Facebook calendar (12 weeks)\n\n`;
md += `${posts.length} posts, about 3 a week. Every caption is in English and then French. Times are New York time.\n\n`;
md += `- **Weeks 1–4** use the flyers: each photo post carries the English and the French version. **Weeks 5–12** use new bilingual graphics (\`graphics.cjs\`), some as swipeable multi-photo posts.\n`;
md += `- **Videos** are the 40-second promos (weeks 1–4) and 15-second cuts (weeks 5–8), vertical 9:16.\n`;
md += `- **Why these times:** 11:00–12:00 on weekdays catches organizers at work. 19:00 catches people planning their night out.\n`;
md += `- To schedule by hand: Meta Business Suite → Planner → Create post → add media, paste the caption, then click Schedule.\n\n`;
md += `| # | Date | Time | Type | For | Media |\n|---|---|---|---|---|---|\n`;
for (const p of posts) md += `| ${p.id} | ${day(p.date)} | ${p.time} | ${p.type === 'reel' ? 'Video' : p.media.length + (p.media.length > 1 ? ' photos' : ' photo')} | ${p.audience} | ${p.media.map((m) => path.basename(m)).join(', ')} |\n`;
md += `\n## Captions (copy and paste)\n`;
for (const p of posts) md += `\n### ${p.id}. ${day(p.date)}, ${p.time}: ${p.audience}\n\n\`\`\`\n${caption(p)}\n\`\`\`\n`;
md += `\n## After posting\n\n- Reply to every comment within a day, in the language it was written in.\n- Pin post 1 to the top of the Page.\n- After 2 weeks, compare reach and clicks: photo against Reel, 11:00 against 19:00, English-led against French-led. Do more of what wins.\n`;
fs.writeFileSync(path.join(dir, 'CALENDAR.md'), md);

const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
const csv = ['id,date,time_new_york,type,audience,media,caption', ...posts.map((p) => [p.id, p.date, p.time, p.type, p.audience, p.media.map((m) => path.basename(m)).join(' | '), caption(p)].map(q).join(','))].join('\n');
fs.writeFileSync(path.join(dir, 'calendar.csv'), csv + '\n');
console.log(`OK: ${posts.length} posts, all media present`);
