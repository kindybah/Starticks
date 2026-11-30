/**
 * Mobile translation check: every English key exists in French, placeholders match, and plurals come in pairs.
 *
 *   pnpm -C apps/mobile check:i18n
 *
 * (runs with tsx from the workspace; exits 1 on any problem)
 */
import { missingKeys, type Dictionaries } from '@starticks/shared';
import { en } from '../src/i18n/en';
import { fr } from '../src/i18n/fr';

const dicts: Dictionaries = { en, fr };
const problems: string[] = [];

const missing = missingKeys(dicts, 'fr');
if (missing.length) problems.push(`Missing in fr (${missing.length}): ${missing.join(', ')}`);

const extra = Object.keys(fr).filter((k) => !(k in en));
if (extra.length) problems.push(`Keys in fr that English doesn't have: ${extra.join(', ')}`);

const vars = (s: string, dropCount = false) =>
  [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))]
    .filter((n) => !dropCount || n !== 'count')
    .sort()
    .join(',');
for (const [k, v] of Object.entries(en)) {
  const f = (fr as Record<string, string>)[k];
  if (f === undefined) continue;
  if (!f.trim()) problems.push(`Empty French string: ${k}`);
  // French may drop {count} in a singular form ("Plus que {count} place" keeps it; that's fine either way).
  if (vars(v, true) !== vars(f, true)) problems.push(`Placeholders differ for ${k}: en {${vars(v)}} vs fr {${vars(f)}}`);
}

for (const k of Object.keys(en)) {
  const m = /^(.*)_(one|other)$/.exec(k);
  if (m && !(`${m[1]}_${m[2] === 'one' ? 'other' : 'one'}` in en)) problems.push(`Plural pair incomplete: ${k}`);
}

if (problems.length) {
  console.error(`✗ Mobile i18n check failed:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`✓ Mobile i18n: ${Object.keys(en).length} keys, French complete (missingKeys(dicts, 'fr') is empty).`);
