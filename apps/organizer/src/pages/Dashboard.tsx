import { Link } from 'react-router-dom';
import { Alert, Icon, Progress, Skeleton, buttonClass, useAsync } from '@starticks/ui';
import { formatCardDate, formatAmount, formatMoney } from '@starticks/shared';
import { ORG_ROLES } from '../i18n/shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { useOrg } from '../org';
import { Section, usePageHeader } from '../components/Shell';
import { Kpi, StatusBadge, Thumb } from '../components/bits';
import { SalesChart } from '../components/SalesChart';
import { useVerificationStatus } from '../components/verification';
import { Stars } from './Reviews';
import { DAY_MS, num, usd, ymd } from '../marketing-shared';
import { t } from '../i18n';

const ROLE_LABEL = Object.fromEntries(ORG_ROLES.map((r) => [r.id, r.label])) as Record<string, string>;
const money = (c: number, cur: string) => formatAmount(c, cur);

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? t('dashboard.goodMorning') : h < 18 ? t('dashboard.goodAfternoon') : t('dashboard.goodEvening');
}

export function Dashboard() {
  usePageHeader({ title: t('dashboard.home') });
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
  const gross = new Map((s?.topEvents ?? []).map((t) => [t.id, t]));
  const noEvents = events.data && events.data.length === 0;

  return (
    <div className="stack" style={{ '--gap': '24px' } as React.CSSProperties}>
      <div>
        <h2 className="greeting">
          {greeting()}, {user!.name.split(' ')[0]}
        </h2>
        <p className="muted">
          {t('dashboard.howIsDoing', { name: current?.orgName ?? user!.organizerName })}{!owner && current && <> {t('dashboard.youreSigned')}{' '}<strong>{ROLE_LABEL[current.role]}</strong>.</>}
        </p>
      </div>

      {(stats.error || events.error) && (
        <Alert tone="error">
          {t('dashboard.couldntLoadDashboard')}{' '}<button className="linkbtn" onClick={() => { stats.reload(); events.reload(); }}>{t('common.tryAgain')}</button>
        </Alert>
      )}

      {/* Verification belongs to the owner's own login; team members don't act on it. */}
      {owner && <VerificationCard />}

      {noEvents && write && <Onboarding />}

      <div className="kpis">
        {s ? (
          <>
            <Kpi
              icon="dollar"
              label={t('dashboard.grossSales')}
              value={money(s.grossSales, s.currency)}
              sub={
                <>
                  {t('dashboard.allTimeBeforeFees')}
                  <OtherCurrencies amounts={s.otherCurrencyGross} />
                </>
              }
            />
            <Kpi icon="ticket" label={t('dashboard.ticketsSold')} value={s.ticketsSold.toLocaleString()} />
            <Kpi icon="list" label={t('common.orders')} value={s.ordersCount.toLocaleString()} />
            <Kpi icon="calendar" label={t('dashboard.liveEvents')} value={s.liveEvents} sub={t('dashboard.drafteventsDraftValue', { count: s.draftEvents })} />
            <Kpi icon="check" label={t('dashboard.checkRate')} value={`${Math.round(s.checkInRate * 100)}%`} />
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
        <Section title={t('dashboard.sales')}>
          {s ? <SalesChart data={s.salesByDay} currency={s.currency} /> : <Skeleton h={240} />}
        </Section>

        <Section title={t('dashboard.upcomingEvents')} action={<Link to="/events" className="text-sm" style={{ fontWeight: 700 }}>{t('dashboard.viewAll')}</Link>}>
          {!events.data ? (
            <div className="stack">{[0, 1, 2].map((i) => <Skeleton key={i} h={56} />)}</div>
          ) : upcoming.length === 0 ? (
            <div className="empty" style={{ padding: '32px 0' }}>
              <p className="muted">{t('dashboard.noUpcomingEvents')}</p>
              {write && <Link to="/events/new" className={buttonClass('secondary', 'sm')}>{t('dashboard.createEvent')}</Link>}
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
                          <span className="text-xs muted">{t('dashboard.soldCapSold', { sold, cap })}</span>
                        </span>
                      </span>
                      <span className="uplist__side">
                        <StatusBadge event={e} />
                        <span className="text-sm" style={{ fontWeight: 700 }}>{money(gross.get(e.id)?.gross ?? 0, gross.get(e.id)?.currency ?? e.currency)}</span>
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

/** Sales in currencies other than the main one, as small chips ("+ 1 250 000 GNF"). Never summed with the main total. */
export function OtherCurrencies({ amounts }: { amounts?: Record<string, number> }) {
  const list = Object.entries(amounts ?? {}).filter(([, v]) => v > 0);
  if (!list.length) return null;
  return (
    <span className="othercur" aria-label={t('money.otherCurrencies')}>
      {list.map(([cur, v]) => (
        <span key={cur} className="othercur__chip">
          + {money(v, cur)}
        </span>
      ))}
    </span>
  );
}

function Onboarding() {
  const steps = [
    { done: true, title: t('dashboard.createOrganizerProfile'), body: t('dashboard.doneAttendeesSeeName') },
    { done: false, title: t('dashboard.createFirstEvent'), body: t('dashboard.addBasicsDateLocation') },
    { done: false, title: t('dashboard.addTickets'), body: t('dashboard.freePaidManyTicket') },
    { done: false, title: t('dashboard.publishShare'), body: t('dashboard.goLiveShareLink') },
  ];
  return (
    <div className="card onboarding">
      <div className="onboarding__intro">
        <span className="eyebrow">{t('dashboard.getStarted')}</span>
        <h2>{t('dashboard.launchFirstEvent')}</h2>
        <p className="muted">{t('dashboard.mostOrganizersGoLive')}</p>
        <Link to="/events/new" className={buttonClass('primary')} style={{ alignSelf: 'flex-start' }}>
          <Icon name="plus" size={18} /> {t('common.createEvent')}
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
          <h2 id="vcard-title">{t('common.verificationUnderReview')}</h2>
          <p className="muted text-sm">{t('dashboard.reviewsUsuallyTake1')}</p>
        </div>
        <Link to="/verification" className={buttonClass('secondary')}>
          {t('common.viewStatus')}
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
          <h2 id="vcard-title">{t('common.verificationNeedsFewChanges')}</h2>
          <p className="text-sm">{v.data?.rejectionReason ?? t('dashboard.updateDetailsResubmitStart')}</p>
        </div>
        <Link to="/verification" className={buttonClass('primary')}>
          {t('common.fixResubmit')}
        </Link>
      </section>
    );
  return (
    <section className="card vcard vcard--start" aria-labelledby="vcard-title">
      <span className="vcard__icon" aria-hidden="true">
        <Icon name="shield" size={22} />
      </span>
      <div className="vcard__text">
        <h2 id="vcard-title">{t('dashboard.verifyOrganizerAccountStart')}</h2>
        <p className="text-sm">{t('dashboard.checkEveryOrganizerBefore')}</p>
      </div>
      <Link to="/verification" className={buttonClass('accent')}>
        {t('dashboard.getVerified')}{' '}<Icon name="arrowRight" size={18} />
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
    <section className="card community" aria-label={t('dashboard.reviewsFollowers')}>
      <Link to="/reviews" className="community__item">
        <span className="community__icon community__icon--star" aria-hidden="true">
          <Icon name="star" size={18} filled />
        </span>
        <span className="community__main">
          <span className="kpi__label">{t('dashboard.rating')}</span>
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
          <span className="kpi__label">{t('common.reviews')}</span>
          {r ? (
            <span className="community__value">
              {r.count.toLocaleString()}
              {unreplied > 0 && <span className="community__sub">{t('dashboard.unrepliedReply', { unreplied })}</span>}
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
          <span className="kpi__label">{t('dashboard.followers')}</span>
          {page.data ? <span className="community__value">{page.data.organizer.followers.toLocaleString()}</span> : <Skeleton h={22} w={60} />}
        </span>
      </Link>
      <Link to="/reviews" className="community__link text-sm">
        {t('dashboard.seeReviews')}{' '}<Icon name="arrowRight" size={16} />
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
          <h2 id="mkdash-title">{t('common.boostEvent')}</h2>
          <p className="muted text-sm">{t('dashboard.sponsoredSpotsStarticks25')}</p>
        </div>
        <Link to="/marketing/campaigns/new" className={buttonClass('accent', 'sm')}>
          {t('dashboard.getStarted')}{' '}<Icon name="arrowRight" size={16} />
        </Link>
      </section>
    );
  return (
    <section className="card mkdash" aria-labelledby="mkdash-title">
      <div className="mkdash__head">
        <span className="mkdash__icon" aria-hidden="true">
          <Icon name="spark" size={20} />
        </span>
        <h2 id="mkdash-title">{t('dashboard.marketing')}</h2>
        <span className="muted text-xs">{t('common.last7Days')}</span>
      </div>
      <dl className="mkdash__stats">
        <div>
          <dt>{t('dashboard.activeCampaigns')}</dt>
          <dd>{week.data ? num(active) : <Skeleton h={22} w={40} />}</dd>
        </div>
        <div>
          <dt>{t('dashboard.spendWeek')}</dt>
          <dd>{week.data ? usd(spend) : <Skeleton h={22} w={70} />}</dd>
        </div>
        <div>
          <dt>{t('common.attributedOrders')}</dt>
          <dd>{week.data ? num(orders) : <Skeleton h={22} w={40} />}</dd>
        </div>
      </dl>
      <Link to="/marketing/campaigns" className="community__link text-sm">
        {t('dashboard.viewCampaigns')}{' '}<Icon name="arrowRight" size={16} />
      </Link>
    </section>
  );
}
