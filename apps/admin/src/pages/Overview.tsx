import { Link } from 'react-router-dom';
import { Alert, Button, EmptyState, Icon, Progress, Skeleton, useAsync } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { ActivityChart } from '../components/Chart';
import { Kpi, PageHead } from '../components/bits';
import { useAuth } from '../auth';
import { ago, money } from '../lib';
import { useLive } from '../live';
import { t } from '../i18n';

export function Overview() {
  const { user } = useAuth();
  const live = useLive();
  const { data: s, error, loading, reload } = useAsync(() => api.admin.stats(), []);
  const hour = new Date().getHours();
  const greet = hour < 12 ? t('overview.goodMorning') : hour < 18 ? t('overview.goodAfternoon') : t('overview.goodEvening');

  if (error)
    return (
      <div className="card">
        <EmptyState icon="x" title={t('overview.couldntLoadPlatformStats')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />
      </div>
    );

  const last30 = s?.series.reduce((a, p) => ({ sales: a.sales + p.sales, orders: a.orders + p.orders, signups: a.signups + p.signups }), { sales: 0, orders: 0, signups: 0 });
  const statusRows = s
    ? [
        { label: t('common.published'), value: s.events.published, cls: 'teal' },
        { label: t('common.draft'), value: s.events.draft, cls: 'grey' },
        { label: t('common.cancelled'), value: s.events.cancelled, cls: 'red' },
      ]
    : [];

  return (
    <div className="stack" style={{ '--gap': '24px' } as React.CSSProperties}>
      <PageHead title={`${greet}, ${user!.name.split(' ')[0]}`} sub={t('overview.heresWhatsHappeningAcross')} actions={<Button variant="secondary" size="sm" icon="chart" onClick={reload} loading={loading && !!s}>{t('common.refresh')}</Button>} />

      {s && s.demo.events > 0 && (
        <Alert tone="warning">
          <Icon name="spark" size={18} />
          <span>
            <strong>{t('overview.demoDataPresent')}</strong> {' '}{t('overview.eventsDemoEventsUsers', { events: s.demo.events, users: s.demo.users })}{' '}
            <Link to="/demo">{t('overview.manageDemoData')}</Link>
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
            <Kpi icon="dollar" tone="yellow" label={t('overview.grossSales')} value={money(s.grossSales, s.currency)} hint={t('overview.sales30Days', { sales: money(last30!.sales, s.currency) })} />
            <Kpi icon="spark" tone="teal" label={t('overview.feeRevenue')} value={money(s.feeRevenue, s.currency)} hint={t('overview.starticksServiceFees')} />
            <Kpi icon="ticket" label={t('overview.ticketsSold')} value={s.ticketsSold.toLocaleString()} hint={t('overview.tolocalestringOrders', { toLocaleString: s.orders.toLocaleString() })} />
            <Kpi icon="list" label={t('common.orders')} value={s.orders.toLocaleString()} hint={t('overview.orders30Days', { orders: last30!.orders })} />
            <Kpi icon="calendar" label={t('overview.upcomingEvents')} value={s.events.upcoming.toLocaleString()} hint={t('overview.totalTotal', { total: s.events.total })} />
            <Kpi icon="users" label={t('common.users')} value={s.users.toLocaleString()} hint={t('overview.signupsNew30Days', { signups: last30!.signups })} />
            <Kpi icon="user" label={t('common.organizers')} value={s.organizers.toLocaleString()} hint={t('overview.adminsAdminValueSuspended', { count: s.admins, suspended: s.suspended })} />
          </>
        )}
      </div>

      <div className="grid-2">
        <section className="card card--pad panel panel--wide">
          <div className="panel__head">
            <div>
              <h3>{t('overview.platformActivity')}</h3>
              <p className="muted text-sm">{t('overview.last30Days')}</p>
            </div>
          </div>
          {s ? <ActivityChart series={s.series} currency={s.currency} /> : <Skeleton h={260} />}
        </section>

        <section className="card card--pad panel">
          <div className="panel__head">
            <h3>{t('overview.eventsStatus')}</h3>
            <Link to="/events" className="text-sm">
              {t('overview.viewAll')}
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
                <span>{t('overview.upcomingSale')}</span>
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
          <h3>{t('overview.topOrganizers')}</h3>
          <Link to="/users" className="text-sm">
            {t('overview.manageUsers')}
          </Link>
        </div>
        {s && s.topOrganizers.length === 0 && <EmptyState icon="users" title={t('overview.noOrganizers')} body={t('overview.organizersAppearHereOnce')} />}
        {s && s.topOrganizers.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('common.organizer')}</th>
                  <th>{t('common.events')}</th>
                  <th>{t('overview.shareSales')}</th>
                  <th className="num">{t('common.gross')}</th>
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
          <span className="kpi__label">{t('overview.organizersAwaitingVerification')}</span>
          <span className="attn__value">{pending ? pending.length : <Skeleton h={28} w={40} />}</span>
          <span className="kpi__hint">{!pending ? '\u00a0' : pending.length ? t('overview.oldestSubmittedAgo', { ago: ago(oldestPending) }) : t('overview.allCaughtUp')}</span>
        </span>
        <span className="attn__go">
          {t('overview.reviewQueue')}{' '}<Icon name="arrowRight" size={16} />
        </span>
      </Link>
      <Link to="/support" className="attn__card card">
        <span className="kpi__icon kpi__icon--teal">
          <Icon name="message" size={18} />
        </span>
        <span className="attn__text">
          <span className="kpi__label">{t('overview.openSupportRequests')}</span>
          <span className="attn__value">{open ? open.length : <Skeleton h={28} w={40} />}</span>
          <span className="kpi__hint">{!open ? '\u00a0' : open.length ? t('overview.unreadUnreadUrgentHigh', { unread, urgent }) : t('overview.inboxZero')}</span>
        </span>
        <span className="attn__go">
          {t('overview.openInbox')}{' '}<Icon name="arrowRight" size={16} />
        </span>
      </Link>
      <Link to="/ads/moderation" className="attn__card card">
        <span className="kpi__icon kpi__icon--yellow">
          <Icon name="image" size={18} />
        </span>
        <span className="attn__text">
          <span className="kpi__label">{t('overview.adsAwaitingReview')}</span>
          <span className="attn__value">{ads ? ads.review : <Skeleton h={28} w={40} />}</span>
          <span className="kpi__hint">{!ads ? '\u00a0' : ads.review ? t('overview.paidCampaignsNewCreative') : t('overview.allCaughtUp')}</span>
        </span>
        <span className="attn__go">
          {t('overview.reviewCreatives')}{' '}<Icon name="arrowRight" size={16} />
        </span>
      </Link>
      <Link to="/ads/settlements" className="attn__card card">
        <span className="kpi__icon kpi__icon--teal">
          <Icon name="clock" size={18} />
        </span>
        <span className="attn__text">
          <span className="kpi__label">{t('overview.pendingSettlements')}</span>
          <span className="attn__value">{ads ? ads.settlements : <Skeleton h={28} w={40} />}</span>
          <span className="kpi__hint">{!ads ? '\u00a0' : ads.settlements ? t('overview.endedCampaignsUnusedMedia') : t('overview.nothingWaiting')}</span>
        </span>
        <span className="attn__go">
          {t('overview.openSettlements')}{' '}<Icon name="arrowRight" size={16} />
        </span>
      </Link>
    </div>
  );
}
