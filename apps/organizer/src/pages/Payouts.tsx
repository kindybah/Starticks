import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { formatMoney, ticketFee, type OrganizerBalance, type Payout } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Icon, Skeleton, useAsync, useToast } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { usePageHeader } from '../components/Shell';
import { Kpi } from '../components/bits';
import { isUnverified, shortDate, shortDateTime } from '../lib';

/** Like formatMoney, but $0 instead of "Free" (these are balances, not prices). */
const money = (cents: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
const pct = (bps: number) => `${(bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;

function ConnectCard({ status, disabled, onConnect, busy, error }: { status: OrganizerBalance['connect']['status']; disabled: boolean; onConnect: () => void; busy: boolean; error: string }) {
  if (status === 'active')
    return (
      <section className="card connect connect--active" aria-labelledby="connect-title">
        <span className="connect__icon connect__icon--ok" aria-hidden="true">
          <Icon name="check" size={22} />
        </span>
        <div className="connect__text">
          <Badge tone="success" dot>
            Payouts enabled
          </Badge>
          <h2 id="connect-title">Your bank account is connected</h2>
          <p className="muted text-sm">Payouts go to the bank account on your Stripe account. To change it, update it in your Stripe Express dashboard.</p>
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
            Setup incomplete
          </Badge>
        )}
        {status === 'restricted' && (
          <Badge tone="danger" dot>
            Action needed
          </Badge>
        )}
        <h2 id="connect-title">{pending ? 'Finish setting up payouts' : 'Get paid for your ticket sales'}</h2>
        <p className="muted text-sm">
          {status === 'restricted'
            ? 'Stripe needs a bit more information before money can be sent to you. It only takes a few minutes.'
            : pending
              ? 'You started connecting your bank account with Stripe. Pick up where you left off to start receiving payouts.'
              : 'Starticks sends your earnings through Stripe. You’ll enter your bank details on Stripe’s secure page. Starticks never sees or stores them.'}
        </p>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="connect__actions">
          <Button variant={pending ? 'primary' : 'accent'} size="lg" loading={busy} disabled={disabled} onClick={onConnect}>
            {pending ? 'Finish setup' : 'Connect bank account with Stripe'}
            {!busy && <Icon name="arrowRight" size={18} />}
          </Button>
          <span className="connect__secure text-xs muted">
            <Icon name="shield" size={14} /> Secured by Stripe
          </span>
        </div>
      </div>
    </section>
  );
}

function PayoutRow({ p }: { p: Payout }) {
  return (
    <tr>
      <td className="nowrap">{shortDateTime(p.createdAt)}</td>
      <td style={{ textAlign: 'right', fontWeight: 700 }} className="tnum">
        {money(p.amount, p.currency)}
      </td>
      <td>
        {p.status === 'paid' ? (
          <Badge tone="success" dot>
            Sent
          </Badge>
        ) : (
          <Badge tone="danger" dot>
            Not sent
          </Badge>
        )}
      </td>
      <td className="hide-sm">
        {p.status === 'paid' && p.stripeTransferId ? <code className="code">{p.stripeTransferId}</code> : <span className="text-sm muted">Didn’t go through. Our team will follow up.</span>}
      </td>
      <td className="hide-md text-sm">{p.note || <span className="muted">—</span>}</td>
    </tr>
  );
}

export function PayoutsPage() {
  usePageHeader({ title: 'Payouts', hideCreate: true });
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
    if (connected) toast('Thanks! We’re checking your details with Stripe.');
    if (refresh) toast('That Stripe link expired. Pick up where you left off below.', 'info');
    setParams({}, { replace: true });
    reload();
  }, [params, setParams, toast, reload]);

  async function connect() {
    setConnectError('');
    try {
      await requireVerified('Confirm your email before connecting a bank account.');
      setBusy(true);
      const { url } = await api.organizer.connectPayouts(`${window.location.origin}/payouts`);
      window.location.assign(url);
    } catch (e) {
      setBusy(false);
      setConnectError(isUnverified(e) ? 'Confirm your email first, then try again.' : e instanceof ApiError ? e.message : 'Couldn’t reach Stripe. Try again.');
    }
  }

  if (error)
    return (
      <div className="card">
        <EmptyState icon="x" title="Couldn’t load payouts" body={error.message} action={<Button onClick={reload}>Try again</Button>} />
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
            <Kpi icon="dollar" label="Available" value={money(b.available, cur)} sub={b.available >= (s?.minPayout ?? 0) && b.available > 0 ? 'Ready for the next payout' : `Payouts start at ${money(s?.minPayout ?? 0, cur)}`} />
            <Kpi icon="clock" label="Pending" value={money(b.pending, cur)} sub={`From events that ended less than ${s?.payoutDelayDays ?? 0} days ago, or haven’t happened yet`} />
            <Kpi icon="check" label="Paid out" value={money(b.paidOut, cur)} sub={b.refunded ? `${money(b.refunded, cur)} refunded to buyers` : 'All time'} />
          </>
        )}
      </div>

      {paymentsOff && <Alert>Paid tickets and payouts aren’t switched on for Starticks yet. You can still sell free tickets.</Alert>}

      <div className="payouts-grid">
        {b ? (
          <ConnectCard status={b.connect.status} disabled={paymentsOff} busy={busy} error={connectError} onConnect={connect} />
        ) : (
          <Skeleton h={220} r={16} />
        )}

        <section className="card section howpaid" aria-labelledby="howpaid-title">
          <h2 id="howpaid-title" className="h3">
            How you get paid
          </h2>
          {s && pricing ? (
            <ul className="howpaid__list">
              <li>
                <span className="howpaid__icon" aria-hidden="true">
                  <Icon name="ticket" size={18} />
                </span>
                <span>
                  <strong>Fees</strong>
                  {pricing.feePaidBy === 'buyer' ? (
                    <>
                      Buyers pay a service fee of {pct(pricing.feePercentBps)} + {formatMoney(pricing.feeFixed, cur)} per paid ticket, on top of your price. You keep your full ticket price.
                    </>
                  ) : (
                    <>
                      A platform fee of {pct(pricing.feePercentBps)} + {formatMoney(pricing.feeFixed, cur)} per paid ticket is deducted from your earnings. Buyers see your ticket price.
                    </>
                  )}
                  {pricing.feeMaxPerTicket > 0 && <> Capped at {formatMoney(pricing.feeMaxPerTicket, cur)} per ticket.</>}
                  <span className="howpaid__eg">
                    e.g. on a $25 ticket the fee is {money(sampleFee, cur)}, so {pricing.feePaidBy === 'buyer' ? `the buyer pays ${money(2500 + sampleFee, cur)} and you earn $25` : `you earn ${money(2500 - sampleFee, cur)}`}
                    {pricing.taxRateBps > 0 ? ` (plus ${pct(pricing.taxRateBps)} ${pricing.taxLabel} paid by the buyer)` : ''}. Free tickets are always free.
                  </span>
                </span>
              </li>
              <li>
                <span className="howpaid__icon" aria-hidden="true">
                  <Icon name="calendar" size={18} />
                </span>
                <span>
                  <strong>Timing</strong>
                  Earnings from an event become available {s.payoutDelayDays === 0 ? 'as soon as it ends' : `${s.payoutDelayDays} day${s.payoutDelayDays === 1 ? '' : 's'} after it ends`}, to cover refunds and disputes.
                </span>
              </li>
              <li>
                <span className="howpaid__icon" aria-hidden="true">
                  <Icon name="dollar" size={18} />
                </span>
                <span>
                  <strong>Payouts</strong>
                  Starticks sends your available balance once it reaches {money(s.minPayout, cur)}. Stripe then deposits it in your bank, usually within a few business days.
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
          <h2 id="history-title">Payout history</h2>
        </div>
        {loading && !view ? (
          <Skeleton h={120} />
        ) : view && view.payouts.length === 0 ? (
          <EmptyState icon="dollar" title="No payouts yet" body={b?.connect.status === 'active' ? 'Your first payout appears here once your balance is available.' : 'Connect your bank account to receive your first payout.'} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th>Status</th>
                  <th className="hide-sm">Reference</th>
                  <th className="hide-md">Note</th>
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
        {view && view.payouts.length > 0 && <p className="text-xs muted">Showing {view.payouts.length} payouts since {shortDate(view.payouts[view.payouts.length - 1]!.createdAt)}.</p>}
      </section>
    </div>
  );
}
