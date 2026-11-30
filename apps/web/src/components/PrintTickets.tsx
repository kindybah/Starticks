import { useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { TICKET_SIZE_SPECS, type OrderWithEvent, type TicketTemplate } from '@starticks/shared';
import { Button, useT, useToast } from '@starticks/ui';
import { TicketFace, loadTicketFonts, ticketPrintCss } from '@starticks/ui/ticket';
import { api } from '../api';

const ROOT_ID = 'ticket-print-root';

/**
 * Prints the order's tickets in the design the organizer chose in their Print studio
 * (one ticket per page; "Save as PDF" in the print dialog gives a PDF).
 */
export function PrintTicketsButton({ order }: { order: OrderWithEvent }) {
  const toast = useToast();
  const t = useT();
  const [template, setTemplate] = useState<TicketTemplate | null>(null);
  const [busy, setBusy] = useState(false);

  const print = async () => {
    setBusy(true);
    try {
      const tpl = template ?? (await api.ticketTemplate(order.event.id));
      // Render the print root synchronously before opening the dialog.
      flushSync(() => setTemplate(tpl));
      // Make sure the design's font is ready, or the first print can fall back to a system font.
      await loadTicketFonts([tpl.font]);
      window.print();
    } catch {
      toast(t('print.error'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const e = order.event;
  // Customers print on home printers, so badge/thermal designs keep their size but each sits on its own page.
  const spec = template ? { ...TICKET_SIZE_SPECS[template.size], perPage: 1 } : null;

  return (
    <>
      <Button size="sm" variant="secondary" icon="download" onClick={print} loading={busy}>
        {t('print.button')}
      </Button>
      {template &&
        spec &&
        createPortal(
          <div id={ROOT_ID}>
            <style>{ticketPrintCss({ ...spec, pageCss: 'auto' }, ROOT_ID)}</style>
            {order.tickets.map((tk) => (
              <div key={tk.code} className="tp-page">
                <TicketFace
                  template={template}
                  widthMm={spec.widthMm}
                  heightMm={spec.heightMm}
                  qr={<QRCodeSVG value={tk.code} level="M" size={256} style={{ width: '100%', height: '100%' }} />}
                  ticket={{
                    code: tk.code,
                    orderId: order.id,
                    holderName: tk.holderName,
                    tierName: tk.tierName,
                    price: tk.price,
                    currency: order.currency,
                    eventTitle: e.title,
                    startsAt: e.startsAt,
                    endsAt: e.endsAt,
                    timezone: e.timezone,
                    venue: e.venue?.name,
                    city: e.venue?.city,
                    online: e.format === 'online',
                    organizerName: e.organizerName,
                  }}
                />
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
