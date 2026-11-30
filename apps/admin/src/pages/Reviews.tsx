import { useMemo, useState } from 'react';
import type { OrganizerRating } from '@starticks/shared';
import { Avatar, Badge, Button, EmptyState, Tabs, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { PageHead, SearchBox, StarIcon, TableSkeleton, useConfirm } from '../components/bits';
import { ago, dateTime } from '../lib';
import { RowMenu } from './Users';

type Row = OrganizerRating & { organizerName: string };
type Vis = 'all' | 'visible' | 'hidden';

function Stars({ n }: { n: number }) {
  return (
    <span className="stars" role="img" aria-label={`${n} out of 5 stars`}>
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
      toast(hidden ? 'Review hidden from the public page' : 'Review is visible again');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead
        title="Reviews"
        sub={
          <>
            Ratings attendees leave for organizers. Hide reviews that break the guidelines; hidden reviews don’t count towards the average.
            {data && data.length > 0 && (
              <>
                {' '}
                Average of visible reviews: <strong>{avg} ★</strong>
              </>
            )}
          </>
        }
      />
      <div className="card">
        <div className="toolbar">
          <Tabs
            label="Filter reviews"
            value={vis}
            onChange={setVis}
            items={[
              { value: 'all', label: 'All', count: counts.all },
              { value: 'visible', label: 'Visible', count: counts.visible },
              { value: 'hidden', label: 'Hidden', count: counts.hidden },
            ]}
          />
          <div className="row toolbar__right">
            <label className="sr-only" htmlFor="f-stars">
              Filter by rating
            </label>
            <select id="f-stars" className="input input--sm" value={stars} onChange={(e) => setStars(e.target.value as typeof stars)}>
              <option value="any">Any rating</option>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} star{n === 1 ? '' : 's'}
                </option>
              ))}
            </select>
            <SearchBox label="Search reviews" placeholder="Search organizer, reviewer or text" value={q} onChange={setQ} />
          </div>
        </div>
        {loading && !data && <TableSkeleton />}
        {error && <EmptyState icon="x" title="Couldn’t load reviews" body={errorMessage(error)} action={<Button onClick={reload}>Try again</Button>} />}
        {data && rows.length === 0 && <EmptyState icon="star" title={data.length ? 'No reviews match' : 'No reviews yet'} body={data.length ? 'Try a different filter.' : 'Reviews appear here after attendees rate organizers.'} />}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>Reviewer</th>
                  <th>Organizer</th>
                  <th>Rating</th>
                  <th>Comment</th>
                  <th>Event</th>
                  <th>Date</th>
                  <th aria-label="Actions" />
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
                            <Badge tone="warning">Hidden</Badge>
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="review-cell">
                      {r.comment ? <p className="review-text">{r.comment}</p> : <span className="muted">No comment</span>}
                      {r.reply && <p className="review-reply">Organizer replied: {r.reply.body}</p>}
                    </td>
                    <td className="cell-clip">{r.eventTitle ?? <span className="muted">—</span>}</td>
                    <td className="nowrap" title={dateTime(r.createdAt)}>
                      {ago(r.createdAt)}
                    </td>
                    <td className="actions-cell">
                      <RowMenu
                        label={`Actions for ${r.userName}’s review`}
                        items={[
                          r.hidden ? { label: 'Unhide', icon: 'eye', run: () => void setHidden(r, false) } : { label: 'Hide from public page', icon: 'eye', run: () => void setHidden(r, true) },
                          {
                            label: 'Delete review',
                            icon: 'trash',
                            danger: true,
                            run: () =>
                              confirm.ask({
                                title: 'Delete this review?',
                                body: (
                                  <>
                                    <p>
                                      {r.userName}’s {r.stars}-star review of <strong>{r.organizerName}</strong> will be removed for good, and the organizer’s average recalculated.
                                    </p>
                                    <p className="muted text-sm">To keep a record, hide it instead.</p>
                                  </>
                                ),
                                confirmLabel: 'Delete review',
                                danger: true,
                                run: async () => {
                                  await api.admin.deleteRating(r.organizerId, r.userId);
                                  setData((data ?? []).filter((x) => key(x) !== key(r)));
                                  toast('Review deleted');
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
