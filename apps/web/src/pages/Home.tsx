import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CATEGORIES, DEFAULT_SITE_SETTINGS } from '@starticks/shared';
import { CATEGORY_GLOW, CategoryIcon } from '../components/CategoryIcon';
import { EmptyState, Icon, Select, buttonClass, useAsync, useT } from '@starticks/ui';
import { filterAccept, useSponsored } from '../ads';
import { api, ORGANIZER_URL } from '../api';
import { EventGrid } from '../components/EventCard';
import { HeroCarousel } from '../components/HeroCarousel';
import { useSite } from '../site';
import { SearchBar } from '../components/Header';
import { SellingFastRail } from '../components/SellingFast';
import { categoryName } from '../i18n';

/** `label` is a message key, or a category id when the filter is a category. */
type Filter = { key: string; label: string; q: Record<string, string> };
const FILTERS: Filter[] = [
  { key: 'all', label: 'filter.all', q: {} },
  { key: 'today', label: 'filter.today', q: { when: 'today' } },
  { key: 'weekend', label: 'filter.weekend', q: { when: 'weekend' } },
  { key: 'free', label: 'filter.free', q: { price: 'free' } },
  { key: 'online', label: 'filter.online', q: { format: 'online' } },
  { key: 'music', label: 'cat.music', q: { category: 'music' } },
  { key: 'food-drink', label: 'cat.food-drink', q: { category: 'food-drink' } },
  { key: 'nightlife', label: 'cat.nightlife', q: { category: 'nightlife' } },
];

const CITY_KEY = 'starticks.city';

/** Splits the CMS hero title around the accent phrase so it can be highlighted. */
function HeroTitle({ title, accent }: { title: string; accent: string }) {
  const i = accent ? title.indexOf(accent) : -1;
  if (i < 0) return <h1>{title}</h1>;
  return (
    <h1>
      {title.slice(0, i)}
      <span className="hero__accent">{accent}</span>
      {title.slice(i + accent.length)}
    </h1>
  );
}

export function Home() {
  const cities = useAsync(() => api.cities(), []);
  const site = useSite();
  const t = useT();
  const settings = site.data?.settings ?? DEFAULT_SITE_SETTINGS;
  const featured = site.data?.featured ?? [];
  // The CMS hero copy is site content; only the built-in default (never edited in admin) is translated.
  const stock = settings.hero.title === DEFAULT_SITE_SETTINGS.hero.title;
  const hero = stock ? { title: t('hero.title'), accent: t('hero.accent'), subtitle: t('hero.subtitle') } : settings.hero;
  const [city, setCity] = useState(() => {
    try {
      return localStorage.getItem(CITY_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [filter, setFilter] = useState<Filter>(FILTERS[0]!);
  const online = filter.key === 'online';
  const events = useAsync(() => api.events({ ...filter.q, city: online ? undefined : city || undefined, limit: 12 }), [filter, city]);

  useEffect(() => {
    document.title = t('home.docTitle');
  }, [t]);

  useEffect(() => {
    try {
      localStorage.setItem(CITY_KEY, city);
    } catch {
      /* ignore */
    }
  }, [city]);

  // Discovery placement (city when known); a category chip makes it the Category placement.
  const category = filter.q.category;
  const adQuery = category
    ? { placement: 'category' as const, category, city: city || undefined }
    : { placement: 'discovery' as const, city: online ? undefined : city || undefined };
  const items = useSponsored(adQuery, events.data?.events, filterAccept(filter.q));

  const searchHref = `/search?${new URLSearchParams({ ...filter.q, ...(city && !online ? { city } : {}) })}`;

  return (
    <>
      <HeroCarousel settings={settings} featured={featured}>
        <div className="container hero__inner">
          <div className="hero__copy">
            <HeroTitle title={hero.title} accent={hero.accent} />
            {hero.subtitle && <p className="hero__sub">{hero.subtitle}</p>}
            <div className="hero__search">
              <SearchBar />
            </div>
            <div className="hero__quick">
              <span className="text-sm">{t('home.popular')}</span>
              <Link to="/search?when=weekend">{t('filter.weekend')}</Link>
              <Link to="/search?price=free">{t('filter.free')}</Link>
              <Link to="/search?category=music">{t('home.liveMusic')}</Link>
              <Link to="/search?format=online">{t('filter.online')}</Link>
            </div>
          </div>
        </div>
      </HeroCarousel>

      <section className="container section">
        <div className="cats" role="list">
          {CATEGORIES.filter((c) => !settings.hiddenCategories.includes(c.id)).map((c) => (
            <Link key={c.id} to={`/search?category=${c.id}`} className="cat" role="listitem" style={{ '--cicon-glow': CATEGORY_GLOW[c.id] } as React.CSSProperties}>
              <span className="cat__icon" aria-hidden="true">
                <CategoryIcon id={c.id} size={54} animated />
              </span>
              <span className="cat__label">{categoryName(t, c.id)}</span>
            </Link>
          ))}
        </div>
      </section>

      <SellingFastRail />

      {featured.length > 0 && (
        <section className="container section">
          <div className="section__head">
            <h2 className="browse-title">{t('home.featured')}</h2>
          </div>
          <EventGrid events={featured} count={4} />
        </section>
      )}

      <section className="container section">
        <div className="section__head">
          <h2 className="browse-title">
            {t('home.browseIn')}
            <span className="city-select">
              <label className="sr-only" htmlFor="city">
                {t('search.city')}
              </label>
              <Select id="city" value={city} onChange={(e) => setCity(e.target.value)}>
                <option value="">{t('home.allCities')}</option>
                {cities.data?.map((c) => (
                  <option key={c.city} value={c.city}>
                    {c.city}
                  </option>
                ))}
              </Select>
            </span>
          </h2>
          <Link to={searchHref} className="see-all">
            {t('common.seeAll')} <Icon name="arrowRight" size={16} />
          </Link>
        </div>
        <div className="chips" role="toolbar" aria-label={t('home.filterEvents')}>
          {FILTERS.map((f) => (
            <button key={f.key} className="chip" aria-pressed={filter.key === f.key} onClick={() => setFilter(f)}>
              {t(f.label)}
            </button>
          ))}
        </div>
        {events.error ? (
          <EmptyState icon="x" title={t('events.loadError')} body={events.error.message} action={<button className={buttonClass('secondary')} onClick={events.reload}>{t('common.tryAgain')}</button>} />
        ) : events.data && events.data.events.length === 0 ? (
          <EmptyState
            icon="calendar"
            title={t('home.emptyTitle')}
            body={city ? t('home.emptyCity', { city }) : t('home.empty')}
            action={
              <button className={buttonClass('secondary')} onClick={() => { setFilter(FILTERS[0]!); setCity(''); }}>
                {t('home.showAll')}
              </button>
            }
          />
        ) : (
          <EventGrid items={items} loading={events.loading} />
        )}
      </section>

      <section className="container section">
        <div className="promo">
          <div className="promo__copy">
            <span className="eyebrow promo__eyebrow">{t('promo.eyebrow')}</span>
            <h2>{t('promo.title')}</h2>
            <p>{t('promo.body')}</p>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <a href={ORGANIZER_URL} className={buttonClass('primary', 'lg')}>
                {t('promo.cta')} <Icon name="arrowRight" size={18} />
              </a>
            </div>
          </div>
          <ul className="promo__list">
            <li>
              <Icon name="edit" /> {t('promo.p1')}
            </li>
            <li>
              <Icon name="chart" /> {t('promo.p2')}
            </li>
            <li>
              <Icon name="qr" /> {t('promo.p3')}
            </li>
          </ul>
        </div>
      </section>
    </>
  );
}
