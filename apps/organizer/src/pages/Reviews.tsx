import { useState } from 'react';
import { ApiError } from '@starticks/client';
import { RatingReplyInput, type OrganizerRating, type RatingSummary } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Icon, Skeleton, Textarea, cx, useAsync, useToast } from '@starticks/ui';
import { relativeTime } from '@starticks/ui/notifications';
import { api } from '../api';
import { useAuth } from '../auth';
import { useOrgAccount } from '../useOrgAccount';
import { usePageHeader } from '../components/Shell';
import { UserAvatar } from '../components/bits';
import { longDate, publicOrganizerUrl } from '../lib';
import { t } from '../i18n';

export function Stars({ value, size = 16, label }: { value: number; size?: number; label?: string }) {
  return (
    <span className="stars" role="img" aria-label={label ?? t('reviews.valueOut5Stars', { value })}>
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = Math.max(0, Math.min(1, value - (i - 1)));
        return (
          <span key={i} className="stars__star" style={{ width: size, height: size }}>
            <Icon name="star" size={size} className="stars__empty" />
            <span className="stars__fill" style={{ width: `${fill * 100}%` }}>
              <Icon name="star" size={size} filled />
            </span>
          </span>
        );
      })}
    </span>
  );
}

export function RatingSummaryCard({ summary, followers }: { summary: RatingSummary; followers?: number }) {
  const max = Math.max(1, ...summary.distribution);
  return (
    <section className="card ratingsum" aria-labelledby="rs-title">
      <h2 id="rs-title" className="sr-only">
        {t('reviews.ratingSummary')}
      </h2>
      <div className="ratingsum__avg">
        <span className="ratingsum__num">{summary.count ? summary.average.toFixed(1) : '–'}</span>
        <Stars value={summary.average} size={20} />
        <span className="text-sm muted">
          {t('reviews.countReview', { count: summary.count })}
        </span>
      </div>
      <ul className="ratingsum__bars" aria-label={t('reviews.ratingDistribution')}>
        {[5, 4, 3, 2, 1].map((s) => {
          const n = summary.distribution[s - 1] ?? 0;
          return (
            <li key={s}>
              <span className="ratingsum__label">
                {s} <Icon name="star" size={12} filled />
              </span>
              <span className="ratingsum__bar" aria-hidden="true">
                <span style={{ width: `${(n / max) * 100}%` }} />
              </span>
              <span className="ratingsum__count tnum">
                {n}
                <span className="sr-only"> {t('reviews.starReviews', { s, count: n })}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {followers !== undefined && (
        <div className="ratingsum__followers">
          <span className="ratingsum__ficon" aria-hidden="true">
            <Icon name="users" size={20} />
          </span>
          <span>
            <strong className="ratingsum__fnum tnum">{followers.toLocaleString()}</strong>
            <span className="text-sm muted">{t('reviews.followers', { count: followers })}</span>
          </span>
        </div>
      )}
    </section>
  );
}

export function ReviewsPage() {
  usePageHeader({ title: t('common.reviews') });
  const { user: me } = useAuth();
  const user = useOrgAccount().account ?? me;
  const list = useAsync(() => api.organizer.ratings(), []);
  const page = useAsync(() => api.organizerPage(user!.id), [user!.id]);
  const [filter, setFilter] = useState<'all' | 'unreplied'>('all');

  const items = [...(list.data?.items ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const unreplied = items.filter((r) => !r.reply && !r.hidden);
  const rows = filter === 'all' ? items : unreplied;
  const replace = (r: OrganizerRating) => list.data && list.setData({ ...list.data, items: list.data.items.map((x) => (x.userId === r.userId ? r : x)) });

  return (
    <div className="reviews-grid">
      <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
        {list.data ? <RatingSummaryCard summary={list.data.summary} followers={page.data?.organizer.followers} /> : <Skeleton h={260} r={16} />}
        <section className="card section reviews-tip">
          <h3 className="h3">{t('reviews.replyingReviews')}</h3>
          <p className="muted text-sm">{t('reviews.repliesShowUnderReview')}</p>
          <a href={publicOrganizerUrl(user!.id)} target="_blank" rel="noreferrer" className="text-sm" style={{ fontWeight: 700 }}>
            {t('common.viewPublicPage')}{' '}<Icon name="external" size={14} />
          </a>
        </section>
      </div>

      <div className="stack" style={{ '--gap': '16px', minWidth: 0 } as React.CSSProperties}>
        {list.error && <Alert tone="error">{t('reviews.couldntLoadReviewsMessage', { message: list.error.message })}</Alert>}
        {list.data && items.length > 0 && (
          <div className="tabs" role="tablist" aria-label={t('reviews.filterReviews')}>
            <button role="tab" className="tab" aria-selected={filter === 'all'} onClick={() => setFilter('all')}>
              {t('common.all')}{' '}<span className="tab__count">{items.length}</span>
            </button>
            <button role="tab" className="tab" aria-selected={filter === 'unreplied'} onClick={() => setFilter('unreplied')}>
              {t('reviews.needsReply')}{' '}<span className="tab__count">{unreplied.length}</span>
            </button>
          </div>
        )}
        {!list.data && !list.error ? (
          <div className="stack">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} h={140} r={16} />
            ))}
          </div>
        ) : list.data && items.length === 0 ? (
          <div className="card">
            <EmptyState icon="star" title={t('reviews.noReviews')} body={t('reviews.afterEventsAttendeesRate')} />
          </div>
        ) : rows.length === 0 ? (
          <div className="card">
            <EmptyState icon="check" title={t('reviews.youveRepliedEverything')} body={t('reviews.niceWorkNewReviews')} />
          </div>
        ) : (
          <ul className="reviews">
            {rows.map((r) => (
              <Review key={r.userId} r={r} onSaved={replace} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Review({ r, onSaved }: { r: OrganizerRating; onSaved: (r: OrganizerRating) => void }) {
  const { user: me } = useAuth();
  const user = useOrgAccount().account ?? me;
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(r.reply?.body ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const id = `reply-${r.userId}`;

  async function save() {
    const p = RatingReplyInput.safeParse({ body: text });
    if (!p.success) return setErr(p.error.issues[0]?.message ?? t('reviews.writeReply'));
    setBusy(true);
    setErr('');
    try {
      const next = await api.organizer.replyToRating(r.userId, p.data.body);
      onSaved(next);
      setEditing(false);
      toast(r.reply ? t('reviews.replyUpdated') : t('reviews.replyPosted'));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : t('reviews.couldntSaveReply'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={cx('card review', r.hidden && 'is-hidden')}>
      <div className="review__head">
        <UserAvatar name={r.userName} url={r.userAvatarUrl} size={40} />
        <span className="review__who">
          <strong>{r.userName}</strong>
          <span className="text-xs muted" title={longDate(r.createdAt)}>
            {relativeTime(r.createdAt)}
          </span>
        </span>
        <span className="spacer" />
        <Stars value={r.stars} />
      </div>
      {(r.eventTitle || r.hidden) && (
        <div className="review__tags">
          {r.eventTitle && (
            <span className="review__event">
              <Icon name="calendar" size={14} /> {r.eventTitle}
            </span>
          )}
          {r.hidden && <Badge tone="warning">{t('reviews.hiddenStarticks')}</Badge>}
        </div>
      )}
      {r.comment ? <p className="review__comment">{r.comment}</p> : <p className="review__comment muted">{t('reviews.noCommentJustRating')}</p>}

      {editing ? (
        <div className="review__form">
          <label htmlFor={id} className="field__label">
            {r.reply ? t('reviews.editReply') : t('reviews.replySplit', { split: r.userName.split(' ')[0] })}
          </label>
          <Textarea
            id={id}
            rows={3}
            maxLength={1000}
            value={text}
            autoFocus
            aria-invalid={err ? true : undefined}
            aria-describedby={err ? `${id}-err` : undefined}
            onChange={(e) => {
              setText(e.target.value);
              setErr('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false);
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void save();
            }}
            placeholder={t('reviews.thanksComing')}
          />
          <div className="row review__formfoot">
            {err ? (
              <span className="field__error" id={`${id}-err`} role="alert">
                {err}
              </span>
            ) : (
              <span className="text-xs muted">{t('reviews.length1000ShownPublicly', { length: text.length })}</span>
            )}
            <span className="spacer" />
            <Button variant="ghost" size="sm" onClick={() => { setEditing(false); setText(r.reply?.body ?? ''); setErr(''); }}>
              {t('common.cancel')}
            </Button>
            <Button size="sm" loading={busy} onClick={() => void save()}>
              {r.reply ? t('reviews.saveReply') : t('reviews.postReply')}
            </Button>
          </div>
        </div>
      ) : r.reply ? (
        <div className="review__reply">
          <div className="review__replyhead">
            <strong className="text-sm">{user!.organizerName}</strong>
            <span className="text-xs muted">{t('reviews.repliedRelativetime', { relativeTime: relativeTime(r.reply.at) })}</span>
            <span className="spacer" />
            <button className="linkbtn text-sm" onClick={() => { setText(r.reply!.body); setEditing(true); }}>
              <Icon name="edit" size={14} /> {t('common.edit')}
            </button>
          </div>
          <p className="text-sm">{r.reply.body}</p>
        </div>
      ) : (
        !r.hidden && (
          <div>
            <Button variant="secondary" size="sm" icon="message" onClick={() => setEditing(true)}>
              {t('reviews.reply')}
            </Button>
          </div>
        )
      )}
    </li>
  );
}
