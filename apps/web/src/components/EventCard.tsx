import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { eventPath, formatCardDate, type PublicEvent, type SponsoredUnit } from '@starticks/shared';
import { CategoryIcon } from './CategoryIcon';
import { Cover, Icon, Skeleton, useT } from '@starticks/ui';
import { impressions, type FeedItem } from '../ads';
import { useAuth } from '../auth';
import { chargesTax, eventPriceText, shortLocation } from '../lib';
import { useFinance } from '../site';

export function LikeButton({ eventId, title, large }: { eventId: string; title: string; large?: boolean }) {
  const { likes, toggleLike } = useAuth();
  const t = useT();
  const liked = likes.has(eventId);
  return (
    <button
      className={`like${liked ? ' like--on' : ''}${large ? ' like--lg' : ''}`}
      aria-pressed={liked}
      aria-label={liked ? t('like.remove', { title }) : t('like.add', { title })}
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

/**
 * "Sponsored" label, rendered as real text at the start of the title: always visible (it sits on the first line, so the
 * two-line clamp can never hide it) and read out as part of the heading.
 */
export function SponsoredLabel() {
  return <span className="sponsored-label">{useT()('ads.sponsored')}</span>;
}

/**
 * Event card. With `sponsored`, it links through the signed click URL (a full navigation so the server records the
 * click), uses the approved creative's headline and image, shows the "Sponsored" label, and reports a qualified
 * impression once it has been ≥50% visible for 1 s.
 */
export function EventCard({ event, sponsored }: { event: PublicEvent; sponsored?: SponsoredUnit }) {
  const ref = useRef<HTMLElement>(null);
  const t = useT();
  const token = sponsored?.impressionToken;
  useEffect(() => {
    const el = ref.current;
    if (!el || !token) return;
    impressions.observe(el, token);
    return () => impressions.unobserve(el);
  }, [token]);

  const free = event.maxPrice === 0;
  const finance = useFinance();
  const price = eventPriceText(event, finance, t);
  const low = event.tiers.reduce((s, t) => s + Math.max(0, t.capacity - t.sold), 0);
  const title = sponsored?.creative.headline || event.title;
  const cover = sponsored?.creative.imageUrl || event.coverUrl;
  return (
    <article ref={ref} className={`ecard${sponsored ? ' ecard--sponsored' : ''}`} data-sponsored={sponsored ? sponsored.campaignId : undefined}>
      {sponsored ? (
        <a href={sponsored.clickUrl} className="ecard__link" aria-label={t('ads.sponsoredAria', { title })} rel="sponsored" />
      ) : (
        <Link to={eventPath(event)} className="ecard__link" aria-label={event.title} />
      )}
      <div className="ecard__media">
        <Cover src={cover} alt="" seed={event.id} emoji={<CategoryIcon id={event.category} size={64} animated />} />
        <div className="ecard__badges">
          {event.soldOut ? (
            <span className="ecard__badge ecard__badge--dark">{t('event.soldOut')}</span>
          ) : low > 0 && low <= 20 ? (
            <span className="ecard__badge">{t('event.almostFull')}</span>
          ) : null}
        </div>
        <LikeButton eventId={event.id} title={event.title} />
      </div>
      <div className="ecard__body">
        {sponsored ? (
          <h3 className="ecard__title">
            <SponsoredLabel /> {title}
          </h3>
        ) : (
          <h3 className="ecard__title">{event.title}</h3>
        )}
        <p className="ecard__date">{formatCardDate(event.startsAt, event.timezone)}</p>
        <p className="ecard__meta">{shortLocation(event, t)}</p>
        <p className={`ecard__price${free ? ' ecard__price--free' : ''}`}>
          {price.text}
          {price.allIn && <span className="price-incl"> {t('price.inclFees')}</span>}
        </p>
        {price.allIn && chargesTax(finance) && <p className="price-tax">{t('price.plusTax')}</p>}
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

/** Grid of event cards. Pass `items` (from useSponsored) to include sponsored units, or plain `events`. */
export function EventGrid({ events, items, loading, count = 8 }: { events?: PublicEvent[]; items?: FeedItem[]; loading?: boolean; count?: number }) {
  const list = items ?? events?.map((event) => ({ event }) as FeedItem);
  return (
    <div className="egrid">
      {loading || !list
        ? Array.from({ length: count }, (_, i) => <EventCardSkeleton key={i} />)
        : list.map((it) => <EventCard key={it.unit ? `ad-${it.unit.campaignId}-${it.event.id}` : it.event.id} event={it.event} sponsored={it.unit} />)}
    </div>
  );
}
