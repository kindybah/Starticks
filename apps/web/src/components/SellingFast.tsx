import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { eventPath, formatCardDate, type PublicEvent, type SponsoredUnit, type TFunction } from '@starticks/shared';
import { Cover, Icon, Skeleton, buttonClass, useI18n } from '@starticks/ui';
import { impressions, useSponsored, type FeedItem } from '../ads';
import { api } from '../api';
import { useFeatures, useFeaturesSettled } from '../features';
import { CategoryIcon } from './CategoryIcon';
import { SponsoredLabel } from './EventCard';
import { useOnboardingOpen } from './Onboarding';

/*
 * "Selling fast right now — join the vibes": the best-selling upcoming events (GET /events/trending) as an always-on
 * rail on the home page and a once-a-day popup on browse pages. A sponsored unit for the Discovery placement, when
 * served, leads the popup and is reported exactly like sponsored event cards (signed click URL + qualified impressions).
 */

type Stats = Record<string, { sold: number; left: number | null }>;
type Trending = { events: PublicEvent[]; stats: Stats };

const TTL = 2 * 60_000;
let cache: { at: number; p: Promise<Trending> } | null = null;
/** One shared request for the rail and the popup (the API caches for a few minutes too). */
function loadTrending(): Promise<Trending> {
  if (!cache || Date.now() - cache.at > TTL) {
    const p = api.trending(8).catch((err) => {
      cache = null;
      throw err;
    });
    cache = { at: Date.now(), p };
  }
  return cache.p;
}

function useTrending(enabled = true) {
  const [data, setData] = useState<Trending | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    loadTrending().then(
      (r) => live && setData(r),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [enabled]);
  return { data, failed };
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const m = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!m) return;
    const on = () => setReduced(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return reduced;
}

/** "Only 4 left" when nearly gone, otherwise "128 going". */
function urgency(s: Stats[string] | undefined, t: TFunction, locale: string): { text: string; hot: boolean } | null {
  if (!s) return null;
  if (s.left !== null && s.left > 0 && s.left <= 25) return { text: t('sell.left', { count: s.left }), hot: true };
  if (s.sold > 0) return { text: t('sell.going', { count: s.sold, n: s.sold.toLocaleString(locale) }), hot: false };
  return { text: t('sell.new'), hot: false };
}

export function UrgencyChip({ stats, className }: { stats?: Stats[string]; className?: string }) {
  const { t, locale } = useI18n();
  const u = urgency(stats, t, locale);
  if (!u) return null;
  return (
    <span className={`urgency${u.hot ? ' urgency--hot' : ''}${className ? ` ${className}` : ''}`}>
      <span aria-hidden="true">{u.hot ? '⏳' : '🔥'}</span> {u.text}
    </span>
  );
}

/** Reports a sponsored unit's qualified impression (≥50% visible for 1 s), like EventCard. */
function useImpression(unit?: SponsoredUnit) {
  const ref = useRef<HTMLElement>(null);
  const token = unit?.impressionToken;
  useEffect(() => {
    const el = ref.current;
    if (!el || !token) return;
    impressions.observe(el, token);
    return () => impressions.unobserve(el);
  }, [token]);
  return ref;
}

/* ================================================================== Inline rail (home page) */

function RailCard({ event, stats }: { event: PublicEvent; stats?: Stats[string] }) {
  const { t } = useI18n();
  return (
    <article className="sf-card">
      <Link to={eventPath(event)} className="sf-card__link" aria-label={event.title} />
      <div className="sf-card__media">
        <Cover src={event.coverUrl} alt="" seed={event.id} emoji={<CategoryIcon id={event.category} size={56} animated />} />
        <UrgencyChip stats={stats} className="sf-card__chip" />
      </div>
      <div className="sf-card__body">
        <h3 className="sf-card__title">{event.title}</h3>
        <p className="sf-card__date">{formatCardDate(event.startsAt, event.timezone)}</p>
        <span className={`${buttonClass('primary', 'sm')} sf-card__cta`} aria-hidden="true">
          {event.maxPrice === 0 ? t('event.reserve') : t('event.getTickets')}
        </span>
      </div>
    </article>
  );
}

/** Always-visible "Selling fast right now" section on the home page. Hidden when nothing qualifies. */
export function SellingFastRail() {
  const { t } = useI18n();
  // Admins can switch the rail and popup off.
  const { sellingFast } = useFeatures();
  // On a first visit, wait for the switches before fetching (nothing is cached yet).
  const settled = useFeaturesSettled();
  const { data, failed } = useTrending(sellingFast && settled);
  if (!sellingFast || failed || (data && data.events.length === 0)) return null;
  return (
    <section className="container section sf-rail" aria-labelledby="sf-rail-title">
      <div className="sf-rail__panel">
      <div className="sf-rail__head">
        <div>
          <h2 id="sf-rail-title" className="browse-title sf-rail__title">
            <span className="sf-flame" aria-hidden="true">
              🔥
            </span>{' '}
            {t('sell.title')}
          </h2>
          <p className="sf-rail__sub">{t('sell.sub')}</p>
        </div>
        <Link to="/search" className="see-all">
          {t('common.seeAll')} <Icon name="arrowRight" size={16} />
        </Link>
      </div>
      <div className="sf-rail__track" role="list">
        {data
          ? data.events.map((e) => (
              <div role="listitem" key={e.id} className="sf-rail__item">
                <RailCard event={e} stats={data.stats[e.id]} />
              </div>
            ))
          : Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="sf-rail__item" aria-hidden="true">
                <Skeleton h={250} r={16} />
              </div>
            ))}
      </div>
      </div>
    </section>
  );
}

/* ================================================================== Popup */

const SHOWN_KEY = 'starticks.sellingFast.shownOn';
const DELAY_MS = 8000;
const SCROLL_RATIO = 0.4;
let shownThisLoad = false;

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function shownToday() {
  if (shownThisLoad) return true;
  try {
    return localStorage.getItem(SHOWN_KEY) === today();
  } catch {
    return false; // storage blocked: fall back to once per page load
  }
}
function markShown() {
  shownThisLoad = true;
  try {
    localStorage.setItem(SHOWN_KEY, today());
  } catch {
    /* private mode */
  }
}

/** Browse pages only: never on checkout, account, auth or event pages. */
const ELIGIBLE = new Set(['/', '/search']);

function PopupSlide({ item, stats, hidden }: { item: FeedItem; stats?: Stats[string]; hidden: boolean }) {
  const { t } = useI18n();
  const ref = useImpression(item.unit);
  const e = item.event;
  const unit = item.unit;
  const title = unit?.creative.headline || e.title;
  const cover = unit?.creative.imageUrl || e.coverUrl;
  const cta = e.maxPrice === 0 ? t('event.reserve') : t('event.getTickets');
  return (
    <article
      ref={ref}
      className={`sfp-slide${unit ? ' sfp-slide--sponsored' : ''}`}
      role="group"
      aria-roledescription={t('carousel.slideRole')}
      aria-label={title}
      aria-hidden={hidden || undefined}
      data-sponsored={unit ? unit.campaignId : undefined}
    >
      <div className="sfp-slide__media">
        <Cover src={cover} alt="" seed={e.id} emoji={<CategoryIcon id={e.category} size={56} animated />} />
        {!unit && <UrgencyChip stats={stats} className="sfp-slide__chip" />}
      </div>
      <div className="sfp-slide__body">
        <h3 className="sfp-slide__title">
          {unit && <SponsoredLabel />} {title}
        </h3>
        <p className="sfp-slide__date">{formatCardDate(e.startsAt, e.timezone)}</p>
        {unit ? (
          <a href={unit.clickUrl} rel="sponsored" className={buttonClass('primary', 'md', { block: true })} tabIndex={hidden ? -1 : undefined}>
            {cta}
            <span className="sr-only">: {title}</span>
          </a>
        ) : (
          <Link to={eventPath(e)} className={buttonClass('primary', 'md', { block: true })} tabIndex={hidden ? -1 : undefined}>
            {cta}
            <span className="sr-only">: {title}</span>
          </Link>
        )}
      </div>
    </article>
  );
}

/**
 * Once a day per device, after ~8 s on a browse page or a 40% scroll: a dismissible card (bottom-right on desktop,
 * bottom sheet on phones) with a carousel of the events selling fastest right now.
 */
export function SellingFastPopup() {
  const { pathname } = useLocation();
  const { t } = useI18n();
  const onboarding = useOnboardingOpen();
  const reduced = useReducedMotion();
  const { sellingFast } = useFeatures();
  const eligible = sellingFast && ELIGIBLE.has(pathname);
  const [armed, setArmed] = useState(false);
  const [data, setData] = useState<Trending | null>(null);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const track = useRef<HTMLDivElement>(null);

  // Arm after the dwell time or a 40% scroll on an eligible page.
  useEffect(() => {
    if (!eligible || shownToday()) return;
    const timer = setTimeout(() => setArmed(true), DELAY_MS);
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (max > 0 && window.scrollY / max >= SCROLL_RATIO) setArmed(true);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('scroll', onScroll);
    };
  }, [eligible]);

  // Open once armed, unless the welcome overlay is up (it waits for it to close).
  useEffect(() => {
    if (!armed || !eligible || onboarding || open || shownToday()) return;
    let live = true;
    loadTrending().then(
      (r) => {
        if (!live || !r.events.length) return;
        setData({ events: r.events.slice(0, 6), stats: r.stats });
        setOpen(true);
        markShown();
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [armed, eligible, onboarding, open]);

  // Leaving the browse pages (e.g. into an event or checkout) closes it.
  useEffect(() => {
    if (!eligible) setOpen(false);
  }, [eligible]);

  // Discovery placement; the sponsored unit (if any) goes first.
  const merged = useSponsored(open ? { placement: 'discovery' } : null, data?.events);
  const items = useMemo(() => (merged ? [...merged.filter((i) => i.unit), ...merged.filter((i) => !i.unit)] : []), [merged]);
  const n = items.length;
  const cur = Math.min(index, Math.max(0, n - 1));

  const go = useCallback(
    (to: number) => {
      const el = track.current;
      if (!el || !n) return;
      const next = ((to % n) + n) % n;
      el.scrollTo({ left: next * el.clientWidth, behavior: reduced ? 'auto' : 'smooth' });
      setIndex(next);
    },
    [n, reduced],
  );

  const onScroll = () => {
    const el = track.current;
    if (el && el.clientWidth) setIndex(Math.round(el.scrollLeft / el.clientWidth));
  };

  // Gentle auto-advance; never with reduced motion, and paused while hovered or focused.
  useEffect(() => {
    if (!open || reduced || paused || n < 2) return;
    const id = setTimeout(() => go(cur + 1), 5000);
    return () => clearTimeout(id);
  }, [open, reduced, paused, n, cur, go]);

  const dismiss = () => {
    if (reduced) return setOpen(false);
    setClosing(true);
    setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, 220);
  };

  if (!open || !n || onboarding) return null;
  return (
    <section
      className={`sfp${closing ? ' sfp--closing' : ''}`}
      role="dialog"
      aria-modal="false"
      aria-labelledby="sfp-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') dismiss();
        if (e.key === 'ArrowRight') go(cur + 1);
        if (e.key === 'ArrowLeft') go(cur - 1);
      }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setPaused(false)}
    >
      <span className="sfp__grab" aria-hidden="true" />
      <header className="sfp__head">
        <span className="sf-flame sfp__flame" aria-hidden="true">
          🔥
        </span>
        <div className="sfp__heading">
          <h2 id="sfp-title" className="sfp__title">
            {t('sell.title')}
          </h2>
          <p className="sfp__sub">{t('sell.sub')}</p>
        </div>
        <button type="button" className="sfp__close" onClick={dismiss} aria-label={t('sell.close')}>
          <Icon name="x" size={18} />
        </button>
      </header>

      <div className="sfp__carousel" aria-roledescription={t('carousel.role')} aria-label={t('sell.title')}>
        <div className="sfp__track" ref={track} onScroll={onScroll}>
          {items.map((it, i) => (
            <PopupSlide key={it.unit ? `ad-${it.unit.campaignId}-${it.event.id}` : it.event.id} item={it} stats={data?.stats[it.event.id]} hidden={i !== cur} />
          ))}
        </div>
        {n > 1 && (
          <div className="sfp__nav">
            <button type="button" className="sfp__arrow" onClick={() => go(cur - 1)} aria-label={t('carousel.prev')}>
              <Icon name="chevronLeft" size={18} />
            </button>
            <div className="sfp__dots">
              {items.map((it, i) => (
                <button
                  key={i}
                  type="button"
                  className="sfp__dot"
                  aria-label={t('carousel.slide', { n: i + 1, total: n })}
                  aria-current={i === cur ? 'true' : undefined}
                  onClick={() => go(i)}
                />
              ))}
            </div>
            <button type="button" className="sfp__arrow" onClick={() => go(cur + 1)} aria-label={t('carousel.next')}>
              <Icon name="chevronRight" size={18} />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
