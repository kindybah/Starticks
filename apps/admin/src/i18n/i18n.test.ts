import { describe, expect, it } from 'vitest';
import { missingKeys } from '@starticks/shared';
import { dicts } from './index';
import { en } from './en';
import { fr } from './fr';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('admin i18n', () => {
  it('has a French message for every English key', () => {
    expect(missingKeys(dicts, 'fr')).toEqual([]);
  });

  it('has no French keys that English lacks', () => {
    expect(Object.keys(fr).filter((k) => !(k in en))).toEqual([]);
  });

  it('keeps the same {placeholders} in both languages', () => {
    const fen = en as Record<string, string>;
    const bad = Object.keys(fen).filter((k) => fr[k] !== undefined && placeholders(fen[k]!).join() !== placeholders(fr[k]!).join());
    expect(bad).toEqual([]);
  });

});
