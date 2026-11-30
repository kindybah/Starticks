import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { eventPath, type PublicEvent, type SiteSettings } from '@starticks/shared';
import { Icon, useT } from '@starticks/ui';
import { HeroBackdrop } from './HeroBackdrop';

interface Slide {
  src: string;
  caption: string;
  event?: PublicEvent;
}

function useReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const on = () => setReduced(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return reduced;
}

/**
 * Home hero with a rotating photo background: the CMS hero slides, else the featured events' covers,
 * else the illustrated SVG backdrop (which also sits underneath as the fallback while photos load or if they fail).
 */
export function HeroCarousel({
  settings,
  featured,
  children,
}: {
  settings: SiteSettings;
  featured: PublicEvent[];
  children: ReactNode;
}) {
  const t = useT();
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const slides = useMemo<Slide[]>(() => {
    const byId = new Map(featured.map((e) => [e.id, e]));
    const raw: Slide[] = settings.heroSlides.length
      ? settings.heroSlides.map((s) => ({ src: s.imageUrl, caption: s.caption, event: s.eventId ? byId.get(s.eventId) : undefined }))
      : featured.filter((e) => e.coverUrl).map((e) => ({ src: e.coverUrl, caption: '', event: e }));
    return raw.filter((s) => !failed.has(s.src));
  }, [settings.heroSlides, featured, failed]);

  const n = slides.length;
  const [active, setActive] = useState(0);
  const [prev, setPrev] = useState<number | null>(null);
  const [loaded, setLoaded] = useState<Set<string>>(new Set());
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden);
  const [stopped, setStopped] = useState(false);
  const reduced = useReducedMotion();
  const root = useRef<HTMLElement>(null);
  const interval = Math.max(3, settings.heroInterval || 6) * 1000;
  const paused = hovered || focused || hidden || stopped || reduced;
  const cur = n ? Math.min(active, n - 1) : 0;

  useEffect(() => {
    const on = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  const go = useCallback(
    (to: number) => {
      if (n < 2) return;
      const next = ((to % n) + n) % n;
      if (next === cur) return;
      setPrev(cur);
      setActive(next);
    },
    [n, cur],
  );

  // Auto-advance. Waits for the current photo to load so a slow image still gets its full time on screen.
  const curLoaded = n > 0 && loaded.has(slides[cur]!.src);
  useEffect(() => {
    if (paused || n < 2 || !curLoaded) return;
    const t = setTimeout(() => go(cur + 1), interval);
    return () => clearTimeout(t);
  }, [paused, n, cur, curLoaded, interval, go]);

  // Only mount the photos that are (or are about to be) visible: current, previous and the next one (preload).
  const [seen, setSeen] = useState<Set<number>>(new Set());
  useEffect(() => {
    if (!n) return;
    setSeen((s) => {
      const want = [cur, (cur + 1) % n, ...(prev !== null ? [prev] : [])];
      if (want.every((i) => s.has(i))) return s;
      return new Set([...s, ...want]);
    });
  }, [cur, prev, n]);

  const slide = n ? slides[cur]! : null;
  const chipEvent = slide?.event;

  return (
    <section
      ref={root}
      className="hero"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!root.current?.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      {...(n > 1 ? { 'aria-roledescription': 'carousel', 'aria-label': t('home.featured') } : {})}
    >
      <HeroBackdrop />
      {n > 0 && (
        <div className={`hero-slides${reduced ? ' hero-slides--still' : ''}`} style={{ '--hero-dur': `${interval + 2000}ms` } as React.CSSProperties} aria-hidden="true">
          {slides.map((s, i) => {
            if (!seen.has(i) && i !== cur) return null;
            const cls = ['hero-slide', i === cur && 'is-active', i === prev && i !== cur && 'is-prev', loaded.has(s.src) && 'is-loaded'].filter(Boolean).join(' ');
            return (
              <div key={s.src} className={cls}>
                <img
                  src={s.src}
                  alt=""
                  decoding="async"
                  fetchPriority={i === 0 ? 'high' : 'low'}
                  onLoad={() => setLoaded((l) => (l.has(s.src) ? l : new Set(l).add(s.src)))}
                  onError={() => setFailed((f) => new Set(f).add(s.src))}
                />
              </div>
            );
          })}
        </div>
      )}
      <div className="hero__scrim" aria-hidden="true" />
      {children}
      {n > 0 && (chipEvent || n > 1) && (
        <div className="container hero__carousel">
          {chipEvent ? (
            <Link key={chipEvent.id} to={eventPath(chipEvent)} className="hero__chip">
              <span className="hero__chip-label">{t('hero.featured')}</span>
              <span className="hero__chip-title">{slide?.caption || chipEvent.title}</span>
              <Icon name="arrowRight" size={16} />
            </Link>
          ) : (
            <span />
          )}
          {n > 1 && (
            <div className="hero__controls">
              <button type="button" className="hero__ctl" onClick={() => go(cur - 1)} aria-label={t('carousel.prev')}>
                <Icon name="chevronLeft" size={18} />
              </button>
              <div className="hero__dots">
                {slides.map((s, i) => (
                  <button
                    key={s.src}
                    type="button"
                    className="hero__dot"
                    aria-label={t('carousel.slide', { n: i + 1, total: n }) + (s.event ? `: ${s.event.title}` : '')}
                    aria-current={i === cur ? 'true' : undefined}
                    onClick={() => go(i)}
                  />
                ))}
              </div>
              <button type="button" className="hero__ctl" onClick={() => go(cur + 1)} aria-label={t('carousel.next')}>
                <Icon name="chevronRight" size={18} />
              </button>
              {!reduced && (
                <button
                  type="button"
                  className="hero__ctl hero__ctl--pause"
                  onClick={() => setStopped((s) => !s)}
                  aria-label={stopped ? t('carousel.play') : t('carousel.pause')}
                  aria-pressed={stopped}
                >
                  {stopped ? <span aria-hidden="true">▶</span> : <span aria-hidden="true" className="hero__pause-glyph" />}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
