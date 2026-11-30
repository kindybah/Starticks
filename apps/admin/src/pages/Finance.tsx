import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { computeTotals, ticketFee, type FinanceSettings, type FinanceSettingsInput, type OrganizerBalance, type Payout } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, Modal, QtyStepper, Select, Skeleton, Textarea, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { FinanceChart } from '../components/FinanceChart';
import { Kpi, PageHead, SearchBox, TableSkeleton } from '../components/bits';
import { dateTime, downloadCsv, money } from '../lib';
import { t, locale } from '../i18n';

/* ------------------------------------------------------------------ helpers */

const AMOUNT = /^\d+(\.\d{0,2})?$/;
/** "12.5" → 1250 cents (NaN when not a plain non-negative amount). */
const parseCents = (s: string) => (AMOUNT.test(s.trim()) ? Math.round(Number(s.trim()) * 100) : NaN);
/** "3.5" (%) → 350 basis points. */
const parseBps = parseCents;
const dollars = (cents: number) => (cents / 100).toFixed(2);
const pct = (bps: number) => `${(bps / 100).toLocaleString(locale(), { maximumFractionDigits: 2 })}%`;

function FinanceNav() {
  return (
    <nav className="subnav" aria-label={t('finance.financeSections')}>
      <NavLink to="/finance" end className="subnav__link">
        <Icon name="chart" size={16} /> {' '}{t('common.overview')}
      </NavLink>
      <NavLink to="/finance/fees" className="subnav__link">
        <Icon name="settings" size={16} /> {' '}{t('finance.feesTax')}
      </NavLink>
      <NavLink to="/finance/payouts" className="subnav__link">
        <Icon name="dollar" size={16} /> {' '}{t('finance.payouts')}
      </NavLink>
    </nav>
  );
}

function FinanceHead({ sub, actions }: { sub: ReactNode; actions?: ReactNode }) {
  return (
    <>
      <PageHead title={t('common.finance')} sub={sub} actions={actions} />
      <FinanceNav />
    </>
  );
}

export function StripePill({ mode }: { mode: 'test' | 'live' | 'off' | undefined }) {
  if (!mode) return null;
  if (mode === 'off')
    return (
      <span className="stripe-pill stripe-pill--off" role="status">
        <span className="stripe-pill__dot" /> {' '}{t('finance.stripeNotConfiguredPaid')}</span>
    );
  return (
    <span className={`stripe-pill stripe-pill--${mode}`} role="status">
      <span className="stripe-pill__dot" /> {mode === 'live' ? t('finance.stripeLiveMode') : t('finance.stripeTestMode')}</span>
  );
}

export function ConnectBadge({ status }: { status: OrganizerBalance['connect']['status'] }) {
  if (status === 'active')
    return (
      <Badge tone="success" dot>
        {t('common.active')}
      </Badge>
    );
  if (status === 'onboarding')
    return (
      <Badge tone="warning" dot>
        {t('finance.onboarding')}
      </Badge>
    );
  if (status === 'restricted')
    return (
      <Badge tone="danger" dot>
        {t('finance.restricted')}
      </Badge>
    );
  return <Badge>{t('finance.notConnected')}</Badge>;
}

export function PayoutStatus({ p }: { p: Payout }) {
  return p.status === 'paid' ? (
    <Badge tone="success" dot>
      {t('common.paid')}
    </Badge>
  ) : (
    <Badge tone="danger" dot>
      {t('finance.failed')}
    </Badge>
  );
}

/* ------------------------------------------------------------------ Overview */

export function FinanceOverview() {
  const { data: s, error, reload } = useAsync(() => api.admin.financeSummary(), []);
  const cur = s?.currency ?? 'USD';
  const statusRows = s
    ? [
        { label: t('common.paid'), value: s.orders.paid, cls: 'teal' },
        { label: t('finance.pendingCheckout'), value: s.orders.pending, cls: 'yellow' },
        { label: t('common.refunded'), value: s.orders.refunded, cls: 'red' },
        { label: t('finance.expired'), value: s.orders.expired, cls: 'grey' },
      ]
    : [];
  const orderTotal = statusRows.reduce((n, r) => n + r.value, 0);

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <FinanceHead sub={t('finance.moneyFeesEarnedWhats')} actions={<StripePill mode={s?.stripe.configured ? s.stripe.mode : s ? 'off' : undefined} />} />
      {error && (
        <div className="card">
          <EmptyState icon="x" title={t('finance.couldntLoadFinanceData')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />
        </div>
      )}
      {s && !s.stripe.configured && (
        <Alert tone="warning">
          {t('finance.addStripeSecretKey')}{' '}<code className="code">docs/DEPLOY.md</code>.
        </Alert>
      )}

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
            <Kpi icon="dollar" tone="yellow" label={t('finance.grossSales')} value={money(s.grossSales, cur)} hint={t('finance.ticketSubtotalsPaidOrders')} />
            <Kpi icon="spark" tone="teal" label={t('finance.platformFees')} value={money(s.platformFees, cur)} hint={t('finance.beforeRefunds')} />
            <Kpi icon="chart" tone="teal" label={t('finance.netRevenue')} value={money(s.netPlatformRevenue, cur)} hint={t('finance.feesMinusRefundedFees')} />
            <Kpi icon="list" label={t('finance.taxCollected')} value={money(s.taxCollected, cur)} hint={t('finance.remitted')} />
            <Kpi icon="arrowLeft" label={t('common.refunded')} value={money(s.refunded, cur)} hint={t('finance.refundedOrders', { refunded: s.orders.refunded })} />
            <Kpi icon="check" label={t('finance.paidOut')} value={money(s.paidOut, cur)} hint={t('finance.transfersOrganizers')} />
            <Kpi icon="users" tone="yellow" label={t('finance.owedOrganizers')} value={money(s.organizerLiability, cur)} hint={<Link to="/finance/payouts">{t('finance.availablePending')}</Link>} />
          </>
        )}
      </div>

      <div className="grid-2">
        <section className="card card--pad panel">
          <div className="panel__head">
            <div>
              <h3>{t('finance.moneyFlow')}</h3>
              <p className="muted text-sm">{t('finance.last30DaysOrder')}</p>
            </div>
          </div>
          {s ? <FinanceChart series={s.series} currency={cur} /> : <Skeleton h={260} />}
        </section>

        <section className="card card--pad panel">
          <div className="panel__head">
            <h3>{t('finance.ordersStatus')}</h3>
            <Link to="/orders" className="text-sm">
              {t('finance.viewOrders')}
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
                  <strong>{r.value.toLocaleString()}</strong>
                  <span className="muted text-sm statusrow__pct">{orderTotal ? Math.round((r.value / orderTotal) * 100) : 0}%</span>
                </div>
              ))}
              <div className="statusrow statusrow--total">
                <span>{t('finance.allOrders')}</span>
                <span className="spacer" />
                <strong>{orderTotal.toLocaleString()}</strong>
              </div>
            </div>
          ) : (
            <Skeleton h={180} />
          )}
        </section>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Fees & tax */

interface FeeForm {
  feePercent: string;
  feeFixed: string;
  feeMax: string;
  feePaidBy: 'buyer' | 'organizer';
  taxRate: string;
  taxLabel: string;
  taxOnFees: boolean;
  payoutDelayDays: string;
  minPayout: string;
}

const toForm = (s: FinanceSettings): FeeForm => ({
  feePercent: String(s.feePercentBps / 100),
  feeFixed: dollars(s.feeFixed),
  feeMax: dollars(s.feeMaxPerTicket),
  feePaidBy: s.feePaidBy,
  taxRate: String(s.taxRateBps / 100),
  taxLabel: s.taxLabel,
  taxOnFees: s.taxOnFees,
  payoutDelayDays: String(s.payoutDelayDays),
  minPayout: dollars(s.minPayout),
});

/** Client-side check mirroring the API schema, keyed like the API's issues. */
function fromForm(f: FeeForm): { value: FinanceSettingsInput | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const feePercentBps = parseBps(f.feePercent);
  const feeFixed = parseCents(f.feeFixed);
  const feeMaxPerTicket = f.feeMax.trim() === '' ? 0 : parseCents(f.feeMax);
  const taxRateBps = f.taxRate.trim() === '' ? 0 : parseBps(f.taxRate);
  const payoutDelayDays = /^\d+$/.test(f.payoutDelayDays.trim()) ? Number(f.payoutDelayDays) : NaN;
  const minPayout = parseCents(f.minPayout);
  if (!(feePercentBps >= 0 && feePercentBps <= 5000)) errors.feePercentBps = t('finance.enterPercentage050');
  if (!(feeFixed >= 0 && feeFixed <= 10_000)) errors.feeFixed = t('finance.enterAmount0100');
  if (!(feeMaxPerTicket >= 0 && feeMaxPerTicket <= 100_000)) errors.feeMaxPerTicket = t('finance.enterAmountUp1');
  else if (feeMaxPerTicket > 0 && feeMaxPerTicket < feeFixed) errors.feeMaxPerTicket = t('finance.capLowerThanFixed');
  if (!(taxRateBps >= 0 && taxRateBps <= 3000)) errors.taxRateBps = t('finance.enterRate030');
  if (!f.taxLabel.trim() || f.taxLabel.trim().length > 40) errors.taxLabel = t('finance.enterLabelUp40');
  if (!(payoutDelayDays >= 0 && payoutDelayDays <= 60)) errors.payoutDelayDays = t('finance.enterWholeNumberDays');
  if (!(minPayout >= 0 && minPayout <= 1_000_000)) errors.minPayout = t('finance.enterAmount010');
  // The cap warning is advice, not a blocker.
  const blocking = Object.keys(errors).filter((k) => !(k === 'feeMaxPerTicket' && feeMaxPerTicket >= 0 && feeMaxPerTicket <= 100_000));
  if (blocking.length) return { value: null, errors };
  return {
    value: { feePercentBps, feeFixed, feeMaxPerTicket, feePaidBy: f.feePaidBy, taxRateBps, taxLabel: f.taxLabel.trim(), taxOnFees: f.taxOnFees, payoutDelayDays, minPayout, currency: 'USD' },
    errors,
  };
}

function Prefixed({ prefix, suffix, children }: { prefix?: string; suffix?: string; children: ReactNode }) {
  return (
    <div className="affix">
      {prefix && <span className="affix__part" aria-hidden="true">{prefix}</span>}
      {children}
      {suffix && <span className="affix__part" aria-hidden="true">{suffix}</span>}
    </div>
  );
}

export function FinanceFees() {
  const toast = useToast();
  const { data, error, reload, setData } = useAsync(() => api.admin.financeSettings(), []);
  const [form, setForm] = useState<FeeForm | null>(null);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [price, setPrice] = useState('25.00');
  const [qty, setQty] = useState(2);

  useEffect(() => {
    if (data) setForm(toForm(data));
  }, [data]);

  const parsed = useMemo(() => (form ? fromForm(form) : null), [form]);
  const dirty = !!form && !!data && JSON.stringify(form) !== JSON.stringify(toForm(data));

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (error)
    return (
      <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
        <FinanceHead sub={t('finance.platformFeeSalesTax')} />
        <div className="card">
          <EmptyState icon="x" title={t('finance.couldntLoadFeeSettings')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />
        </div>
      </div>
    );

  const set = <K extends keyof FeeForm>(k: K, v: FeeForm[K]) => {
    setForm((f) => ({ ...f!, [k]: v }));
    setIssues((i) => {
      const map: Record<string, string> = { feePercent: 'feePercentBps', feeMax: 'feeMaxPerTicket', taxRate: 'taxRateBps' };
      const { [map[k] ?? k]: _, ...rest } = i;
      return rest;
    });
  };
  const err = (k: string) => issues[k] ?? parsed?.errors[k];

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!parsed?.value) return;
    setSaving(true);
    setSaveError('');
    setIssues({});
    try {
      const s = await api.admin.saveFinanceSettings(parsed.value);
      setData(s);
      toast(t('finance.feesTaxSavedNew'));
    } catch (ex) {
      if (ex instanceof ApiError) {
        setIssues(ex.issues);
        setSaveError(Object.keys(ex.issues).length ? t('finance.fixHighlightedFields') : ex.message);
      } else setSaveError(t('common.somethingWentWrong'));
    } finally {
      setSaving(false);
    }
  }

  const effective: FinanceSettings | undefined = parsed?.value ? { ...parsed.value, updatedAt: '' } : data;
  const unit = parseCents(price);
  const sample = effective && unit >= 0 ? computeTotals(Array(qty).fill(unit), effective) : null;
  const perTicket = effective && unit >= 0 ? ticketFee(unit, effective) : 0;
  const isDefault = !data || data.updatedAt.startsWith('1970');

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <FinanceHead
        sub={
          isDefault ? (
            t('finance.platformFeeSalesTax2')
          ) : (
            <>
              {t('finance.platformFeeSalesTax3')}{' '}<strong>{data!.updatedBy ?? t('finance.admin')}</strong> · {dateTime(data!.updatedAt)}
            </>
          )
        }
        actions={
          <>
            <Button variant="secondary" disabled={!dirty || saving} onClick={() => data && (setForm(toForm(data)), setIssues({}), setSaveError(''))}>
              {t('common.discard')}
            </Button>
            <Button onClick={() => save()} loading={saving} disabled={!dirty || !parsed?.value}>
              {t('finance.saveChanges')}
            </Button>
          </>
        }
      />

      {!form ? (
        <div className="fees">
          <Skeleton h={520} />
          <Skeleton h={360} />
        </div>
      ) : (
        <div className="fees">
          <form className="card card--pad stack fees__form" style={{ '--gap': '28px' } as React.CSSProperties} onSubmit={save} noValidate>
            {saveError && <Alert tone="error">{saveError}</Alert>}
            <fieldset className="fees__group">
              <legend>
                <h3>{t('finance.platformFee')}</h3>
                <p className="muted text-sm">{t('finance.chargedEveryPaidTicket')}</p>
              </legend>
              <div className="fees__row">
                <Field label={t('finance.percentage')} error={err('feePercentBps')} hint={t('finance.ticketPrice')}>
                  {(p) => (
                    <Prefixed suffix="%">
                      <Input {...p} inputMode="decimal" value={form.feePercent} onChange={(e) => set('feePercent', e.target.value)} />
                    </Prefixed>
                  )}
                </Field>
                <Field label={t('finance.fixedFee')} error={err('feeFixed')} hint={t('finance.perTicket')}>
                  {(p) => (
                    <Prefixed prefix="$">
                      <Input {...p} inputMode="decimal" value={form.feeFixed} onChange={(e) => set('feeFixed', e.target.value)} />
                    </Prefixed>
                  )}
                </Field>
                <Field label={t('finance.capPerTicket')} error={err('feeMaxPerTicket')} hint="0 = no cap">
                  {(p) => (
                    <Prefixed prefix="$">
                      <Input {...p} inputMode="decimal" value={form.feeMax} onChange={(e) => set('feeMax', e.target.value)} />
                    </Prefixed>
                  )}
                </Field>
              </div>
              <div className="field">
                <span className="field__label" id="paidby-label">
                  {t('finance.whoPaysFee')}
                </span>
                <div className="seg" role="radiogroup" aria-labelledby="paidby-label">
                  {(
                    [
                      ['buyer', t('finance.buyer'), t('finance.addedTopCheckout')],
                      ['organizer', t('finance.organizer'), t('finance.deductedPayout')],
                    ] as const
                  ).map(([v, label, hint]) => (
                    <label key={v} className={`seg__opt ${form.feePaidBy === v ? 'is-on' : ''}`}>
                      <input type="radio" name="feePaidBy" value={v} checked={form.feePaidBy === v} onChange={() => set('feePaidBy', v)} />
                      <strong>{label}</strong>
                      <span className="muted text-xs">{hint}</span>
                    </label>
                  ))}
                </div>
              </div>
            </fieldset>

            <fieldset className="fees__group">
              <legend>
                <h3>{t('finance.salesTax')}</h3>
                <p className="muted text-sm">{t('finance.collectedCheckoutShownOwn')}</p>
              </legend>
              <div className="fees__row">
                <Field label={t('finance.rate')} error={err('taxRateBps')}>
                  {(p) => (
                    <Prefixed suffix="%">
                      <Input {...p} inputMode="decimal" value={form.taxRate} onChange={(e) => set('taxRate', e.target.value)} />
                    </Prefixed>
                  )}
                </Field>
                <Field label={t('finance.labelCheckout')} error={err('taxLabel')}>
                  {(p) => <Input {...p} maxLength={40} value={form.taxLabel} onChange={(e) => set('taxLabel', e.target.value)} />}
                </Field>
              </div>
              <label className="switch">
                <input type="checkbox" checked={form.taxOnFees} onChange={(e) => set('taxOnFees', e.target.checked)} />
                <span className="switch__track" aria-hidden="true" />
                <span>{t('finance.alsoTaxPlatformFee')}</span>
              </label>
            </fieldset>

            <fieldset className="fees__group">
              <legend>
                <h3>{t('finance.payouts')}</h3>
                <p className="muted text-sm">{t('finance.whenOrganizerEarningsBecome')}</p>
              </legend>
              <div className="fees__row">
                <Field label={t('finance.holdAfterEventEnds')} error={err('payoutDelayDays')} hint={t('finance.bufferRefundsDisputes')}>
                  {(p) => (
                    <Prefixed suffix="days">
                      <Input {...p} inputMode="numeric" value={form.payoutDelayDays} onChange={(e) => set('payoutDelayDays', e.target.value)} />
                    </Prefixed>
                  )}
                </Field>
                <Field label={t('finance.minimumPayout')} error={err('minPayout')}>
                  {(p) => (
                    <Prefixed prefix="$">
                      <Input {...p} inputMode="decimal" value={form.minPayout} onChange={(e) => set('minPayout', e.target.value)} />
                    </Prefixed>
                  )}
                </Field>
              </div>
            </fieldset>
            <button type="submit" hidden />
          </form>

          <aside className="card card--pad fees__preview" aria-label={t('finance.checkoutPreview')} aria-live="polite">
            <div className="row" style={{ alignItems: 'baseline' }}>
              <h3>{t('finance.checkoutPreview')}</h3>
              <span className="spacer" />
              {dirty && <Badge tone="warning">{t('finance.unsaved')}</Badge>}
            </div>
            <div className="fees__sample">
              <Field label={t('finance.ticketPrice2')}>
                {(p) => (
                  <Prefixed prefix="$">
                    <Input {...p} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
                  </Prefixed>
                )}
              </Field>
              <div className="field">
                <span className="field__label">{t('finance.quantity')}</span>
                <QtyStepper value={qty} min={1} max={10} onChange={setQty} label="tickets" />
              </div>
            </div>
            {sample && effective ? (
              <>
                <div className="receipt">
                  <span className="receipt__title">{t('finance.buyerPays')}</span>
                  <div className="receipt__row">
                    <span>
                      {qty} × {money(unit)}
                    </span>
                    <span>{money(sample.subtotal)}</span>
                  </div>
                  <div className="receipt__row">
                    <span>
                      {t('common.serviceFee')}{effective.feePaidBy === 'organizer' && <span className="muted"> {' '}{t('finance.paidOrganizer')}</span>}
                    </span>
                    <span>{money(sample.fees)}</span>
                  </div>
                  {effective.taxRateBps > 0 && (
                    <div className="receipt__row">
                      <span>
                        {effective.taxLabel} ({pct(effective.taxRateBps)})
                      </span>
                      <span>{money(sample.tax)}</span>
                    </div>
                  )}
                  <div className="receipt__row receipt__row--total">
                    <span>{t('common.total')}</span>
                    <span>{money(sample.total)}</span>
                  </div>
                </div>
                <div className="receipt receipt--split">
                  <div>
                    <span className="receipt__title">{t('finance.organizerEarns')}</span>
                    <strong className="receipt__big">{money(sample.organizerShare)}</strong>
                    {sample.absorbedFees > 0 && <span className="muted text-xs">{t('finance.afterAbsorbedfeesFees', { absorbedFees: money(sample.absorbedFees) })}</span>}
                  </div>
                  <div>
                    <span className="receipt__title">{t('finance.starticksKeeps')}</span>
                    <strong className="receipt__big">{money(sample.platformRevenue)}</strong>
                    <span className="muted text-xs">{t('finance.perticketPerTicket', { perTicket: money(perTicket) })}</span>
                  </div>
                </div>
                {sample.tax > 0 && <p className="muted text-xs">{t('finance.taxTaxCollectedRemittance', { tax: money(sample.tax) })}</p>}
              </>
            ) : (
              <p className="muted text-sm">{t('finance.enterValidTicketPrice')}</p>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Payouts */

function PayoutModal({
  balance,
  minPayout,
  stripeOn,
  onClose,
  onDone,
}: {
  balance: OrganizerBalance;
  minPayout: number;
  stripeOn: boolean;
  onClose: () => void;
  onDone: (p: Payout) => void;
}) {
  const [amount, setAmount] = useState(dollars(balance.available));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cents = parseCents(amount);
  const amountError = !(cents > 0)
    ? t('finance.enterAmountEG')
    : cents > balance.available
      ? t('finance.onlyAvailableAvailable', { available: money(balance.available) })
      : cents < minPayout
        ? t('finance.minimumPayoutMinpayout', { minPayout: money(minPayout) })
        : undefined;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (amountError) return;
    setBusy(true);
    setError('');
    try {
      onDone(await api.admin.createPayout({ organizerId: balance.organizerId, amount: cents, note: note.trim() || undefined }));
    } catch (ex) {
      setError(errorMessage(ex));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={t('finance.payOutOrganizername', { organizerName: balance.organizerName })}
      width={500}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="payout-form" variant="accent" loading={busy} disabled={!!amountError || !stripeOn}>
            {cents > 0 ? t('finance.sendCents', { cents: money(cents) }) : t('finance.sendPayout')}
          </Button>
        </div>
      }
    >
      <form id="payout-form" className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={submit} noValidate>
        <div className="payout-sum">
          <div>
            <span className="receipt__title">{t('finance.available')}</span>
            <strong>{money(balance.available)}</strong>
          </div>
          <div>
            <span className="receipt__title">{t('common.pending')}</span>
            <strong>{money(balance.pending)}</strong>
          </div>
          <div>
            <span className="receipt__title">{t('finance.bank')}</span>
            <ConnectBadge status={balance.connect.status} />
          </div>
        </div>
        {!stripeOn && <Alert tone="warning">{t('finance.stripeIsntConfiguredSo')}</Alert>}
        {stripeOn && balance.connect.status !== 'active' && (
          <Alert tone="warning">
            {t('finance.organizernameHasntFinishedConnecting', { organizerName: balance.organizerName })}
          </Alert>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <Field label={t('finance.amount')} error={amount && amountError ? amountError : undefined} hint={t('finance.minimumMinpayoutSentStarticks', { minPayout: money(minPayout) })}>
          {(p) => (
            <Prefixed prefix="$">
              <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-autofocus />
            </Prefixed>
          )}
        </Field>
        <Field label={t('finance.note')} optional hint={t('finance.shownPayoutHistoryE')}>
          {(p) => <Textarea {...p} rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </form>
    </Modal>
  );
}

export function FinancePayouts() {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => Promise.all([api.admin.balances(), api.admin.payouts(), api.admin.financeSettings(), api.pricing()]), []);
  const [q, setQ] = useState('');
  const [view, setView] = useState<'owed' | 'all'>('owed');
  const [paying, setPaying] = useState<OrganizerBalance | null>(null);
  const [balances, payouts, settings, pricing] = data ?? [];
  const stripeOn = !!pricing && pricing.payments !== 'off';

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (balances ?? [])
      .filter((b) => view === 'all' || b.available + b.pending > 0)
      .filter((b) => !term || `${b.organizerName} ${b.email}`.toLowerCase().includes(term))
      .sort((a, b) => b.available - a.available || b.pending - a.pending);
  }, [balances, q, view]);
  const sum = (k: 'available' | 'pending' | 'paidOut') => (balances ?? []).reduce((n, b) => n + b[k], 0);

  const exportCsv = () =>
    downloadCsv(`starticks-payouts-${new Date().toISOString().slice(0, 10)}.csv`, [
      [t('finance.payoutId'), t('csv.date'), t('finance.organizer'), t('csv.amount'), t('csv.currency'), t('csv.status'), t('finance.stripeTransfer'), t('finance.failureReason'), t('csv.note'), t('finance.sent')],
      ...(payouts ?? []).map((p) => [p.id, p.createdAt, p.organizerName, dollars(p.amount), p.currency, p.status, p.stripeTransferId ?? '', p.failureReason ?? '', p.note ?? '', p.createdBy]),
    ]);

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <FinanceHead
        sub={settings ? t('finance.earningsBecomeAvailablePayoutdelayda', { count: settings.payoutDelayDays, minPayout: money(settings.minPayout) }) : t('finance.organizerBalancesTransfers')}
        actions={
          <Button variant="secondary" icon="download" onClick={exportCsv} disabled={!payouts?.length}>
            {t('finance.exportHistory')}
          </Button>
        }
      />
      {error && (
        <div className="card">
          <EmptyState icon="x" title={t('finance.couldntLoadPayouts')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />
        </div>
      )}
      {pricing && !stripeOn && <Alert tone="warning">{t('finance.stripeIsntConfiguredBalances')}</Alert>}

      {balances && (
        <div className="kpis kpis--3">
          <Kpi icon="dollar" tone="yellow" label={t('finance.availablePayOut')} value={money(sum('available'))} hint={((n) => t('finance.nOrganizers', { count: n }))(balances.filter((b) => b.available > 0).length)} />
          <Kpi icon="clock" label={t('common.pending')} value={money(sum('pending'))} hint={t('finance.eventsNotPastHold')} />
          <Kpi icon="check" tone="teal" label={t('finance.paidOut')} value={money(sum('paidOut'))} hint={((n) => t('finance.nTransfers', { count: n }))((payouts ?? []).filter((p) => p.status === 'paid').length)} />
        </div>
      )}

      <section className="card">
        <div className="toolbar">
          <div className="tabs" role="tablist" aria-label={t('finance.whichOrganizers')}>
            <button role="tab" className="tab" aria-selected={view === 'owed'} onClick={() => setView('owed')}>
              {t('finance.balance')}
            </button>
            <button role="tab" className="tab" aria-selected={view === 'all'} onClick={() => setView('all')}>
              {t('finance.allOrganizers')}{' '}<span className="tab__count">{balances?.length ?? 0}</span>
            </button>
          </div>
          <SearchBox label={t('finance.searchOrganizers')} placeholder={t('finance.searchOrganizerEmail')} value={q} onChange={setQ} />
        </div>
        {loading && !data && <TableSkeleton />}
        {data && rows.length === 0 && (
          <EmptyState icon="dollar" title={q ? t('finance.noOrganizersMatch') : view === 'owed' ? t('finance.nobodyOwedAnythingRight') : t('finance.noOrganizers')} body={view === 'owed' && !q ? t('finance.balancesAppearHereOnce') : undefined} />
        )}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>{t('common.organizer')}</th>
                  <th>{t('finance.bankStripe')}</th>
                  <th className="num">{t('finance.available')}</th>
                  <th className="num">{t('common.pending')}</th>
                  <th className="num">{t('finance.paidOut')}</th>
                  <th className="num">{t('common.refunded')}</th>
                  <th>
                    <span className="sr-only">{t('common.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.organizerId}>
                    <td>
                      <div className="cell-user__name">{b.organizerName}</div>
                      <div className="muted text-sm">{b.email}</div>
                    </td>
                    <td>
                      <ConnectBadge status={b.connect.status} />
                    </td>
                    <td className="num">
                      <strong>{money(b.available)}</strong>
                    </td>
                    <td className="num">{money(b.pending)}</td>
                    <td className="num">{money(b.paidOut)}</td>
                    <td className="num">{b.refunded ? money(b.refunded) : <span className="muted">—</span>}</td>
                    <td className="num">
                      <Button size="sm" variant={b.available > 0 ? 'primary' : 'secondary'} disabled={b.available <= 0} title={b.available <= 0 ? t('finance.nothingAvailable') : undefined} onClick={() => setPaying(b)}>
                        {t('finance.payOut')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="panel__head panel__head--pad">
          <div>
            <h3>{t('finance.payoutHistory')}</h3>
            <p className="muted text-sm">{t('finance.everyTransferAttemptIncluding')}</p>
          </div>
        </div>
        {payouts && payouts.length === 0 && <EmptyState icon="list" title={t('finance.noPayouts')} body={t('finance.payoutsSendAppearHere')} />}
        {payouts && payouts.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>{t('common.date')}</th>
                  <th>{t('common.organizer')}</th>
                  <th className="num">{t('finance.amount')}</th>
                  <th>{t('common.status')}</th>
                  <th>{t('finance.stripeTransfer')}</th>
                  <th>{t('common.details')}</th>
                </tr>
              </thead>
              <tbody>
                {payouts.map((p) => (
                  <tr key={p.id}>
                    <td className="nowrap text-sm">{dateTime(p.createdAt)}</td>
                    <td>{p.organizerName}</td>
                    <td className="num">
                      <strong>{money(p.amount, p.currency)}</strong>
                    </td>
                    <td>
                      <PayoutStatus p={p} />
                    </td>
                    <td>{p.stripeTransferId ? <code className="code">{p.stripeTransferId}</code> : <span className="muted">—</span>}</td>
                    <td className="cell-clip text-sm">
                      {p.failureReason && <div className="text-danger">{p.failureReason}</div>}
                      {p.note && <div>{p.note}</div>}
                      <div className="muted text-xs">{t('finance.createdby', { createdBy: p.createdBy })}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {paying && settings && (
        <PayoutModal
          balance={paying}
          minPayout={settings.minPayout}
          stripeOn={stripeOn}
          onClose={() => {
            setPaying(null);
            reload(); // a declined transfer is still recorded in history
          }}
          onDone={(p) => {
            setPaying(null);
            toast(t('finance.amountSentOrganizername', { amount: money(p.amount, p.currency), organizerName: p.organizerName }));
            reload();
          }}
        />
      )}
    </div>
  );
}
