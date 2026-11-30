import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@starticks/ui';
import { getConsent, loadAdsConfig, loadPixel, setConsent, trackPageView } from '../ads';

const OPEN_EVENT = 'starticks:consent-open';

/** Re-opens the consent banner (footer "Marketing choices"). */
export function openMarketingChoices() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

/** pixelId from /ads/config, or null (the default: the Pixel feature flag is off). */
export function usePixelId() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void loadAdsConfig().then((c) => live && setId(c.pixelId));
    return () => {
      live = false;
    };
  }, []);
  return id;
}

/**
 * Consent for marketing measurement (Meta Pixel). Renders nothing, and loads nothing, unless the server returns a
 * pixelId. The Pixel only loads after the visitor accepts; the choice is remembered in this browser.
 */
export function MarketingConsent() {
  const pixelId = usePixelId();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    if (!pixelId) return;
    const c = getConsent();
    if (c === 'granted') loadPixel(pixelId);
    else if (c === null) setOpen(true);
    const reopen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, reopen);
    return () => window.removeEventListener(OPEN_EVENT, reopen);
  }, [pixelId]);

  // SPA navigation: one PageView per route (the initial one is sent by loadPixel).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    trackPageView();
  }, [pathname]);

  if (!pixelId || !open) return null;
  const choose = (v: 'granted' | 'denied') => {
    setConsent(v);
    setOpen(false);
  };
  return (
    <section className="consent" role="dialog" aria-modal="false" aria-labelledby="consent-title" aria-describedby="consent-body">
      <h2 id="consent-title">Help us measure our ads?</h2>
      <p id="consent-body">
        With your OK, Starticks uses the Meta Pixel to see which ads lead to ticket sales. We never sell your data. You can change this any time
        in the footer. <Link to="/privacy">Privacy policy</Link>
      </p>
      <div className="consent__actions">
        <Button variant="secondary" onClick={() => choose('denied')}>
          Decline
        </Button>
        <Button onClick={() => choose('granted')}>Accept</Button>
      </div>
    </section>
  );
}
