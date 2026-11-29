import { Link } from 'react-router-dom';
import { CATEGORIES, eventPath, formatCardDate, type PublicEvent } from '@starticks/shared';
import { Cover, Icon, Skeleton } from '@starticks/ui';
import { useAuth } from '../auth';
import { priceText, shortLocation } from '../lib';

export function LikeButton({ eventId, title, large }: { eventId: string; title: string; large?: boolean }) {
  const { likes, toggleLike } = useAuth();
  const liked = likes.has(eventId);
  return (
    <button
      className={`like${liked ? ' like--on' : ''}${large ? ' like--lg' : ''}`}
      aria-pressed={liked}
      aria-label={liked ? `Remove ${title} from likes` : `Like ${title}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void toggleLike(eventId);
      }}
    >
      <Icon name="heart" size={large ? 20 : 18} filled={liked} />
    </button>
  );
}

export function EventCard({ event }: { event: PublicEvent }) {
  const emoji = CATEGORIES.find((c) => c.id === event.category)?.icon;
  const free = event.maxPrice === 0;
  const low = event.tiers.reduce((s, t) => s + Math.max(0, t.capacity - t.sold), 0);
  return (
    <article className="ecard">
      <Link to={eventPath(event)} className="ecard__link" aria-label={event.title} />
      <div className="ecard__media">
        <Cover src={event.coverUrl} alt="" seed={event.id} emoji={emoji} />
        <div className="ecard__badges">
          {event.soldOut ? (
            <span className="ecard__badge ecard__badge--dark">Sold out</span>
          ) : low > 0 && low <= 20 ? (
            <span className="ecard__badge">Almost full</span>
          ) : null}
        </div>
        <LikeButton eventId={event.id} title={event.title} />
      </div>
      <div className="ecard__body">
        <h3 className="ecard__title">{event.title}</h3>
        <p className="ecard__date">{formatCardDate(event.startsAt, event.timezone)}</p>
        <p className="ecard__meta">{shortLocation(event)}</p>
        <p className={`ecard__price${free ? ' ecard__price--free' : ''}`}>{priceText(event.minPrice, event.maxPrice, event.currency)}</p>
        <p className="ecard__org">
          <Icon name="users" size={14} /> {event.organizerName}
        </p>
      </div>
    </article>
  );
}

export function EventCardSkeleton() {
  return (
    <div className="ecard ecard--skeleton" aria-hidden="true">
      <Skeleton h="auto" r={0} />
      <div className="ecard__body">
        <Skeleton h={18} w="85%" />
        <Skeleton h={14} w="55%" />
        <Skeleton h={14} w="70%" />
        <Skeleton h={14} w="30%" />
      </div>
    </div>
  );
}

export function EventGrid({ events, loading, count = 8 }: { events?: PublicEvent[]; loading?: boolean; count?: number }) {
  return (
    <div className="egrid">
      {loading || !events
        ? Array.from({ length: count }, (_, i) => <EventCardSkeleton key={i} />)
        : events.map((e) => <EventCard key={e.id} event={e} />)}
    </div>
  );
}
