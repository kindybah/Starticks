import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AdminEventRow, EventStatus } from '@starticks/shared';
import { eventPath, formatCardDate } from '@starticks/shared';
import { Badge, Button, Cover, EmptyState, Progress, Tabs, useAsync, useToast } from '@starticks/ui';
import { api, CUSTOMER_URL, errorMessage } from '../api';
import { PageHead, SearchBox, StarIcon, StatusBadge, TableSkeleton, useConfirm } from '../components/bits';
import { money } from '../lib';
import { RowMenu, type MenuItem } from './Users';

type Tab = 'all' | EventStatus;

export function Events() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [tab, setTab] = useState<Tab>('all');
  const { data, error, loading, reload, setData } = useAsync(() => api.admin.events(), []);
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => setQ(params.get('q') ?? ''), [params]);

  const counts = useMemo(() => {
    const d = data ?? [];
    return { all: d.length, published: d.filter((e) => e.status === 'published').length, draft: d.filter((e) => e.status === 'draft').length, cancelled: d.filter((e) => e.status === 'cancelled').length };
  }, [data]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? []).filter((e) => tab === 'all' || e.status === tab).filter((e) => !term || [e.title, e.organizerName, e.city].join(' ').toLowerCase().includes(term));
  }, [data, q, tab]);

  const replace = (row: AdminEventRow) => setData((data ?? []).map((x) => (x.id === row.id ? row : x)));

  const update = async (e: AdminEventRow, patch: Parameters<typeof api.admin.updateEvent>[1], msg: string) => {
    replace(await api.admin.updateEvent(e.id, patch));
    toast(msg);
  };

  const toggleFeatured = async (e: AdminEventRow) => {
    setBusy(e.id);
    try {
      await update(e, { featured: !e.featured }, e.featured ? `“${e.title}” removed from featured` : `“${e.title}” is now featured`);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const menu = (e: AdminEventRow): MenuItem[] => {
    const items: MenuItem[] = [];
    if (e.status === 'published')
      items.push({
        label: 'View on site',
        icon: 'external',
        run: () => window.open(CUSTOMER_URL + eventPath(e), '_blank', 'noopener'),
      });
    if (e.status !== 'published')
      items.push({
        label: 'Publish',
        icon: 'eye',
        run: () => update(e, { status: 'published' }, `“${e.title}” is published`).catch((err) => toast(errorMessage(err), 'error')),
      });
    if (e.status === 'published')
      items.push({
        label: 'Unpublish (back to draft)',
        icon: 'eye',
        run: () =>
          confirm.ask({
            title: 'Unpublish this event?',
            body: <p>“{e.title}” will disappear from search and the home page. Tickets already sold remain valid.</p>,
            confirmLabel: 'Unpublish',
            run: () => update(e, { status: 'draft' }, `“${e.title}” moved to drafts`),
          }),
      });
    if (e.status !== 'cancelled')
      items.push({
        label: 'Cancel event',
        icon: 'x',
        danger: true,
        run: () =>
          confirm.ask({
            title: 'Cancel this event?',
            body: (
              <p>
                “{e.title}” will be hidden and can’t sell tickets. {e.sold > 0 ? `${e.sold} ticket holders keep their records; refunds aren’t automatic yet.` : ''}
              </p>
            ),
            confirmLabel: 'Cancel event',
            danger: true,
            run: () => update(e, { status: 'cancelled' }, `“${e.title}” was cancelled`),
          }),
      });
    items.push({
      label: 'Delete',
      icon: 'trash',
      danger: true,
      disabled: e.sold > 0,
      hint: e.sold > 0 ? 'Has sales: cancel instead' : undefined,
      run: () =>
        confirm.ask({
          title: 'Delete this event permanently?',
          body: <p>“{e.title}” will be removed for good. This can’t be undone.</p>,
          confirmLabel: 'Delete event',
          danger: true,
          typeToConfirm: 'DELETE',
          run: async () => {
            await api.admin.deleteEvent(e.id);
            setData((data ?? []).filter((x) => x.id !== e.id));
            toast(`“${e.title}” deleted`);
          },
        }),
    });
    return items;
  };

  const onSearch = (v: string) => {
    setQ(v);
    const next = new URLSearchParams(params);
    if (v) next.set('q', v);
    else next.delete('q');
    setParams(next, { replace: true });
  };

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead title="Events" sub="Every event on the platform. Star an event to feature it on the home page." />
      <div className="card">
        <div className="toolbar">
          <Tabs
            label="Filter events by status"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'all', label: 'All', count: counts.all },
              { value: 'published', label: 'Published', count: counts.published },
              { value: 'draft', label: 'Draft', count: counts.draft },
              { value: 'cancelled', label: 'Cancelled', count: counts.cancelled },
            ]}
          />
          <SearchBox label="Search events" placeholder="Search title, organizer or city" value={q} onChange={onSearch} />
        </div>
        {loading && !data && <TableSkeleton />}
        {error && <EmptyState icon="x" title="Couldn’t load events" body={errorMessage(error)} action={<Button onClick={reload}>Try again</Button>} />}
        {data && rows.length === 0 && <EmptyState icon="calendar" title="No events match" body="Try a different search or status." />}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th aria-label="Featured" className="w-star" />
                  <th>Event</th>
                  <th>Organizer</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th>Sold</th>
                  <th className="num">Gross</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={e.id}>
                    <td className="w-star">
                      <button
                        className={`star-btn ${e.featured ? 'is-on' : ''}`}
                        aria-pressed={e.featured}
                        aria-label={e.featured ? `Unfeature ${e.title}` : `Feature ${e.title}`}
                        title={e.status !== 'published' ? 'Only published events show on the home page' : e.featured ? 'Featured on the home page' : 'Feature on the home page'}
                        disabled={busy === e.id}
                        onClick={() => toggleFeatured(e)}
                      >
                        <StarIcon filled={e.featured} />
                      </button>
                    </td>
                    <td>
                      <div className="cell-event">
                        <Cover src={e.coverUrl} alt="" seed={e.id} ratio="4 / 3" className="cell-event__thumb" />
                        <div className="cell-event__text">
                          <div className="cell-event__title">{e.title}</div>
                          <div className="muted text-sm">
                            {e.city ?? 'Online'} {e.isDemo && <Badge tone="warning">Demo</Badge>}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="nowrap">{e.organizerName}</td>
                    <td className="nowrap text-sm">{formatCardDate(e.startsAt)}</td>
                    <td>
                      <StatusBadge status={e.status} />
                    </td>
                    <td style={{ minWidth: 140 }}>
                      <div className="sold">
                        <Progress value={e.capacity ? e.sold / e.capacity : 0} />
                        <span className="text-xs muted">
                          {e.sold.toLocaleString()} / {e.capacity.toLocaleString()}
                        </span>
                      </div>
                    </td>
                    <td className="num">
                      <strong>{money(e.gross, e.currency)}</strong>
                    </td>
                    <td className="actions-cell">
                      <RowMenu items={menu(e)} label={`Actions for ${e.title}`} />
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
