import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AdminEventRow, EventStatus } from '@starticks/shared';
import { eventPath, formatCardDate } from '@starticks/shared';
import { Badge, Button, Cover, EmptyState, Progress, Tabs, useAsync, useToast } from '@starticks/ui';
import { api, CUSTOMER_URL, errorMessage } from '../api';
import { PageHead, SearchBox, StarIcon, StatusBadge, TableSkeleton, useConfirm } from '../components/bits';
import { money } from '../lib';
import { RowMenu, type MenuItem } from './Users';
import { t } from '../i18n';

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
      await update(e, { featured: !e.featured }, e.featured ? t('events.titleRemovedFeatured', { title: e.title }) : t('events.titleNowFeatured', { title: e.title }));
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
        label: t('events.viewSite'),
        icon: 'external',
        run: () => window.open(CUSTOMER_URL + eventPath(e), '_blank', 'noopener'),
      });
    if (e.status !== 'published')
      items.push({
        label: t('events.publish'),
        icon: 'eye',
        run: () => update(e, { status: 'published' }, t('events.titlePublished', { title: e.title })).catch((err) => toast(errorMessage(err), 'error')),
      });
    if (e.status === 'published')
      items.push({
        label: t('events.unpublishBackDraft'),
        icon: 'eye',
        run: () =>
          confirm.ask({
            title: t('events.unpublishEvent'),
            body: <p>{t('events.titleDisappearSearchHome', { title: e.title })}</p>,
            confirmLabel: t('events.unpublish'),
            run: () => update(e, { status: 'draft' }, t('events.titleMovedDrafts', { title: e.title })),
          }),
      });
    if (e.status !== 'cancelled')
      items.push({
        label: t('events.cancelEvent'),
        icon: 'x',
        danger: true,
        run: () =>
          confirm.ask({
            title: t('events.cancelEvent2'),
            body: (
              <p>
                {t('events.titleHiddenCantSell', { title: e.title })}{' '}{e.sold > 0 ? t('events.soldTicketHoldersKeep', { sold: e.sold }) : ''}
              </p>
            ),
            confirmLabel: t('events.cancelEvent'),
            danger: true,
            run: () => update(e, { status: 'cancelled' }, t('events.titleWasCancelled', { title: e.title })),
          }),
      });
    items.push({
      label: t('events.delete'),
      icon: 'trash',
      danger: true,
      disabled: e.sold > 0,
      hint: e.sold > 0 ? t('events.hasSalesCancelInstead') : undefined,
      run: () =>
        confirm.ask({
          title: t('events.deleteEventPermanently'),
          body: <p>{t('events.titleRemovedGoodCant', { title: e.title })}</p>,
          confirmLabel: t('events.deleteEvent'),
          danger: true,
          typeToConfirm: 'DELETE',
          run: async () => {
            await api.admin.deleteEvent(e.id);
            setData((data ?? []).filter((x) => x.id !== e.id));
            toast(t('events.titleDeleted', { title: e.title }));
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
      <PageHead title={t('common.events')} sub={t('events.everyEventPlatformStar')} />
      <div className="card">
        <div className="toolbar">
          <Tabs
            label={t('events.filterEventsStatus')}
            value={tab}
            onChange={setTab}
            items={[
              { value: 'all', label: t('common.all'), count: counts.all },
              { value: 'published', label: t('common.published'), count: counts.published },
              { value: 'draft', label: t('common.draft'), count: counts.draft },
              { value: 'cancelled', label: t('common.cancelled'), count: counts.cancelled },
            ]}
          />
          <SearchBox label={t('events.searchEvents')} placeholder={t('events.searchTitleOrganizerCity')} value={q} onChange={onSearch} />
        </div>
        {loading && !data && <TableSkeleton />}
        {error && <EmptyState icon="x" title={t('events.couldntLoadEvents')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />}
        {data && rows.length === 0 && <EmptyState icon="calendar" title={t('events.noEventsMatch')} body={t('events.tryDifferentSearchStatus')} />}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th aria-label={t('events.featured')} className="w-star" />
                  <th>{t('common.event')}</th>
                  <th>{t('common.organizer')}</th>
                  <th>{t('common.date')}</th>
                  <th>{t('common.status')}</th>
                  <th>{t('events.sold')}</th>
                  <th className="num">{t('common.gross')}</th>
                  <th aria-label={t('common.actions')} />
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={e.id}>
                    <td className="w-star">
                      <button
                        className={`star-btn ${e.featured ? 'is-on' : ''}`}
                        aria-pressed={e.featured}
                        aria-label={e.featured ? t('events.unfeatureTitle', { title: e.title }) : t('events.featureTitle', { title: e.title })}
                        title={e.status !== 'published' ? t('events.onlyPublishedEventsShow') : e.featured ? t('events.featuredHomePage') : t('events.featureHomePage')}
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
                            {e.city ?? t('events.online')} {e.isDemo && <Badge tone="warning">{t('common.demo')}</Badge>}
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
                      <RowMenu items={menu(e)} label={t('events.actionsTitle', { title: e.title })} />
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
