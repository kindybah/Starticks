import { Link } from 'react-router-dom';
import { Alert, Icon, Progress, Skeleton, buttonClass, useAsync } from '@starticks/ui';
import { formatCardDate, formatMoney } from '@starticks/shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { Section, usePageHeader } from '../components/Shell';
import { Kpi, StatusBadge, Thumb } from '../components/bits';
import { SalesChart } from '../components/SalesChart';

const money = (c: number, cur: string) => (c === 0 ? formatMoney(0, cur).replace('Free', '$0') : formatMoney(c, cur));

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function Dashboard() {
  usePageHeader({ title: 'Home' });
  const { user } = useAuth();
  const stats = useAsync(() => api.organizer.stats(), []);
  const events = useAsync(() => api.organizer.events(), []);
  const s = stats.data;
  const upcoming = (events.data ?? [])
    .filter((e) => Date.parse(e.endsAt) >= Date.now())
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .slice(0, 5);
  const gross = new Map((s?.topEvents ?? []).map((t) => [t.id, t.gross]));
  const noEvents = events.data && events.data.length === 0;

  return (
    <div className="stack" style={{ '--gap': '24px' } as React.CSSProperties}>
      <div>
        <h2 className="greeting">
          {greeting()}, {user!.name.split(' ')[0]}
        </h2>
        <p className="muted">Here’s how {user!.organizerName} is doing.</p>
      </div>

      {(stats.error || events.error) && (
        <Alert tone="error">
          Couldn’t load your dashboard. <button className="linkbtn" onClick={() => { stats.reload(); events.reload(); }}>Try again</button>
        </Alert>
      )}

      {noEvents && <Onboarding />}

      <div className="kpis">
        {s ? (
          <>
            <Kpi icon="dollar" label="Gross sales" value={money(s.grossSales, s.currency)} sub="All time, before fees" />
            <Kpi icon="ticket" label="Tickets sold" value={s.ticketsSold.toLocaleString()} />
            <Kpi icon="list" label="Orders" value={s.ordersCount.toLocaleString()} />
            <Kpi icon="calendar" label="Live events" value={s.liveEvents} sub={`${s.draftEvents} draft${s.draftEvents === 1 ? '' : 's'}`} />
            <Kpi icon="check" label="Check-in rate" value={`${Math.round(s.checkInRate * 100)}%`} />
          </>
        ) : (
          Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="card kpi">
              <Skeleton h={14} w="50%" />
              <Skeleton h={28} w="70%" />
            </div>
          ))
        )}
      </div>

      <div className="dash-grid">
        <Section title="Sales">
          {s ? <SalesChart data={s.salesByDay} currency={s.currency} /> : <Skeleton h={240} />}
        </Section>

        <Section title="Upcoming events" action={<Link to="/events" className="text-sm" style={{ fontWeight: 700 }}>View all</Link>}>
          {!events.data ? (
            <div className="stack">{[0, 1, 2].map((i) => <Skeleton key={i} h={56} />)}</div>
          ) : upcoming.length === 0 ? (
            <div className="empty" style={{ padding: '32px 0' }}>
              <p className="muted">No upcoming events.</p>
              <Link to="/events/new" className={buttonClass('secondary', 'sm')}>Create an event</Link>
            </div>
          ) : (
            <ul className="uplist">
              {upcoming.map((e) => {
                const sold = e.tiers.reduce((a, t) => a + t.sold, 0);
                const cap = e.tiers.reduce((a, t) => a + t.capacity, 0);
                return (
                  <li key={e.id}>
                    <Link to={`/events/${e.id}/edit`} className="uplist__row">
                      <Thumb event={e} size={48} />
                      <span className="uplist__main">
                        <span className="uplist__date">{formatCardDate(e.startsAt, e.timezone)}</span>
                        <strong className="truncate">{e.title}</strong>
                        <span className="uplist__meta">
                          <span className="uplist__bar"><Progress value={cap ? sold / cap : 0} /></span>
                          <span className="text-xs muted">{sold}/{cap} sold</span>
                        </span>
                      </span>
                      <span className="uplist__side">
                        <StatusBadge event={e} />
                        <span className="text-sm" style={{ fontWeight: 700 }}>{money(gross.get(e.id) ?? 0, e.currency)}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}

function Onboarding() {
  const steps = [
    { done: true, title: 'Create your organizer profile', body: 'Done. Attendees will see your name on every event.' },
    { done: false, title: 'Create your first event', body: 'Add the basics, date and location. Save a draft any time.' },
    { done: false, title: 'Add tickets', body: 'Free or paid, with as many ticket types as you need.' },
    { done: false, title: 'Publish and share', body: 'Go live and share your link everywhere.' },
  ];
  return (
    <div className="card onboarding">
      <div className="onboarding__intro">
        <span className="eyebrow">Get started</span>
        <h2>Launch your first event</h2>
        <p className="muted">Most organizers go live in under 10 minutes.</p>
        <Link to="/events/new" className={buttonClass('primary')} style={{ alignSelf: 'flex-start' }}>
          <Icon name="plus" size={18} /> Create event
        </Link>
      </div>
      <ol className="checklist">
        {steps.map((st) => (
          <li key={st.title} className={st.done ? 'is-done' : ''}>
            <span className="checklist__dot">{st.done ? <Icon name="check" size={14} /> : null}</span>
            <span>
              <strong>{st.title}</strong>
              <span className="muted text-sm">{st.body}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
