import { useEffect, useState } from 'react';
import type { SiteSettings } from '@starticks/shared';
import { Icon, useT } from '@starticks/ui';
import { loadSite } from '../site';

const KEY = 'starticks.announcement.dismissed';

/** Site-wide banner managed from the admin CMS (Content → Announcement). */
export function Announcement() {
  const t = useT();
  const [a, setA] = useState<SiteSettings['announcement'] | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(() => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  });

  useEffect(() => {
    loadSite().then((r) => setA(r.settings.announcement), () => setA(null));
  }, []);

  if (!a?.enabled || !a.text || dismissed === a.text) return null;
  const dismiss = () => {
    setDismissed(a.text);
    try {
      localStorage.setItem(KEY, a.text);
    } catch {
      /* private mode */
    }
  };
  return (
    <div className={`announce announce--${a.tone}`} role="region" aria-label={t('announce.label')}>
      <div className="container announce__inner">
        <span className="announce__text">{a.text}</span>
        {a.linkUrl && a.linkLabel && (
          <a className="announce__link" href={a.linkUrl}>
            {a.linkLabel} <Icon name="arrowRight" size={14} />
          </a>
        )}
        <button className="announce__close" onClick={dismiss} aria-label={t('announce.dismiss')}>
          <Icon name="x" size={16} />
        </button>
      </div>
    </div>
  );
}
