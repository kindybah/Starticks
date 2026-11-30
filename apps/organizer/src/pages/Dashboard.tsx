import { Link } from 'react-router-dom';
import { Alert, Icon, Progress, Skeleton, buttonClass, useAsync } from '@starticks/ui';
import { ORG_ROLES, formatCardDate, formatMoney } from '@starticks/shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { useOrg } from '../org';
import { Section, usePageHeader } from '../components/Shell';
import { Kpi, StatusBadge, Thumb } from '../components/bits';
import { SalesChart } from '../components/SalesChart';
import { useVerificationStatus } from '../components/verification';
import { Stars } from './Reviews';
import { DAY_MS, num, usd, ymd } from '../marketing-shared';

const ROLE_LABEL = Object.fromEntries(ORG_ROLES.map((r) => [r.id, r.label])) as Record<string, string>;
const money = (c: number, cur: string) => (c === 0 ? formatMoney(0, cur).replace('Free', '$0') : formatMoney(c, cur));

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function Dashboard() {
  usePageHeader({ title: 'Home' });
  const { user } = useAuth();
  const { current, can } = useOrg();
  const owner = current?.role === 'owner';
  const write = can('events.write');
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
        <p className="muted">
          Here’s how {current?.orgName ?? user!.organizerName} is doing.
          {!owner && current && <> You’re signed in as <strong>{ROLE_LABEL[current.role]}</strong>.</>}
        </p>
      </div>

      {(stats.error || events.error) && (
        <Alert tone="error">
          Couldn’t load your dashboard. <button className="linkbtn" onClick={() => { stats.reload(); events.reload(); }}>Try again</button>
        </Alert>
      )}

      {/* Verification belongs to the owner's own login; team members don't act on it. */}
      {owner && <VerificationCard />}

      {noEvents && write && <Onboarding />}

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

      {can('settings') && current && <CommunityStrip orgId={current.orgId} />}

      {can('marketing') && <MarketingCard />}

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
              {write && <Link to="/events/new" className={buttonClass('secondary', 'sm')}>Create an event</Link>}
            </div>
          ) : (
            <ul className="uplist">
              {upcoming.map((e) => {
                const sold = e.tiers.reduce((a, t) => a + t.sold, 0);
                const cap = e.tiers.reduce((a, t) => a + t.capacity, 0);
                return (
                  <li key={e.id}>
                    <Link to={write ? `/events/${e.id}/edit` : can('orders') ? `/events/${e.id}/attendees` : '/events'} className="uplist__row">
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

/** Shown until the organizer is verified: what to do next for each status. */
function VerificationCard() {
  const status = useVerificationStatus();
  const v = useAsync(() => (status === 'rejected' ? api.organizer.verification() : Promise.resolve(null)), [status]);
  if (status === 'approved') return null;
  if (status === 'pending')
    return (
      <section className="card vcard vcard--pending" aria-labelledby="vcard-title">
        <span className="vcard__icon" aria-hidden="true">
          <Icon name="clock" size={22} />
        </span>
        <div className="vcard__text">
          <h2 id="vcard-title">Your verification is under review</h2>
          <p className="muted text-sm">Reviews usually take 1–2 business days. Keep building your events as drafts. You can publish as soon as you’re approved.</p>
        </div>
        <Link to="/verification" className={buttonClass('secondary')}>
          View status
        </Link>
      </section>
    );
  if (status === 'rejected')
    return (
      <section className="card vcard vcard--rejected" aria-labelledby="vcard-title">
        <span className="vcard__icon" aria-hidden="true">
          <Icon name="edit" size={22} />
        </span>
        <div className="vcard__text">
          <h2 id="vcard-title">Your verification needs a few changes</h2>
          <p className="text-sm">{v.data?.rejectionReason ?? 'Update your details and resubmit to start publishing events.'}</p>
        </div>
        <Link to="/verification" className={buttonClass('primary')}>
          Fix and resubmit
        </Link>
      </section>
    );
  return (
    <section className="card vcard vcard--start" aria-labelledby="vcard-title">
      <span className="vcard__icon" aria-hidden="true">
        <Icon name="shield" size={22} />
      </span>
      <div className="vcard__text">
        <h2 id="vcard-title">Verify your organizer account to start selling</h2>
        <p className="text-sm">We check every organizer before their events go live. It takes about 5 minutes, and you can save your progress.</p>
      </div>
      <Link to="/verification" className={buttonClass('accent')}>
        Get verified <Icon name="arrowRight" size={18} />
      </Link>
    </section>
  );
}

function CommunityStrip({ orgId }: { orgId: string }) {
  const ratings = useAsync(() => api.organizer.ratings(), []);
  const page = useAsync(() => api.organizerPage(orgId), [orgId]);
  const r = ratings.data?.summary;
  const unreplied = (ratings.data?.items ?? []).filter((x) => !x.reply && !x.hidden).length;
  if (ratings.error && page.error) return null;
  return (
    <section className="card community" aria-label="Reviews and followers">
      <Link to="/reviews" className="community__item">
        <span className="community__icon community__icon--star" aria-hidden="true">
          <Icon name="star" size={18} filled />
        </span>
        <span className="community__main">
          <span className="kpi__label">Rating</span>
          {r ? (
            <span className="community__value">
              {r.count ? r.average.toFixed(1) : '–'} <Stars value={r.average} size={14} />
            </span>
          ) : (
            <Skeleton h={22} w={90} />
          )}
        </span>
      </Link>
      <Link to="/reviews" className="community__item">
        <span className="community__icon" aria-hidden="true">
          <Icon name="message" size={18} />
        </span>
        <span className="community__main">
          <span className="kpi__label">Reviews</span>
          {r ? (
            <span className="community__value">
              {r.count.toLocaleString()}
              {unreplied > 0 && <span className="community__sub">{unreplied} to reply</span>}
            </span>
          ) : (
            <Skeleton h={22} w={60} />
          )}
        </span>
      </Link>
      <Link to="/profile" className="community__item">
        <span className="community__icon" aria-hidden="true">
          <Icon name="users" size={18} />
        </span>
        <span className="community__main">
          <span className="kpi__label">Followers</span>
          {page.data ? <span className="community__value">{page.data.organizer.followers.toLocaleString()}</span> : <Skeleton h={22} w={60} />}
        </span>
      </Link>
      <Link to="/reviews" className="community__link text-sm">
        See reviews <Icon name="arrowRight" size={16} />
      </Link>
    </section>
  );
}

/** Starticks Ads at a glance: live campaigns, this week's spend and the orders they brought in. */
function MarketingCard() {
  const week = useAsync(() => api.organizer.ads.campaigns({ from: ymd(new Date(Date.now() - 6 * DAY_MS)), to: ymd(new Date()) }), []);
  if (week.error) return null;
  const rows = week.data ?? [];
  const active = rows.filter((r) => r.status === 'active').length;
  const spend = rows.reduce((n, r) => n + r.spendCents, 0);
  const orders = rows.reduce((n, r) => n + r.attributedOrders, 0);
  if (week.data && rows.length === 0)
    return (
      <section className="card mkdash mkdash--empty" aria-labelledby="mkdash-title">
        <span className="mkdash__icon" aria-hidden="true">
          <Icon name="spark" size={20} />
        </span>
        <div className="mkdash__text">
          <h2 id="mkdash-title">Boost an event</h2>
          <p className="muted text-sm">Sponsored spots on Starticks from $25.00, plus Facebook and Instagram ads.</p>
        </div>
        <Link to="/marketing/campaigns/new" className={buttonClass('accent', 'sm')}>
          Get started <Icon name="arrowRight" size={16} />
        </Link>
      </section>
    );
  return (
    <section className="card mkdash" aria-labelledby="mkdash-title">
      <div className="mkdash__head">
        <span className="mkdash__icon" aria-hidden="true">
          <Icon name="spark" size={20} />
        </span>
        <h2 id="mkdash-title">Marketing</h2>
        <span className="muted text-xs">Last 7 days</span>
      </div>
      <dl className="mkdash__stats">
        <div>
          <dt>Active campaigns</dt>
          <dd>{week.data ? num(active) : <Skeleton h={22} w={40} />}</dd>
        </div>
        <div>
          <dt>Spend this week</dt>
          <dd>{week.data ? usd(spend) : <Skeleton h={22} w={70} />}</dd>
        </div>
        <div>
          <dt>Attributed orders</dt>
          <dd>{week.data ? num(orders) : <Skeleton h={22} w={40} />}</dd>
        </div>
      </dl>
      <Link to="/marketing/campaigns" className="community__link text-sm">
        View campaigns <Icon name="arrowRight" size={16} />
      </Link>
    </section>
  );
}
