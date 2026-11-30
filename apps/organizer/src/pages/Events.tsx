import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Button, EmptyState, Icon, Modal, PageSpinner, Progress, Tabs, buttonClass, useAsync, useToast } from '@starticks/ui';
import { eventPath, formatCardDate, formatMoney, type PublicEvent } from '@starticks/shared';
import { api, CUSTOMER_URL } from '../api';
import { usePageHeader } from '../components/Shell';
import { ActionMenu, SearchBox, StatusBadge, Thumb, type MenuItem } from '../components/bits';
import { capacity, gross, isUnverified, sold } from '../lib';
import { useAuth } from '../auth';
import { useVerificationGate } from '../components/verification';
import { BoostButton, boostState, boostUrl } from '../marketing-shared';

type Tab = 'upcoming' | 'drafts' | 'past';

const money = (c: number, cur: string) => (c === 0 ? '$0' : formatMoney(c, cur));

export function EventsPage() {
  usePageHeader({ title: 'Events' });
  const nav = useNavigate();
  const toast = useToast();
  const list = useAsync(() => api.organizer.events(), []);
  const [tab, setTab] = useState<Tab>('upcoming');
  const [q, setQ] = useState('');
  const [confirm, setConfirm] = useState<PublicEvent | null>(null);
  const [busy, setBusy] = useState(false);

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
        toast('Event unpublished. It’s now a draft.');
      } else {
        replace(await api.organizer.publish(e.id));
        toast('Event published. It’s live!');
      }
    } catch (err) {
      if (isUnverified(err) && !retried) {
        // Confirm the email in place, then publish again.
        await requireVerified('Confirm your email to publish events.');
        return togglePublish(e, true);
      }
      if (gate.check(err)) return;
      toast(err instanceof ApiError ? err.message : 'Something went wrong', 'error');
    }
  }

  async function remove() {
    if (!confirm) return;
    setBusy(true);
    try {
      await api.organizer.remove(confirm.id);
      list.setData((list.data ?? []).filter((x) => x.id !== confirm.id));
      toast('Event deleted');
      setConfirm(null);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Something went wrong', 'error');
    } finally {
      setBusy(false);
    }
  }

  const menu = (e: PublicEvent): MenuItem[] => [
    { label: 'Edit', icon: 'edit', onClick: () => nav(`/events/${e.id}/edit`) },
    { label: 'Manage attendees', icon: 'users', onClick: () => nav(`/events/${e.id}/attendees`) },
    { label: 'Print tickets', icon: 'ticket', onClick: () => nav(`/events/${e.id}/print`) },
    { label: boostState(e) === 'draft' ? 'Boost event (publish first)' : 'Boost event', icon: 'spark', disabled: boostState(e) !== 'ok', onClick: () => nav(boostUrl(e.id)) },
    { label: 'View on site', icon: 'external', href: CUSTOMER_URL + eventPath(e), disabled: e.status !== 'published' },
    e.status === 'published'
      ? { label: 'Unpublish', icon: 'eye', onClick: () => togglePublish(e) }
      : { label: 'Publish', icon: 'spark', onClick: () => togglePublish(e) },
    { label: 'Delete', icon: 'trash', danger: true, disabled: sold(e) > 0, onClick: () => setConfirm(e) },
  ];

  if (list.loading && !list.data) return <PageSpinner />;
  if (list.error) return <Alert tone="error">Couldn’t load events. {list.error.message}</Alert>;

  if (list.data!.length === 0)
    return (
      <div className="card">
        <EmptyState
          icon="calendar"
          title="No events yet"
          body="Create your first event: add the details, set up tickets and publish when you’re ready."
          action={
            <Link to="/events/new" className={buttonClass('primary')}>
              <Icon name="plus" size={18} /> Create event
            </Link>
          }
        />
      </div>
    );

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <div className="toolbar">
        <Tabs
          label="Event status"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'upcoming', label: 'Upcoming', count: groups.upcoming.length },
            { value: 'drafts', label: 'Drafts', count: groups.drafts.length },
            { value: 'past', label: 'Past', count: groups.past.length },
          ]}
        />
        <span className="spacer" />
        <SearchBox value={q} onChange={setQ} placeholder="Search events" />
      </div>

      {rows.length === 0 ? (
        <div className="card">
          <EmptyState icon="search" title={q ? 'No matching events' : `No ${tab} events`} body={q ? 'Try a different search.' : undefined} />
        </div>
      ) : (
        <>
          <div className="table-wrap card hide-md">
            <table className="table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Status</th>
                  <th style={{ width: 200 }}>Sold</th>
                  <th style={{ textAlign: 'right' }}>Gross</th>
                  <th aria-label="Actions" />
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
                            {formatCardDate(e.startsAt, e.timezone)} · {e.format === 'online' ? 'Online' : e.venue?.city}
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
                        <ActionMenu label={`Actions for ${e.title}`} items={menu(e)} />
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
                <ActionMenu label={`Actions for ${e.title}`} items={menu(e)} />
                <div className="evcard__foot">
                  <span className="text-sm"><strong>{sold(e)}</strong> <span className="muted">/ {capacity(e)} sold</span></span>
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
        title="Delete this event?"
        width={440}
        footer={
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="danger" loading={busy} onClick={remove}>Delete event</Button>
          </div>
        }
      >
        <p>
          <strong>{confirm?.title}</strong> will be permanently deleted. This can’t be undone.
        </p>
      </Modal>
    </div>
  );
}
