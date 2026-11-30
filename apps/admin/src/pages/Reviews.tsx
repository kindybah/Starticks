import { useMemo, useState } from 'react';
import type { OrganizerRating } from '@starticks/shared';
import { Avatar, Badge, Button, EmptyState, Tabs, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { PageHead, SearchBox, StarIcon, TableSkeleton, useConfirm } from '../components/bits';
import { ago, dateTime } from '../lib';
import { RowMenu } from './Users';
import { t } from '../i18n';

type Row = OrganizerRating & { organizerName: string };
type Vis = 'all' | 'visible' | 'hidden';

function Stars({ n }: { n: number }) {
  return (
    <span className="stars" role="img" aria-label={t('reviews.nOut5Stars', { n })}>
      {[1, 2, 3, 4, 5].map((i) => (
        <StarIcon key={i} filled={i <= n} size={15} />
      ))}
    </span>
  );
}

export function Reviews() {
  const toast = useToast();
  const confirm = useConfirm();
  const [vis, setVis] = useState<Vis>('all');
  const [stars, setStars] = useState<'any' | '1' | '2' | '3' | '4' | '5'>('any');
  const [q, setQ] = useState('');
  const { data, error, loading, reload, setData } = useAsync(() => api.admin.ratings(), []);

  const counts = useMemo(() => {
    const d = data ?? [];
    return { all: d.length, visible: d.filter((r) => !r.hidden).length, hidden: d.filter((r) => r.hidden).length };
  }, [data]);
  const avg = useMemo(() => {
    const v = (data ?? []).filter((r) => !r.hidden);
    return v.length ? (v.reduce((n, r) => n + r.stars, 0) / v.length).toFixed(1) : '—';
  }, [data]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? [])
      .filter((r) => vis === 'all' || (vis === 'hidden' ? r.hidden : !r.hidden))
      .filter((r) => stars === 'any' || r.stars === Number(stars))
      .filter((r) => !term || [r.organizerName, r.userName, r.comment, r.eventTitle].join(' ').toLowerCase().includes(term))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [data, vis, stars, q]);

  const key = (r: Row) => `${r.organizerId}:${r.userId}`;
  const setHidden = async (r: Row, hidden: boolean) => {
    try {
      await api.admin.hideRating(r.organizerId, r.userId, hidden);
      setData((data ?? []).map((x) => (key(x) === key(r) ? { ...x, hidden: hidden || undefined } : x)));
      toast(hidden ? t('reviews.reviewHiddenPublicPage') : t('reviews.reviewVisibleAgain'));
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead
        title={t('reviews.reviews')}
        sub={
          <>
            {t('reviews.ratingsAttendeesLeaveOrganizers')}{data && data.length > 0 && (
              <>
                {' '}{t('reviews.averageVisibleReviews')}{' '}<strong>{avg} ★</strong>
              </>
            )}
          </>
        }
      />
      <div className="card">
        <div className="toolbar">
          <Tabs
            label={t('reviews.filterReviews')}
            value={vis}
            onChange={setVis}
            items={[
              { value: 'all', label: t('common.all'), count: counts.all },
              { value: 'visible', label: t('reviews.visible'), count: counts.visible },
              { value: 'hidden', label: t('common.hidden'), count: counts.hidden },
            ]}
          />
          <div className="row toolbar__right">
            <label className="sr-only" htmlFor="f-stars">
              {t('reviews.filterRating')}
            </label>
            <select id="f-stars" className="input input--sm" value={stars} onChange={(e) => setStars(e.target.value as typeof stars)}>
              <option value="any">{t('reviews.anyRating')}</option>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {t('reviews.nStar', { count: n })}
                </option>
              ))}
            </select>
            <SearchBox label={t('reviews.searchReviews')} placeholder={t('reviews.searchOrganizerReviewerText')} value={q} onChange={setQ} />
          </div>
        </div>
        {loading && !data && <TableSkeleton />}
        {error && <EmptyState icon="x" title={t('reviews.couldntLoadReviews')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />}
        {data && rows.length === 0 && <EmptyState icon="star" title={data.length ? t('reviews.noReviewsMatch') : t('reviews.noReviews')} body={data.length ? t('reviews.tryDifferentFilter') : t('reviews.reviewsAppearHereAfter')} />}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>{t('reviews.reviewer')}</th>
                  <th>{t('common.organizer')}</th>
                  <th>{t('reviews.rating')}</th>
                  <th>{t('reviews.comment')}</th>
                  <th>{t('common.event')}</th>
                  <th>{t('common.date')}</th>
                  <th aria-label={t('common.actions')} />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={key(r)} className={r.hidden ? 'is-muted' : ''}>
                    <td>
                      <div className="cell-user" style={{ minWidth: 160 }}>
                        <Avatar name={r.userName} size={32} />
                        <span className="cell-user__name">{r.userName}</span>
                      </div>
                    </td>
                    <td className="nowrap">{r.organizerName}</td>
                    <td>
                      <div className="stack" style={{ '--gap': '4px' } as React.CSSProperties}>
                        <Stars n={r.stars} />
                        {r.hidden && (
                          <span>
                            <Badge tone="warning">{t('common.hidden')}</Badge>
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="review-cell">
                      {r.comment ? <p className="review-text">{r.comment}</p> : <span className="muted">{t('reviews.noComment')}</span>}
                      {r.reply && <p className="review-reply">{t('reviews.organizerRepliedBody', { body: r.reply.body })}</p>}
                    </td>
                    <td className="cell-clip">{r.eventTitle ?? <span className="muted">—</span>}</td>
                    <td className="nowrap" title={dateTime(r.createdAt)}>
                      {ago(r.createdAt)}
                    </td>
                    <td className="actions-cell">
                      <RowMenu
                        label={t('reviews.actionsUsernameSReview', { userName: r.userName })}
                        items={[
                          r.hidden ? { label: t('reviews.unhide'), icon: 'eye', run: () => void setHidden(r, false) } : { label: t('reviews.hidePublicPage'), icon: 'eye', run: () => void setHidden(r, true) },
                          {
                            label: t('reviews.deleteReview'),
                            icon: 'trash',
                            danger: true,
                            run: () =>
                              confirm.ask({
                                title: t('reviews.deleteReview2'),
                                body: (
                                  <>
                                    <p>
                                      {t('reviews.usernameSStarsStar', { userName: r.userName, stars: r.stars })}{' '}<strong>{r.organizerName}</strong> {' '}{t('reviews.removedGoodOrganizersAverage')}
                                    </p>
                                    <p className="muted text-sm">{t('reviews.keepRecordHideInstead')}</p>
                                  </>
                                ),
                                confirmLabel: t('reviews.deleteReview'),
                                danger: true,
                                run: async () => {
                                  await api.admin.deleteRating(r.organizerId, r.userId);
                                  setData((data ?? []).filter((x) => key(x) !== key(r)));
                                  toast(t('reviews.reviewDeleted'));
                                },
                              }),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {confirm.node}
    </div>
  );
}
