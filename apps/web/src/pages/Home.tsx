import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CATEGORIES, DEFAULT_SITE_SETTINGS } from '@starticks/shared';
import { CATEGORY_GLOW, CategoryIcon } from '../components/CategoryIcon';
import { EmptyState, Icon, Select, buttonClass, useAsync } from '@starticks/ui';
import { filterAccept, useSponsored } from '../ads';
import { api, ORGANIZER_URL } from '../api';
import { EventGrid } from '../components/EventCard';
import { HeroCarousel } from '../components/HeroCarousel';
import { useSite } from '../site';
import { SearchBar } from '../components/Header';

type Filter = { key: string; label: string; q: Record<string, string> };
const FILTERS: Filter[] = [
  { key: 'all', label: 'All', q: {} },
  { key: 'today', label: 'Today', q: { when: 'today' } },
  { key: 'weekend', label: 'This weekend', q: { when: 'weekend' } },
  { key: 'free', label: 'Free', q: { price: 'free' } },
  { key: 'online', label: 'Online', q: { format: 'online' } },
  { key: 'music', label: 'Music', q: { category: 'music' } },
  { key: 'food-drink', label: 'Food & drink', q: { category: 'food-drink' } },
  { key: 'nightlife', label: 'Nightlife', q: { category: 'nightlife' } },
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
  const settings = site.data?.settings ?? DEFAULT_SITE_SETTINGS;
  const featured = site.data?.featured ?? [];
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
            <HeroTitle title={settings.hero.title} accent={settings.hero.accent} />
            {settings.hero.subtitle && <p className="hero__sub">{settings.hero.subtitle}</p>}
            <div className="hero__search">
              <SearchBar />
            </div>
            <div className="hero__quick">
              <span className="text-sm">Popular:</span>
              <Link to="/search?when=weekend">This weekend</Link>
              <Link to="/search?price=free">Free</Link>
              <Link to="/search?category=music">Live music</Link>
              <Link to="/search?format=online">Online</Link>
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
              <span className="cat__label">{c.label}</span>
            </Link>
          ))}
        </div>
      </section>

      {featured.length > 0 && (
        <section className="container section">
          <div className="section__head">
            <h2 className="browse-title">Featured events</h2>
          </div>
          <EventGrid events={featured} count={4} />
        </section>
      )}

      <section className="container section">
        <div className="section__head">
          <h2 className="browse-title">
            Browse events in
            <span className="city-select">
              <label className="sr-only" htmlFor="city">
                City
              </label>
              <Select id="city" value={city} onChange={(e) => setCity(e.target.value)}>
                <option value="">all cities</option>
                {cities.data?.map((c) => (
                  <option key={c.city} value={c.city}>
                    {c.city}
                  </option>
                ))}
              </Select>
            </span>
          </h2>
          <Link to={searchHref} className="see-all">
            See all <Icon name="arrowRight" size={16} />
          </Link>
        </div>
        <div className="chips" role="toolbar" aria-label="Filter events">
          {FILTERS.map((f) => (
            <button key={f.key} className="chip" aria-pressed={filter.key === f.key} onClick={() => setFilter(f)}>
              {f.label}
            </button>
          ))}
        </div>
        {events.error ? (
          <EmptyState icon="x" title="Couldn’t load events" body={events.error.message} action={<button className={buttonClass('secondary')} onClick={events.reload}>Try again</button>} />
        ) : events.data && events.data.events.length === 0 ? (
          <EmptyState
            icon="calendar"
            title="Nothing here yet"
            body={city ? `No matching events in ${city} right now. Try another filter or city.` : 'No matching events right now. Try another filter.'}
            action={
              <button className={buttonClass('secondary')} onClick={() => { setFilter(FILTERS[0]!); setCity(''); }}>
                Show all events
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
            <span className="eyebrow promo__eyebrow">For organizers</span>
            <h2>Host your own event</h2>
            <p>Create a beautiful event page, sell tickets with zero setup fees and check guests in from your phone.</p>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <a href={ORGANIZER_URL} className={buttonClass('primary', 'lg')}>
                Start selling <Icon name="arrowRight" size={18} />
              </a>
            </div>
          </div>
          <ul className="promo__list">
            <li>
              <Icon name="edit" /> Publish in minutes
            </li>
            <li>
              <Icon name="chart" /> Real-time sales dashboard
            </li>
            <li>
              <Icon name="qr" /> QR check-in at the door
            </li>
          </ul>
        </div>
      </section>
    </>
  );
}
