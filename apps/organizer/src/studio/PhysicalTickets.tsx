import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError } from '@starticks/client';
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, Modal, PageSpinner, Select, Textarea, cx, useToast } from '@starticks/ui';
import type { Attendee, PrintBatch, PrintableTicket, PublicEvent, TicketTemplate } from '@starticks/shared';
import { api } from '../api';
import { LAYOUT_META, SIZE_SHORT, specFor, type useTemplates } from './lib';
import { TicketPreview } from './TicketPreview';
import type { usePrintSheet } from './print';
import { t as tr, locale } from '../i18n';
import { featureMessage } from '../features';

const labelIdeas = () => [tr('physicalTickets.ideaBoxOffice'), tr('physicalTickets.ideaGuest'), tr('physicalTickets.ideaComp'), tr('physicalTickets.ideaStaff'), tr('physicalTickets.ideaPress')];
const MAX_BATCH = 500;

const when = (iso: string) => new Date(iso).toLocaleString(locale(), { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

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
  const [label, setLabel] = useState(tr('physicalTickets.boxOffice'));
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
      setLoadError(e instanceof Error ? e.message : tr('physicalTickets.couldNotLoadPrint'));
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
    (qtyText === '' ? undefined : !qtyValid ? tr('physicalTickets.enterWholeNumberTickets') : qty > MAX_BATCH ? tr('physicalTickets.printUpMaxBatch', { MAX_BATCH }) : tier && qty > left ? (left ? tr('physicalTickets.onlyLeftLeft', { left }) : tr('physicalTickets.soldOut')) : undefined);
  const canSubmit = !blocked && !!tier && qtyValid && qty <= left && qty <= MAX_BATCH && label.trim().length > 0 && label.length <= 40;

  const sampleTicket: PrintableTicket = {
    code: 'K7QW3MZP9A',
    orderId: 'batch',
    holderName: label.trim() || tr('physicalTickets.boxOffice'),
    tierName: tier?.name ?? tr('common.generalAdmission'),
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
      toast(tr('physicalTickets.quantityPrintedTicketValue', { count: b.quantity, tierName: b.tierName }));
      // Fresh batch: serials are 1..N in print order.
      await printer.print(template, batchTickets(b, event, new Map()));
    } catch (e) {
      const paused = featureMessage(e);
      if (paused) {
        setConfirm(false);
        setError(paused);
      } else if (e instanceof ApiError) {
        setIssues(e.issues);
        setError(e.message);
        if (e.status === 409) {
          setConfirm(false);
          await onChanged();
        }
      } else setError(tr('physicalTickets.couldNotCreatePrint'));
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
      toast(r.voidedNow ? tr('physicalTickets.voidedVoidednowTicketValue', { count: r.voidedNow }) : tr('physicalTickets.nothingVoidEveryTicket'));
      setVoiding(null);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : tr('physicalTickets.couldNotVoidTickets'), 'error');
    } finally {
      setVoidBusy(false);
    }
  }

  const reprint = (b: PrintBatch, pdf = false) => {
    if (pdf) toast(tr('physicalTickets.chooseSavePdfDestination'), 'info');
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
            <h2 id="phys-h">{tr('physicalTickets.printPhysicalTickets')}</h2>
            <p className="muted">{tr('physicalTickets.issueNumberedPaperTickets')}</p>
          </header>
          <div className="phys__form">
            {!published && (
              <Alert tone="warning">
                <span>{tr('physicalTickets.publishEventBeforePrinting')}</span>
              </Alert>
            )}
            {published && ended && <Alert tone="warning">{tr('physicalTickets.eventHasEnded')}</Alert>}
            {error && !confirm && <Alert tone="error">{error}</Alert>}

            <div className="phys__grid">
              <Field label={tr('common.ticketType')} error={issues.tierId}>
                {(p) => (
                  <Select {...p} value={tierId} onChange={(e) => setTierId(e.target.value)} disabled={blocked}>
                    {event.tiers.map((t) => {
                      const l = Math.max(0, t.capacity - t.sold);
                      return (
                        <option key={t.id} value={t.id} disabled={!l}>
                          {t.name} · {l ? tr('physicalTickets.lLeft', { l }) : tr('physicalTickets.soldOut2')}
                        </option>
                      );
                    })}
                  </Select>
                )}
              </Field>
              <Field label={tr('physicalTickets.quantity')} error={qtyError} hint={tier ? tr('physicalTickets.upMin', { min: Math.min(left, MAX_BATCH) }) : undefined}>
                {(p) => (
                  <div className="phys__qty">
                    <button type="button" className="st-iconbtn" aria-label={tr('physicalTickets.fewerTickets')} disabled={blocked || !qtyValid || qty <= 1} onClick={() => setQtyText(String(Math.max(1, qty - 1)))}>
                      <Icon name="minus" size={16} />
                    </button>
                    <Input {...p} inputMode="numeric" type="number" min={1} max={Math.min(left, MAX_BATCH)} value={qtyText} disabled={blocked} onChange={(e) => (setQtyText(e.target.value), setIssues({}))} />
                    <button type="button" className="st-iconbtn" aria-label={tr('physicalTickets.moreTickets')} disabled={blocked || (qtyValid && qty >= Math.min(left, MAX_BATCH))} onClick={() => setQtyText(String((qtyValid ? qty : 0) + 1))}>
                      <Icon name="plus" size={16} />
                    </button>
                  </div>
                )}
              </Field>
            </div>

            <Field label={tr('physicalTickets.label')} hint={tr('physicalTickets.printedWhereAttendeeName')} error={issues.label ?? (label.trim() ? undefined : tr('physicalTickets.addLabel'))}>
              {(p) => (
                <div>
                  <Input {...p} maxLength={40} value={label} disabled={blocked} onChange={(e) => setLabel(e.target.value)} />
                  <div className="phys__labels" role="group" aria-label={tr('physicalTickets.labelIdeas')}>
                    {labelIdeas().map((l) => (
                      <button key={l} type="button" className={cx('st-chip', label === l && 'st-chip--on')} aria-pressed={label === l} disabled={blocked} onClick={() => setLabel(l)}>
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </Field>

            <Field label={tr('physicalTickets.design')} error={issues.templateId}>
              {(p) => (
                <Select {...p} value={template.id} disabled={blocked} onChange={(e) => setTemplateId(e.target.value)}>
                  <optgroup label={tr('common.presets')}>
                    {tpl.builtin.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </optgroup>
                  {tpl.custom.length > 0 && (
                    <optgroup label={tr('common.myTemplates')}>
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

            <Field label={tr('physicalTickets.note')} optional hint="For your team only; not printed." error={issues.note}>
              {(p) => <Textarea {...p} rows={2} maxLength={200} value={note} disabled={blocked} placeholder={tr('physicalTickets.eGDoorFloat')} onChange={(e) => setNote(e.target.value)} />}
            </Field>

            {tier && (
              <div className="seats" aria-live="polite">
                <div className="seats__nums">
                  <span>
                    {left} <small>{tr('physicalTickets.capacityLeft', { capacity: tier.capacity })}</small>
                  </span>
                  <span className="seats__arrow" aria-hidden="true">
                    →
                  </span>
                  <span className="seats__after">
                    {Math.max(0, after)} <small>{tr('physicalTickets.leftAfterPrinting')}</small>
                  </span>
                </div>
                <div className="seats__bar" aria-hidden="true">
                  <span className="seats__sold" style={{ width: pct(soldBefore) }} />
                  <span className="seats__take" style={{ left: pct(soldBefore), width: pct(taking) }} />
                </div>
                <div className="seats__legend">
                  <span>
                    <i style={{ background: 'rgb(255 255 255 / 0.55)' }} />
                    {tr('physicalTickets.soldPrinted')}
                  </span>
                  <span>
                    <i style={{ background: 'var(--c-yellow)' }} />
                    {tr('physicalTickets.batchTakesTakingOnline', { taking })}
                  </span>
                </div>
              </div>
            )}

            <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <Button icon="ticket" disabled={!canSubmit} onClick={() => (setError(''), setConfirm(true))}>
                {qtyValid ? tr('physicalTickets.reviewPrintN', { count: qty }) : tr('physicalTickets.reviewPrintNone')}
              </Button>
            </div>
          </div>
        </section>

        <section className="card panel phys__preview" aria-labelledby="phys-prev-h">
          <header>
            <h2 id="phys-prev-h">{tr('common.preview')}</h2>
            <p className="muted">
              {template.name} · {LAYOUT_META[template.layout].label} · {SIZE_SHORT[template.size]}
              {qtyValid && qty > 1 ? (template.design?.numbering ? tr('physicalTickets.numberedNo0001No', { padStart: String(qty).padStart(4, '0') }) : tr('physicalTickets.serials0001PadstartPrinted', { padStart: String(qty).padStart(4, '0') })) : ''}
            </p>
          </header>
          <div className="phys__sheet">
            <TicketPreview template={template} ticket={sampleTicket} maxHeight={280} />
          </div>
          {!template.design?.numbering && (
            <p className="text-xs muted">
              {tr('physicalTickets.tipTurn')}{' '}<strong>{tr('physicalTickets.numbering')}</strong> {tr('physicalTickets.templatesElementsPanelPrint')}
            </p>
          )}
        </section>
      </div>

      <section className="card panel" aria-labelledby="batches-h">
        <header>
          <h2 id="batches-h">{tr('physicalTickets.printedBatches')}</h2>
          <p className="muted">{tr('physicalTickets.reprintBatchSavePdf')}</p>
        </header>
        {loadError ? (
          <Alert tone="error">{loadError}</Alert>
        ) : batches === null ? (
          <PageSpinner />
        ) : batches.length === 0 ? (
          <EmptyState icon="ticket" title={tr('physicalTickets.noPrintedTickets')} body={tr('physicalTickets.batchesPrintAppearHere')} />
        ) : (
          <>
            <div className="table-wrap batchtable">
              <table className="table">
                <thead>
                  <tr>
                    <th>{tr('common.ticketType')}</th>
                    <th>{tr('physicalTickets.label')}</th>
                    <th className="num">{tr('physicalTickets.valid')}</th>
                    <th className="num">{tr('physicalTickets.scanned')}</th>
                    <th className="num">{tr('physicalTickets.voided')}</th>
                    <th>{tr('physicalTickets.printed')}</th>
                    <th>{tr('common.date')}</th>
                    <th>
                      <span className="sr-only">{tr('common.actions')}</span>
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
                    <span>{tr('physicalTickets.quantityValid', { quantity: b.quantity })}</span>
                    <span>{tr('physicalTickets.scannedScanned', { scanned: b.scanned })}</span>
                    <span>{tr('physicalTickets.voidedVoided', { voided: b.voided })}</span>
                    <span>{tr('physicalTickets.by')}{' '}{b.createdBy || '—'}</span>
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
        title={tr('physicalTickets.printQtyPhysicalTicket', { count: qty })}
        width={520}
        footer={
          <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <Button variant="ghost" onClick={() => setConfirm(false)} disabled={busy}>
              {tr('common.cancel')}
            </Button>
            <Button icon="ticket" loading={busy} onClick={create}>
              {tr('physicalTickets.issuePrintQty', { qty })}
            </Button>
          </div>
        }
      >
        <div className="stack" style={{ '--gap': '14px' } as React.CSSProperties}>
          {error && <Alert tone="error">{error}</Alert>}
          <Alert tone="warning">
            <span>
              {tr('physicalTickets.takesTickets', { count: qty, name: tier?.name })} {tr('physicalTickets.outWhatsAvailableOnline')}{' '}
              <strong>
                {tr('physicalTickets.leftCapacityLeftMax', { left, capacity: tier?.capacity, max: Math.max(0, after) })}</strong>{' '}{tr('physicalTickets.afterPrinting')}
              </span>
          </Alert>
          <dl className="confirm-sum">
            <dt>{tr('common.ticketType')}</dt>
            <dd>{tier?.name}</dd>
            <dt>{tr('physicalTickets.quantity')}</dt>
            <dd>
              {tr('physicalTickets.qtySerial0001Padstart', { qty, padStart: String(qty).padStart(4, '0') })}
            </dd>
            <dt>{tr('physicalTickets.label')}</dt>
            <dd>{label.trim()}</dd>
            <dt>{tr('physicalTickets.design')}</dt>
            <dd>{template.name}</dd>
            {note.trim() && (
              <>
                <dt>{tr('physicalTickets.note')}</dt>
                <dd>{note.trim()}</dd>
              </>
            )}
            <dt>{tr('physicalTickets.revenue')}</dt>
            <dd>{tr('physicalTickets.nonePrintedTickets0')}</dd>
          </dl>
          <p className="text-sm muted">
            {tr('physicalTickets.printDialogOpensNext')}{specFor(template).perPage > 1 ? tr('physicalTickets.perpagePerPage', { perPage: specFor(template).perPage }) : tr('physicalTickets.onePerPage')}{tr('physicalTickets.reprintVoidUnscannedTickets')}
          </p>
        </div>
      </Modal>

      <Modal
        open={!!voiding}
        onClose={() => !voidBusy && setVoiding(null)}
        title={tr('physicalTickets.voidUnscannedTickets')}
        footer={
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setVoiding(null)} disabled={voidBusy}>
              {tr('common.cancel')}
            </Button>
            <Button variant="danger" loading={voidBusy} onClick={voidBatch}>
              {tr('physicalTickets.voidN', { count: voiding ? voiding.quantity - voiding.scanned : 0 })}
            </Button>
          </div>
        }
      >
        {voiding && (
          <div className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
            <p>
              {tr('physicalTickets.unscannedTickets', { count: voiding.quantity - voiding.scanned, tierName: voiding.tierName })} {tr('physicalTickets.labelled')}{' '}<strong>{voiding.label}</strong> {tr('physicalTickets.stopWorkingDoorSeats')}
            </p>
            {voiding.scanned > 0 && <p className="muted text-sm">{tr('physicalTickets.alreadyScannedStay', { count: voiding.scanned })}</p>}
            <p className="muted text-sm">{tr('physicalTickets.cantUndoneDestroyPaper')}</p>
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
      <Button size="sm" variant="secondary" icon="ticket" onClick={onPrint} aria-label={tr('physicalTickets.reprintLabelBatch', { label: b.label })} disabled={!b.quantity}>
        {tr('physicalTickets.reprint')}
      </Button>
      <Button size="sm" variant="ghost" icon="download" onClick={onPdf} aria-label={tr('physicalTickets.downloadLabelBatchPdf', { label: b.label })} disabled={!b.quantity}>
        {tr('physicalTickets.pdf')}
      </Button>
      <Button size="sm" variant="ghost" icon="trash" onClick={onVoid} disabled={unscanned <= 0} aria-label={tr('physicalTickets.voidUnscannedTicketsLabel', { label: b.label })}>
        {tr('physicalTickets.void')}
      </Button>
    </div>
  );
}
