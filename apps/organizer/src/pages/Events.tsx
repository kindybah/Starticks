import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Button, EmptyState, Icon, Modal, PageSpinner, Progress, Tabs, buttonClass, useAsync, useToast } from '@starticks/ui';
import { eventPath, formatCardDate, formatAmount, formatMoney, type PublicEvent } from '@starticks/shared';
import { api, CUSTOMER_URL } from '../api';
import { usePageHeader } from '../components/Shell';
import { ActionMenu, SearchBox, StatusBadge, Thumb, type MenuItem } from '../components/bits';
import { capacity, gross, isUnverified, sold } from '../lib';
import { useAuth } from '../auth';
import { useVerificationGate } from '../components/verification';
import { BoostButton, boostState, boostUrl } from '../marketing-shared';
import { t } from '../i18n';
import { errorText, featureMessage, useFeatures } from '../features';

type Tab = 'upcoming' | 'drafts' | 'past';

const money = (c: number, cur: string) => formatAmount(c, cur);

export function EventsPage() {
  usePageHeader({ title: t('common.events') });
  const nav = useNavigate();
  const toast = useToast();
  const list = useAsync(() => api.organizer.events(), []);
  const [tab, setTab] = useState<Tab>('upcoming');
  const [q, setQ] = useState('');
  const [confirm, setConfirm] = useState<PublicEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const features = useFeatures();
  const maint = features.maintenance;

  const groups = useMemo(() => {
    const now = Date.now();
    const all = list.data ?? [];
    return {
      upcoming: all.filter((e) => e.status === 'published' && Date.parse(e.endsAt) >= now).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
      drafts: all.filter((e) => e.status !== 'published'),
      past: all.filter((e) => e.status === 'published' && Date.parse(e.endsAt) < now).sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
    };
  }, [list.data]);

  const rows = groups[tab].filter((e) => !q || `${e.title} ${e.venue?.city ?? ''}`.toLowerCase().includes(q.toLowerCase()));

  const { requireVerified } = useAuth();
  const gate = useVerificationGate();
  const replace = (e: PublicEvent) => list.setData((list.data ?? []).map((x) => (x.id === e.id ? e : x)));

  async function togglePublish(e: PublicEvent, retried = false) {
    try {
      if (e.status === 'published') {
        replace(await api.organizer.unpublish(e.id));
        toast(t('events.eventUnpublishedNowDraft'));
      } else {
        replace(await api.organizer.publish(e.id));
        toast(t('events.eventPublishedLive'));
      }
    } catch (err) {
      if (isUnverified(err) && !retried) {
        // Confirm the email in place, then publish again.
        await requireVerified(t('common.confirmEmailPublishEvents'));
        return togglePublish(e, true);
      }
      if (gate.check(err)) return;
      const paused = featureMessage(err);
      toast(paused ?? (err instanceof ApiError ? err.message : t('events.somethingWentWrong')), paused ? 'info' : 'error');
    }
  }

  async function remove() {
    if (!confirm) return;
    setBusy(true);
    try {
      await api.organizer.remove(confirm.id);
      list.setData((list.data ?? []).filter((x) => x.id !== confirm.id));
      toast(t('events.eventDeleted'));
      setConfirm(null);
    } catch (err) {
      toast(errorText(err, t('events.somethingWentWrong')), 'error');
    } finally {
      setBusy(false);
    }
  }

  const menu = (e: PublicEvent): MenuItem[] => [
    { label: t('common.edit'), icon: 'edit', onClick: () => nav(`/events/${e.id}/edit`) },
    { label: t('events.manageAttendees'), icon: 'users', onClick: () => nav(`/events/${e.id}/attendees`) },
    features.printedTickets
      ? { label: t('common.printTickets'), icon: 'ticket', onClick: () => nav(`/events/${e.id}/print`) }
      : { label: t('feature.printPausedMenu'), icon: 'ticket', disabled: true },
    { label: boostState(e) === 'draft' ? t('events.boostEventPublishFirst') : t('events.boostEvent'), icon: 'spark', disabled: boostState(e) !== 'ok', onClick: () => nav(boostUrl(e.id)) },
    { label: t('events.viewSite'), icon: 'external', href: CUSTOMER_URL + eventPath(e), disabled: e.status !== 'published' },
    // Maintenance mode pauses event changes (the API refuses them); the banner explains why.
    e.status === 'published'
      ? { label: t('events.unpublish'), icon: 'eye', disabled: maint, onClick: () => togglePublish(e) }
      : { label: t('events.publish'), icon: 'spark', disabled: maint, onClick: () => togglePublish(e) },
    { label: t('events.delete'), icon: 'trash', danger: true, disabled: sold(e) > 0 || maint, onClick: () => setConfirm(e) },
  ];

  if (list.loading && !list.data) return <PageSpinner />;
  if (list.error) return <Alert tone="error">{t('events.couldntLoadEventsMessage', { message: list.error.message })}</Alert>;

  if (list.data!.length === 0)
    return (
      <div className="card">
        <EmptyState
          icon="calendar"
          title={t('events.noEvents')}
          body={t('events.createFirstEventAdd')}
          action={
            <Link to="/events/new" className={buttonClass('primary')}>
              <Icon name="plus" size={18} /> {' '}{t('common.createEvent')}
            </Link>
          }
        />
      </div>
    );

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <div className="toolbar">
        <Tabs
          label={t('events.eventStatus')}
          value={tab}
          onChange={setTab}
          items={[
            { value: 'upcoming', label: t('events.upcoming'), count: groups.upcoming.length },
            { value: 'drafts', label: t('events.drafts'), count: groups.drafts.length },
            { value: 'past', label: t('events.past'), count: groups.past.length },
          ]}
        />
        <span className="spacer" />
        <SearchBox value={q} onChange={setQ} placeholder={t('events.searchEvents')} />
      </div>

      {rows.length === 0 ? (
        <div className="card">
          <EmptyState icon="search" title={q ? t('events.noMatchingEvents') : t('events.noTabEvents', { tab })} body={q ? t('events.tryDifferentSearch') : undefined} />
        </div>
      ) : (
        <>
          <div className="table-wrap card hide-md">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('common.event')}</th>
                  <th>{t('common.status')}</th>
                  <th style={{ width: 200 }}>{t('events.sold')}</th>
                  <th style={{ textAlign: 'right' }}>{t('events.gross')}</th>
                  <th aria-label={t('common.actions')} />
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <Link to={`/events/${e.id}/edit`} className="evcell">
                        <Thumb event={e} size={48} />
                        <span className="stack" style={{ '--gap': '2px' } as React.CSSProperties}>
                          <strong className="evcell__title">{e.title}</strong>
                          <span className="text-xs muted">
                            {formatCardDate(e.startsAt, e.timezone)} · {e.format === 'online' ? t('common.online') : e.venue?.city}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td><StatusBadge event={e} /></td>
                    <td>
                      <div className="stack" style={{ '--gap': '6px' } as React.CSSProperties}>
                        <span className="text-sm"><strong>{sold(e)}</strong> <span className="muted">/ {capacity(e)}</span></span>
                        <Progress value={capacity(e) ? sold(e) / capacity(e) : 0} />
                      </div>
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{money(gross(e), e.currency)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="row evrow-actions">
                        <BoostButton event={e} />
                        <ActionMenu label={t('events.actionsTitle', { title: e.title })} items={menu(e)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="evcards show-md">
            {rows.map((e) => (
              <li key={e.id} className="card evcard">
                <Link to={`/events/${e.id}/edit`} className="evcell">
                  <Thumb event={e} size={56} />
                  <span className="stack" style={{ '--gap': '4px', minWidth: 0 } as React.CSSProperties}>
                    <strong className="evcell__title">{e.title}</strong>
                    <span className="text-xs muted">{formatCardDate(e.startsAt, e.timezone)}</span>
                    <StatusBadge event={e} />
                  </span>
                </Link>
                <ActionMenu label={t('events.actionsTitle', { title: e.title })} items={menu(e)} />
                <div className="evcard__foot">
                  <span className="text-sm"><strong>{sold(e)}</strong> <span className="muted">{t('events.capacitySold', { capacity: capacity(e) })}</span></span>
                  <span className="spacer" />
                  <strong className="text-sm">{money(gross(e), e.currency)}</strong>
                  <div style={{ width: '100%' }}><Progress value={capacity(e) ? sold(e) / capacity(e) : 0} /></div>
                  {boostState(e) !== 'started' && boostState(e) !== 'sold_out' && (
                    <div className="evcard__boost">
                      <BoostButton event={e} block />
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {gate.dialog}
      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={t('events.deleteEvent')}
        width={440}
        footer={
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button variant="secondary" onClick={() => setConfirm(null)}>{t('common.cancel')}</Button>
            <Button variant="danger" loading={busy} onClick={remove}>{t('events.deleteEvent2')}</Button>
          </div>
        }
      >
        <p>
          <strong>{confirm?.title}</strong> {t('events.permanentlyDeletedCantUndone')}
        </p>
      </Modal>
    </div>
  );
}
