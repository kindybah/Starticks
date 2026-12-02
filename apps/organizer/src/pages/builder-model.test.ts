import { describe, expect, it } from 'vitest';
import type { PublicEvent } from '@starticks/shared';
import { emptyDraft, fromEvent, newEventDefaults, regionOf, toPayload, validate, withCountry, withCurrency } from './builder-model';

describe('builder country & currency', () => {
  it('guesses the country from the browser language', () => {
    expect(regionOf('fr-GN')).toBe('GN');
    expect(regionOf('en_US')).toBe('US');
    expect(regionOf('zh-Hant-TW')).toBe('TW');
    expect(newEventDefaults(undefined, ['fr-GN'])).toEqual({ country: 'GN', currency: 'GNF', currencyManual: false });
    expect(newEventDefaults(undefined, [])).toEqual({ country: '', currency: 'USD', currencyManual: false });
  });

  it('prefers the organizer profile defaults', () => {
    expect(newEventDefaults({ country: 'sn' }, ['en-US'])).toEqual({ country: 'SN', currency: 'XOF', currencyManual: false });
    expect(newEventDefaults({ country: 'GN', currency: 'USD' }, [])).toEqual({ country: 'GN', currency: 'USD', currencyManual: true });
  });

  it('follows the country until the currency is picked by hand', () => {
    let d = emptyDraft({ country: 'US', currency: 'USD', currencyManual: false });
    d = { ...d, ...withCountry(d, 'GN') };
    expect(d.currency).toBe('GNF');
    expect(d.tiers[0]!.price).toBe(''); // the untouched "25" default is dropped for a zero-decimal currency
    d = { ...d, ...withCurrency(d, 'EUR') };
    d = { ...d, ...withCountry(d, 'JP') };
    expect([d.country, d.currency]).toEqual(['JP', 'EUR']);
  });

  it('converts prices with the currency decimals', () => {
    const d = emptyDraft({ country: 'GN', currency: 'GNF', currencyManual: false });
    d.title = 'Concert';
    d.category = 'music';
    d.venue = { name: 'Palais du Peuple', address: '', city: 'Conakry', country: '' };
    d.tiers[0]!.price = '50 000';
    const p = toPayload(d);
    expect(p.tiers[0]!.price).toBe(50000);
    expect(p.country).toBe('GN');
    expect(p.venue?.country).toBe('Guinea');
    const e = { ...d, tiers: [{ ...d.tiers[0], price: 1250, sold: 0, position: 0, capacity: 1, maxPerOrder: 1 }], currency: 'EUR', country: 'FR', startsAt: '2030-01-01T19:00:00Z', endsAt: '2030-01-01T22:00:00Z', timezone: 'UTC' } as unknown as PublicEvent;
    expect(fromEvent(e).tiers[0]!.price).toBe('12.50');
  });

  it('blocks paid tickets in a currency cards cannot charge', () => {
    const d = emptyDraft({ country: 'IR', currency: 'IRR', currencyManual: false });
    d.tiers[0]!.price = '100';
    expect(validate(d).currency).toBeTruthy();
    d.tiers[0]!.free = true;
    expect(validate(d).currency).toBeUndefined();
  });
});

describe('builder US sales tax address', () => {
  const usd = () => {
    const d = emptyDraft({ country: 'US', currency: 'USD', currencyManual: false });
    d.venue = { name: 'Mohawk Hall', address: '912 Red River St', city: 'Austin', country: '' };
    return d;
  };

  it('requires the state and ZIP for paid USD in-person events', () => {
    const d = usd();
    expect(validate(d)['venue.region']).toBeTruthy();
    expect(validate(d)['venue.postalCode']).toBeTruthy();
    d.venue.region = 'TX';
    d.venue.postalCode = '787';
    expect(validate(d)['venue.region']).toBeUndefined();
    expect(validate(d)['venue.postalCode']).toBeTruthy();
    d.venue.postalCode = '78701';
    expect(validate(d)['venue.postalCode']).toBeUndefined();
    const p = toPayload(d);
    expect([p.venue?.region, p.venue?.postalCode, p.country]).toEqual(['TX', '78701', 'US']);
  });

  it('needs a US venue for paid USD tickets, but not for free or online events', () => {
    const d = { ...usd(), country: 'CA' };
    expect(validate(d).country).toBeTruthy();
    d.tiers[0]!.free = true;
    expect(validate(d).country).toBeUndefined();
    expect(validate(d)['venue.postalCode']).toBeUndefined();
    expect(validate({ ...usd(), format: 'online', onlineUrl: 'https://example.com/live' })['venue.region']).toBeUndefined();
  });
});
