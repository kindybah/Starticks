import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { AdminPayoutEventRow, EventPayoutStatus, PaymentAuditEntry } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Field, Input, Modal, Select, Skeleton, Textarea, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { SearchBox, TableSkeleton } from '../components/bits';
import { dateTime, money } from '../lib';
import { t, locale } from '../i18n';
import { FinanceHead } from './Finance';

const STATUSES: EventPayoutStatus[] = ['pending', 'eligible', 'on_hold', 'onboarding_required', 'transfer_pending', 'transferred', 'failed', 'nothing_due', 'owed'];
const TONE: Partial<Record<EventPayoutStatus, 'brand' | 'success' | 'warning' | 'danger'>> = {
  eligible: 'brand',
  transfer_pending: 'brand',
  transferred: 'success',
  on_hold: 'warning',
  onboarding_required: 'warning',
  failed: 'danger',
  owed: 'danger',
};
const day = (iso: string) => new Date(iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' });

type Action = 'hold' | 'release' | 'retry';

/** Which reason-dialog actions make sense for a row (the API still has the final say, e.g. 409 while a transfer runs). */
function actionsFor(r: AdminPayoutEventRow): Action[] {
  switch (r.status) {
    case 'on_hold':
      return ['release'];
    case 'failed':
      return ['retry', 'hold'];
    case 'transfer_pending':
      return ['retry'];
    case 'eligible':
      return ['release', 'hold'];
    case 'pending':
    case 'onboarding_required':
    case 'owed':
      return ['hold'];
    default:
      return [];
  }
}

/** Hold / release / retry need a reason (3–300 characters); every action is audited. */
function ReasonDialog({ row, action, onClose, onDone }: { row: AdminPayoutEventRow; action: Action; onClose: () => void; onDone: (r: AdminPayoutEventRow) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tooShort = reason.trim().length < 3;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (tooShort) return setError(t('evp.reasonRequired'));
    setBusy(true);
    setError('');
    try {
      const fn = action === 'hold' ? api.admin.holdEventPayout : action === 'release' ? api.admin.releaseEventPayout : api.admin.retryEventPayout;
      onDone(await fn(row.eventId, reason.trim()));
    } catch (ex) {
      setError(errorMessage(ex));
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={t(`evp.dialog.${action}.title`, { title: row.title })}
      width={520}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="evp-reason" variant={action === 'hold' ? 'danger' : 'accent'} loading={busy}>
            {t(`evp.action.${action}`)}
          </Button>
        </div>
      }
    >
      <form id="evp-reason" className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={submit} noValidate>
        <div className="payout-sum">
          <div>
            <span className="receipt__title">{t('evp.organizer')}</span>
            <strong>{row.organizerName}</strong>
          </div>
          <div>
            <span className="receipt__title">{t('evp.dueNow')}</span>
            <strong>{money(row.dueNow, row.currency)}</strong>
          </div>
          <div>
            <span className="receipt__title">{t('common.status')}</span>
            <Badge tone={TONE[row.status]} dot>
              {t(`evp.status.${row.status}`)}
            </Badge>
          </div>
        </div>
        <p className="text-sm">{t(`evp.dialog.${action}.body`, { amount: money(row.dueNow, row.currency) })}</p>
        {action === 'release' && !row.transfersActive && <Alert tone="warning">{t('evp.notOnboarded', { name: row.organizerName })}</Alert>}
        {error && <Alert tone="error">{error}</Alert>}
        <Field label={t('evp.reason')} hint={t('evp.reasonHint')}>
          {(p) => <Textarea {...p} rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} data-autofocus required aria-required="true" />}
        </Field>
      </form>
    </Modal>
  );
}

/** Signed ledger adjustment for one event (positive credits the organizer, negative debits). */
function AdjustmentForm({ rows, onDone }: { rows: AdminPayoutEventRow[]; onDone: () => void }) {
  const toast = useToast();
  const [eventId, setEventId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cents = /^-?\d+(\.\d{1,2})?$/.test(amount.trim()) ? Math.round(Number(amount.trim()) * 100) : NaN;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!eventId || !cents || reason.trim().length < 3) return setError(t('evp.adjustInvalid'));
    setBusy(true);
    setError('');
    try {
      await api.admin.ledgerAdjustment({ eventId, amount: cents, reason: reason.trim() });
      toast(t('evp.adjustDone', { amount: money(cents, 'USD') }));
      setAmount('');
      setReason('');
      onDone();
    } catch (ex) {
      setError(errorMessage(ex));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" style={{ '--gap': '12px' } as React.CSSProperties} onSubmit={submit} noValidate>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="evp-adjust">
        <Field label={t('evp.event')}>
          {(p) => (
            <Select {...p} value={eventId} onChange={(e) => setEventId(e.target.value)}>
              <option value="">{t('evp.chooseEvent')}</option>
              {rows.map((r) => (
                <option key={r.eventId} value={r.eventId}>
                  {r.title} · {r.organizerName}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('evp.amount')} hint={t('evp.amountHint')}>
          {(p) => <Input {...p} inputMode="decimal" placeholder="-12.50" value={amount} onChange={(e) => setAmount(e.target.value)} />}
        </Field>
      </div>
      <Field label={t('evp.reason')}>{(p) => <Input {...p} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      <div>
        <Button type="submit" variant="secondary" loading={busy}>
          {t('evp.adjustSubmit')}
        </Button>
      </div>
    </form>
  );
}

/** Ledger CSV for a date range (from inclusive, to exclusive). */
function ExportCsv() {
  const today = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const [from, setFrom] = useState(iso(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(iso(new Date(today.getTime() + 86_400_000)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function download() {
    setBusy(true);
    setError('');
    try {
      const csv = await api.admin.ledgerExport(from || undefined, to || undefined);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `starticks-ledger-${from || 'all'}-${to || 'now'}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (ex) {
      setError(errorMessage(ex));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="evp-export">
        <Field label={t('evp.from')}>{(p) => <Input {...p} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
        <Field label={t('evp.to')} hint={t('evp.toHint')}>
          {(p) => <Input {...p} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}
        </Field>
        <Button icon="download" variant="secondary" loading={busy} onClick={download}>
          {t('evp.exportCsv')}
        </Button>
      </div>
    </div>
  );
}

function AuditLog({ eventId, onClear, version }: { eventId?: string; onClear: () => void; version: number }) {
  const { data, error, loading } = useAsync(() => api.admin.payoutAudit(eventId), [eventId, version]);
  return (
    <section className="card card--pad evp-section" aria-labelledby="evp-audit">
      <div className="section__head">
        <h2 id="evp-audit">{t('evp.audit')}</h2>
        {eventId && (
          <Button size="sm" variant="ghost" icon="x" onClick={onClear}>
            {t('evp.allEvents')}
          </Button>
        )}
      </div>
      {error ? (
        <Alert tone="error">{errorMessage(error)}</Alert>
      ) : loading && !data ? (
        <Skeleton h={120} />
      ) : !data?.length ? (
        <p className="muted text-sm">{t('evp.auditEmpty')}</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('evp.when')}</th>
                <th>{t('evp.action')}</th>
                <th>{t('evp.event')}</th>
                <th>{t('evp.by')}</th>
                <th>{t('evp.reason')}</th>
              </tr>
            </thead>
            <tbody>
              {data.slice(0, 100).map((a: PaymentAuditEntry) => (
                <tr key={a.id}>
                  <td className="nowrap">{dateTime(a.at)}</td>
                  <td>
                    <Badge tone={a.action === 'transfer_failed' ? 'danger' : a.action === 'hold' ? 'warning' : a.action === 'transfer' ? 'success' : undefined}>{t(`evp.audit.${a.action}`)}</Badge>
                  </td>
                  <td>
                    <code className="code">{a.eventId}</code>
                  </td>
                  <td className="text-sm">{a.actor}</td>
                  <td className="text-sm">
                    {a.reason ?? '—'}
                    {a.detail && (
                      <div className="muted text-xs">
                        {Object.entries(a.detail)
                          .filter(([, v]) => v !== undefined && v !== '')
                          .map(([k, v]) => `${k}: ${k === 'amount' && typeof v === 'number' ? money(v, 'USD') : v}`)
                          .join(' · ')}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Finance → Event payouts: USD marketplace transfers per event, with holds, manual release and retries. */
export function FinanceEventPayouts() {
  const toast = useToast();
  const [status, setStatus] = useState<EventPayoutStatus | ''>('');
  const [organizerId, setOrganizerId] = useState('');
  const [q, setQ] = useState('');
  const { data, error, loading, reload, setData } = useAsync(() => api.admin.payoutEvents({ status: status || undefined, organizerId: organizerId || undefined }), [status, organizerId]);
  const settings = useAsync(() => api.admin.financeSettings(), []);
  const [acting, setActing] = useState<{ row: AdminPayoutEventRow; action: Action } | null>(null);
  const [auditEvent, setAuditEvent] = useState<string>();
  const [auditVersion, setAuditVersion] = useState(0);
  /** Organizers seen in any result, so the filter keeps its options while it's applied. */
  const [organizers, setOrganizers] = useState<Record<string, string>>({});
  useEffect(() => {
    if (data) setOrganizers((o) => ({ ...o, ...Object.fromEntries(data.map((r) => [r.organizerId, r.organizerName])) }));
  }, [data]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data ?? []).filter((r) => !needle || r.title.toLowerCase().includes(needle) || r.eventId.includes(needle) || r.organizerName.toLowerCase().includes(needle));
  }, [data, q]);
  const totals = rows.reduce((s, r) => ({ net: s.net + r.net, due: s.due + r.dueNow, sent: s.sent + r.transferred }), { net: 0, due: 0, sent: 0 });
  const auto = settings.data?.autoPayouts;

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <FinanceHead sub={t('evp.sub')} />

      {settings.data && (
        <Alert tone={auto ? 'info' : 'warning'}>
          {auto ? t('evp.autoOn', { count: settings.data.payoutDelayBusinessDays ?? 3 }) : t('evp.autoOff', { count: settings.data.payoutDelayBusinessDays ?? 3 })}
        </Alert>
      )}

      <div className="toolbar evp-filters">
        <SearchBox value={q} onChange={setQ} placeholder={t('evp.search')} label={t('evp.search')} />
        <Select aria-label={t('common.status')} value={status} onChange={(e) => setStatus(e.target.value as EventPayoutStatus | '')}>
          <option value="">{t('evp.allStatuses')}</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`evp.status.${s}`)}
            </option>
          ))}
        </Select>
        <Select aria-label={t('evp.organizer')} value={organizerId} onChange={(e) => setOrganizerId(e.target.value)}>
          <option value="">{t('evp.allOrganizers')}</option>
          {Object.entries(organizers)
            .sort(([, a], [, b]) => a.localeCompare(b))
            .map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
        </Select>
      </div>

      {error ? (
        <div className="card">
          <EmptyState icon="x" title={t('evp.loadFailed')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />
        </div>
      ) : loading && !data ? (
        <TableSkeleton />
      ) : rows.length === 0 ? (
        <div className="card">
          <EmptyState icon="dollar" title={t('evp.empty')} body={t('evp.emptyBody')} />
        </div>
      ) : (
        <div className="card table-wrap">
          <table className="table evp-table">
            <thead>
              <tr>
                <th>{t('evp.event')}</th>
                <th>{t('evp.organizer')}</th>
                <th className="num">{t('evp.net')}</th>
                <th className="num">{t('evp.dueNow')}</th>
                <th className="num hide-md">{t('evp.transferred')}</th>
                <th>{t('common.status')}</th>
                <th className="hide-md">{t('evp.eligibleOn')}</th>
                <th>
                  <span className="sr-only">{t('evp.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.eventId}>
                  <td>
                    <strong>{r.title}</strong>
                    <div className="muted text-xs">{t('evp.ended', { date: day(r.endsAt) })}</div>
                  </td>
                  <td>
                    {r.organizerName}
                    {!r.transfersActive && (
                      <div>
                        <Badge tone="warning">{t('evp.noStripe')}</Badge>
                      </div>
                    )}
                  </td>
                  <td className="num tnum">{money(r.net, r.currency)}</td>
                  <td className="num tnum">
                    <strong>{money(r.dueNow, r.currency)}</strong>
                  </td>
                  <td className="num tnum hide-md">{money(r.transferred, r.currency)}</td>
                  <td>
                    <Badge tone={TONE[r.status]} dot>
                      {t(`evp.status.${r.status}`)}
                    </Badge>
                    {(r.holdReason || r.failureReason) && <div className="muted text-xs evp-why">{r.holdReason ?? r.failureReason}</div>}
                    {r.attempt > 0 && <div className="muted text-xs">{t('evp.attempt', { n: r.attempt })}</div>}
                  </td>
                  <td className="hide-md nowrap text-sm">{r.transferredAt ? t('evp.sentOn', { date: day(r.transferredAt) }) : day(r.eligibleOn)}</td>
                  <td>
                    <div className="row evp-actions">
                      {actionsFor(r).map((a) => (
                        <Button key={a} size="sm" variant={a === 'hold' ? 'secondary' : 'accent'} onClick={() => setActing({ row: r, action: a })}>
                          {t(`evp.action.${a}`)}
                        </Button>
                      ))}
                      <Button size="sm" variant="ghost" onClick={() => setAuditEvent(r.eventId)} aria-label={t('evp.historyFor', { title: r.title })}>
                        {t('evp.history')}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th colSpan={2}>{t('evp.totals', { count: rows.length })}</th>
                <td className="num tnum">{money(totals.net, 'USD')}</td>
                <td className="num tnum">
                  <strong>{money(totals.due, 'USD')}</strong>
                </td>
                <td className="num tnum hide-md">{money(totals.sent, 'USD')}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <AuditLog eventId={auditEvent} onClear={() => setAuditEvent(undefined)} version={auditVersion} />

      <div className="evp-tools">
        <section className="card card--pad evp-section" aria-labelledby="evp-adjust">
          <div className="section__head">
            <h2 id="evp-adjust">{t('evp.adjustTitle')}</h2>
          </div>
          <p className="muted text-sm">{t('evp.adjustSub')}</p>
          <AdjustmentForm
            rows={data ?? []}
            onDone={() => {
              reload();
              setAuditVersion((v) => v + 1);
            }}
          />
        </section>
        <section className="card card--pad evp-section" aria-labelledby="evp-export">
          <div className="section__head">
            <h2 id="evp-export">{t('evp.exportTitle')}</h2>
          </div>
          <p className="muted text-sm">{t('evp.exportSub')}</p>
          <ExportCsv />
        </section>
      </div>

      {acting && (
        <ReasonDialog
          row={acting.row}
          action={acting.action}
          onClose={() => setActing(null)}
          onDone={(row) => {
            setActing(null);
            setData((data ?? []).map((r) => (r.eventId === row.eventId ? row : r)));
            setAuditVersion((v) => v + 1);
            toast(t(`evp.done.${acting.action}`, { title: row.title }));
          }}
        />
      )}
    </div>
  );
}
