import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CATEGORIES } from '@starticks/shared';
import { EmptyState, Icon, LogoMark, Select, buttonClass, useAsync } from '@starticks/ui';
import { api, ORGANIZER_URL } from '../api';
import { EventGrid } from '../components/EventCard';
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

export function Home() {
  const cities = useAsync(() => api.cities(), []);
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

  const searchHref = `/search?${new URLSearchParams({ ...filter.q, ...(city && !online ? { city } : {}) })}`;

  return (
    <>
      <section className="hero">
        <div className="hero__glow" aria-hidden="true" />
        <div className="container hero__inner">
          <div className="hero__copy">
            <span className="hero__eyebrow">
              <Icon name="spark" size={16} /> Live experiences, one tap away
            </span>
            <h1>
              Find the nights you’ll <span className="hero__accent">talk about</span> for years.
            </h1>
            <p className="hero__sub">Concerts, comedy, food, workshops and more. Discover what’s on near you and get your tickets in seconds.</p>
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
          <div className="hero__art" aria-hidden="true">
            <div className="hero__ticket hero__ticket--back">
              <span>ADMIT ONE</span>
            </div>
            <div className="hero__ticket">
              <div className="hero__ticket-top">
                <LogoMark size={40} />
                <span className="hero__ticket-tag">VIP</span>
              </div>
              <div className="hero__ticket-title">Your next favorite night</div>
              <div className="hero__ticket-meta">
                <span>SAT · 8:00 PM</span>
                <span>ROW A</span>
              </div>
              <div className="hero__ticket-bar" />
            </div>
          </div>
        </div>
      </section>

      <section className="container section">
        <div className="cats" role="list">
          {CATEGORIES.map((c) => (
            <Link key={c.id} to={`/search?category=${c.id}`} className="cat" role="listitem">
              <span className="cat__icon" aria-hidden="true">
                {c.icon}
              </span>
              <span className="cat__label">{c.label}</span>
            </Link>
          ))}
        </div>
      </section>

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
          <EventGrid events={events.data?.events} loading={events.loading} />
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
