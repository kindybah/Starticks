import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { currencyName, formatAmount, formatMoney, ticketFee, type CurrencyBalance, type OrganizerBalance, type Payout } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Icon, Skeleton, useAsync, useToast } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { usePageHeader } from '../components/Shell';
import { Kpi } from '../components/bits';
import { isUnverified, shortDate, shortDateTime } from '../lib';
import { t, locale, currentLanguage } from '../i18n';

/** Balances and payouts in their own currency's decimals ($0 rather than "Free"). */
const money = (amount: number, currency = 'USD') => formatAmount(amount, currency);
const pct = (bps: number) => `${(bps / 100).toLocaleString(locale(), { maximumFractionDigits: 2 })}%`;

function ConnectCard({ status, disabled, onConnect, busy, error }: { status: OrganizerBalance['connect']['status']; disabled: boolean; onConnect: () => void; busy: boolean; error: string }) {
  if (status === 'active')
    return (
      <section className="card connect connect--active" aria-labelledby="connect-title">
        <span className="connect__icon connect__icon--ok" aria-hidden="true">
          <Icon name="check" size={22} />
        </span>
        <div className="connect__text">
          <Badge tone="success" dot>
            {t('payouts.payoutsEnabled')}
          </Badge>
          <h2 id="connect-title">{t('payouts.bankAccountConnected')}</h2>
          <p className="muted text-sm">{t('payouts.payoutsGoBankAccount')}</p>
        </div>
      </section>
    );
  const pending = status === 'onboarding' || status === 'restricted';
  return (
    <section className={`card connect ${pending ? 'connect--pending' : ''}`} aria-labelledby="connect-title">
      <span className="connect__icon" aria-hidden="true">
        <Icon name={pending ? 'clock' : 'shield'} size={22} />
      </span>
      <div className="connect__text">
        {status === 'onboarding' && (
          <Badge tone="warning" dot>
            {t('payouts.setupIncomplete')}
          </Badge>
        )}
        {status === 'restricted' && (
          <Badge tone="danger" dot>
            {t('payouts.actionNeeded')}
          </Badge>
        )}
        <h2 id="connect-title">{pending ? t('payouts.finishSettingUpPayouts') : t('payouts.getPaidTicketSales')}</h2>
        <p className="muted text-sm">
          {status === 'restricted'
            ? t('payouts.stripeNeedsBitMore')
            : pending
              ? t('payouts.startedConnectingBankAccount')
              : t('payouts.starticksSendsEarningsThrough')}
        </p>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="connect__actions">
          <Button variant={pending ? 'primary' : 'accent'} size="lg" loading={busy} disabled={disabled} onClick={onConnect}>
            {pending ? t('payouts.finishSetup') : t('payouts.connectBankAccountStripe')}
            {!busy && <Icon name="arrowRight" size={18} />}
          </Button>
          <span className="connect__secure text-xs muted">
            <Icon name="shield" size={14} /> {t('payouts.securedStripe')}
          </span>
        </div>
      </div>
    </section>
  );
}

function PayoutRow({ p }: { p: Payout }) {
  const manual = p.method === 'manual';
  return (
    <tr>
      <td className="nowrap">{shortDateTime(p.createdAt)}</td>
      <td style={{ textAlign: 'right', fontWeight: 700 }} className="tnum nowrap">
        {money(p.amount, p.currency)}
        {!money(p.amount, p.currency).includes(p.currency) && <span className="text-xs muted"> {p.currency}</span>}
      </td>
      <td>
        <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {p.status === 'paid' ? (
            <Badge tone="success" dot>
              {t('payouts.sent')}
            </Badge>
          ) : (
            <Badge tone="danger" dot>
              {t('payouts.notSent')}
            </Badge>
          )}
          {manual && <Badge>{t('money.manual')}</Badge>}
        </span>
      </td>
      <td className="hide-sm">
        {p.status === 'paid' && p.stripeTransferId ? (
          <code className="code">{p.stripeTransferId}</code>
        ) : p.status === 'paid' && manual ? (
          <span className="text-sm muted">{t('money.manualReference')}</span>
        ) : (
          <span className="text-sm muted">{t('payouts.didntGoThroughTeam')}</span>
        )}
      </td>
      <td className="hide-md text-sm">{p.note || <span className="muted">—</span>}</td>
    </tr>
  );
}

export function PayoutsPage() {
  usePageHeader({ title: t('payouts.payouts'), hideCreate: true });
  const toast = useToast();
  const { requireVerified } = useAuth();
  const [params, setParams] = useSearchParams();
  const { data, error, loading, reload } = useAsync(() => Promise.all([api.organizer.payouts(), api.pricing()]), []);
  const [busy, setBusy] = useState(false);
  const [connectError, setConnectError] = useState('');
  const handled = useRef(false);

  // Back from Stripe: ?connected=1 (finished or left the flow) or ?refresh=1 (link expired).
  useEffect(() => {
    if (handled.current) return;
    const connected = params.get('connected');
    const refresh = params.get('refresh');
    if (!connected && !refresh) return;
    handled.current = true;
    if (connected) toast(t('payouts.thanksWereCheckingDetails'));
    if (refresh) toast(t('payouts.stripeLinkExpiredPick'), 'info');
    setParams({}, { replace: true });
    reload();
  }, [params, setParams, toast, reload]);

  async function connect() {
    setConnectError('');
    try {
      await requireVerified(t('payouts.confirmEmailBeforeConnecting'));
      setBusy(true);
      const { url } = await api.organizer.connectPayouts(`${window.location.origin}/payouts`);
      window.location.assign(url);
    } catch (e) {
      setBusy(false);
      setConnectError(isUnverified(e) ? t('payouts.confirmEmailFirstThen') : e instanceof ApiError ? e.message : t('payouts.couldntReachStripeTry'));
    }
  }

  if (error)
    return (
      <div className="card">
        <EmptyState icon="x" title={t('payouts.couldntLoadPayouts')} body={error.message} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />
      </div>
    );

  const [view, pricing] = data ?? [];
  const b = view?.balance;
  const s = view?.settings;
  const cur = s?.currency ?? 'USD';
  const paymentsOff = pricing?.payments === 'off';
  const sampleFee = pricing ? ticketFee(2500, pricing) : 0;

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <div className="kpis kpis--3">
        {!b ? (
          Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="card kpi">
              <Skeleton h={32} w={32} r={8} />
              <Skeleton h={12} w="50%" />
              <Skeleton h={26} w="60%" />
            </div>
          ))
        ) : (
          <>
            <Kpi icon="dollar" label={t('payouts.available')} value={money(b.available, cur)} sub={b.available >= (s?.minPayout ?? 0) && b.available > 0 ? t('payouts.readyNextPayout') : t('payouts.payoutsStartMinpayout', { minPayout: money(s?.minPayout ?? 0, cur) })} />
            <Kpi icon="clock" label={t('payouts.pending')} value={money(b.pending, cur)} sub={t('payouts.eventsEndedLessThan', { payoutDelayDays: s?.payoutDelayDays ?? 0 })} />
            <Kpi icon="check" label={t('payouts.paidOut')} value={money(b.paidOut, cur)} sub={b.refunded ? t('payouts.refundedRefundedBuyers', { refunded: money(b.refunded, cur) }) : t('payouts.allTime')} />
          </>
        )}
      </div>

      {b?.otherCurrencies && b.otherCurrencies.length > 0 && <OtherBalances list={b.otherCurrencies} />}

      {paymentsOff && <Alert>{t('payouts.paidTicketsPayoutsArent')}</Alert>}

      <div className="payouts-grid">
        {b ? (
          <ConnectCard status={b.connect.status} disabled={paymentsOff} busy={busy} error={connectError} onConnect={connect} />
        ) : (
          <Skeleton h={220} r={16} />
        )}

        <section className="card section howpaid" aria-labelledby="howpaid-title">
          <h2 id="howpaid-title" className="h3">
            {t('payouts.howGetPaid')}
          </h2>
          {s && pricing ? (
            <ul className="howpaid__list">
              <li>
                <span className="howpaid__icon" aria-hidden="true">
                  <Icon name="ticket" size={18} />
                </span>
                <span>
                  <strong>{t('payouts.fees')}</strong>
                  {pricing.feePaidBy === 'buyer' ? (
                    <>
                      {t('payouts.buyersPayServiceFee', { pct: pct(pricing.feePercentBps), feeFixed: formatMoney(pricing.feeFixed, cur) })}</>
                  ) : (
                    <>
                      {t('payouts.platformFeePctFeefixed', { pct: pct(pricing.feePercentBps), feeFixed: formatMoney(pricing.feeFixed, cur) })}</>
                  )}
                  {pricing.feeMaxPerTicket > 0 && <> {t('payouts.cappedFeemaxperticketPerTicket', { feeMaxPerTicket: formatMoney(pricing.feeMaxPerTicket, cur) })}</>}
                  <span className="howpaid__eg">
                    {t('payouts.eG25Ticket', { sampleFee: money(sampleFee, cur) })}{' '}{pricing.feePaidBy === 'buyer' ? t('payouts.buyerPaysValueEarn', { value: money(2500 + sampleFee, cur) }) : t('payouts.earnValue', { value: money(2500 - sampleFee, cur) })}
                    {pricing.taxRateBps > 0 ? t('payouts.plusPctTaxlabelPaid', { pct: pct(pricing.taxRateBps), taxLabel: pricing.taxLabel }) : ''}{t('payouts.freeTicketsAlwaysFree')}
                  </span>
                </span>
              </li>
              <li>
                <span className="howpaid__icon" aria-hidden="true">
                  <Icon name="calendar" size={18} />
                </span>
                <span>
                  <strong>{t('payouts.timing')}</strong>
                  {t('payouts.earningsEventBecomeAvailable')}{' '}{s.payoutDelayDays === 0 ? t('payouts.soonEnds') : t('payouts.payoutdelaydaysDayValueAfter', { count: s.payoutDelayDays })}{t('payouts.coverRefundsDisputes')}
                </span>
              </li>
              <li>
                <span className="howpaid__icon" aria-hidden="true">
                  <Icon name="dollar" size={18} />
                </span>
                <span>
                  <strong>{t('payouts.payouts')}</strong>
                  {t('payouts.starticksSendsAvailableBalance', { minPayout: money(s.minPayout, cur) })}
                </span>
              </li>
            </ul>
          ) : (
            <Skeleton h={180} />
          )}
        </section>
      </div>

      <section className="card section" aria-labelledby="history-title">
        <div className="section__head">
          <h2 id="history-title">{t('payouts.payoutHistory')}</h2>
        </div>
        {loading && !view ? (
          <Skeleton h={120} />
        ) : view && view.payouts.length === 0 ? (
          <EmptyState icon="dollar" title={t('payouts.noPayouts')} body={b?.connect.status === 'active' ? t('payouts.firstPayoutAppearsHere') : t('payouts.connectBankAccountReceive')} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('common.date')}</th>
                  <th style={{ textAlign: 'right' }}>{t('common.amount')}</th>
                  <th>{t('common.status')}</th>
                  <th className="hide-sm">{t('payouts.reference')}</th>
                  <th className="hide-md">{t('payouts.note')}</th>
                </tr>
              </thead>
              <tbody>
                {view?.payouts.map((p) => (
                  <PayoutRow key={p.id} p={p} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {view && view.payouts.length > 0 && <p className="text-xs muted">{t('payouts.showingLengthPayoutsSince', { length: view.payouts.length, shortDate: shortDate(view.payouts[view.payouts.length - 1]!.createdAt) })}</p>}
      </section>
    </div>
  );
}

/** Earnings from events priced in other currencies: kept apart from the main balance and paid out manually. */
function OtherBalances({ list }: { list: CurrencyBalance[] }) {
  const lang = currentLanguage();
  return (
    <section className="card section" aria-labelledby="othercur-title">
      <div className="section__head">
        <h2 id="othercur-title">{t('money.otherCurrencyBalances')}</h2>
      </div>
      <div className="curbal">
        {list.map((c) => (
          <div key={c.currency} className="curbal__card">
            <div className="curbal__head">
              <strong>{c.currency}</strong>
              <span className="text-sm muted truncate">{currencyName(c.currency, lang)}</span>
              <span className="spacer" />
              <Badge>{t('money.manual')}</Badge>
            </div>
            <dl className="curbal__stats">
              <div>
                <dt>{t('payouts.available')}</dt>
                <dd>{money(c.available, c.currency)}</dd>
              </div>
              <div>
                <dt>{t('payouts.pending')}</dt>
                <dd>{money(c.pending, c.currency)}</dd>
              </div>
              <div>
                <dt>{t('payouts.paidOut')}</dt>
                <dd>{money(c.paidOut, c.currency)}</dd>
              </div>
            </dl>
            {c.refunded > 0 && <span className="text-xs muted">{t('payouts.refundedRefundedBuyers', { refunded: money(c.refunded, c.currency) })}</span>}
          </div>
        ))}
      </div>
      <p className="curnote">
        <Icon name="building" size={16} />
        <span>{t('money.manualPayoutNote')}</span>
      </p>
    </section>
  );
}
