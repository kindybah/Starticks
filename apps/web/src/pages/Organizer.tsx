import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import type { OrganizerRating, PublicOrganizer, RatingList } from '@starticks/shared';
import { Alert, Button, Cover, EmptyState, Field, Icon, Modal, PageSpinner, Skeleton, Textarea, buttonClass, useAsync, useToast } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { EventGrid } from '../components/EventCard';
import { FollowButton, OrgLogo, RatingBreakdown, StarInput, Stars, UserAvatar, VerifiedBadge, plural, relTime, useFollow } from '../components/Community';

const handle = (v: string) => v.trim().replace(/^@/, '');
const isUrl = (v: string) => /^https?:\/\//i.test(v.trim());

/** Turns the organizer's website and social handles into safe outbound links. */
function socialLinks(o: PublicOrganizer) {
  const out: { label: string; href: string; text: string }[] = [];
  const clean = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  if (o.website && isUrl(o.website)) out.push({ label: 'Website', href: o.website, text: clean(o.website) });
  if (o.instagram) out.push({ label: 'Instagram', href: isUrl(o.instagram) ? o.instagram : `https://instagram.com/${encodeURIComponent(handle(o.instagram))}`, text: `@${handle(o.instagram).replace(/^.*\//, '')}` });
  if (o.x) out.push({ label: 'X', href: isUrl(o.x) ? o.x : `https://x.com/${encodeURIComponent(handle(o.x))}`, text: `@${handle(o.x).replace(/^.*\//, '')}` });
  if (o.tiktok) out.push({ label: 'TikTok', href: isUrl(o.tiktok) ? o.tiktok : `https://www.tiktok.com/@${encodeURIComponent(handle(o.tiktok))}`, text: `@${handle(o.tiktok).replace(/^.*\//, '')}` });
  if (o.facebook) out.push({ label: 'Facebook', href: isUrl(o.facebook) ? o.facebook : `https://facebook.com/${encodeURIComponent(handle(o.facebook))}`, text: isUrl(o.facebook) ? clean(o.facebook) : handle(o.facebook) });
  return out;
}

function ReviewItem({ r, orgName, mine, onEdit }: { r: OrganizerRating; orgName: string; mine?: boolean; onEdit?: () => void }) {
  return (
    <li className={`review${mine ? ' review--mine' : ''}`}>
      <div className="review__head">
        <UserAvatar name={r.userName} src={r.userAvatarUrl} size={40} />
        <div className="review__who">
          <strong>
            {r.userName}
            {mine && <span className="badge badge--brand review__you">You</span>}
          </strong>
          <span className="text-xs muted">
            {r.eventTitle ? `Attended ${r.eventTitle} · ` : ''}
            <time dateTime={r.updatedAt}>{relTime(r.updatedAt)}</time>
          </span>
        </div>
        <span className="spacer" />
        <Stars value={r.stars} size={16} label={`${r.stars} out of 5 stars`} />
      </div>
      {r.comment && <p className="review__body">{r.comment}</p>}
      {r.reply && (
        <div className="review__reply">
          <span className="text-xs review__reply-head">
            <Icon name="message" size={14} /> Reply from {orgName}
          </span>
          <p>{r.reply.body}</p>
        </div>
      )}
      {mine && onEdit && (
        <div className="review__actions">
          <Button variant="ghost" size="sm" icon="edit" onClick={onEdit}>
            Edit your review
          </Button>
        </div>
      )}
    </li>
  );
}

function RateDialog({
  open,
  onClose,
  org,
  mine,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  org: PublicOrganizer;
  mine?: OrganizerRating;
  onSaved: (r: OrganizerRating | null) => void;
}) {
  const toast = useToast();
  const [stars, setStars] = useState(mine?.stars ?? 0);
  const [comment, setComment] = useState(mine?.comment ?? '');
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStars(mine?.stars ?? 0);
    setComment(mine?.comment ?? '');
    setIssues({});
    setError('');
    setConfirmDelete(false);
  }, [open, mine]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!stars) return setIssues({ stars: 'Pick 1 to 5 stars' });
    setBusy('save');
    try {
      const r = await api.rate(org.id, { stars, comment: comment.trim() || undefined });
      onSaved(r.rating);
      toast(mine ? 'Review updated' : 'Thanks for your review');
      onClose();
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.issues).length) setIssues(err.issues);
      else setError(err instanceof ApiError ? err.message : 'Couldn’t save your review. Try again.');
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy('delete');
    try {
      await api.deleteRating(org.id);
      onSaved(null);
      toast('Review deleted');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Couldn’t delete your review. Try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={mine ? 'Edit your review' : `Rate ${org.name}`} width={520}>
      <form className="stack" style={{ '--gap': '18px' } as React.CSSProperties} onSubmit={save} noValidate>
        <p className="text-sm muted">How was your experience at their events? Your name and photo appear with your review.</p>
        {error && <Alert tone="error">{error}</Alert>}
        <StarInput value={stars} onChange={(n) => (setStars(n), setIssues(({ stars: _s, ...rest }) => rest))} error={issues.stars} />
        <Field label="Your review" optional error={issues.comment} hint={`${comment.length}/1000`}>
          {(p) => (
            <Textarea
              {...p}
              rows={4}
              value={comment}
              onChange={(e) => setComment(e.target.value.slice(0, 1000))}
              placeholder="What stood out? Sound, venue, entry, the crowd…"
            />
          )}
        </Field>
        <div className="rate-actions">
          {mine &&
            (confirmDelete ? (
              <span className="rate-actions__confirm">
                <span className="text-sm">Delete your review?</span>
                <Button variant="danger" size="sm" onClick={remove} loading={busy === 'delete'}>
                  Yes, delete
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                  Keep it
                </Button>
              </span>
            ) : (
              <Button variant="ghost" icon="trash" onClick={() => setConfirmDelete(true)} disabled={!!busy}>
                Delete
              </Button>
            ))}
          <span className="spacer" />
          <Button variant="secondary" onClick={onClose} disabled={!!busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy === 'save'} disabled={busy === 'delete'}>
            {mine ? 'Save changes' : 'Post review'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function Reviews({ org, ratings, mine, onRate, loading }: { org: PublicOrganizer; ratings?: RatingList; mine?: OrganizerRating; onRate: () => void; loading: boolean }) {
  const canRate = !!org.viewer?.canRate;
  const others = (ratings?.items ?? []).filter((r) => r.userId !== mine?.userId);
  const summary = ratings?.summary ?? org.rating;
  return (
    <section className="org-section" aria-labelledby="reviews-h">
      <div className="section__head">
        <h2 id="reviews-h">Ratings and reviews</h2>
      </div>
      <div className="reviews-layout">
        <div className="reviews-side">
          <div className="card card--pad">
            <RatingBreakdown summary={summary} />
          </div>
          {canRate && !mine && (
            <div className="card card--pad rate-cta">
              <strong>Been to one of their events?</strong>
              <p className="text-sm muted">Share how it went to help others pick their next night out.</p>
              <Button icon="star" onClick={onRate} block>
                Rate this organizer
              </Button>
            </div>
          )}
        </div>
        <div>
          {loading && !ratings ? (
            <div className="stack">
              <Skeleton h={88} r={16} />
              <Skeleton h={88} r={16} />
            </div>
          ) : !mine && others.length === 0 ? (
            <EmptyState icon="star" title="No reviews yet" body={canRate ? 'Be the first to share how their event went.' : 'Reviews from people who attended will show up here.'} />
          ) : (
            <ul className="reviews">
              {mine && <ReviewItem r={mine} orgName={org.name} mine onEdit={onRate} />}
              {others.map((r) => (
                <ReviewItem key={r.userId} r={r} orgName={org.name} />
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

export function OrganizerPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const res = useAsync(() => api.organizerPage(id), [id, user?.id]);
  const ratingsRes = useAsync(() => api.ratings(id), [id]);
  const [rateOpen, setRateOpen] = useState(false);
  const [mine, setMine] = useState<OrganizerRating | undefined>(undefined);
  const [showAllPast, setShowAllPast] = useState(false);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);

  const org = res.data?.organizer;
  useEffect(() => setMine(org?.viewer?.myRating), [org]);
  useEffect(() => {
    if (org) document.title = `${org.name} · Starticks`;
  }, [org]);

  const initialFollow = useMemo(() => (org ? { following: !!org.viewer?.following, followers: org.followers } : undefined), [org]);
  const follow = useFollow(org?.id, initialFollow);

  if (res.loading && !res.data) return <PageSpinner />;
  if (res.error || !org)
    return (
      <div className="container page">
        <EmptyState
          icon="users"
          title="We couldn’t find that organizer"
          body="The link may be wrong, or the organizer is no longer on Starticks."
          action={
            <Link to="/search" className={buttonClass('primary')}>
              Browse events
            </Link>
          }
        />
      </div>
    );

  const { upcoming, past } = res.data!;
  const links = socialLinks(org);
  const isSelf = user?.id === org.id;
  const since = new Date(org.memberSince).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const pastShown = showAllPast ? past : past.slice(0, 4);

  const share = async () => {
    try {
      if (navigator.share) return await navigator.share({ title: org.name, url: location.href });
      await navigator.clipboard.writeText(location.href);
      toast('Link copied to clipboard');
    } catch {
      /* dismissed */
    }
  };

  return (
    <>
      <section className="org-hero">
        <div className="container org-hero__inner">
          <Cover src={org.coverUrl} alt="" seed={org.id} ratio="4 / 1" className="org-hero__cover" />
          <div className="org-head">
            <div className="org-head__logo">
              <OrgLogo name={org.name} src={org.logoUrl} size={120} />
            </div>
            <div className="org-head__main">
              <h1 className="org-head__name">
                {org.name}
                {org.verified && <VerifiedBadge />}
              </h1>
              <p className="org-head__meta text-sm">
                {org.city && (
                  <span>
                    <Icon name="pin" size={16} /> {org.city}
                  </span>
                )}
                <span>
                  <Icon name="calendar" size={16} /> On Starticks since {since}
                </span>
              </p>
              <dl className="org-stats">
                <div>
                  <dt>Followers</dt>
                  <dd aria-live="polite">{follow.followers.toLocaleString('en-US')}</dd>
                </div>
                <div>
                  <dt>Rating</dt>
                  <dd>
                    {org.rating.count ? (
                      <>
                        <Icon name="star" size={16} filled className="org-stats__star" /> {(ratingsRes.data?.summary ?? org.rating).average.toFixed(1)}
                      </>
                    ) : (
                      '–'
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Events hosted</dt>
                  <dd>{org.eventsHosted}</dd>
                </div>
              </dl>
            </div>
            <div className="org-head__actions">
              {!isSelf && <FollowButton following={follow.following} busy={follow.busy} onClick={follow.toggle} name={org.name} />}
              <Button variant="secondary" icon="share" aria-label="Share organizer" onClick={share} />
            </div>
          </div>
        </div>
      </section>

      <div className="container org-body">
        {(org.bio || links.length > 0) && (
          <section className="org-about" aria-label={`About ${org.name}`}>
            {org.bio && <p className="org-about__bio">{org.bio}</p>}
            {links.length > 0 && (
              <ul className="org-links">
                {links.map((l) => (
                  <li key={l.label}>
                    <a href={l.href} target="_blank" rel="noopener noreferrer nofollow" className="org-link">
                      <Icon name={l.label === 'Website' ? 'globe' : 'external'} size={16} />
                      <span className="org-link__label">{l.label}</span>
                      <span className="org-link__text">{l.text}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section className="org-section" aria-labelledby="upcoming-h">
          <div className="section__head">
            <h2 id="upcoming-h">
              Upcoming events <span className="org-count">{upcoming.length}</span>
            </h2>
          </div>
          {upcoming.length ? (
            <>
              <EventGrid events={showAllUpcoming ? upcoming : upcoming.slice(0, 8)} />
              {upcoming.length > 8 && (
                <div className="org-more">
                  <Button variant="secondary" onClick={() => setShowAllUpcoming((v) => !v)} aria-expanded={showAllUpcoming}>
                    {showAllUpcoming ? 'Show fewer' : `Show all ${upcoming.length} events`}
                  </Button>
                </div>
              )}
            </>
          ) : (
            <EmptyState
              icon="calendar"
              title="No upcoming events right now"
              body={follow.following ? 'You’ll hear about it as soon as they announce something.' : 'Follow them to hear about new events first.'}
            />
          )}
        </section>

        <Reviews org={org} ratings={ratingsRes.data} mine={mine} loading={ratingsRes.loading} onRate={() => setRateOpen(true)} />

        {past.length > 0 && (
          <section className="org-section" aria-labelledby="past-h">
            <div className="section__head">
              <h2 id="past-h">
                Past events <span className="org-count">{past.length}</span>
              </h2>
              {past.length > 4 && (
                <button className="link-btn see-all" onClick={() => setShowAllPast((v) => !v)} aria-expanded={showAllPast}>
                  {showAllPast ? 'Show fewer' : `Show all ${plural(past.length, 'event')}`}
                </button>
              )}
            </div>
            <div className="org-past">
              <EventGrid events={pastShown} />
            </div>
          </section>
        )}
      </div>

      <RateDialog
        open={rateOpen}
        onClose={() => setRateOpen(false)}
        org={org}
        mine={mine}
        onSaved={(r) => {
          setMine(r ?? undefined);
          ratingsRes.reload();
        }}
      />
    </>
  );
}
