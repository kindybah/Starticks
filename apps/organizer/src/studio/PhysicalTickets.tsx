import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError } from '@starticks/client';
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, Modal, PageSpinner, Select, Textarea, cx, useToast } from '@starticks/ui';
import type { Attendee, PrintBatch, PrintableTicket, PublicEvent, TicketTemplate } from '@starticks/shared';
import { api } from '../api';
import { LAYOUT_META, SIZE_SHORT, specFor, type useTemplates } from './lib';
import { TicketPreview } from './TicketPreview';
import type { usePrintSheet } from './print';

const LABEL_IDEAS = ['Box office', 'Guest', 'Comp', 'Staff', 'Press'];
const MAX_BATCH = 500;

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Printable tickets for a batch's (still valid) codes, numbered by their place in the batch. */
export function batchTickets(b: PrintBatch, e: PublicEvent, serials: Map<string, number | undefined>): PrintableTicket[] {
  const tier = e.tiers.find((t) => t.id === b.tierId);
  return b.codes.map((code, i) => ({
    code,
    orderId: b.id,
    holderName: b.label,
    tierName: b.tierName,
    price: tier?.price ?? 0,
    currency: e.currency,
    eventTitle: e.title,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    timezone: e.timezone,
    venue: e.venue?.name,
    city: e.venue?.city,
    online: e.format === 'online',
    organizerName: e.organizerName,
    physical: true,
    serial: serials.get(code) ?? i + 1,
  }));
}

/**
 * "Print physical tickets": issue a numbered batch of real tickets from a tier (seats come out of what's for sale
 * online), print them, and manage earlier batches (reprint, PDF, void unscanned → seats back on sale).
 */
export function PhysicalTickets({
  event,
  attendees,
  tpl,
  printer,
  onChanged,
}: {
  event: PublicEvent;
  attendees: Attendee[];
  tpl: ReturnType<typeof useTemplates>;
  printer: ReturnType<typeof usePrintSheet>;
  /** Reload the event (tier counts) and attendees after a batch is created or voided. */
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const [batches, setBatches] = useState<PrintBatch[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const firstOpen = event.tiers.find((t) => t.capacity > t.sold) ?? event.tiers[0];
  const [tierId, setTierId] = useState(firstOpen?.id ?? '');
  const [qtyText, setQtyText] = useState('10');
  const [label, setLabel] = useState('Box office');
  const [templateId, setTemplateId] = useState(event.ticketTemplateId ?? 'builtin:classic');
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [voiding, setVoiding] = useState<PrintBatch | null>(null);
  const [voidBusy, setVoidBusy] = useState(false);

  const loadBatches = useCallback(async () => {
    try {
      setBatches(await api.organizer.printBatches(event.id));
      setLoadError('');
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load print batches');
    }
  }, [event.id]);
  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  const serials = useMemo(() => new Map(attendees.map((a) => [a.code, a.serial])), [attendees]);
  const tier = event.tiers.find((t) => t.id === tierId);
  const left = tier ? Math.max(0, tier.capacity - tier.sold) : 0;
  const qty = Math.floor(Number(qtyText));
  const qtyValid = Number.isFinite(qty) && qty >= 1;
  const after = left - (qtyValid ? qty : 0);
  const template: TicketTemplate = tpl.find(templateId);
  const published = event.status === 'published';
  const ended = Date.parse(event.endsAt) < Date.now();
  const blocked = !published || ended;

  const qtyError =
    issues.quantity ??
    (qtyText === '' ? undefined : !qtyValid ? 'Enter a whole number of tickets' : qty > MAX_BATCH ? `Print up to ${MAX_BATCH} tickets at a time` : tier && qty > left ? (left ? `Only ${left} left` : 'Sold out') : undefined);
  const canSubmit = !blocked && !!tier && qtyValid && qty <= left && qty <= MAX_BATCH && label.trim().length > 0 && label.length <= 40;

  const sampleTicket: PrintableTicket = {
    code: 'K7QW3MZP9A',
    orderId: 'batch',
    holderName: label.trim() || 'Box office',
    tierName: tier?.name ?? 'General admission',
    price: tier?.price ?? 0,
    currency: event.currency,
    eventTitle: event.title,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    timezone: event.timezone,
    venue: event.venue?.name,
    city: event.venue?.city,
    online: event.format === 'online',
    organizerName: event.organizerName,
    physical: true,
    serial: 1,
  };

  async function create() {
    setBusy(true);
    setError('');
    setIssues({});
    try {
      const b = await api.organizer.createPrintBatch(event.id, { tierId, quantity: qty, templateId, label: label.trim(), note: note.trim() || undefined });
      setConfirm(false);
      await Promise.all([onChanged(), loadBatches()]);
      toast(`${b.quantity} printed ticket${b.quantity === 1 ? '' : 's'} issued · ${b.tierName}`);
      // Fresh batch: serials are 1..N in print order.
      await printer.print(template, batchTickets(b, event, new Map()));
    } catch (e) {
      if (e instanceof ApiError) {
        setIssues(e.issues);
        setError(e.message);
        if (e.status === 409) {
          setConfirm(false);
          await onChanged();
        }
      } else setError('Could not create the print batch');
    } finally {
      setBusy(false);
    }
  }

  async function voidBatch() {
    if (!voiding) return;
    setVoidBusy(true);
    try {
      const r = await api.organizer.voidPrinted(event.id, voiding.id);
      await Promise.all([onChanged(), loadBatches()]);
      toast(r.voidedNow ? `Voided ${r.voidedNow} ticket${r.voidedNow === 1 ? '' : 's'} · ${r.voidedNow} seat${r.voidedNow === 1 ? '' : 's'} back on sale` : 'Nothing to void: every ticket was scanned');
      setVoiding(null);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not void the tickets', 'error');
    } finally {
      setVoidBusy(false);
    }
  }

  const reprint = (b: PrintBatch, pdf = false) => {
    if (pdf) toast('Choose “Save as PDF” as the destination in the print dialog', 'info');
    void printer.print(tpl.find(b.templateId ?? templateId), batchTickets(b, event, serials));
  };

  const pct = (n: number) => `${tier && tier.capacity ? (n / tier.capacity) * 100 : 0}%`;
  const soldBefore = tier ? Math.min(tier.sold, tier.capacity) : 0;
  const taking = qtyValid ? Math.min(qty, left) : 0;

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <div className="phys">
        <section className="card panel" aria-labelledby="phys-h">
          <header>
            <h2 id="phys-h">Print physical tickets</h2>
            <p className="muted">Issue numbered paper tickets for the box office, guests or comps. Each one has a real code that scans at the door.</p>
          </header>
          <div className="phys__form">
            {!published && (
              <Alert tone="warning">
                <span>Publish the event before printing physical tickets.</span>
              </Alert>
            )}
            {published && ended && <Alert tone="warning">This event has ended.</Alert>}
            {error && !confirm && <Alert tone="error">{error}</Alert>}

            <div className="phys__grid">
              <Field label="Ticket type" error={issues.tierId}>
                {(p) => (
                  <Select {...p} value={tierId} onChange={(e) => setTierId(e.target.value)} disabled={blocked}>
                    {event.tiers.map((t) => {
                      const l = Math.max(0, t.capacity - t.sold);
                      return (
                        <option key={t.id} value={t.id} disabled={!l}>
                          {t.name} · {l ? `${l} left` : 'sold out'}
                        </option>
                      );
                    })}
                  </Select>
                )}
              </Field>
              <Field label="Quantity" error={qtyError} hint={tier ? `Up to ${Math.min(left, MAX_BATCH)}` : undefined}>
                {(p) => (
                  <div className="phys__qty">
                    <button type="button" className="st-iconbtn" aria-label="Fewer tickets" disabled={blocked || !qtyValid || qty <= 1} onClick={() => setQtyText(String(Math.max(1, qty - 1)))}>
                      <Icon name="minus" size={16} />
                    </button>
                    <Input {...p} inputMode="numeric" type="number" min={1} max={Math.min(left, MAX_BATCH)} value={qtyText} disabled={blocked} onChange={(e) => (setQtyText(e.target.value), setIssues({}))} />
                    <button type="button" className="st-iconbtn" aria-label="More tickets" disabled={blocked || (qtyValid && qty >= Math.min(left, MAX_BATCH))} onClick={() => setQtyText(String((qtyValid ? qty : 0) + 1))}>
                      <Icon name="plus" size={16} />
                    </button>
                  </div>
                )}
              </Field>
            </div>

            <Field label="Label" hint="Printed where the attendee name goes, e.g. “Box office” or “Guest”." error={issues.label ?? (label.trim() ? undefined : 'Add a label')}>
              {(p) => (
                <div>
                  <Input {...p} maxLength={40} value={label} disabled={blocked} onChange={(e) => setLabel(e.target.value)} />
                  <div className="phys__labels" role="group" aria-label="Label ideas">
                    {LABEL_IDEAS.map((l) => (
                      <button key={l} type="button" className={cx('st-chip', label === l && 'st-chip--on')} aria-pressed={label === l} disabled={blocked} onClick={() => setLabel(l)}>
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </Field>

            <Field label="Design" error={issues.templateId}>
              {(p) => (
                <Select {...p} value={template.id} disabled={blocked} onChange={(e) => setTemplateId(e.target.value)}>
                  <optgroup label="Presets">
                    {tpl.builtin.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </optgroup>
                  {tpl.custom.length > 0 && (
                    <optgroup label="My templates">
                      {tpl.custom.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </Select>
              )}
            </Field>

            <Field label="Note" optional hint="For your team only; not printed." error={issues.note}>
              {(p) => <Textarea {...p} rows={2} maxLength={200} value={note} disabled={blocked} placeholder="e.g. Door float for Friday" onChange={(e) => setNote(e.target.value)} />}
            </Field>

            {tier && (
              <div className="seats" aria-live="polite">
                <div className="seats__nums">
                  <span>
                    {left} <small>of {tier.capacity} left</small>
                  </span>
                  <span className="seats__arrow" aria-hidden="true">
                    →
                  </span>
                  <span className="seats__after">
                    {Math.max(0, after)} <small>left after printing</small>
                  </span>
                </div>
                <div className="seats__bar" aria-hidden="true">
                  <span className="seats__sold" style={{ width: pct(soldBefore) }} />
                  <span className="seats__take" style={{ left: pct(soldBefore), width: pct(taking) }} />
                </div>
                <div className="seats__legend">
                  <span>
                    <i style={{ background: 'rgb(255 255 255 / 0.55)' }} />
                    Sold or printed
                  </span>
                  <span>
                    <i style={{ background: 'var(--c-yellow)' }} />
                    This batch takes {taking} from online sales
                  </span>
                </div>
              </div>
            )}

            <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <Button icon="ticket" disabled={!canSubmit} onClick={() => (setError(''), setConfirm(true))}>
                Review & print {qtyValid ? qty : ''} ticket{qty === 1 ? '' : 's'}
              </Button>
            </div>
          </div>
        </section>

        <section className="card panel phys__preview" aria-labelledby="phys-prev-h">
          <header>
            <h2 id="phys-prev-h">Preview</h2>
            <p className="muted">
              {template.name} · {LAYOUT_META[template.layout].label} · {SIZE_SHORT[template.size]}
              {qtyValid && qty > 1 ? (template.design?.numbering ? ` · numbered No. 0001 – No. ${String(qty).padStart(4, '0')}` : ` · serials 0001 – ${String(qty).padStart(4, '0')} in the printed mark`) : ''}
            </p>
          </header>
          <div className="phys__sheet">
            <TicketPreview template={template} ticket={sampleTicket} maxHeight={280} />
          </div>
          {!template.design?.numbering && (
            <p className="text-xs muted">
              Tip: turn on <strong>Numbering</strong> in the template’s Elements panel to print “No. 0001” on each ticket. The serial is always in the printed-ticket mark.
            </p>
          )}
        </section>
      </div>

      <section className="card panel" aria-labelledby="batches-h">
        <header>
          <h2 id="batches-h">Printed batches</h2>
          <p className="muted">Reprint a batch, save it as a PDF, or void tickets that haven’t been scanned to put the seats back on sale.</p>
        </header>
        {loadError ? (
          <Alert tone="error">{loadError}</Alert>
        ) : batches === null ? (
          <PageSpinner />
        ) : batches.length === 0 ? (
          <EmptyState icon="ticket" title="No printed tickets yet" body="Batches you print appear here with their scan counts." />
        ) : (
          <>
            <div className="table-wrap batchtable">
              <table className="table">
                <thead>
                  <tr>
                    <th>Ticket type</th>
                    <th>Label</th>
                    <th className="num">Valid</th>
                    <th className="num">Scanned</th>
                    <th className="num">Voided</th>
                    <th>Printed by</th>
                    <th>Date</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.id} data-batch={b.id}>
                      <td>
                        <strong>{b.tierName}</strong>
                        {b.note && <div className="text-xs muted" style={{ whiteSpace: 'normal', maxWidth: 220 }}>{b.note}</div>}
                      </td>
                      <td>{b.label}</td>
                      <td className="num">{b.quantity}</td>
                      <td className="num">{b.scanned}</td>
                      <td className="num">{b.voided ? <Badge tone="warning">{b.voided}</Badge> : 0}</td>
                      <td className="text-sm batchtable__who">{b.createdBy || '—'}</td>
                      <td className="text-sm">{when(b.createdAt)}</td>
                      <td>
                        <BatchActions b={b} onPrint={() => reprint(b)} onPdf={() => reprint(b, true)} onVoid={() => setVoiding(b)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="batchcards">
              {batches.map((b) => (
                <article key={b.id} className="batchcard">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <strong>
                      {b.tierName} · {b.label}
                    </strong>
                    <span className="text-xs muted">{when(b.createdAt)}</span>
                  </div>
                  <div className="batchcard__stats">
                    <span>{b.quantity} valid</span>
                    <span>{b.scanned} scanned</span>
                    <span>{b.voided} voided</span>
                    <span>by {b.createdBy || '—'}</span>
                  </div>
                  <BatchActions b={b} onPrint={() => reprint(b)} onPdf={() => reprint(b, true)} onVoid={() => setVoiding(b)} />
                </article>
              ))}
            </div>
          </>
        )}
      </section>

      <Modal
        open={confirm}
        onClose={() => !busy && setConfirm(false)}
        title={`Print ${qty} physical ticket${qty === 1 ? '' : 's'}?`}
        width={520}
        footer={
          <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <Button variant="ghost" onClick={() => setConfirm(false)} disabled={busy}>
              Cancel
            </Button>
            <Button icon="ticket" loading={busy} onClick={create}>
              Issue & print {qty}
            </Button>
          </div>
        }
      >
        <div className="stack" style={{ '--gap': '14px' } as React.CSSProperties}>
          {error && <Alert tone="error">{error}</Alert>}
          <Alert tone="warning">
            <span>
              This takes <strong>{qty}</strong> “{tier?.name}” ticket{qty === 1 ? '' : 's'} out of what’s available online:{' '}
              <strong>
                {left} of {tier?.capacity} left → {Math.max(0, after)} left
              </strong>{' '}
              after printing.
            </span>
          </Alert>
          <dl className="confirm-sum">
            <dt>Ticket type</dt>
            <dd>{tier?.name}</dd>
            <dt>Quantity</dt>
            <dd>
              {qty} (serial 0001 – {String(qty).padStart(4, '0')})
            </dd>
            <dt>Label</dt>
            <dd>{label.trim()}</dd>
            <dt>Design</dt>
            <dd>{template.name}</dd>
            {note.trim() && (
              <>
                <dt>Note</dt>
                <dd>{note.trim()}</dd>
              </>
            )}
            <dt>Revenue</dt>
            <dd>None: printed tickets are $0 orders with no payout.</dd>
          </dl>
          <p className="text-sm muted">
            The print dialog opens next ({specFor(template).perPage > 1 ? `${specFor(template).perPage} per page` : 'one per page'}). You can reprint or void unscanned tickets later from Printed batches.
          </p>
        </div>
      </Modal>

      <Modal
        open={!!voiding}
        onClose={() => !voidBusy && setVoiding(null)}
        title="Void unscanned tickets?"
        footer={
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setVoiding(null)} disabled={voidBusy}>
              Cancel
            </Button>
            <Button variant="danger" loading={voidBusy} onClick={voidBatch}>
              Void {voiding ? voiding.quantity - voiding.scanned : ''} ticket{voiding && voiding.quantity - voiding.scanned === 1 ? '' : 's'}
            </Button>
          </div>
        }
      >
        {voiding && (
          <div className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
            <p>
              <strong>{voiding.quantity - voiding.scanned}</strong> unscanned “{voiding.tierName}” ticket{voiding.quantity - voiding.scanned === 1 ? '' : 's'} labelled <strong>{voiding.label}</strong> will stop working at the door, and the
              seats go back on sale online.
            </p>
            {voiding.scanned > 0 && <p className="muted text-sm">{voiding.scanned} already-scanned ticket{voiding.scanned === 1 ? ' stays' : 's stay'} valid.</p>}
            <p className="muted text-sm">This can’t be undone. Destroy the paper tickets.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

function BatchActions({ b, onPrint, onPdf, onVoid }: { b: PrintBatch; onPrint: () => void; onPdf: () => void; onVoid: () => void }) {
  const unscanned = b.quantity - b.scanned;
  return (
    <div className="batchtable__actions">
      <Button size="sm" variant="secondary" icon="ticket" onClick={onPrint} aria-label={`Reprint ${b.label} batch`} disabled={!b.quantity}>
        Reprint
      </Button>
      <Button size="sm" variant="ghost" icon="download" onClick={onPdf} aria-label={`Download ${b.label} batch as PDF`} disabled={!b.quantity}>
        PDF
      </Button>
      <Button size="sm" variant="ghost" icon="trash" onClick={onVoid} disabled={unscanned <= 0} aria-label={`Void unscanned tickets in ${b.label} batch`}>
        Void
      </Button>
    </div>
  );
}
