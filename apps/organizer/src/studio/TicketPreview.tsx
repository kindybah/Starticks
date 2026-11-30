import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { PrintableTicket, TicketTemplate, TicketTemplateInput } from '@starticks/shared';
import { MM_TO_PX, TicketFace } from '@starticks/ui/ticket';
import { specFor } from './lib';
import { t } from '../i18n';

export function TicketQr({ value, fg = '#000000', bg = '#FFFFFF' }: { value: string; fg?: string; bg?: string }) {
  // Level M survives smudges and folds; the SVG scales crisply to any print size.
  return <QRCodeSVG value={value} level="M" marginSize={0} fgColor={fg} bgColor={bg} title={t('ticketPreview.ticketQrCodeValue', { value })} style={{ width: '100%', height: '100%', display: 'block' }} />;
}

/** QR renderer for TicketFace: draws in the colours the design asks for (white frame or transparent). */
export const qrFor = (value: string) => (c: { fg: string; bg: string }) => <TicketQr value={value} fg={c.fg} bg={c.bg} />;

/** A ticket at true size (for printing). */
export function PrintTicket({ template, ticket }: { template: TicketTemplate | TicketTemplateInput; ticket: PrintableTicket }) {
  const spec = specFor(template);
  return <TicketFace template={template} ticket={ticket} qr={qrFor(ticket.code)} widthMm={spec.widthMm} heightMm={spec.heightMm} />;
}

/** A ticket scaled to fit its container's width (capped at true size). */
export function TicketPreview({
  template,
  ticket,
  maxScale = 1,
  maxHeight,
  shadow = true,
}: {
  template: TicketTemplate | TicketTemplateInput;
  ticket: PrintableTicket;
  maxScale?: number;
  maxHeight?: number;
  shadow?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const spec = specFor(template);
  const natural = spec.widthMm * MM_TO_PX;
  let scale = width ? Math.min(maxScale, width / natural) : 0;
  if (maxHeight && scale) scale = Math.min(scale, maxHeight / (spec.heightMm * MM_TO_PX));
  return (
    <div ref={ref} className="tprev">
      {scale > 0 && (
        <div className={shadow ? 'tprev__paper' : undefined} style={{ width: natural * scale }}>
          <TicketFace template={template} ticket={ticket} qr={qrFor(ticket.code)} widthMm={spec.widthMm} heightMm={spec.heightMm} scale={scale} />
        </div>
      )}
    </div>
  );
}
