import { useState } from 'react';
import { Alert, Button, EmptyState, Icon, Modal, Skeleton, useAsync, useToast } from '@starticks/ui';
import type { CampaignBilling, CampaignView } from '@starticks/client';
import type { AdChannel, AdPayment } from '@starticks/shared';
import { api } from '../../../api';
import { CHANNEL_LABEL, dateTime, errMsg, ledgerText, money } from './format';
import { SectionCard, StatusBadge } from './ui';
import { t } from '../../../i18n';

const PAY_STATUS: Record<AdPayment['status'], { label: string; tone: 'success' | 'warning' | 'danger' | undefined }> = {
  paid: { get label() { return t('billing.paid'); }, tone: 'success' },
  pending: { get label() { return t('billing.waitingPayment'); }, tone: 'warning' },
  failed: { get label() { return t('billing.failed'); }, tone: 'danger' },
  expired: { get label() { return t('billing.expired'); }, tone: undefined },
};

export function BillingTab({ view, onChange }: { view: CampaignView; onChange: () => void }) {
  const c = view.campaign;
  const { data, error, reload } = useAsync(() => api.organizer.ads.billing(c.id), [c.id, c.version]);
  const [topUp, setTopUp] = useState(false);

  if (error) return <EmptyState icon="x" title={t('billing.couldntLoadBilling')} body={error.message} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />;
  if (!data) return <Skeleton h={320} r={16} />;
  const f = data.funds;
  const approved = f.channels.reduce((n, x) => n + x.approved, 0);
  const posted = f.channels.reduce((n, x) => n + x.posted, 0);
  const est = f.channels.reduce((n, x) => n + x.estimatedUnposted, 0);
  const remaining = f.channels.reduce((n, x) => n + Math.max(0, x.remaining - x.released), 0);
  const released = f.channels.reduce((n, x) => n + x.released, 0);
  const canTopUp = data.funding === 'prepaid' && !['ended', 'canceled', 'draft', 'awaiting_payment'].includes(c.status);

  if (data.funding === 'postpaid' && c.funding.model === 'postpaid')
    return (
      <div className="stack ws-tab" style={{ '--gap': '20px' } as React.CSSProperties}>
        <SectionCard title={t('common.payTicketSales')} id="bl-post" sub={t('billing.spendDeductedTicketSales')}>
          <dl className="ws-money">
            <Line
              k={t('common.spendingLimit')}
              v={money(c.funding.capCents)}
              note={c.funding.authorizedAt ? t('billing.authorisedDatetimeValue', { dateTime: dateTime(c.funding.authorizedAt), value: c.funding.authorizedBy ? ` by ${c.funding.authorizedBy}` : '' }) : t('billing.notAuthorised')}
              strong
            />
            <Line k={t('billing.spentSoFarDeducted')} v={money(posted)} />
            <Line k={t('billing.leftBeforeLimit')} v={money(Math.max(0, c.funding.capCents - posted))} />
          </dl>
          <p className="text-sm muted ws-foot">{t('billing.spendNeverGoesAbove')}</p>
        </SectionCard>
        <Ledger data={data} />
      </div>
    );

  return (
    <div className="stack ws-tab" style={{ '--gap': '20px' } as React.CSSProperties}>
      <div className="ws-grid2">
        <SectionCard
          title={t('billing.moneySummary')}
          id="bl-sum"
          action={
            canTopUp ? (
              <Button size="sm" icon="plus" onClick={() => setTopUp(true)}>
                {t('billing.addBudget')}
              </Button>
            ) : undefined
          }
        >
          <dl className="ws-money">
            <Line k={t('billing.amountPaid')} v={money(f.paid)} strong />
            <Line k={t('common.serviceFee')} v={f.fees ? money(f.fees) : t('billing.none')} note={f.fees ? t('billing.earnedStarticksOnceDelivery') : undefined} />
            <Line k={t('billing.mediaBudgetApproved')} v={money(approved)} />
            <Line k={t('billing.actualSpendPosted')} v={money(posted)} note="Starticks spend is posted hourly; Facebook and Instagram when Meta reports" />
            {est > 0 && <Line k={t('billing.estimatedNotReportedMeta')} v={`~${money(est)}`} note={t('billing.estimateRealFigureArrives')} />}
            {released > 0 && <Line k={t('billing.unusedBudgetReleasedAfter')} v={money(released)} />}
            <Line k={t('billing.remainingSpend')} v={money(remaining)} strong />
            {f.pendingSettlement > 0 && <Line k={t('billing.pendingSettlement')} v={money(f.pendingSettlement)} note={t('billing.unusedBudgetWayBack')} />}
            {f.credits > 0 && <Line k={t('billing.keptStarticksAdsCredit')} v={money(f.credits)} />}
            {f.refunded > 0 && <Line k={t('billing.refundedCard')} v={money(f.refunded)} />}
            {data.absorbedByStarticksCents > 0 && (
              <Line k={t('billing.absorbedStarticks')} v={money(data.absorbedByStarticksCents)} note={t('billing.providerCostsAboveApproved')} />
            )}
          </dl>
          {data.settledAt ? (
            <p className="text-sm muted ws-foot">{t('billing.settledDatetime', { dateTime: dateTime(data.settledAt) })}</p>
          ) : ['ended', 'canceled'].includes(c.status) ? (
            <p className="text-sm muted ws-foot">{t('billing.settlesOnceProviderCosts')}</p>
          ) : null}
        </SectionCard>

        <SectionCard title={t('billing.budgetChannel')} id="bl-ch">
          {!f.channels.length ? (
            <p className="muted text-sm">{t('billing.budgetsAppearOncePayment')}</p>
          ) : (
            <ul className="ws-chfunds">
              {f.channels.map((x) => (
                <li key={x.channel}>
                  <strong>{CHANNEL_LABEL[x.channel]}</strong>
                  <dl>
                    <div>
                      <dt>{t('common.approved')}</dt>
                      <dd className="tnum">{money(x.approved)}</dd>
                    </div>
                    <div>
                      <dt>{t('billing.spent')}</dt>
                      <dd className="tnum">{money(x.posted)}</dd>
                    </div>
                    <div>
                      <dt>{t('billing.estUnreported')}</dt>
                      <dd className="tnum">{x.channel === 'starticks' ? <span className="muted">n/a</span> : `~${money(x.estimatedUnposted)}`}</dd>
                    </div>
                    <div>
                      <dt>{x.released ? t('billing.released') : t('billing.remaining')}</dt>
                      <dd className="tnum">{money(x.released ? x.released : x.remaining)}</dd>
                    </div>
                  </dl>
                  {x.posted > x.approved && <p className="text-xs ws-over">{t('billing.metaReportedPostedAbove', { posted: money(x.posted - x.approved) })}</p>}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      <Payments data={data} view={view} onChange={onChange} />
      <Ledger data={data} />

      {data.package && (
        <details className="card ws-terms">
          <summary>
            {t('billing.packageTermsNameV', { name: data.package.name, version: data.package.version })}{' '}<span className="muted text-sm">({data.package.termsVersion})</span>
          </summary>
          <div className="ws-terms__body">
            <p className="text-sm muted">{t('billing.termsAgreedWhenBought')}</p>
            <pre className="ws-terms__text">{data.package.termsText}</pre>
            <p className="text-xs muted">
              {t('billing.purchasedDatetimeUnusedMedia', { dateTime: dateTime(data.package.purchasedAt) })}{' '}{data.package.unusedMedia === 'credit' ? t('billing.keptCredit') : t('billing.refundedCard2')}
            </p>
          </div>
        </details>
      )}

      {topUp && <TopUpDialog view={view} onClose={() => setTopUp(false)} currentApproved={Object.fromEntries(f.channels.map((x) => [x.channel, x.approved])) as Partial<Record<AdChannel, number>>} />}
    </div>
  );
}

function Line({ k, v, note, strong }: { k: string; v: string; note?: string; strong?: boolean }) {
  return (
    <div className={`ws-money__line ${strong ? 'ws-money__line--strong' : ''}`}>
      <dt>
        {k}
        {note && <span className="ws-money__note">{note}</span>}
      </dt>
      <dd className="tnum">{v}</dd>
    </div>
  );
}

function Payments({ data, view, onChange }: { data: CampaignBilling; view: CampaignView; onChange: () => void }) {
  const c = view.campaign;
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const receipt = async (p: AdPayment) => {
    setBusy(p.id);
    try {
      const html = await api.organizer.ads.receipt(c.id, p.id);
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `starticks-receipt-${p.id}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };
  const retry = async (p: AdPayment) => {
    setBusy(p.id);
    try {
      const { checkoutUrl } = await api.organizer.ads.retryPayment(c.id);
      window.location.assign(checkoutUrl);
    } catch (e) {
      toast(errMsg(e), 'error');
      setBusy('');
      onChange();
    }
  };
  const payments = [...data.payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <SectionCard title={t('billing.payments')} id="bl-pay">
      {!payments.length ? (
        <p className="muted text-sm">{t('billing.noPayments')}</p>
      ) : (
        <ul className="ws-payments">
          {payments.map((p) => {
            const s = PAY_STATUS[p.status];
            const parts = [
              p.amounts.starticks && t('billing.partStarticks', { amount: money(p.amounts.starticks) }),
              p.amounts.meta && t('billing.facebookInstagramMeta', { meta: money(p.amounts.meta) }),
              p.amounts.fee && t('billing.partFee', { amount: money(p.amounts.fee) }),
            ].filter(Boolean);
            return (
              <li key={p.id} className="ws-payment">
                <div className="ws-payment__main">
                  <span
                    className="row"
                    style={
                      {
                        '--gap': '8px',
                        flexWrap: 'wrap',
                      } as React.CSSProperties
                    }
                  >
                    <strong>{p.kind === 'package' ? t('common.package') : t('billing.topUp')}</strong>
                    <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
                  </span>
                  <span className="text-xs muted">
                    {dateTime(p.paidAt ?? p.createdAt)} · {parts.join(' · ')}
                  </span>
                  {p.refundedCents > 0 && <span className="text-xs">{t('billing.refundedcentsRefundedCard', { refundedCents: money(p.refundedCents) })}</span>}
                  {p.consent && <span className="text-xs muted">{t('billing.agreedText', { text: p.consent.text })}</span>}
                </div>
                <strong className="tnum ws-payment__amt">{money(p.totalCents)}</strong>
                <div className="ws-payment__act">
                  {p.status === 'paid' && (
                    <Button size="sm" variant="secondary" icon="download" loading={busy === p.id} onClick={() => receipt(p)} aria-label={t('billing.downloadReceiptTotalcentsPayment', { totalCents: money(p.totalCents) })}>
                      {t('billing.receipt')}
                    </Button>
                  )}
                  {p.status === 'pending' && p.checkoutUrl && (
                    <a className="btn btn--sm btn--primary" href={p.checkoutUrl}>
                      {t('billing.continuePayment')}
                    </a>
                  )}
                  {(p.status === 'failed' || p.status === 'expired') && p.kind === 'package' && c.status === 'awaiting_payment' && (
                    <Button size="sm" loading={busy === p.id} onClick={() => retry(p)}>
                      {t('billing.retryPayment')}
                    </Button>
                  )}
                  {(p.status === 'failed' || p.status === 'expired') && p.kind === 'topup' && <span className="text-xs muted">{t('billing.notChargedAddBudget')}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}

function Ledger({ data }: { data: CampaignBilling }) {
  const rows = [...data.ledger].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <SectionCard title={t('billing.ledger')} id="bl-ledger" sub={t('billing.everyMoneyMovementCampaign')}>
      {!rows.length ? (
        <p className="muted text-sm">{t('billing.nothing')}</p>
      ) : (
        <div className="table-wrap ws-ledger">
          <table className="table ws-table">
            <caption className="sr-only">{t('billing.ledger')}</caption>
            <thead>
              <tr>
                <th scope="col" className="hide-sm">
                  {t('billing.when')}
                </th>
                <th scope="col">{t('billing.whatHappened')}</th>
                <th scope="col" className="num">
                  {t('common.amount')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const lt = ledgerText(e);
                return (
                  <tr key={e.id}>
                    <td className="nowrap text-xs muted hide-sm">{dateTime(e.createdAt)}</td>
                    <td>
                      {lt.title}
                      <span className="ws-block text-xs muted ws-show-sm">{dateTime(e.createdAt)}</span>
                      {(e.note || (e.source === 'meta_reconciliation' && e.reference)) && (
                        <span className="ws-block text-xs muted">{e.note ?? t(/:v[2-9]/.test(e.reference!) ? 'billing.metaReportCorrected' : 'billing.metaReport', { ref: e.reference!.split(':')[0] })}</span>
                      )}
                    </td>
                    <td className="num tnum nowrap">
                      {lt.sign === -1 ? '−' : lt.sign === 1 ? '+' : ''}
                      {money(Math.abs(e.amountCents))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

function TopUpDialog({ view, onClose, currentApproved }: { view: CampaignView; onClose: () => void; currentApproved: Partial<Record<AdChannel, number>> }) {
  const c = view.campaign;
  const hasStx = c.channels.some((x) => x.enabled && x.channel === 'starticks');
  const meta = c.channels.filter((x) => x.enabled && x.channel !== 'starticks').map((x) => x.channel);
  const [stx, setStx] = useState('');
  const [mt, setMt] = useState('');
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cents = (s: string) => Math.max(0, Math.round((Number(s) || 0) * 100));
  const a = {
    starticks: hasStx ? cents(stx) : 0,
    meta: meta.length ? cents(mt) : 0,
  };
  const total = a.starticks + a.meta;
  const fbShare = meta.length === 2 ? (c.metaBudgetMode === 'split' ? Math.round((a.meta * c.metaSplitFacebookBps) / 10_000) : Math.round(a.meta / 2)) : 0;
  const add: Partial<Record<AdChannel, number>> = { starticks: a.starticks };
  if (meta.length === 2) Object.assign(add, { facebook: fbShare, instagram: a.meta - fbShare });
  else if (meta.length === 1) add[meta[0]!] = a.meta;
  const consentText = t('billing.iAuthoriseStarticksCharge', { total: money(total), starticks: money(a.starticks), meta: money(a.meta) });
  const tooBig = a.starticks > 1_000_000 || a.meta > 1_000_000;

  const go = async () => {
    setBusy(true);
    setError('');
    try {
      const { checkoutUrl } = await api.organizer.ads.topUp(c.id, a);
      window.location.assign(checkoutUrl);
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={t('billing.addBudget')}
      width={520}
      footer={
        <div className="ws-modal-actions">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button disabled={!total || !ok || tooBig} loading={busy} onClick={go}>
            <Icon name="lock" size={16} /> {t('billing.payTotalSecurely', { total: money(total) })}
          </Button>
        </div>
      }
    >
      <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
        <p className="text-sm muted">{t('billing.budgetAddedOnlyAfter')}</p>
        <div className="ws-grid2 ws-grid2--tight">
          {hasStx && <MoneyInput id="tu-stx" label={t('common.starticksPlacements')} value={stx} onChange={(v) => (setStx(v), setOk(false))} />}
          {meta.length > 0 && (
            <MoneyInput
              id="tu-meta"
              label={meta.length === 2 ? t('billing.facebookInstagram') : CHANNEL_LABEL[meta[0]!]}
              value={mt}
              onChange={(v) => (setMt(v), setOk(false))}
              hint={
                meta.length === 2 ? (c.metaBudgetMode === 'split' ? t('billing.splitMetasplitfacebookbpsValue', { metaSplitFacebookBps: c.metaSplitFacebookBps / 100, value: 100 - c.metaSplitFacebookBps / 100 }) : t('billing.sharedEvenlyBetweenTwo')) : undefined
              }
            />
          )}
        </div>
        <div className="table-wrap">
          <table className="table ws-table ws-table--compact">
            <caption className="ws-caption">{t('billing.updatedAllocation')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('common.channel')}</th>
                <th scope="col" className="num">
                  {t('billing.now')}
                </th>
                <th scope="col" className="num">
                  {t('billing.adding')}
                </th>
                <th scope="col" className="num">
                  {t('billing.after')}
                </th>
              </tr>
            </thead>
            <tbody>
              {(['starticks', 'facebook', 'instagram'] as AdChannel[])
                .filter((ch) => (ch === 'starticks' ? hasStx : meta.includes(ch)))
                .map((ch) => (
                  <tr key={ch}>
                    <th scope="row">{CHANNEL_LABEL[ch]}</th>
                    <td className="num tnum">{money(currentApproved[ch] ?? 0)}</td>
                    <td className="num tnum">+{money(add[ch] ?? 0)}</td>
                    <td className="num tnum">
                      <strong>{money((currentApproved[ch] ?? 0) + (add[ch] ?? 0))}</strong>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <label className="check ws-consent">
          <input type="checkbox" checked={ok} disabled={!total} onChange={(e) => setOk(e.target.checked)} />
          <span>{consentText}</span>
        </label>
        {tooBig && <Alert tone="error">{t('billing.topUpsLimited10')}</Alert>}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    </Modal>
  );
}

function MoneyInput({ id, label, value, onChange, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <div className="ws-moneyinput">
        <span aria-hidden="true">$</span>
        <input
          id={id}
          className="input"
          inputMode="decimal"
          type="number"
          min={0}
          step="1"
          placeholder="0"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={hint ? `${id}-h` : undefined}
        />
      </div>
      {hint && (
        <span id={`${id}-h`} className="field__hint">
          {hint}
        </span>
      )}
    </div>
  );
}
