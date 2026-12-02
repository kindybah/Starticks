import { useEffect, useState } from 'react';
import { DEFAULT_FINANCE, type FinanceSettings, type PublicEvent, type PublicPricing, type SiteSettings } from '@starticks/shared';
import { api } from './api';

export interface SiteData {
  settings: SiteSettings;
  featured: PublicEvent[];
  pricing?: PublicPricing;
  payments?: 'test' | 'live' | 'off';
}

let cache: Promise<SiteData> | null = null;

/** One shared /site request per page load (home hero, announcement bar and checkout all read it). */
export function loadSite(force = false): Promise<SiteData> {
  if (!cache || force) {
    cache = (api.site() as Promise<SiteData>).catch((err) => {
      cache = null; // let the next caller retry
      throw err;
    });
  }
  return cache;
}

export function useSite() {
  const [data, setData] = useState<SiteData | null>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    let live = true;
    loadSite().then(
      (d) => live && setData(d),
      (e: Error) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, []);
  return { data, error, loading: !data && !error };
}

/** Fee/tax settings for checkout maths (falls back to the platform defaults until /site answers). */
export function financeFrom(pricing?: PublicPricing): FinanceSettings {
  return { ...DEFAULT_FINANCE, ...(pricing ?? {}) };
}

/** Fee settings for price labels (all-in USD prices); the platform defaults until /site answers. */
export function useFinance(): FinanceSettings {
  return financeFrom(useSite().data?.pricing);
}
