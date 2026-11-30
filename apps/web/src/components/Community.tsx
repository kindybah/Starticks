import { useEffect, useId, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import type { OrganizerCard, RatingSummary } from '@starticks/shared';
import { Avatar, Button, Icon, cx, useToast } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';

/* ------------------------------------------------------------------ Avatar with photo */

/**
 * Local dev only: the in-memory API returns absolute dev-upload URLs on its own port with a same-origin
 * resource policy, so load them through this app's /api proxy instead. Real (S3/CloudFront) URLs pass through.
 */
export function imageUrl(src?: string) {
  if (!src) return src;
  try {
    const u = new URL(src, location.origin);
    if (u.origin !== location.origin && u.pathname.startsWith('/api/dev-uploads/')) return location.origin + u.pathname;
  } catch {
    /* leave as is */
  }
  return src;
}

/** Round photo avatar that falls back to initials when there's no image (or it fails to load). */
export function UserAvatar({ name, src, size = 36, className }: { name: string; src?: string; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <Avatar name={name} size={size} />;
  return (
    <img
      className={cx('uavatar', className)}
      src={imageUrl(src)}
      alt=""
      width={size}
      height={size}
      style={{ '--size': `${size}px` } as CSSProperties}
      onError={() => setFailed(true)}
    />
  );
}

/** Square-ish organizer logo with an initials fallback. */
export function OrgLogo({ name, src, size = 56 }: { name: string; src?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <span className="org-logo" style={{ '--size': `${size}px` } as CSSProperties}>
      {src && !failed ? <img src={imageUrl(src)} alt={`${name} logo`} onError={() => setFailed(true)} /> : <span aria-hidden="true">{initials || '?'}</span>}
    </span>
  );
}

export function VerifiedBadge({ compact }: { compact?: boolean }) {
  return (
    <span className={cx('verified', compact && 'verified--compact')} title="Verified organizer">
      <Icon name="verified" size={compact ? 16 : 18} />
      {compact ? <span className="sr-only">Verified organizer</span> : 'Verified'}
    </span>
  );
}

/* ------------------------------------------------------------------ Stars */

/** Read-only star row (supports halves via a clipped overlay). */
export function Stars({ value, size = 16, label }: { value: number; size?: number; label?: string }) {
  const pct = Math.max(0, Math.min(5, value)) * 20;
  return (
    <span className="stars" role="img" aria-label={label ?? `${value.toFixed(1)} out of 5 stars`} style={{ '--size': `${size}px` } as CSSProperties}>
      <span className="stars__base" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <Icon key={i} name="star" size={size} />
        ))}
      </span>
      <span className="stars__fill" aria-hidden="true" style={{ width: `${pct}%` }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <Icon key={i} name="star" size={size} filled />
        ))}
      </span>
    </span>
  );
}

const STAR_WORDS = ['', 'Poor', 'Fair', 'Good', 'Great', 'Excellent'];

/** Accessible 1–5 star picker: a radio group (arrow keys move, Space/Enter pick). */
export function StarInput({ value, onChange, error }: { value: number; onChange: (n: number) => void; error?: string }) {
  const [hover, setHover] = useState(0);
  const name = useId();
  const shown = hover || value;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(Math.min(5, (value || 0) + 1));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(Math.max(1, (value || 2) - 1));
    }
  };
  return (
    <div className="star-input-wrap">
      <div className="star-input" role="radiogroup" aria-label="Your rating" aria-invalid={error ? true : undefined} onMouseLeave={() => setHover(0)} onKeyDown={onKey}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            name={name}
            aria-checked={value === n}
            aria-label={`${n} star${n > 1 ? 's' : ''} · ${STAR_WORDS[n]}`}
            tabIndex={value ? (value === n ? 0 : -1) : n === 1 ? 0 : -1}
            className={cx('star-input__btn', n <= shown && 'star-input__btn--on')}
            onMouseEnter={() => setHover(n)}
            onClick={() => onChange(n)}
          >
            <Icon name="star" size={32} filled={n <= shown} />
          </button>
        ))}
        <span className="star-input__word" aria-hidden="true">
          {STAR_WORDS[shown]}
        </span>
      </div>
      {error && (
        <span className="field__error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

/** Average, count and 5→1 distribution bars. */
export function RatingBreakdown({ summary }: { summary: RatingSummary }) {
  const max = Math.max(1, summary.count);
  return (
    <div className="rating-sum">
      <div className="rating-sum__score">
        <strong>{summary.count ? summary.average.toFixed(1) : '–'}</strong>
        <Stars value={summary.average} size={18} />
        <span className="text-sm muted">
          {summary.count} rating{summary.count === 1 ? '' : 's'}
        </span>
      </div>
      <ul className="rating-sum__bars" aria-label="Rating distribution">
        {[5, 4, 3, 2, 1].map((s) => {
          const n = summary.distribution[s - 1] ?? 0;
          return (
            <li key={s} className="rating-sum__row">
              <span className="rating-sum__label">
                {s} <Icon name="star" size={12} filled />
              </span>
              <span className="rating-sum__track" aria-hidden="true">
                <span style={{ width: `${(n / max) * 100}%` }} />
              </span>
              <span className="rating-sum__n">
                {n}
                <span className="sr-only"> {s}-star ratings</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** "4.7 ★ (3)" inline. */
export function RatingInline({ summary }: { summary: RatingSummary }) {
  if (!summary.count) return <span className="text-sm muted">No ratings yet</span>;
  return (
    <span className="rating-inline">
      <Icon name="star" size={14} filled />
      <strong>{summary.average.toFixed(1)}</strong>
      <span className="muted">
        ({summary.count}
        <span className="sr-only"> ratings</span>)
      </span>
    </span>
  );
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/* ------------------------------------------------------------------ Follow */

/**
 * Follow state with optimistic toggling. Signed out, it sends people to log in and back here with
 * `?follow=1`, which completes the follow once they return.
 */
export function useFollow(orgId: string | undefined, initial: { following: boolean; followers: number } | undefined) {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const loc = useLocation();
  const [state, setState] = useState(initial ?? { following: false, followers: 0 });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (initial) setState(initial);
  }, [initial?.following, initial?.followers]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = async (follow: boolean) => {
    if (!orgId) return;
    const prev = state;
    setState({ following: follow, followers: Math.max(0, prev.followers + (follow ? 1 : -1)) });
    setBusy(true);
    try {
      const r = follow ? await api.follow(orgId) : await api.unfollow(orgId);
      setState(r);
    } catch (err) {
      setState(prev);
      toast(err instanceof ApiError ? err.message : 'Couldn’t update. Try again.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => {
    if (!user) {
      const params = new URLSearchParams(loc.search);
      params.set('follow', '1');
      const back = `${loc.pathname}?${params}`;
      navigate(`/login?next=${encodeURIComponent(back)}`);
      return;
    }
    void set(!state.following);
  };

  // Back from logging in with ?follow=1: finish the follow and tidy the URL.
  useEffect(() => {
    if (!user || !orgId || !initial) return;
    const params = new URLSearchParams(loc.search);
    if (params.get('follow') !== '1') return;
    params.delete('follow');
    navigate({ pathname: loc.pathname, search: params.toString() ? `?${params}` : '' }, { replace: true });
    if (!initial.following && user.id !== orgId) {
      void set(true).then(() => toast('You’re following them now'));
    }
  }, [user, orgId, initial]); // eslint-disable-line react-hooks/exhaustive-deps

  return { ...state, busy, toggle };
}

export function FollowButton({ following, busy, onClick, name, size = 'md' }: { following: boolean; busy?: boolean; onClick: () => void; name: string; size?: 'sm' | 'md' }) {
  return (
    <Button
      variant={following ? 'secondary' : 'primary'}
      size={size}
      icon={following ? 'check' : 'plus'}
      aria-pressed={following}
      aria-label={following ? `Following ${name}. Select to unfollow` : `Follow ${name}`}
      onClick={onClick}
      disabled={busy}
      className={cx('follow-btn', following && 'follow-btn--on')}
    >
      {following ? 'Following' : 'Follow'}
    </Button>
  );
}

/* ------------------------------------------------------------------ Organizer card */

export function OrganizerCardView({ org, action }: { org: OrganizerCard; action?: React.ReactNode }) {
  return (
    <article className="ocard card">
      <Link to={`/o/${org.id}`} className="ocard__link" aria-label={org.name} />
      <OrgLogo name={org.name} src={org.logoUrl} size={64} />
      <div className="ocard__body">
        <h3 className="ocard__name">
          <span>{org.name}</span>
          {org.verified && <VerifiedBadge compact />}
        </h3>
        <p className="ocard__meta text-sm">
          <RatingInline summary={org.rating} />
          {org.city && (
            <span className="muted">
              <Icon name="pin" size={14} /> {org.city}
            </span>
          )}
        </p>
        <p className="text-sm muted">
          {plural(org.followers, 'follower')} · {plural(org.upcomingEvents, 'upcoming event')}
        </p>
      </div>
      {action && <div className="ocard__action">{action}</div>}
    </article>
  );
}

export function relTime(iso: string) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
