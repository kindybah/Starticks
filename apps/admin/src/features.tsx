import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { FeatureFlags } from '@starticks/shared';
import { Icon } from '@starticks/ui';
import { api } from './api';
import { t } from './i18n';

interface FeaturesState {
  /** Current feature switches. null until the first load. */
  flags: FeatureFlags | null;
  error: Error | null;
  reload: () => Promise<void>;
  /** Replaces the local copy (optimistic updates and server responses). */
  setFlags: (f: FeatureFlags | ((prev: FeatureFlags | null) => FeatureFlags | null)) => void;
}

const Ctx = createContext<FeaturesState>(null!);
export const useFeatures = () => useContext(Ctx);

/** Other admins can change switches too, so refresh now and then. */
const POLL_MS = 60_000;

/** Feature switches for the whole console (Settings → Features and the maintenance banner). */
export function FeaturesProvider({ children }: { children: ReactNode }) {
  const [flags, setFlags] = useState<FeatureFlags | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const reload = useCallback(async () => {
    try {
      setFlags(await api.admin.features());
      setError(null);
    } catch (e) {
      setError(e as Error);
    }
  }, []);
  useEffect(() => {
    void reload();
    const id = setInterval(() => void reload(), POLL_MS);
    return () => clearInterval(id);
  }, [reload]);
  return <Ctx.Provider value={{ flags, error, reload, setFlags }}>{children}</Ctx.Provider>;
}

/** Warning strip at the top of the console while maintenance mode is on. */
export function MaintenanceBanner() {
  const { flags } = useFeatures();
  const loc = useLocation();
  if (!flags?.maintenance) return null;
  return (
    <div className="maint-banner" role="status">
      <Icon name="lock" size={18} />
      <span>
        <strong>{t('features.bannerTitle')}</strong> {t('features.bannerBody')}
      </span>
      {loc.pathname !== '/settings/features' && (
        <Link to="/settings/features" className="maint-banner__link">
          {t('features.bannerLink')}
        </Link>
      )}
    </div>
  );
}
