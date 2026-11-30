import { useCallback, useEffect, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import type { PrintableTicket, TicketTemplate, TicketTemplateInput } from '@starticks/shared';
import { loadTicketFonts, ticketPrintCss } from '@starticks/ui/ticket';
import { specFor } from './lib';
import { PrintTicket } from './TicketPreview';

export const PRINT_ROOT_ID = 'ticket-print-root';

type Tpl = TicketTemplate | TicketTemplateInput;
interface Job {
  template: Tpl;
  tickets: PrintableTicket[];
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Preloads the template's images so the print snapshot isn't missing a logo or background. */
function preload(urls: string[], timeoutMs = 2500) {
  const loads = urls.filter(Boolean).map(
    (u) =>
      new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = img.onerror = () => resolve();
        img.src = u;
      }),
  );
  return Promise.race([Promise.all(loads).then(() => undefined), wait(timeoutMs)]);
}

/**
 * A print sheet for tickets: `print(template, tickets)` waits for the ticket fonts and images, renders every ticket at
 * true size into `#ticket-print-root` and opens the browser's print dialog ("Save as PDF" gives a PDF).
 * Render `sheet` anywhere in the page.
 */
export function usePrintSheet() {
  const [job, setJob] = useState<Job | null>(null);
  const [preparing, setPreparing] = useState(false);

  useEffect(() => {
    const done = () => setJob(null);
    window.addEventListener('afterprint', done);
    return () => window.removeEventListener('afterprint', done);
  }, []);

  const print = useCallback(async (template: Tpl, tickets: PrintableTicket[]) => {
    if (!tickets.length) return;
    setPreparing(true);
    try {
      await Promise.all([loadTicketFonts([template.font]), preload([template.logoUrl ?? '', template.backgroundImageUrl ?? ''])]);
      // Render the sheet synchronously so the print dialog captures it.
      flushSync(() => setJob({ template, tickets }));
      // One frame for layout (fonts are already loaded, so this is cheap).
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    } finally {
      setPreparing(false);
    }
    window.print();
  }, []);

  let sheet = null;
  if (job) {
    const spec = specFor(job.template);
    const pages: PrintableTicket[][] = [];
    job.tickets.forEach((t, i) => {
      if (i % spec.perPage === 0) pages.push([]);
      pages[pages.length - 1]!.push(t);
    });
    sheet = createPortal(
      <div id={PRINT_ROOT_ID} data-tickets={job.tickets.length}>
        <style>{ticketPrintCss(spec, PRINT_ROOT_ID)}</style>
        {pages.map((page, i) => (
          <div key={i} className="tp-page">
            {page.map((t) => (
              <div key={t.code} className="tp-cut">
                <PrintTicket template={job.template} ticket={t} />
              </div>
            ))}
          </div>
        ))}
      </div>,
      document.body,
    );
  }
  return { print, sheet, preparing, active: !!job };
}
