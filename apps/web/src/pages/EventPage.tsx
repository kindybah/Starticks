import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  CATEGORIES,
  categoryLabel,
  formatDateRange,
  idFromEventParam,
  type PublicEvent,
} from '@starticks/shared';
import { CategoryIcon } from '../components/CategoryIcon';
import { Button, Cover, EmptyState, Icon, PageSpinner, buttonClass, useAsync, useToast } from '@starticks/ui';
import { appDeepLink, attributionFor, isMobileWeb, saveAttribution, useSponsored } from '../ads';
import { api } from '../api';
import { useAuth } from '../auth';
import { CheckoutModal } from '../components/CheckoutModal';
import { EventGrid, LikeButton } from '../components/EventCard';
import { FollowButton, OrgLogo, RatingInline, VerifiedBadge, plural, useFollow } from '../components/Community';
import { downloadIcs, locationText, mapsUrl, priceText, REFUND_TEXT } from '../lib';

function ShareButton({ event }: { event: PublicEvent }) {
  const toast = useToast();
  return (
    <Button
      variant="secondary"
      icon="share"
      aria-label="Share event"
      onClick={async () => {
        const url = location.href;
        if (navigator.share) {
          try {
            await navigator.share({ title: event.title, url });
          } catch {
            /* dismissed */
          }
          return;
        }
        try {
          await navigator.clipboard.writeText(url);
          toast('Link copied to clipboard');
        } catch {
          toast('Couldn’t copy the link', 'error');
        }
      }}
    />
  );
}

/** "Organized by" card: logo, verified badge, rating, followers and a Follow button, linking to /o/:id. */
function EventOrganizer({ organizerId, fallbackName }: { organizerId: string; fallbackName: string }) {
  const { user } = useAuth();
  const res = useAsync(() => api.organizerPage(organizerId), [organizerId, user?.id]);
  const org = res.data?.organizer;
  const initial = useMemo(() => (org ? { following: !!org.viewer?.following, followers: org.followers } : undefined), [org]);
  const follow = useFollow(org?.id, initial);
  const name = org?.name ?? fallbackName;
  return (
    <div className="ev-org card">
      <Link to={`/o/${organizerId}`} className="ev-org__main">
        <OrgLogo name={name} src={org?.logoUrl} size={56} />
        <div className="ev-org__text">
          <span className="text-xs muted">Organized by</span>
          <strong className="ev-org__name">
            {name}
            {org?.verified && <VerifiedBadge compact />}
          </strong>
          {org && (
            <span className="ev-org__meta text-sm">
              <RatingInline summary={org.rating} />
              <span className="muted">{plural(follow.followers, 'follower')}</span>
            </span>
          )}
        </div>
      </Link>
      {org && user?.id !== org.id && <FollowButton following={follow.following} busy={follow.busy} onClick={follow.toggle} name={name} size="sm" />}
    </div>
  );
}

const APP_BANNER_KEY = 'starticks.appBanner.dismissed';

/** Mobile web only: hand the event (and any sponsored click id) to the native app. The web page is the fallback. */
function AppBanner({ eventId }: { eventId: string }) {
  const [show, setShow] = useState(() => {
    try {
      return isMobileWeb() && sessionStorage.getItem(APP_BANNER_KEY) !== '1';
    } catch {
      return isMobileWeb();
    }
  });
  if (!show) return null;
  const href = appDeepLink(eventId, attributionFor(eventId));
  return (
    <div className="app-banner" role="region" aria-label="Starticks app">
      <span className="app-banner__mark" aria-hidden="true">
        S
      </span>
      <p className="app-banner__text">
        <strong>Open in the Starticks app</strong>
        <span>Faster checkout and your tickets offline.</span>
      </p>
      <a className="app-banner__open" href={href}>
        Open
      </a>
      <button
        className="app-banner__close"
        aria-label="Dismiss"
        onClick={() => {
          try {
            sessionStorage.setItem(APP_BANNER_KEY, '1');
          } catch {
            /* ignore */
          }
          setShow(false);
        }}
      >
        <Icon name="x" size={18} />
      </button>
    </div>
  );
}

function dateChip(iso: string, tz: string) {
  const d = new Date(iso);
  return {
    month: d.toLocaleDateString('en-US', { month: 'short', timeZone: tz }).toUpperCase(),
    day: d.toLocaleDateString('en-US', { day: 'numeric', timeZone: tz }),
  };
}

function duration(a: string, b: string) {
  const mins = Math.round((Date.parse(b) - Date.parse(a)) / 60000);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h >= 24) return `${Math.round(h / 24)} day${h >= 48 ? 's' : ''}`;
  return m ? `${h} h ${m} min` : `${h} hour${h > 1 ? 's' : ''}`;
}

export function EventPage() {
  const { param = '' } = useParams();
  const id = idFromEventParam(param);
  const res = useAsync(() => api.event(id), [id]);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const [params, setParams] = useSearchParams();
  const sc = params.get('sc');

  // Landing from a sponsored click (/e/{slug}-{id}?sc=…): keep the signed click id for this event for 7 days, and
  // drop it from the address bar (replaceState) so it isn't shared or bookmarked.
  useEffect(() => {
    if (!sc || !id) return;
    saveAttribution(id, sc);
    const next = new URLSearchParams(params);
    next.delete('sc');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sc, id]);

  const related = useSponsored(id ? { placement: 'related', eventId: id } : null, res.data?.related);

  if (res.loading && !res.data) return <PageSpinner />;
  if (res.error || !res.data)
    return (
      <div className="container">
        <EmptyState
          icon="calendar"
          title="We couldn’t find that event"
          body="It may have been unpublished or the link is incorrect."
          action={
            <Link className={buttonClass('primary')} to="/search">
              Browse events
            </Link>
          }
        />
      </div>
    );

  const { event: e } = res.data;
  const chip = dateChip(e.startsAt, e.timezone);
  const free = e.maxPrice === 0;
  const ended = Date.parse(e.endsAt) < Date.now();
  const cta = ended ? 'Event ended' : e.soldOut ? 'Sold out' : free ? 'Reserve a spot' : 'Get tickets';
  const disabled = ended || e.soldOut;
  const draft = e.status !== 'published';

  return (
    <>
      <AppBanner eventId={e.id} />
      <section className="ev-hero">
        <div
          className="ev-hero__backdrop"
          aria-hidden="true"
          style={e.coverUrl ? { backgroundImage: `url("${e.coverUrl}")` } : undefined}
        />
        <div className="container ev-hero__inner">
          <Cover src={e.coverUrl} alt={e.title} seed={e.id} emoji={<CategoryIcon id={e.category} size={120} animated />} className="ev-hero__cover" />
        </div>
      </section>

      <div className="container ev-layout">
        <article className="ev-main">
          {draft && <div className="alert alert--warning" style={{ marginBottom: 16 }}>Preview — this event is a draft and not visible to the public.</div>}
          <div className="ev-top">
            <div className="ev-chip" aria-hidden="true">
              <span>{chip.month}</span>
              <strong>{chip.day}</strong>
            </div>
            <div className="ev-top__actions">
              <LikeButton eventId={e.id} title={e.title} large />
              <ShareButton event={e} />
            </div>
          </div>
          <Link to={`/search?category=${e.category}`} className="ev-cat">
            {categoryLabel(e.category)}
          </Link>
          <h1 className="ev-title">{e.title}</h1>
          {e.summary && <p className="ev-summary">{e.summary}</p>}

          <EventOrganizer organizerId={e.organizerId} fallbackName={e.organizerName} />

          <section className="ev-section">
            <h2>Date and time</h2>
            <div className="ev-info">
              <span className="ev-info__icon">
                <Icon name="calendar" />
              </span>
              <div>
                <p className="ev-info__main">{formatDateRange(e.startsAt, e.endsAt, e.timezone)}</p>
                <p className="text-sm muted">
                  {duration(e.startsAt, e.endsAt)} · {e.timezone.replace(/_/g, ' ')}
                </p>
                <button className="link-btn text-sm" onClick={() => downloadIcs(e)}>
                  Add to calendar
                </button>
              </div>
            </div>
          </section>

          <section className="ev-section">
            <h2>Location</h2>
            <div className="ev-info">
              <span className="ev-info__icon">
                <Icon name={e.format === 'online' ? 'globe' : 'pin'} />
              </span>
              <div>
                {e.format === 'online' || !e.venue ? (
                  <>
                    <p className="ev-info__main">Online event</p>
                    <p className="text-sm muted">The link to join is shown on your ticket after you register.</p>
                  </>
                ) : (
                  <>
                    <p className="ev-info__main">{e.venue.name}</p>
                    <p className="text-sm muted">{locationText({ ...e, venue: { ...e.venue, name: '' } }).replace(/^, /, '')}</p>
                    <a className="text-sm" href={mapsUrl(e)} target="_blank" rel="noreferrer">
                      Get directions <Icon name="external" size={14} style={{ verticalAlign: '-2px' }} />
                    </a>
                  </>
                )}
              </div>
            </div>
          </section>

          {e.description && (
            <section className="ev-section">
              <h2>About this event</h2>
              <div className="ev-desc">{e.description}</div>
            </section>
          )}

          <section className="ev-section">
            <h2>Refund policy</h2>
            <p className="ev-desc">{REFUND_TEXT[e.refundPolicy] ?? REFUND_TEXT['7_days']}</p>
          </section>

          {e.tags.length > 0 && (
            <section className="ev-section">
              <h2>Tags</h2>
              <div className="chips chips--wrap">
                {e.tags.map((t) => (
                  <Link key={t} to={`/search?q=${encodeURIComponent(t)}`} className="chip">
                    {t}
                  </Link>
                ))}
              </div>
            </section>
          )}
        </article>

        <aside className="ev-side">
          <div className="ticket-panel card card--raised">
            <div className="ticket-panel__price">{priceText(e.minPrice, e.maxPrice, e.currency)}</div>
            <p className="text-sm muted">{formatDateRange(e.startsAt, e.endsAt, e.timezone).split(' · ')[0]}</p>
            <Button size="lg" block disabled={disabled} onClick={() => setOpen(true)}>
              {cta}
            </Button>
            {!disabled && (
              <p className="text-xs muted ticket-panel__note">
                <Icon name="shield" size={14} /> Secure checkout · Instant QR tickets
              </p>
            )}
          </div>
        </aside>
      </div>

      {related && related.length > 0 && (
        <section className="container section">
          <div className="section__head">
            <h2>More events you might like</h2>
          </div>
          <EventGrid items={related} />
        </section>
      )}

      <div className="mobile-cta">
        <div>
          <div className="mobile-cta__price">{priceText(e.minPrice, e.maxPrice, e.currency)}</div>
          <div className="text-xs muted">{formatDateRange(e.startsAt, e.endsAt, e.timezone).split(' · ')[0]}</div>
        </div>
        <Button size="lg" disabled={disabled} onClick={() => setOpen(true)}>
          {cta}
        </Button>
      </div>

      <CheckoutModal event={e} open={open} onClose={close} onPurchased={res.reload} />
    </>
  );
}
