import { afterEach, describe, expect, it } from 'vitest';
import { makeT, pluralForm } from '@starticks/shared';

/**
 * The iOS/Android app runs on Hermes, which has no Intl.PluralRules. Translation must work without it
 * (its absence crashed the app on launch in 1.0.1 build 7).
 */
describe('translations without Intl.PluralRules (Hermes)', () => {
  const original = Intl.PluralRules;
  afterEach(() => {
    (Intl as { PluralRules?: unknown }).PluralRules = original;
  });

  it('translates and pluralises in English and French', () => {
    (Intl as { PluralRules?: unknown }).PluralRules = undefined;
    const dicts = {
      en: { hi: 'Hello {name}', events_one: '{count} event', events_other: '{count} events' },
      fr: { hi: 'Bonjour {name}', events_one: '{count} événement', events_other: '{count} événements' },
    };
    const en = makeT('en', dicts);
    const fr = makeT('fr', dicts);
    expect(en('hi', { name: 'Ada' })).toBe('Hello Ada');
    expect([0, 1, 2].map((count) => en('events', { count }))).toEqual(['0 events', '1 event', '2 events']);
    expect([0, 1, 2].map((count) => fr('events', { count }))).toEqual(['0 événement', '1 événement', '2 événements']);
    expect(fr('missing.key')).toBe('missing.key');
  });

  it('matches CLDR plural categories', () => {
    for (const n of [0, 1, 1.5, 2, 5, 21, 100]) {
      expect(pluralForm('en', n)).toBe(new original('en-US').select(n) === 'one' ? 'one' : 'other');
      expect(pluralForm('fr', n)).toBe(new original('fr-FR').select(n) === 'one' ? 'one' : 'other');
    }
  });
});
