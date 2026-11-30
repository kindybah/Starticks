import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { computeTotals, ticketFee, type FinanceSettings, type FinanceSettingsInput, type OrganizerBalance, type Payout } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, Modal, QtyStepper, Select, Skeleton, Textarea, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { FinanceChart } from '../components/FinanceChart';
import { Kpi, PageHead, SearchBox, TableSkeleton } from '../components/bits';
import { dateTime, downloadCsv, money } from '../lib';

/* ------------------------------------------------------------------ helpers */

const AMOUNT = /^\d+(\.\d{0,2})?$/;
/** "12.5" → 1250 cents (NaN when not a plain non-negative amount). */
const parseCents = (s: string) => (AMOUNT.test(s.trim()) ? Math.round(Number(s.trim()) * 100) : NaN);
/** "3.5" (%) → 350 basis points. */
const parseBps = parseCents;
const dollars = (cents: number) => (cents / 100).toFixed(2);
const pct = (bps: number) => `${(bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;

function FinanceNav() {
  return (
    <nav className="subnav" aria-label="Finance sections">
      <NavLink to="/finance" end className="subnav__link">
        <Icon name="chart" size={16} /> Overview
      </NavLink>
      <NavLink to="/finance/fees" className="subnav__link">
        <Icon name="settings" size={16} /> Fees & tax
      </NavLink>
      <NavLink to="/finance/payouts" className="subnav__link">
        <Icon name="dollar" size={16} /> Payouts
      </NavLink>
    </nav>
  );
}

function FinanceHead({ sub, actions }: { sub: ReactNode; actions?: ReactNode }) {
  return (
    <>
      <PageHead title="Finance" sub={sub} actions={actions} />
      <FinanceNav />
    </>
  );
}

export function StripePill({ mode }: { mode: 'test' | 'live' | 'off' | undefined }) {
  if (!mode) return null;
  if (mode === 'off')
    return (
      <span className="stripe-pill stripe-pill--off" role="status">
        <span className="stripe-pill__dot" /> Stripe not configured — paid tickets disabled
      </span>
    );
  return (
    <span className={`stripe-pill stripe-pill--${mode}`} role="status">
      <span className="stripe-pill__dot" /> {mode === 'live' ? 'Stripe live mode' : 'Stripe test mode'}
    </span>
  );
}

export function ConnectBadge({ status }: { status: OrganizerBalance['connect']['status'] }) {
  if (status === 'active')
    return (
      <Badge tone="success" dot>
        Active
      </Badge>
    );
  if (status === 'onboarding')
    return (
      <Badge tone="warning" dot>
        Onboarding
      </Badge>
    );
  if (status === 'restricted')
    return (
      <Badge tone="danger" dot>
        Restricted
      </Badge>
    );
  return <Badge>Not connected</Badge>;
}

export function PayoutStatus({ p }: { p: Payout }) {
  return p.status === 'paid' ? (
    <Badge tone="success" dot>
      Paid
    </Badge>
  ) : (
    <Badge tone="danger" dot>
      Failed
    </Badge>
  );
}

/* ------------------------------------------------------------------ Overview */

export function FinanceOverview() {
  const { data: s, error, reload } = useAsync(() => api.admin.financeSummary(), []);
  const cur = s?.currency ?? 'USD';
  const statusRows = s
    ? [
        { label: 'Paid', value: s.orders.paid, cls: 'teal' },
        { label: 'Pending checkout', value: s.orders.pending, cls: 'yellow' },
        { label: 'Refunded', value: s.orders.refunded, cls: 'red' },
        { label: 'Expired', value: s.orders.expired, cls: 'grey' },
      ]
    : [];
  const orderTotal = statusRows.reduce((n, r) => n + r.value, 0);

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <FinanceHead sub="Money in, fees earned and what’s owed to organizers. All amounts are lifetime unless noted." actions={<StripePill mode={s?.stripe.configured ? s.stripe.mode : s ? 'off' : undefined} />} />
      {error && (
        <div className="card">
          <EmptyState icon="x" title="Couldn’t load finance data" body={errorMessage(error)} action={<Button onClick={reload}>Try again</Button>} />
        </div>
      )}
      {s && !s.stripe.configured && (
        <Alert tone="warning">
          Add a Stripe secret key to enable card payments. Until then, only free tickets can be sold and payouts are disabled. See <code className="code">docs/DEPLOY.md</code>.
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
            <Kpi icon="dollar" tone="yellow" label="Gross sales" value={money(s.grossSales, cur)} hint="Ticket subtotals, paid orders" />
            <Kpi icon="spark" tone="teal" label="Platform fees" value={money(s.platformFees, cur)} hint="Before refunds" />
            <Kpi icon="chart" tone="teal" label="Net revenue" value={money(s.netPlatformRevenue, cur)} hint="Fees minus refunded fees" />
            <Kpi icon="list" label="Tax collected" value={money(s.taxCollected, cur)} hint="To be remitted" />
            <Kpi icon="arrowLeft" label="Refunded" value={money(s.refunded, cur)} hint={`${s.orders.refunded} orders`} />
            <Kpi icon="check" label="Paid out" value={money(s.paidOut, cur)} hint="Transfers to organizers" />
            <Kpi icon="users" tone="yellow" label="Owed to organizers" value={money(s.organizerLiability, cur)} hint={<Link to="/finance/payouts">Available + pending →</Link>} />
          </>
        )}
      </div>

      <div className="grid-2">
        <section className="card card--pad panel">
          <div className="panel__head">
            <div>
              <h3>Money flow</h3>
              <p className="muted text-sm">Last 30 days, by order date</p>
            </div>
          </div>
          {s ? <FinanceChart series={s.series} currency={cur} /> : <Skeleton h={260} />}
        </section>

        <section className="card card--pad panel">
          <div className="panel__head">
            <h3>Orders by status</h3>
            <Link to="/orders" className="text-sm">
              View orders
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
                <span>All orders</span>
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
  if (!(feePercentBps >= 0 && feePercentBps <= 5000)) errors.feePercentBps = 'Enter a percentage from 0 to 50, up to 2 decimals.';
  if (!(feeFixed >= 0 && feeFixed <= 10_000)) errors.feeFixed = 'Enter an amount from $0 to $100.';
  if (!(feeMaxPerTicket >= 0 && feeMaxPerTicket <= 100_000)) errors.feeMaxPerTicket = 'Enter an amount up to $1,000, or 0 for no cap.';
  else if (feeMaxPerTicket > 0 && feeMaxPerTicket < feeFixed) errors.feeMaxPerTicket = 'The cap is lower than the fixed fee, so every ticket pays the cap.';
  if (!(taxRateBps >= 0 && taxRateBps <= 3000)) errors.taxRateBps = 'Enter a rate from 0 to 30%, up to 2 decimals.';
  if (!f.taxLabel.trim() || f.taxLabel.trim().length > 40) errors.taxLabel = 'Enter a label of up to 40 characters.';
  if (!(payoutDelayDays >= 0 && payoutDelayDays <= 60)) errors.payoutDelayDays = 'Enter a whole number of days from 0 to 60.';
  if (!(minPayout >= 0 && minPayout <= 1_000_000)) errors.minPayout = 'Enter an amount from $0 to $10,000.';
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
        <FinanceHead sub="Platform fee, sales tax and payout rules." />
        <div className="card">
          <EmptyState icon="x" title="Couldn’t load fee settings" body={errorMessage(error)} action={<Button onClick={reload}>Try again</Button>} />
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
      toast('Fees & tax saved. New checkouts use these rates.');
    } catch (ex) {
      if (ex instanceof ApiError) {
        setIssues(ex.issues);
        setSaveError(Object.keys(ex.issues).length ? 'Fix the highlighted fields.' : ex.message);
      } else setSaveError('Something went wrong');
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
            'Platform fee, sales tax and payout rules. Showing the default settings.'
          ) : (
            <>
              Platform fee, sales tax and payout rules. Last updated by <strong>{data!.updatedBy ?? 'an admin'}</strong> · {dateTime(data!.updatedAt)}
            </>
          )
        }
        actions={
          <>
            <Button variant="secondary" disabled={!dirty || saving} onClick={() => data && (setForm(toForm(data)), setIssues({}), setSaveError(''))}>
              Discard
            </Button>
            <Button onClick={() => save()} loading={saving} disabled={!dirty || !parsed?.value}>
              Save changes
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
                <h3>Platform fee</h3>
                <p className="muted text-sm">Charged on every paid ticket. Free tickets never carry a fee.</p>
              </legend>
              <div className="fees__row">
                <Field label="Percentage" error={err('feePercentBps')} hint="Of the ticket price">
                  {(p) => (
                    <Prefixed suffix="%">
                      <Input {...p} inputMode="decimal" value={form.feePercent} onChange={(e) => set('feePercent', e.target.value)} />
                    </Prefixed>
                  )}
                </Field>
                <Field label="Fixed fee" error={err('feeFixed')} hint="Per ticket">
                  {(p) => (
                    <Prefixed prefix="$">
                      <Input {...p} inputMode="decimal" value={form.feeFixed} onChange={(e) => set('feeFixed', e.target.value)} />
                    </Prefixed>
                  )}
                </Field>
                <Field label="Cap per ticket" error={err('feeMaxPerTicket')} hint="0 = no cap">
                  {(p) => (
                    <Prefixed prefix="$">
                      <Input {...p} inputMode="decimal" value={form.feeMax} onChange={(e) => set('feeMax', e.target.value)} />
                    </Prefixed>
                  )}
                </Field>
              </div>
              <div className="field">
                <span className="field__label" id="paidby-label">
                  Who pays the fee
                </span>
                <div className="seg" role="radiogroup" aria-labelledby="paidby-label">
                  {(
                    [
                      ['buyer', 'Buyer', 'Added on top at checkout'],
                      ['organizer', 'Organizer', 'Deducted from the payout'],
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
                <h3>Sales tax</h3>
                <p className="muted text-sm">Collected at checkout and shown as its own line. Set 0 to turn tax off.</p>
              </legend>
              <div className="fees__row">
                <Field label="Rate" error={err('taxRateBps')}>
                  {(p) => (
                    <Prefixed suffix="%">
                      <Input {...p} inputMode="decimal" value={form.taxRate} onChange={(e) => set('taxRate', e.target.value)} />
                    </Prefixed>
                  )}
                </Field>
                <Field label="Label at checkout" error={err('taxLabel')}>
                  {(p) => <Input {...p} maxLength={40} value={form.taxLabel} onChange={(e) => set('taxLabel', e.target.value)} />}
                </Field>
              </div>
              <label className="switch">
                <input type="checkbox" checked={form.taxOnFees} onChange={(e) => set('taxOnFees', e.target.checked)} />
                <span className="switch__track" aria-hidden="true" />
                <span>Also tax the platform fee</span>
              </label>
            </fieldset>

            <fieldset className="fees__group">
              <legend>
                <h3>Payouts</h3>
                <p className="muted text-sm">When organizer earnings become available, and the smallest transfer you’ll send.</p>
              </legend>
              <div className="fees__row">
                <Field label="Hold after the event ends" error={err('payoutDelayDays')} hint="Buffer for refunds and disputes">
                  {(p) => (
                    <Prefixed suffix="days">
                      <Input {...p} inputMode="numeric" value={form.payoutDelayDays} onChange={(e) => set('payoutDelayDays', e.target.value)} />
                    </Prefixed>
                  )}
                </Field>
                <Field label="Minimum payout" error={err('minPayout')}>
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

          <aside className="card card--pad fees__preview" aria-label="Checkout preview" aria-live="polite">
            <div className="row" style={{ alignItems: 'baseline' }}>
              <h3>Checkout preview</h3>
              <span className="spacer" />
              {dirty && <Badge tone="warning">Unsaved</Badge>}
            </div>
            <div className="fees__sample">
              <Field label="Ticket price">
                {(p) => (
                  <Prefixed prefix="$">
                    <Input {...p} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
                  </Prefixed>
                )}
              </Field>
              <div className="field">
                <span className="field__label">Quantity</span>
                <QtyStepper value={qty} min={1} max={10} onChange={setQty} label="tickets" />
              </div>
            </div>
            {sample && effective ? (
              <>
                <div className="receipt">
                  <span className="receipt__title">Buyer pays</span>
                  <div className="receipt__row">
                    <span>
                      {qty} × {money(unit)}
                    </span>
                    <span>{money(sample.subtotal)}</span>
                  </div>
                  <div className="receipt__row">
                    <span>
                      Service fee
                      {effective.feePaidBy === 'organizer' && <span className="muted"> (paid by organizer)</span>}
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
                    <span>Total</span>
                    <span>{money(sample.total)}</span>
                  </div>
                </div>
                <div className="receipt receipt--split">
                  <div>
                    <span className="receipt__title">Organizer earns</span>
                    <strong className="receipt__big">{money(sample.organizerShare)}</strong>
                    {sample.absorbedFees > 0 && <span className="muted text-xs">after {money(sample.absorbedFees)} in fees</span>}
                  </div>
                  <div>
                    <span className="receipt__title">Starticks keeps</span>
                    <strong className="receipt__big">{money(sample.platformRevenue)}</strong>
                    <span className="muted text-xs">{money(perTicket)} per ticket</span>
                  </div>
                </div>
                {sample.tax > 0 && <p className="muted text-xs">Tax ({money(sample.tax)}) is collected for remittance and isn’t revenue.</p>}
              </>
            ) : (
              <p className="muted text-sm">Enter a valid ticket price to see the breakdown.</p>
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
    ? 'Enter an amount, e.g. 120.00'
    : cents > balance.available
      ? `Only ${money(balance.available)} is available.`
      : cents < minPayout
        ? `The minimum payout is ${money(minPayout)}.`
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
      title={`Pay out ${balance.organizerName}`}
      width={500}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="payout-form" variant="accent" loading={busy} disabled={!!amountError || !stripeOn}>
            {cents > 0 ? `Send ${money(cents)}` : 'Send payout'}
          </Button>
        </div>
      }
    >
      <form id="payout-form" className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={submit} noValidate>
        <div className="payout-sum">
          <div>
            <span className="receipt__title">Available</span>
            <strong>{money(balance.available)}</strong>
          </div>
          <div>
            <span className="receipt__title">Pending</span>
            <strong>{money(balance.pending)}</strong>
          </div>
          <div>
            <span className="receipt__title">Bank</span>
            <ConnectBadge status={balance.connect.status} />
          </div>
        </div>
        {!stripeOn && <Alert tone="warning">Stripe isn’t configured, so payouts can’t be sent.</Alert>}
        {stripeOn && balance.connect.status !== 'active' && (
          <Alert tone="warning">
            {balance.organizerName} hasn’t finished connecting a bank account with Stripe. The transfer will be refused until they complete setup on their Payouts page.
          </Alert>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Amount" error={amount && amountError ? amountError : undefined} hint={`Minimum ${money(minPayout)}. Sent from the Starticks Stripe balance.`}>
          {(p) => (
            <Prefixed prefix="$">
              <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-autofocus />
            </Prefixed>
          )}
        </Field>
        <Field label="Note" optional hint="Shown in payout history, e.g. the events this covers.">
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
      ['Payout ID', 'Date', 'Organizer', 'Amount', 'Currency', 'Status', 'Stripe transfer', 'Failure reason', 'Note', 'Sent by'],
      ...(payouts ?? []).map((p) => [p.id, p.createdAt, p.organizerName, dollars(p.amount), p.currency, p.status, p.stripeTransferId ?? '', p.failureReason ?? '', p.note ?? '', p.createdBy]),
    ]);

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <FinanceHead
        sub={settings ? `Earnings become available ${settings.payoutDelayDays} day${settings.payoutDelayDays === 1 ? '' : 's'} after an event ends. Minimum payout ${money(settings.minPayout)}.` : 'Organizer balances and transfers.'}
        actions={
          <Button variant="secondary" icon="download" onClick={exportCsv} disabled={!payouts?.length}>
            Export history
          </Button>
        }
      />
      {error && (
        <div className="card">
          <EmptyState icon="x" title="Couldn’t load payouts" body={errorMessage(error)} action={<Button onClick={reload}>Try again</Button>} />
        </div>
      )}
      {pricing && !stripeOn && <Alert tone="warning">Stripe isn’t configured. Balances are shown, but transfers are disabled until a Stripe key is added.</Alert>}

      {balances && (
        <div className="kpis kpis--3">
          <Kpi icon="dollar" tone="yellow" label="Available to pay out" value={money(sum('available'))} hint={((n) => `${n} organizer${n === 1 ? '' : 's'}`)(balances.filter((b) => b.available > 0).length)} />
          <Kpi icon="clock" label="Pending" value={money(sum('pending'))} hint="Events not yet past the hold" />
          <Kpi icon="check" tone="teal" label="Paid out" value={money(sum('paidOut'))} hint={((n) => `${n} transfer${n === 1 ? '' : 's'}`)((payouts ?? []).filter((p) => p.status === 'paid').length)} />
        </div>
      )}

      <section className="card">
        <div className="toolbar">
          <div className="tabs" role="tablist" aria-label="Which organizers">
            <button role="tab" className="tab" aria-selected={view === 'owed'} onClick={() => setView('owed')}>
              With a balance
            </button>
            <button role="tab" className="tab" aria-selected={view === 'all'} onClick={() => setView('all')}>
              All organizers <span className="tab__count">{balances?.length ?? 0}</span>
            </button>
          </div>
          <SearchBox label="Search organizers" placeholder="Search organizer or email" value={q} onChange={setQ} />
        </div>
        {loading && !data && <TableSkeleton />}
        {data && rows.length === 0 && (
          <EmptyState icon="dollar" title={q ? 'No organizers match' : view === 'owed' ? 'Nobody is owed anything right now' : 'No organizers yet'} body={view === 'owed' && !q ? 'Balances appear here once paid tickets are sold.' : undefined} />
        )}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>Organizer</th>
                  <th>Bank (Stripe)</th>
                  <th className="num">Available</th>
                  <th className="num">Pending</th>
                  <th className="num">Paid out</th>
                  <th className="num">Refunded</th>
                  <th>
                    <span className="sr-only">Actions</span>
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
                      <Button size="sm" variant={b.available > 0 ? 'primary' : 'secondary'} disabled={b.available <= 0} title={b.available <= 0 ? 'Nothing available yet' : undefined} onClick={() => setPaying(b)}>
                        Pay out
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
            <h3>Payout history</h3>
            <p className="muted text-sm">Every transfer attempt, including ones Stripe declined.</p>
          </div>
        </div>
        {payouts && payouts.length === 0 && <EmptyState icon="list" title="No payouts yet" body="Payouts you send appear here with their Stripe transfer ID." />}
        {payouts && payouts.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Organizer</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                  <th>Stripe transfer</th>
                  <th>Details</th>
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
                      <div className="muted text-xs">by {p.createdBy}</div>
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
            toast(`${money(p.amount, p.currency)} sent to ${p.organizerName}`);
            reload();
          }}
        />
      )}
    </div>
  );
}
