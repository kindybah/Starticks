import { Link } from 'react-router-dom';
import { Alert, Button, EmptyState, Icon, Progress, Skeleton, useAsync } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { ActivityChart } from '../components/Chart';
import { Kpi, PageHead } from '../components/bits';
import { useAuth } from '../auth';
import { ago, money } from '../lib';
import { useLive } from '../live';

export function Overview() {
  const { user } = useAuth();
  const live = useLive();
  const { data: s, error, loading, reload } = useAsync(() => api.admin.stats(), []);
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  if (error)
    return (
      <div className="card">
        <EmptyState icon="x" title="Couldn’t load platform stats" body={errorMessage(error)} action={<Button onClick={reload}>Try again</Button>} />
      </div>
    );

  const last30 = s?.series.reduce((a, p) => ({ sales: a.sales + p.sales, orders: a.orders + p.orders, signups: a.signups + p.signups }), { sales: 0, orders: 0, signups: 0 });
  const statusRows = s
    ? [
        { label: 'Published', value: s.events.published, cls: 'teal' },
        { label: 'Draft', value: s.events.draft, cls: 'grey' },
        { label: 'Cancelled', value: s.events.cancelled, cls: 'red' },
      ]
    : [];

  return (
    <div className="stack" style={{ '--gap': '24px' } as React.CSSProperties}>
      <PageHead title={`${greet}, ${user!.name.split(' ')[0]}`} sub="Here’s what’s happening across Starticks." actions={<Button variant="secondary" size="sm" icon="chart" onClick={reload} loading={loading && !!s}>Refresh</Button>} />

      {s && s.demo.events > 0 && (
        <Alert tone="warning">
          <Icon name="spark" size={18} />
          <span>
            <strong>Demo data present:</strong> {s.demo.events} demo events and {s.demo.users} demo accounts are live on the public site.{' '}
            <Link to="/demo">Manage demo data</Link>
          </span>
        </Alert>
      )}

      <AttentionCards live={live} />

      <div className="kpis">
        {!s ? (
          Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="kpi card">
              <Skeleton h={36} w={36} r={10} />
              <Skeleton h={12} w="60%" />
              <Skeleton h={28} w="70%" />
            </div>
          ))
        ) : (
          <>
            <Kpi icon="dollar" tone="yellow" label="Gross sales" value={money(s.grossSales, s.currency)} hint={`${money(last30!.sales, s.currency)} in 30 days`} />
            <Kpi icon="spark" tone="teal" label="Fee revenue" value={money(s.feeRevenue, s.currency)} hint="Starticks service fees" />
            <Kpi icon="ticket" label="Tickets sold" value={s.ticketsSold.toLocaleString()} hint={`${s.orders.toLocaleString()} orders`} />
            <Kpi icon="list" label="Orders" value={s.orders.toLocaleString()} hint={`${last30!.orders} in 30 days`} />
            <Kpi icon="calendar" label="Upcoming events" value={s.events.upcoming.toLocaleString()} hint={`${s.events.total} total`} />
            <Kpi icon="users" label="Users" value={s.users.toLocaleString()} hint={`${last30!.signups} new in 30 days`} />
            <Kpi icon="user" label="Organizers" value={s.organizers.toLocaleString()} hint={`${s.admins} admin${s.admins === 1 ? '' : 's'} · ${s.suspended} suspended`} />
          </>
        )}
      </div>

      <div className="grid-2">
        <section className="card card--pad panel panel--wide">
          <div className="panel__head">
            <div>
              <h3>Platform activity</h3>
              <p className="muted text-sm">Last 30 days</p>
            </div>
          </div>
          {s ? <ActivityChart series={s.series} currency={s.currency} /> : <Skeleton h={260} />}
        </section>

        <section className="card card--pad panel">
          <div className="panel__head">
            <h3>Events by status</h3>
            <Link to="/events" className="text-sm">
              View all
            </Link>
          </div>
          {s ? (
            <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
              <div className="statusbar" aria-hidden="true">
                {statusRows.map((r) => (
                  <span key={r.label} className={`statusbar__seg statusbar__seg--${r.cls}`} style={{ flex: r.value || 0.0001 }} />
                ))}
              </div>
              {statusRows.map((r) => (
                <div key={r.label} className="statusrow">
                  <span className={`statusrow__dot statusbar__seg--${r.cls}`} />
                  <span>{r.label}</span>
                  <span className="spacer" />
                  <strong>{r.value}</strong>
                  <span className="muted text-sm statusrow__pct">{s.events.total ? Math.round((r.value / s.events.total) * 100) : 0}%</span>
                </div>
              ))}
              <div className="statusrow statusrow--total">
                <span>Upcoming & on sale</span>
                <span className="spacer" />
                <strong>{s.events.upcoming}</strong>
              </div>
            </div>
          ) : (
            <Skeleton h={180} />
          )}
        </section>
      </div>

      <section className="card panel">
        <div className="panel__head panel__head--pad">
          <h3>Top organizers</h3>
          <Link to="/users" className="text-sm">
            Manage users
          </Link>
        </div>
        {s && s.topOrganizers.length === 0 && <EmptyState icon="users" title="No organizers yet" body="Organizers appear here once they create events." />}
        {s && s.topOrganizers.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Organizer</th>
                  <th>Events</th>
                  <th>Share of sales</th>
                  <th className="num">Gross</th>
                </tr>
              </thead>
              <tbody>
                {s.topOrganizers.map((o, i) => (
                  <tr key={o.id}>
                    <td className="muted">{i + 1}</td>
                    <td>
                      <strong>{o.name}</strong>
                    </td>
                    <td>{o.events}</td>
                    <td style={{ minWidth: 160 }}>
                      <Progress value={s.grossSales ? o.gross / s.grossSales : 0} />
                    </td>
                    <td className="num">
                      <strong>{money(o.gross, s.currency)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!s && (
          <div style={{ padding: 24 }}>
            <Skeleton h={120} />
          </div>
        )}
      </section>
    </div>
  );
}

function AttentionCards({ live }: { live: ReturnType<typeof useLive> }) {
  const pending = live.pendingVerifications;
  const open = live.tickets?.filter((t) => t.status === 'open');
  const oldestPending = pending?.map((v) => v.submittedAt ?? v.updatedAt).sort()[0];
  const unread = open?.filter((t) => t.unreadByAgent > 0).length ?? 0;
  const urgent = open?.filter((t) => t.priority === 'urgent' || t.priority === 'high').length ?? 0;
  const ads = live.adsAttention;
  return (
    <div className="attn">
      <Link to="/verifications" className="attn__card card">
        <span className="kpi__icon kpi__icon--yellow">
          <Icon name="verified" size={18} />
        </span>
        <span className="attn__text">
          <span className="kpi__label">Organizers awaiting verification</span>
          <span className="attn__value">{pending ? pending.length : <Skeleton h={28} w={40} />}</span>
          <span className="kpi__hint">{!pending ? '\u00a0' : pending.length ? `Oldest submitted ${ago(oldestPending)}` : 'All caught up'}</span>
        </span>
        <span className="attn__go">
          Review queue <Icon name="arrowRight" size={16} />
        </span>
      </Link>
      <Link to="/support" className="attn__card card">
        <span className="kpi__icon kpi__icon--teal">
          <Icon name="message" size={18} />
        </span>
        <span className="attn__text">
          <span className="kpi__label">Open support requests</span>
          <span className="attn__value">{open ? open.length : <Skeleton h={28} w={40} />}</span>
          <span className="kpi__hint">{!open ? '\u00a0' : open.length ? `${unread} unread · ${urgent} high priority` : 'Inbox zero'}</span>
        </span>
        <span className="attn__go">
          Open inbox <Icon name="arrowRight" size={16} />
        </span>
      </Link>
      <Link to="/ads/moderation" className="attn__card card">
        <span className="kpi__icon kpi__icon--yellow">
          <Icon name="image" size={18} />
        </span>
        <span className="attn__text">
          <span className="kpi__label">Ads awaiting review</span>
          <span className="attn__value">{ads ? ads.review : <Skeleton h={28} w={40} />}</span>
          <span className="kpi__hint">{!ads ? '\u00a0' : ads.review ? 'Paid campaigns with a new creative version' : 'All caught up'}</span>
        </span>
        <span className="attn__go">
          Review creatives <Icon name="arrowRight" size={16} />
        </span>
      </Link>
      <Link to="/ads/settlements" className="attn__card card">
        <span className="kpi__icon kpi__icon--teal">
          <Icon name="clock" size={18} />
        </span>
        <span className="attn__text">
          <span className="kpi__label">Pending settlements</span>
          <span className="attn__value">{ads ? ads.settlements : <Skeleton h={28} w={40} />}</span>
          <span className="kpi__hint">{!ads ? '\u00a0' : ads.settlements ? 'Ended campaigns with unused media to settle' : 'Nothing waiting'}</span>
        </span>
        <span className="attn__go">
          Open settlements <Icon name="arrowRight" size={16} />
        </span>
      </Link>
    </div>
  );
}
