/**
 * Printable ticket faces for the Starticks print studio.
 *
 * Dependency-free on purpose (packages/ui has no runtime deps): the template / ticket types below are
 * structural mirrors of `TicketTemplate` and `PrintableTicket` in @starticks/shared, the caller passes the
 * physical size (from TICKET_SIZE_SPECS) and renders the QR code itself (e.g. qrcode.react's QRCodeSVG).
 *
 * Everything is sized in millimetres / points with inline styles, so a ticket prints at true size and looks
 * the same in the organizer app, the customer web app and a PDF.
 */
import type { CSSProperties, ReactNode } from 'react';

export type TicketLayoutName = 'classic' | 'stub' | 'minimal' | 'festival' | 'thermal' | 'badge';
export type TicketFontName = 'jakarta' | 'serif' | 'mono' | 'condensed' | 'display' | 'rounded' | 'elegant' | 'grotesk' | 'typewriter';

export interface TicketFaceTemplate {
  name?: string;
  layout: TicketLayoutName;
  font: TicketFontName;
  colors: { background: string; text: string; accent: string; muted: string };
  logoUrl?: string;
  backgroundImageUrl?: string;
  qrPosition?: 'right' | 'left';
  fields: { venue: boolean; date: boolean; price: boolean; holder: boolean; tier: boolean; orderId: boolean; organizer: boolean; terms: boolean };
  terms?: string;
  /** Advanced design options (mirrors TicketDesign in @starticks/shared). Absent = classic rendering. */
  design?: TicketFaceDesign;
}

/** Structural mirror of TicketDesign (packages/shared/src/tickets.ts); this package doesn't depend on shared. */
export interface TicketFaceDesign {
  background?: { type?: 'solid' | 'gradient' | 'image'; color2?: string; angle?: number; pattern?: 'none' | 'dots' | 'grid' | 'lines' | 'waves' | 'confetti' | 'halftone' | 'topo'; patternOpacity?: number; imageOpacity?: number; overlay?: number };
  radius?: number;
  border?: 'none' | 'solid' | 'dashed' | 'double';
  borderColor?: string;
  perforation?: boolean;
  titleScale?: number;
  titleWeight?: 'regular' | 'bold' | 'black';
  uppercaseTitle?: boolean;
  align?: 'left' | 'center';
  logoSize?: 's' | 'm' | 'l';
  logoPosition?: 'top-left' | 'top-right' | 'center';
  qr?: { size?: 's' | 'm' | 'l'; frame?: boolean; showCode?: boolean; barcode?: boolean };
  badge?: { text?: string; color?: string };
  customLines?: { label: string; value: string }[];
  numbering?: boolean;
  watermark?: string;
  sheen?: boolean;
  admitText?: string;
}

export interface TicketFaceData {
  code: string;
  orderId: string;
  holderName: string;
  tierName: string;
  price: number;
  currency: string;
  eventTitle: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  venue?: string;
  city?: string;
  online?: boolean;
  organizerName: string;
}

export interface TicketPrintSpec {
  widthMm: number;
  heightMm: number;
  perPage: number;
  pageCss: string;
}

export const FONT_STACKS: Record<TicketFontName, string> = {
  jakarta: "'Plus Jakarta Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  serif: "'Fraunces', 'Iowan Old Style', 'Palatino Linotype', Georgia, 'Times New Roman', serif",
  mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, 'Courier New', monospace",
  condensed: "'Oswald', 'Roboto Condensed', 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif",
  display: "'Bricolage Grotesque', 'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif",
  rounded: "'Nunito', 'Varela Round', ui-rounded, system-ui, sans-serif",
  elegant: "'Playfair Display', 'Fraunces', Georgia, serif",
  grotesk: "'Space Grotesk', 'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif",
  typewriter: "'Courier Prime', 'Courier New', ui-monospace, monospace",
};
const MONO = FONT_STACKS.mono;
export const MM_TO_PX = 96 / 25.4;

/** "ABCDEFGHJK" → "ABCD-EFGH-JK": easier to read aloud at the door. */
export function formatTicketCode(code: string) {
  return (code.match(/.{1,4}/g) ?? [code]).join('-');
}

function safeTz(tz: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}
function fmt(iso: string, tz: string, o: Intl.DateTimeFormatOptions) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-US', { timeZone: safeTz(tz), ...o });
}
const dayLong = (t: TicketFaceData) => fmt(t.startsAt, t.timezone, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const timeRange = (t: TicketFaceData) =>
  `${fmt(t.startsAt, t.timezone, { hour: 'numeric', minute: '2-digit' })} – ${fmt(t.endsAt, t.timezone, { hour: 'numeric', minute: '2-digit' })}`;
const monthShort = (t: TicketFaceData) => fmt(t.startsAt, t.timezone, { month: 'short' }).toUpperCase();
const dayNum = (t: TicketFaceData) => fmt(t.startsAt, t.timezone, { day: 'numeric' });
const weekday = (t: TicketFaceData) => fmt(t.startsAt, t.timezone, { weekday: 'long' });
function price(t: TicketFaceData) {
  if (t.price === 0) return 'Free';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: t.currency, minimumFractionDigits: t.price % 100 ? 2 : 0 }).format(t.price / 100);
  } catch {
    return `${(t.price / 100).toFixed(2)} ${t.currency}`;
  }
}
const place = (t: TicketFaceData) => (t.online ? 'Online event' : [t.venue, t.city].filter(Boolean).join(' · '));

const clamp = (lines: number): CSSProperties => ({
  display: '-webkit-box',
  WebkitLineClamp: lines,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
});

/** Hex → rgba, for overlays that keep text readable over a background photo. */
function rgba(hex: string, a: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return `rgba(0,0,0,${a})`;
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

interface Ctx {
  t: TicketFaceTemplate;
  d: TicketFaceData;
  qr: ReactNode;
  w: number;
  h: number;
  wide: boolean;
}

/* ------------------------------------------------------------------ shared pieces */

function QrBlock({ qr, size, code, color, label = true, frame = '#fff', radius = 2 }: { qr: ReactNode; size: number; code: string; color: string; label?: boolean; frame?: string; radius?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.6mm', flex: 'none' }}>
      {/* QR always sits on white with a quiet zone so scanners read it on any template colour. */}
      <div style={{ width: `${size}mm`, height: `${size}mm`, padding: `${size * 0.07}mm`, background: frame, borderRadius: `${radius}mm`, boxSizing: 'border-box', lineHeight: 0 }}>
        <div style={{ width: '100%', height: '100%' }}>{qr}</div>
      </div>
      {label && (
        <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: `${Math.max(6.5, Math.min(10, size * 0.27))}pt`, letterSpacing: '0.06em', color, whiteSpace: 'nowrap' }}>
          {formatTicketCode(code)}
        </div>
      )}
    </div>
  );
}

function Logo({ t, d, color, height = 7, brand = true }: { t: TicketFaceTemplate; d: TicketFaceData; color: string; height?: number; brand?: boolean }) {
  if (t.logoUrl) return <img src={t.logoUrl} alt="" style={{ height: `${height}mm`, maxWidth: `${height * 5}mm`, objectFit: 'contain', objectPosition: 'left center', display: 'block' }} />;
  if (!brand) return null;
  return (
    <div style={{ fontWeight: 800, fontSize: `${height * 1.45}pt`, letterSpacing: '-0.01em', color, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
      {t.fields.organizer ? d.organizerName : 'starticks'}
    </div>
  );
}

function Meta({ label, value, labelColor, valueColor, size = 9, mono }: { label: string; value: ReactNode; labelColor: string; valueColor: string; size?: number; mono?: boolean }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: `${size * 0.64}pt`, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: labelColor, marginBottom: '0.6mm' }}>{label}</div>
      <div style={{ fontSize: `${size}pt`, fontWeight: 700, color: valueColor, lineHeight: 1.2, fontFamily: mono ? MONO : undefined, ...clamp(2) }}>{value}</div>
    </div>
  );
}

/** The rows a template chose to show, in a sensible reading order. */
function metaRows(c: Ctx) {
  const { t, d } = c;
  const rows: { key: string; label: string; value: string; mono?: boolean }[] = [];
  if (t.fields.date) {
    rows.push({ key: 'date', label: 'Date', value: dayLong(d) });
    rows.push({ key: 'time', label: 'Time', value: timeRange(d) });
  }
  if (t.fields.venue) rows.push({ key: 'venue', label: d.online ? 'Where' : 'Venue', value: place(d) || '—' });
  if (t.fields.tier) rows.push({ key: 'tier', label: 'Ticket', value: d.tierName });
  if (t.fields.holder) rows.push({ key: 'holder', label: 'Name', value: d.holderName });
  if (t.fields.price) rows.push({ key: 'price', label: 'Price', value: price(d) });
  if (t.fields.orderId) rows.push({ key: 'order', label: 'Order', value: `#${d.orderId.toUpperCase()}`, mono: true });
  return rows;
}

function bgStyle(t: TicketFaceTemplate, strength = 0.82): CSSProperties {
  if (!t.backgroundImageUrl) return { background: t.colors.background };
  const o = rgba(t.colors.background, strength);
  return {
    backgroundColor: t.colors.background,
    backgroundImage: `linear-gradient(${o}, ${o}), url("${t.backgroundImageUrl}")`,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
  };
}

/** Cuts two semicircular notches (top + bottom) at `x` so the stub reads as a real tear-off. */
function notchMask(x: string, r = 3): CSSProperties {
  const m = `radial-gradient(circle at ${x} 0, transparent ${r}mm, #000 ${r + 0.1}mm) top / 100% 51% no-repeat, radial-gradient(circle at ${x} 100%, transparent ${r}mm, #000 ${r + 0.1}mm) bottom / 100% 51% no-repeat`;
  return { WebkitMask: m, mask: m };
}

function Terms({ c, color, size = 6 }: { c: Ctx; color: string; size?: number }) {
  if (!c.t.fields.terms || !c.t.terms) return null;
  return <div style={{ fontSize: `${size}pt`, lineHeight: 1.35, color, ...clamp(3) }}>{c.t.terms}</div>;
}

/* ------------------------------------------------------------------ layouts */

function Classic(c: Ctx) {
  const { t, d, qr, w, h, wide } = c;
  const C = t.colors;
  const stubW = wide ? Math.min(58, w * 0.3) : 0;
  const rows = metaRows(c).filter((r) => r.key !== 'order');
  const qrSize = wide ? Math.min(stubW - 14, h - 26) : Math.min(w * 0.42, h * 0.32);
  const flip = t.qrPosition === 'left';
  const stub = (
    <div
      style={{
        width: wide ? `${stubW}mm` : '100%',
        flex: 'none',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '2.4mm',
        padding: '5mm 4mm',
        boxSizing: 'border-box',
        borderLeft: wide && !flip ? `0.5mm dashed ${rgba(C.muted, 0.7)}` : undefined,
        borderRight: wide && flip ? `0.5mm dashed ${rgba(C.muted, 0.7)}` : undefined,
        borderTop: wide ? undefined : `0.5mm dashed ${rgba(C.muted, 0.7)}`,
      }}
    >
      <div style={{ fontSize: '6.5pt', fontWeight: 800, letterSpacing: '0.3em', color: C.accent }}>ADMIT ONE</div>
      <QrBlock qr={qr} size={qrSize} code={d.code} color={C.text} />
      {t.fields.orderId && <div style={{ fontFamily: MONO, fontSize: '6pt', color: C.muted }}>ORDER #{d.orderId.toUpperCase()}</div>}
    </div>
  );
  return (
    <div style={{ position: 'relative', display: 'flex', flexDirection: wide ? (flip ? 'row-reverse' : 'row') : 'column', width: '100%', height: '100%', ...bgStyle(t), ...(wide ? notchMask(flip ? `${stubW}mm` : `calc(100% - ${stubW}mm)`) : {}) }}>
      {/* accent rail */}
      <div style={{ position: 'absolute', [flip ? 'right' : 'left']: 0, top: 0, bottom: 0, width: '2.2mm', background: C.accent }} />
      <div style={{ flex: 1, minWidth: 0, padding: wide ? '6mm 7mm 6mm 9mm' : '7mm 7mm 5mm', display: 'flex', flexDirection: 'column', gap: '3mm', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4mm' }}>
          <Logo t={t} d={d} color={C.text} height={5.5} />
          {t.fields.date && (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '1.5mm', color: C.accent, fontWeight: 800, flex: 'none' }}>
              <span style={{ fontSize: '9pt', letterSpacing: '0.12em' }}>{monthShort(d)}</span>
              <span style={{ fontSize: '20pt', lineHeight: 1 }}>{dayNum(d)}</span>
            </div>
          )}
        </div>
        <div style={{ fontSize: wide ? '19pt' : '17pt', fontWeight: 800, lineHeight: 1.05, letterSpacing: '-0.02em', color: C.text, ...clamp(2) }}>{d.eventTitle}</div>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${wide ? 3 : 2}, minmax(0, 1fr))`, gap: '2.6mm 5mm', marginTop: 'auto' }}>
          {rows.slice(0, wide ? 6 : 6).map((r) => (
            <Meta key={r.key} label={r.label} value={r.value} labelColor={C.muted} valueColor={C.text} size={8.5} />
          ))}
        </div>
        <Terms c={c} color={C.muted} />
      </div>
      {stub}
    </div>
  );
}

function Festival(c: Ctx) {
  const { t, d, qr, w, h, wide } = c;
  const C = t.colors;
  const flip = t.qrPosition === 'left';
  const qrSize = wide ? Math.min(h - 22, 44) : Math.min(w * 0.45, h * 0.3);
  const rows = metaRows(c).filter((r) => r.key !== 'order' && r.key !== 'price');
  return (
    <div style={{ position: 'relative', display: 'flex', flexDirection: wide ? (flip ? 'row-reverse' : 'row') : 'column', width: '100%', height: '100%', ...bgStyle(t, 0.78), overflow: 'hidden' }}>
      {/* diagonal stripe band */}
      <div
        style={{
          position: 'absolute',
          [flip ? 'right' : 'left']: 0,
          top: 0,
          bottom: 0,
          width: '11mm',
          background: `repeating-linear-gradient(135deg, ${C.accent} 0 3mm, ${C.text} 3mm 6mm)`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          [flip ? 'right' : 'left']: '11mm',
          top: 0,
          bottom: 0,
          width: '7mm',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: C.text,
        }}
      >
        <div style={{ transform: 'rotate(-90deg)', whiteSpace: 'nowrap', color: C.background, fontWeight: 800, fontSize: '7pt', letterSpacing: '0.35em' }}>
          {(d.tierName || 'FESTIVAL PASS').toUpperCase()}
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 0, padding: flip ? '6mm 24mm 6mm 6mm' : '6mm 6mm 6mm 24mm', display: 'flex', flexDirection: 'column', gap: '2.4mm', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '3mm' }}>
          <Logo t={t} d={d} color={C.text} height={5} />
          {t.fields.price && (
            <span style={{ background: C.text, color: C.background, fontWeight: 800, fontSize: '8pt', padding: '1mm 2.6mm', borderRadius: '10mm', whiteSpace: 'nowrap' }}>{price(d)}</span>
          )}
        </div>
        <div style={{ fontSize: wide ? '25pt' : '21pt', fontWeight: 700, textTransform: 'uppercase', lineHeight: 0.95, letterSpacing: '0.005em', color: C.text, ...clamp(2) }}>{d.eventTitle}</div>
        {t.fields.date && (
          <div style={{ fontSize: '10pt', fontWeight: 700, color: C.text, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            {weekday(d)} · {dayLong(d)} · <span style={{ background: C.accent, color: '#000', padding: '0 1.4mm' }}>{timeRange(d)}</span>
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2mm 6mm', marginTop: 'auto' }}>
          {rows
            .filter((r) => r.key !== 'date' && r.key !== 'time')
            .map((r) => (
              <Meta key={r.key} label={r.label} value={r.value} labelColor={C.muted} valueColor={C.text} size={8.5} />
            ))}
        </div>
        <Terms c={c} color={C.muted} />
      </div>
      <div style={{ flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1.5mm', padding: wide ? '0 7mm' : '0 0 6mm 24mm' }}>
        <QrBlock qr={qr} size={qrSize} code={d.code} color={C.text} />
        {t.fields.orderId && <div style={{ fontFamily: MONO, fontSize: '6pt', color: C.muted }}>#{d.orderId.toUpperCase()}</div>}
      </div>
    </div>
  );
}

function Minimal(c: Ctx) {
  const { t, d, qr, w, h, wide } = c;
  const C = t.colors;
  const flip = t.qrPosition === 'left';
  const qrSize = wide ? Math.min(h - 26, 42) : Math.min(w * 0.42, h * 0.3);
  const rows = metaRows(c);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', ...bgStyle(t, 0.9), boxSizing: 'border-box', border: `0.25mm solid ${rgba(C.muted, 0.35)}` }}>
      <div style={{ height: '1.6mm', background: C.accent, flex: 'none' }} />
      <div style={{ flex: 1, display: 'flex', flexDirection: wide ? (flip ? 'row-reverse' : 'row') : 'column', gap: '7mm', padding: '6mm 8mm', minHeight: 0 }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2.4mm' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '3mm' }}>
            <Logo t={t} d={d} color={C.text} height={4.5} brand={t.fields.organizer} />
            <span style={{ fontSize: '6.5pt', letterSpacing: '0.3em', fontWeight: 700, color: C.muted }}>TICKET</span>
          </div>
          <div style={{ fontSize: '16pt', fontWeight: 700, lineHeight: 1.1, letterSpacing: '-0.015em', color: C.text, ...clamp(2) }}>{d.eventTitle}</div>
          <div style={{ marginTop: 'auto', display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', columnGap: '6mm' }}>
            {rows.map((r) => (
              <div key={r.key} style={{ display: 'flex', justifyContent: 'space-between', gap: '3mm', padding: '1.2mm 0', borderTop: `0.2mm solid ${rgba(C.muted, 0.3)}`, minWidth: 0 }}>
                <span style={{ fontSize: '6.5pt', color: C.muted, textTransform: 'uppercase', letterSpacing: '0.1em', flex: 'none' }}>{r.label}</span>
                <span style={{ fontSize: '7.5pt', fontWeight: 600, color: C.text, fontFamily: r.mono ? MONO : undefined, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.value}</span>
              </div>
            ))}
          </div>
          <Terms c={c} color={C.muted} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <QrBlock qr={qr} size={qrSize} code={d.code} color={C.text} frame="transparent" />
        </div>
      </div>
    </div>
  );
}

function Stub(c: Ctx) {
  const { t, d, qr, w, h, wide } = c;
  const C = t.colors;
  const flip = t.qrPosition === 'left';
  const stubW = wide ? Math.min(54, w * 0.29) : 0;
  const qrSize = wide ? Math.min(stubW - 16, h - 36) : Math.min(w * 0.4, h * 0.26);
  const rows = metaRows(c).filter((r) => r.key !== 'order');
  const serifTitle = { fontFamily: FONT_STACKS[t.font] };
  return (
    <div style={{ display: 'flex', flexDirection: wide ? (flip ? 'row-reverse' : 'row') : 'column', width: '100%', height: '100%', ...bgStyle(t, 0.88), ...(wide ? notchMask(flip ? `${stubW}mm` : `calc(100% - ${stubW}mm)`, 3.4) : {}) }}>
      {/* main ticket with an engraved double rule */}
      <div style={{ flex: 1, minWidth: 0, padding: '4mm', boxSizing: 'border-box', display: 'flex' }}>
        <div style={{ flex: 1, minWidth: 0, border: `0.5mm solid ${C.accent}`, outline: `0.25mm solid ${C.accent}`, outlineOffset: '-1.6mm', padding: '5mm 6mm', display: 'flex', flexDirection: 'column', gap: '2mm', boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '3mm' }}>
            <Logo t={t} d={d} color={C.text} height={4.5} />
            <span style={{ fontFamily: MONO, fontSize: '7pt', color: C.muted, whiteSpace: 'nowrap' }}>N° {formatTicketCode(d.code)}</span>
          </div>
          <div style={{ textAlign: 'center', fontSize: '6.5pt', letterSpacing: '0.45em', color: C.muted, fontWeight: 700 }}>★ ADMIT ONE ★</div>
          <div style={{ ...serifTitle, textAlign: 'center', fontSize: wide ? '19pt' : '17pt', fontWeight: 700, lineHeight: 1.08, color: C.text, ...clamp(2) }}>{d.eventTitle}</div>
          <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: '1.5mm 6mm', marginTop: 'auto' }}>
            {rows.map((r) => (
              <Meta key={r.key} label={r.label} value={r.value} labelColor={C.muted} valueColor={C.text} size={8} />
            ))}
          </div>
          <Terms c={c} color={C.muted} size={5.8} />
        </div>
      </div>
      {/* tear-off stub */}
      <div
        style={{
          width: wide ? `${stubW}mm` : '100%',
          flex: 'none',
          boxSizing: 'border-box',
          padding: '5mm 4mm',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '2mm',
          backgroundImage: wide
            ? `linear-gradient(${C.muted} 50%, transparent 0)`
            : `linear-gradient(90deg, ${C.muted} 50%, transparent 0)`,
          backgroundSize: wide ? '0.5mm 2.4mm' : '2.4mm 0.5mm',
          backgroundRepeat: wide ? 'repeat-y' : 'repeat-x',
          backgroundPosition: wide ? (flip ? 'right top' : 'left top') : 'left top',
        }}
      >
        <div style={{ ...serifTitle, fontSize: '8pt', fontWeight: 700, color: C.text, textAlign: 'center', ...clamp(2) }}>{d.eventTitle}</div>
        {t.fields.date && <div style={{ fontSize: '6.5pt', color: C.muted, textAlign: 'center' }}>{dayLong(d)}</div>}
        <QrBlock qr={qr} size={qrSize} code={d.code} color={C.text} />
        {t.fields.tier && <div style={{ fontSize: '6.5pt', fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: C.accent }}>{d.tierName}</div>}
      </div>
    </div>
  );
}

function Thermal(c: Ctx) {
  const { t, d, qr, w, h } = c;
  const C = t.colors;
  const dash = <div style={{ borderTop: `0.35mm dashed ${C.text}`, margin: '1.6mm 0' }} />;
  const qrSize = Math.min(w - 22, h * 0.36);
  const line = (k: string, v: string) => (
    <div key={k} style={{ display: 'flex', alignItems: 'baseline', gap: '1mm', fontSize: '7pt', lineHeight: 1.45 }}>
      <span style={{ textTransform: 'uppercase', flex: 'none' }}>{k}</span>
      <span style={{ flex: 1, borderBottom: `0.3mm dotted ${C.muted}`, transform: 'translateY(-0.8mm)' }} />
      <span style={{ fontWeight: 700, textAlign: 'right', maxWidth: '64%', ...clamp(2) }}>{v}</span>
    </div>
  );
  return (
    <div style={{ width: '100%', height: '100%', ...bgStyle(t, 0.94), color: C.text, padding: '4mm 4.5mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', fontFamily: FONT_STACKS[t.font] }}>
      <div style={{ textAlign: 'center' }}>
        {t.logoUrl ? (
          <img src={t.logoUrl} alt="" style={{ height: '8mm', maxWidth: '60%', objectFit: 'contain', margin: '0 auto 1mm', display: 'block', filter: 'grayscale(1) contrast(1.4)' }} />
        ) : (
          <div style={{ fontWeight: 800, fontSize: '10pt' }}>{t.fields.organizer ? d.organizerName.toUpperCase() : 'STARTICKS'}</div>
        )}
        <div style={{ fontSize: '6.5pt', color: C.muted }}>*** ADMIT ONE ***</div>
      </div>
      {dash}
      <div style={{ fontSize: '10pt', fontWeight: 800, textAlign: 'center', lineHeight: 1.15, ...clamp(3) }}>{d.eventTitle}</div>
      {dash}
      {metaRows(c).map((r) => line(r.label, r.value))}
      {dash}
      <div style={{ display: 'flex', justifyContent: 'center', margin: '1mm 0' }}>
        <QrBlock qr={qr} size={qrSize} code={d.code} color={C.text} radius={0} />
      </div>
      <div style={{ marginTop: 'auto', textAlign: 'center' }}>
        <Terms c={c} color={C.muted} size={5.8} />
        <div style={{ fontSize: '5.8pt', color: C.muted, marginTop: '1mm' }}>Ticketing by starticks.com</div>
      </div>
    </div>
  );
}

function Badge(c: Ctx) {
  const { t, d, qr, w, h } = c;
  const C = t.colors;
  const landscape = w / h > 1.15;
  const qrSize = landscape ? Math.min(h * 0.42, w * 0.28) : Math.min(w * 0.36, h * 0.24);
  const holder = t.fields.holder ? d.holderName : d.tierName;
  const [first, ...rest] = holder.split(' ');
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', ...bgStyle(t, 0.9), overflow: 'hidden', borderRadius: '3mm', boxSizing: 'border-box', border: `0.25mm solid ${rgba(C.muted, 0.35)}` }}>
      <div style={{ position: 'relative', background: C.accent, padding: '3.5mm 5mm 3mm', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '3mm', flex: 'none' }}>
        {/* lanyard slot */}
        <div style={{ position: 'absolute', left: '50%', top: '1.6mm', transform: 'translateX(-50%)', width: '14mm', height: '2.6mm', borderRadius: '2mm', background: '#fff', boxShadow: 'inset 0 0 0 0.3mm rgba(0,0,0,0.25)' }} />
        <div style={{ minWidth: 0, marginTop: '2mm' }}>
          <Logo t={t} d={d} color="#000" height={4} />
        </div>
        {t.fields.date && <div style={{ marginTop: '2mm', fontSize: '7pt', fontWeight: 800, color: '#000', whiteSpace: 'nowrap' }}>{dayLong(d)}</div>}
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: landscape ? (t.qrPosition === 'left' ? 'row-reverse' : 'row') : 'column', gap: '4mm', padding: '4mm 5mm' }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '1.4mm' }}>
          <div style={{ fontSize: '21pt', fontWeight: 800, lineHeight: 0.98, letterSpacing: '-0.02em', color: C.text, ...clamp(1) }}>{first}</div>
          {rest.length > 0 && <div style={{ fontSize: '12pt', fontWeight: 700, color: C.text, ...clamp(1) }}>{rest.join(' ')}</div>}
          {t.fields.tier && (
            <span style={{ alignSelf: 'flex-start', marginTop: '1mm', background: C.text, color: C.background, fontSize: '7pt', fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', padding: '0.9mm 2.4mm', borderRadius: '10mm' }}>
              {d.tierName}
            </span>
          )}
          <div style={{ marginTop: 'auto', fontSize: '7.5pt', fontWeight: 700, color: C.text, ...clamp(2) }}>{d.eventTitle}</div>
          {t.fields.venue && <div style={{ fontSize: '6.5pt', color: C.muted, ...clamp(1) }}>{place(d)}</div>}
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <QrBlock qr={qr} size={qrSize} code={d.code} color={C.text} />
        </div>
      </div>
    </div>
  );
}

const LAYOUTS: Record<TicketLayoutName, (c: Ctx) => ReactNode> = {
  classic: Classic,
  festival: Festival,
  minimal: Minimal,
  stub: Stub,
  thermal: Thermal,
  badge: Badge,
};

/**
 * One ticket at true physical size. `scale` shrinks it for on-screen previews (layout stays in mm);
 * printing should use scale 1.
 */
export function TicketFace({
  template,
  ticket,
  qr,
  widthMm,
  heightMm,
  scale = 1,
  className,
}: {
  template: TicketFaceTemplate;
  ticket: TicketFaceData;
  qr: ReactNode;
  widthMm: number;
  heightMm: number;
  scale?: number;
  className?: string;
}) {
  const ctx: Ctx = { t: template, d: ticket, qr, w: widthMm, h: heightMm, wide: widthMm / heightMm >= 1.75 };
  const Layout = LAYOUTS[template.layout] ?? Classic;
  const face = (
    <div
      className={className}
      data-ticket-code={ticket.code}
      style={{
        width: `${widthMm}mm`,
        height: `${heightMm}mm`,
        position: 'relative',
        overflow: 'hidden',
        fontFamily: FONT_STACKS[template.font] ?? FONT_STACKS.jakarta,
        color: template.colors.text,
        boxSizing: 'border-box',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
        breakInside: 'avoid',
        // Condensed faces read better a touch wider-tracked.
        letterSpacing: template.font === 'condensed' ? '0.01em' : undefined,
      }}
    >
      <Layout {...ctx} />
    </div>
  );
  if (scale === 1) return face;
  const px = (mm: number) => mm * MM_TO_PX * scale;
  return (
    <div style={{ width: px(widthMm), height: px(heightMm), position: 'relative', flex: 'none' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, transform: `scale(${scale})`, transformOrigin: '0 0' }}>{face}</div>
    </div>
  );
}

/**
 * Print CSS for a sheet of tickets rendered into `#ticket-print-root` (a direct child of <body>):
 * hides the app, sizes the page and lays tickets out one-up (ticket/thermal/badge) or three-up (A4/Letter).
 */
export function ticketPrintCss(spec: TicketPrintSpec, rootId = 'ticket-print-root') {
  const multi = spec.perPage > 1;
  return `
#${rootId} { display: none; }
@page { size: ${spec.pageCss}; margin: ${multi ? '10mm' : '0'}; }
@media print {
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  body > *:not(#${rootId}) { display: none !important; }
  #${rootId} { display: block !important; }
  #${rootId} * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  #${rootId} .tp-page {
    display: flex; flex-direction: column; align-items: center;
    justify-content: ${multi ? 'flex-start' : 'center'};
    gap: ${multi ? '6mm' : '0'};
    ${multi ? '' : `width: 100vw; height: 100vh; overflow: hidden;`}
    break-after: page; page-break-after: always;
  }
  #${rootId} .tp-page:last-child { break-after: auto; page-break-after: auto; }
  #${rootId} .tp-cut { outline: ${multi ? '0.2mm dashed #bbb' : 'none'}; outline-offset: 2mm; }
}`;
}
