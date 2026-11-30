import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Icon, useT } from '@starticks/ui';
import { useAuth } from '../auth';

const KEY = 'starticks.verifyBanner.dismissed';

/** Reminds signed-in users with an unconfirmed email; dismissible for the rest of the browser session. */
export function VerifyBanner() {
  const { user, requireVerified } = useAuth();
  const { pathname } = useLocation();
  const t = useT();
  const [, rerender] = useState(0);
  let dismissed = false;
  try {
    dismissed = !!user && sessionStorage.getItem(KEY) === user.id;
  } catch {
    /* storage unavailable: show the banner */
  }
  // The sign-up/login pages show the code step themselves; don't repeat it in a banner there.
  const onAuthPage = pathname === '/signup' || pathname === '/login';
  if (!user || user.emailVerified !== false || dismissed || onAuthPage) return null;
  const dismiss = () => {
    rerender((n) => n + 1);
    try {
      sessionStorage.setItem(KEY, user.id);
    } catch {
      /* private mode */
    }
  };
  return (
    <div className="verify-banner" role="region" aria-label={t('auth.confirmTitle')}>
      <div className="container verify-banner__inner">
        <span className="verify-banner__icon" aria-hidden="true">
          <Icon name="shield" size={16} />
        </span>
        <span className="verify-banner__text">
          <strong>{t('verifyBanner.title')}</strong> {t('verifyBanner.body', { email: user.email })}
        </span>
        <button className="verify-banner__cta" onClick={() => void requireVerified()}>
          {t('verifyBanner.cta')}
        </button>
        <button className="verify-banner__close" onClick={dismiss} aria-label={t('common.dismissForNow')}>
          <Icon name="x" size={16} />
        </button>
      </div>
    </div>
  );
}
