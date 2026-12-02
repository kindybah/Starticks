import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { countryFlag, countryName, formatDateRange, idFromEventParam, type PublicEvent, type TFunction } from '@starticks/shared';
import { CategoryIcon } from '../components/CategoryIcon';
import { Button, Cover, EmptyState, Icon, PageSpinner, buttonClass, useAsync, useI18n, useT, useToast } from '@starticks/ui';
import { appDeepLink, attributionFor, isMobileWeb, saveAttribution, useSponsored } from '../ads';
import { api } from '../api';
import { useAuth } from '../auth';
import { CheckoutModal } from '../components/CheckoutModal';
import { EventGrid, LikeButton } from '../components/EventCard';
import { FollowButton, OrgLogo, RatingInline, VerifiedBadge, useFollow } from '../components/Community';
import { useFeatures } from '../features';
import { categoryName } from '../i18n';
import { chargesTax, downloadIcs, eventPriceText, locationText, mapsUrl, refundText } from '../lib';
import { useFinance } from '../site';

function ShareButton({ event }: { event: PublicEvent }) {
  const toast = useToast();
  const t = useT();
  return (
    <Button
      variant="secondary"
      icon="share"
      aria-label={t('event.share')}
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
          toast(t('common.linkCopied'));
        } catch {
          toast(t('common.copyFailed'), 'error');
        }
      }}
    />
  );
}

/** "Organized by" card: logo, verified badge, rating, followers and a Follow button, linking to /o/:id. */
function EventOrganizer({ organizerId, fallbackName }: { organizerId: string; fallbackName: string }) {
  const { user } = useAuth();
  const { t, locale } = useI18n();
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
          <span className="text-xs muted">{t('event.organizedBy')}</span>
          <strong className="ev-org__name">
            {name}
            {org?.verified && <VerifiedBadge compact />}
          </strong>
          {org && (
            <span className="ev-org__meta text-sm">
              <RatingInline summary={org.rating} />
              <span className="muted">{t('org.followers', { count: follow.followers, n: follow.followers.toLocaleString(locale) })}</span>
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
  const t = useT();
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
    <div className="app-banner" role="region" aria-label={t('appBanner.label')}>
      <span className="app-banner__mark" aria-hidden="true">
        S
      </span>
      <p className="app-banner__text">
        <strong>{t('appBanner.title')}</strong>
        <span>{t('appBanner.body')}</span>
      </p>
      <a className="app-banner__open" href={href}>
        {t('appBanner.open')}
      </a>
      <button
        className="app-banner__close"
        aria-label={t('common.dismiss')}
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

function dateChip(iso: string, tz: string, locale: string) {
  const d = new Date(iso);
  return {
    month: d.toLocaleDateString(locale, { month: 'short', timeZone: tz }).replace('.', '').toUpperCase(),
    day: d.toLocaleDateString(locale, { day: 'numeric', timeZone: tz }),
  };
}

function duration(a: string, b: string, t: TFunction) {
  const mins = Math.round((Date.parse(b) - Date.parse(a)) / 60000);
  if (mins < 60) return t('duration.min', { m: mins });
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h >= 24) return t('duration.days', { count: Math.round(h / 24) });
  return m ? t('duration.hm', { h, m }) : t('duration.hours', { count: h });
}

export function EventPage() {
  const { param = '' } = useParams();
  const id = idFromEventParam(param);
  const { t, locale, lang } = useI18n();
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

  const evTitle = res.data?.event.title;
  useEffect(() => {
    document.title = evTitle ? `${evTitle} · Starticks` : res.error ? `${t('event.notFound')} · Starticks` : 'Starticks';
  }, [evTitle, res.error, t]);

  const related = useSponsored(id ? { placement: 'related', eventId: id } : null, res.data?.related);
  const features = useFeatures();
  const finance = useFinance();

  if (res.loading && !res.data) return <PageSpinner />;
  if (res.error || !res.data)
    return (
      <div className="container">
        <EmptyState
          icon="calendar"
          title={t('event.notFound')}
          body={t('event.notFoundBody')}
          action={
            <Link className={buttonClass('primary')} to="/search">
              {t('common.browseEvents')}
            </Link>
          }
        />
      </div>
    );

  const { event: e } = res.data;
  const chip = dateChip(e.startsAt, e.timezone, locale);
  const free = e.maxPrice === 0;
  // USD: the all-in price (ticket + mandatory Starticks fee); tax is added at checkout.
  const price = eventPriceText(e, finance, t);
  const ended = Date.parse(e.endsAt) < Date.now();
  // Admin switches: maintenance pauses all purchases; with paid tickets off only free tiers can be booked.
  const paused = !ended && !e.soldOut && (features.maintenance || (!features.paidTickets && e.minPrice > 0));
  const pausedNote = features.maintenance ? t('maint.purchases') : t('feature.paidOff');
  const cta = ended ? t('event.ended') : e.soldOut ? t('event.soldOut') : paused ? t('feature.salesPaused') : free ? t('event.reserve') : t('event.getTickets');
  const disabled = ended || e.soldOut || paused;
  const draft = e.status !== 'published';
  /** "🇬🇳 Guinée" — the event's country with its flag, named in the interface language. */
  const country = e.country ? `${countryFlag(e.country)} ${countryName(e.country, lang)}` : '';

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
          {draft && <div className="alert alert--warning" style={{ marginBottom: 16 }}>{t('event.draft')}</div>}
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
            {categoryName(t, e.category)}
          </Link>
          <h1 className="ev-title">{e.title}</h1>
          {e.summary && <p className="ev-summary">{e.summary}</p>}

          <EventOrganizer organizerId={e.organizerId} fallbackName={e.organizerName} />

          <section className="ev-section">
            <h2>{t('event.dateTime')}</h2>
            <div className="ev-info">
              <span className="ev-info__icon">
                <Icon name="calendar" />
              </span>
              <div>
                <p className="ev-info__main">{formatDateRange(e.startsAt, e.endsAt, e.timezone)}</p>
                <p className="text-sm muted">
                  {duration(e.startsAt, e.endsAt, t)} · {e.timezone.replace(/_/g, ' ')}
                </p>
                <button className="link-btn text-sm" onClick={() => downloadIcs(e)}>
                  {t('common.addToCalendar')}
                </button>
              </div>
            </div>
          </section>

          <section className="ev-section">
            <h2>{t('event.location')}</h2>
            <div className="ev-info">
              <span className="ev-info__icon">
                <Icon name={e.format === 'online' ? 'globe' : 'pin'} />
              </span>
              <div>
                {e.format === 'online' || !e.venue ? (
                  <>
                    <p className="ev-info__main">{t('event.onlineEvent')}</p>
                    <p className="text-sm muted">{t('event.onlineBody')}</p>
                    {country && <p className="text-sm muted">{country}</p>}
                  </>
                ) : (
                  <>
                    <p className="ev-info__main">{e.venue.name}</p>
                    <p className="text-sm muted">
                      {/* The structured country replaces the free-text venue country so it isn't shown twice. */}
                      {[locationText({ ...e, venue: { ...e.venue, name: '', country: country ? '' : e.venue.country } }, t).replace(/^(, )+/, ''), country]
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                    <a className="text-sm" href={mapsUrl(e)} target="_blank" rel="noreferrer">
                      {t('event.directions')} <Icon name="external" size={14} style={{ verticalAlign: '-2px' }} />
                    </a>
                  </>
                )}
              </div>
            </div>
          </section>

          {e.description && (
            <section className="ev-section">
              <h2>{t('event.about')}</h2>
              <div className="ev-desc">{e.description}</div>
            </section>
          )}

          <section className="ev-section">
            <h2>{t('event.refundPolicy')}</h2>
            <p className="ev-desc">{refundText(e.refundPolicy, t)}</p>
          </section>

          {e.tags.length > 0 && (
            <section className="ev-section">
              <h2>{t('event.tags')}</h2>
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
            <div className="ticket-panel__price">
              {price.text}
              {price.allIn && <span className="price-incl"> {t('price.inclFees')}</span>}
            </div>
            {price.allIn && chargesTax(finance) && <p className="price-tax">{t('price.plusTax')}</p>}
            <p className="text-sm muted">{formatDateRange(e.startsAt, e.endsAt, e.timezone).split(' · ')[0]}</p>
            <Button size="lg" block disabled={disabled} onClick={() => setOpen(true)}>
              {cta}
            </Button>
            {!disabled && (
              <p className="text-xs muted ticket-panel__note">
                <Icon name="shield" size={14} /> {t('event.secure')}
              </p>
            )}
            {paused && (
              <p className="text-xs muted ticket-panel__note" role="note">
                <Icon name="clock" size={14} /> {pausedNote}
              </p>
            )}
          </div>
        </aside>
      </div>

      {related && related.length > 0 && (
        <section className="container section">
          <div className="section__head">
            <h2>{t('event.more')}</h2>
          </div>
          <EventGrid items={related} />
        </section>
      )}

      <div className="mobile-cta">
        <div>
          <div className="mobile-cta__price">
            {price.text}
            {price.allIn && <span className="price-incl"> {t('price.inclFees')}</span>}
          </div>
          <div className="text-xs muted">
            {price.allIn && chargesTax(finance) ? `${t('price.plusTax')} · ` : ''}
            {formatDateRange(e.startsAt, e.endsAt, e.timezone).split(' · ')[0]}
          </div>
        </div>
        <Button size="lg" disabled={disabled} onClick={() => setOpen(true)}>
          {cta}
        </Button>
      </div>

      <CheckoutModal event={e} open={open} onClose={close} onPurchased={res.reload} />
    </>
  );
}
