// Dictionary checks for the customer site, run with Node's built-in test runner (`pnpm -C apps/web test`).
// Node strips the TypeScript types from the dictionaries and the shared i18n core, so no extra tooling is needed.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { en } = await import('../src/i18n/en.ts');
const { fr } = await import('../src/i18n/fr.ts');
const { missingKeys, makeT } = await import(new URL('./i18n.ts', import.meta.resolve('@starticks/shared')).href);
const dicts = { en, fr };

const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('French has every English key', () => {
  assert.deepEqual(missingKeys(dicts, 'fr'), []);
});

test('French has no keys English lacks', () => {
  assert.deepEqual(Object.keys(fr).filter((k) => !(k in en)), []);
});

test('no empty messages', () => {
  for (const [lang, d] of Object.entries(dicts)) for (const [k, v] of Object.entries(d)) assert.ok(v.trim(), `${lang}:${k} is empty`);
});

test('translations keep the same placeholders', () => {
  for (const k of Object.keys(en)) {
    const base = k.replace(/_(one|other)$/, '');
    // Singular forms may drop {count}/{n} ("Voir l’événement").
    const optional = k.endsWith('_one') ? new Set(['count', 'n']) : new Set();
    const want = placeholders(en[k]).filter((p) => !optional.has(p));
    const got = placeholders(fr[k]).filter((p) => !optional.has(p));
    assert.deepEqual(got, want, `placeholders differ for ${base} (${k})`);
  }
});

test('plural keys come in pairs', () => {
  for (const d of [en, fr])
    for (const k of Object.keys(d)) {
      const m = k.match(/^(.*)_(one|other)$/);
      if (m) assert.ok(`${m[1]}_one` in d && `${m[1]}_other` in d, `${k} needs both _one and _other`);
    }
});

test('plurals and interpolation resolve', () => {
  const t = makeT('fr', dicts);
  assert.equal(t('search.count', { count: 1 }), '1 événement');
  assert.equal(t('search.count', { count: 3 }), '3 événements');
  assert.equal(makeT('en', dicts)('sell.left', { count: 2 }), 'Only 2 left');
});
