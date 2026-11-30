/**
 * Printable ticket faces for the Starticks print studio.
 *
 * Nearly dependency-free (only @starticks/shared's currency helpers, for prices): the template / ticket types below are
 * structural mirrors of `TicketTemplate` and `PrintableTicket` in @starticks/shared, the caller passes the
 * physical size (from TICKET_SIZE_SPECS) and renders the QR code itself (e.g. qrcode.react's QRCodeSVG).
 *
 * Everything is sized in millimetres / points with inline styles, so a ticket prints at true size and looks
 * the same in the organizer app, the customer web app and a PDF. Patterns and barcodes are inline SVG so they
 * stay crisp in print.
 *
 * A template without `design` renders exactly as it always has ("legacy" mode); with `design` every advanced
 * option (gradients, patterns, borders, QR framing, barcode, badge, numbering, watermark, sheen …) applies.
 */
import { useId, type CSSProperties, type ReactNode } from 'react';
import { currencyDecimals, fromMinor } from '@starticks/shared';

export type TicketLayoutName = 'classic' | 'stub' | 'minimal' | 'festival' | 'thermal' | 'badge';
export type TicketFontName = 'jakarta' | 'serif' | 'mono' | 'condensed' | 'display' | 'rounded' | 'elegant' | 'grotesk' | 'typewriter';
export type TicketPatternName = 'none' | 'dots' | 'grid' | 'lines' | 'waves' | 'confetti' | 'halftone' | 'topo';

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
  background?: { type?: 'solid' | 'gradient' | 'image'; color2?: string; angle?: number; pattern?: TicketPatternName; patternOpacity?: number; imageOpacity?: number; overlay?: number };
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
  /** Printed (physical) ticket from a print batch, and its number in that batch (1-based). */
  physical?: boolean;
  serial?: number;
}

export interface TicketPrintSpec {
  widthMm: number;
  heightMm: number;
  perPage: number;
  pageCss: string;
}

/**
 * The QR code is rendered by the caller. Pass a node (always printed dark-on-white), or a function that
 * receives the colours to draw with: when a design turns the white QR frame off, modules are drawn in the
 * template's text colour on a transparent background.
 */
export type TicketQrRender = ReactNode | ((colors: { fg: string; bg: string }) => ReactNode);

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
/** The web font family behind each ticket font (first entry of its stack). */
export const FONT_FAMILIES: Record<TicketFontName, string> = {
  jakarta: 'Plus Jakarta Sans',
  serif: 'Fraunces',
  mono: 'JetBrains Mono',
  condensed: 'Oswald',
  display: 'Bricolage Grotesque',
  rounded: 'Nunito',
  elegant: 'Playfair Display',
  grotesk: 'Space Grotesk',
  typewriter: 'Courier Prime',
};
const MONO = FONT_STACKS.mono;
export const MM_TO_PX = 96 / 25.4;

/* ------------------------------------------------------------------ fonts */

/** One stylesheet with every ticket typeface (variable weight ranges, so "black" titles render properly). */
export const TICKET_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&family=Courier+Prime:wght@400;700&family=Fraunces:opsz,wght@9..144,400..900&family=JetBrains+Mono:wght@400..800&family=Nunito:wght@400..900&family=Oswald:wght@400..700&family=Playfair+Display:wght@400..900&family=Plus+Jakarta+Sans:wght@400..800&family=Space+Grotesk:wght@400..700&display=swap';

let fontLink: Promise<void> | null = null;
/** Adds the ticket font stylesheet to <head> once (no-op outside the browser). */
export function ensureTicketFonts(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (fontLink) return fontLink;
  const existing = document.querySelector<HTMLLinkElement>('link[data-ticket-fonts]');
  if (existing)
    return (fontLink = existing.sheet
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          existing.addEventListener('load', () => resolve(), { once: true });
          existing.addEventListener('error', () => resolve(), { once: true });
        }));
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = TICKET_FONTS_HREF;
  link.dataset.ticketFonts = '';
  fontLink = new Promise<void>((resolve) => {
    link.onload = () => resolve();
    // Blocked or offline: the fallback stacks take over.
    link.onerror = () => resolve();
  });
  document.head.appendChild(link);
  return fontLink;
}

/**
 * Resolves once the given ticket fonts are ready to paint (or after `timeoutMs` if the font host is slow or blocked).
 * Await this before `window.print()` so the print snapshot uses the real typefaces.
 */
export async function loadTicketFonts(fonts: TicketFontName[] = Object.keys(FONT_FAMILIES) as TicketFontName[], timeoutMs = 2500): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const work = (async () => {
    await ensureTicketFonts();
    const fams = [...new Set(fonts.map((f) => FONT_FAMILIES[f] ?? FONT_FAMILIES.jakarta)), 'JetBrains Mono'];
    await Promise.all(fams.flatMap((f) => [400, 700, 800].map((w) => document.fonts.load(`${w} 16px "${f}"`).catch(() => []))));
    await document.fonts.ready;
  })();
  await Promise.race([work, wait(timeoutMs)]);
}

/* ------------------------------------------------------------------ Code 128 */

/**
 * Code 128 symbol widths (bar, space, bar, space, bar, space), values 0–106, from ISO/IEC 15417 table 1.
 * 103/104/105 are Start A/B/C; 106 is Stop (7 elements, 13 modules).
 */
export const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
] as const;

/**
 * Encodes printable ASCII (32–126) as Code 128 code set B.
 * Returns the symbol values (Start B, data, checksum, Stop) and the module widths of the whole symbol.
 */
export function encodeCode128B(text: string): { values: number[]; widths: number[]; modules: number } {
  const data = [...text].map((ch) => {
    const c = ch.charCodeAt(0);
    return c >= 32 && c <= 126 ? c - 32 : 31; // unsupported → "?"
  });
  let sum = 104;
  data.forEach((v, i) => (sum += v * (i + 1)));
  const values = [104, ...data, sum % 103, 106];
  const widths = values.flatMap((v) => [...CODE128_PATTERNS[v]!].map(Number));
  return { values, widths, modules: widths.reduce((a, b) => a + b, 0) };
}

/** A Code 128-B barcode as SVG (dark bars on a white quiet zone so laser scanners read it on any template). */
export function Code128({ value, widthMm, heightMm, color = '#000', title }: { value: string; widthMm: number; heightMm: number; color?: string; title?: string }) {
  const { widths, modules } = encodeCode128B(value);
  const quiet = 10;
  const total = modules + quiet * 2;
  const bars: ReactNode[] = [];
  let x = quiet;
  widths.forEach((w, i) => {
    if (i % 2 === 0) bars.push(<rect key={i} x={x} y={0} width={w} height={1} />);
    x += w;
  });
  return (
    <svg
      role="img"
      aria-label={title ?? `Barcode ${value}`}
      data-barcode={value}
      viewBox={`0 0 ${total} 1`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      style={{ width: `${widthMm}mm`, height: `${heightMm}mm`, display: 'block', background: '#fff' }}
    >
      <g fill={color}>{bars}</g>
    </svg>
  );
}

/* ------------------------------------------------------------------ formatting */

/** "ABCDEFGHJK" → "ABCD-EFGH-JK": easier to read aloud at the door. */
export function formatTicketCode(code: string) {
  return (code.match(/.{1,4}/g) ?? [code]).join('-');
}
/** 7 → "No. 0007". */
export const formatSerial = (n: number) => `No. ${String(n).padStart(4, '0')}`;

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
  // Stored in the currency's minor unit: 2 decimals for USD/EUR, whole units for GNF/XOF/JPY, 3 for KWD.
  const d = currencyDecimals(t.currency);
  const major = fromMinor(t.price, t.currency);
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: t.currency, minimumFractionDigits: Number.isInteger(major) ? 0 : d, maximumFractionDigits: d }).format(major);
  } catch {
    return `${major.toFixed(d)} ${t.currency}`;
  }
}
const place = (t: TicketFaceData) => (t.online ? 'Online event' : [t.venue, t.city].filter(Boolean).join(' · '));

/** In stacked (portrait) mode the details area gives way first, so the QR is never pushed off the ticket. */
const yields = (wide: boolean): CSSProperties => (wide ? {} : { flex: '1 1 0', minHeight: 0, overflow: 'hidden' });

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
/** WCAG relative luminance of a #RRGGBB colour (0 = black, 1 = white). */
export function luminance(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 0;
  const n = parseInt(m[1]!, 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}
/** WCAG contrast ratio between two hex colours (1–21). */
export function contrastRatio(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}
/** Black or white, whichever reads better on `bg`. */
export const inkOn = (bg: string) => (contrastRatio(bg, '#000000') >= contrastRatio(bg, '#FFFFFF') ? '#000000' : '#FFFFFF');

/* ------------------------------------------------------------------ design resolution */

interface Resolved {
  legacy: boolean;
  bgType: 'solid' | 'gradient' | 'image';
  color2?: string;
  angle: number;
  pattern: TicketPatternName;
  patternOpacity: number;
  imageOpacity: number;
  overlay: number;
  radiusMm: number;
  border: 'none' | 'solid' | 'dashed' | 'double';
  borderColor?: string;
  perforation: boolean;
  titleScale: number;
  titleWeight: 'regular' | 'bold' | 'black';
  uppercaseTitle: boolean;
  center: boolean;
  logoScale: number;
  logoPosition: 'top-left' | 'top-right' | 'center';
  qrScale: number;
  /** undefined in legacy mode: each layout keeps its historic frame. */
  qrFrame?: boolean;
  showCode: boolean;
  barcode: boolean;
  badgeText: string;
  badgeColor?: string;
  customLines: { label: string; value: string }[];
  numbering: boolean;
  watermark: string;
  sheen: boolean;
  admitText: string;
}

const SCALE = { s: 0.8, m: 1, l: 1.16 } as const;
const LOGO_SCALE = { s: 0.75, m: 1, l: 1.45 } as const;

function resolveDesign(d: TicketFaceDesign | undefined): Resolved {
  const b = d?.background ?? {};
  const q = d?.qr ?? {};
  const legacy = !d;
  return {
    legacy,
    bgType: b.type ?? 'solid',
    color2: b.color2,
    angle: b.angle ?? 135,
    pattern: b.pattern ?? 'none',
    patternOpacity: b.patternOpacity ?? 0.12,
    imageOpacity: b.imageOpacity ?? 0.35,
    overlay: b.overlay ?? 0.2,
    // radius is stored in CSS px (0–32); tickets are laid out in mm.
    radiusMm: legacy ? 0 : ((d.radius ?? 12) * 25.4) / 96,
    border: d?.border ?? 'none',
    borderColor: d?.borderColor,
    perforation: d?.perforation ?? true,
    titleScale: d?.titleScale ?? 1,
    titleWeight: d?.titleWeight ?? 'bold',
    uppercaseTitle: d?.uppercaseTitle ?? false,
    center: d?.align === 'center',
    logoScale: LOGO_SCALE[d?.logoSize ?? 'm'] ?? 1,
    logoPosition: d?.logoPosition ?? 'top-left',
    qrScale: SCALE[q.size ?? 'm'] ?? 1,
    qrFrame: legacy ? undefined : (q.frame ?? true),
    showCode: q.showCode ?? true,
    barcode: !legacy && !!q.barcode,
    badgeText: (d?.badge?.text ?? '').trim(),
    badgeColor: d?.badge?.color,
    customLines: (d?.customLines ?? []).filter((l) => l.label.trim() || l.value.trim()).slice(0, 3),
    numbering: !!d?.numbering,
    watermark: (d?.watermark ?? '').trim(),
    sheen: !!d?.sheen,
    admitText: legacy ? 'Admit one' : (d.admitText ?? 'Admit one').trim(),
  };
}

interface Ctx {
  t: TicketFaceTemplate;
  d: TicketFaceData;
  qr: (colors: { fg: string; bg: string }) => ReactNode;
  w: number;
  h: number;
  wide: boolean;
  /** Landscape but not ticket-long (e.g. a 4 × 3 in badge): designed templates still use the side-by-side layout. */
  compact: boolean;
  rd: Resolved;
  uid: string;
}

/* ------------------------------------------------------------------ shared pieces */

/** QR size after the design's S/M/L choice, making room for a barcode, capped at what the layout can fit. */
function qrFit(c: Ctx, base: number, max: number) {
  let s = base * c.rd.qrScale;
  if (c.rd.barcode) s -= 9;
  if (!c.rd.showCode && !c.rd.legacy) s += 3;
  return Math.max(14, Math.min(s, max));
}

function QrBlock({ c, size, color, frame = '#fff', radius = 2, maxW, label = true }: { c: Ctx; size: number; color: string; frame?: string; radius?: number; maxW?: number; label?: boolean }) {
  const { rd, d } = c;
  // Legacy: each layout's historic frame. Designed: a white quiet-zone frame unless the design turns it off.
  const framed = rd.legacy ? true : rd.qrFrame;
  const frameBg = rd.legacy ? frame : framed ? '#fff' : 'transparent';
  const colors = framed ? { fg: '#000000', bg: '#FFFFFF' } : { fg: c.t.colors.text, bg: 'transparent' };
  const showCode = label && rd.showCode;
  const serial = !rd.legacy && rd.numbering && d.serial ? formatSerial(d.serial) : '';
  const barW = Math.min(maxW ?? size + 12, Math.max(size, 34));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: rd.barcode ? '1.2mm' : '1.6mm', flex: 'none' }}>
      {/* QR sits on white with a quiet zone so scanners read it on any template colour. */}
      <div data-qr-frame={framed ? 'white' : 'none'} style={{ width: `${size}mm`, height: `${size}mm`, padding: `${size * 0.07}mm`, background: frameBg, borderRadius: `${radius}mm`, boxSizing: 'border-box', lineHeight: 0 }}>
        <div style={{ width: '100%', height: '100%' }}>{c.qr(colors)}</div>
      </div>
      {rd.barcode && (
        <div style={{ padding: '0.8mm 1.2mm', background: '#fff', borderRadius: '1mm', lineHeight: 0 }}>
          <Code128 value={d.code} widthMm={barW - 2.4} heightMm={6.5} />
        </div>
      )}
      {showCode && (
        <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: `${Math.max(6.5, Math.min(10, size * 0.27))}pt`, letterSpacing: '0.06em', color, whiteSpace: 'nowrap' }}>
          {formatTicketCode(d.code)}
        </div>
      )}
      {serial && (
        <div data-serial={d.serial} style={{ fontFamily: MONO, fontWeight: 800, fontSize: '7pt', letterSpacing: '0.12em', color, whiteSpace: 'nowrap' }}>
          {serial}
        </div>
      )}
    </div>
  );
}

function Logo({ c, color, height = 7, brand = true, align = 'left' }: { c: Ctx; color: string; height?: number; brand?: boolean; align?: 'left' | 'center' | 'right' }) {
  const { t, d, rd } = c;
  const hgt = height * rd.logoScale;
  if (t.logoUrl)
    return <img src={t.logoUrl} alt="" style={{ height: `${hgt}mm`, maxWidth: `${hgt * 5}mm`, objectFit: 'contain', objectPosition: `${align} center`, display: 'block' }} />;
  if (!brand) return null;
  return (
    <div style={{ fontWeight: 800, fontSize: `${hgt * 1.45}pt`, letterSpacing: '-0.01em', color, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
      {t.fields.organizer ? d.organizerName : 'starticks'}
    </div>
  );
}

/** Header row: logo on the left (default), right or centred, with the layout's `right` item opposite. */
function HeaderRow({ c, logo, right, gap = '3mm' }: { c: Ctx; logo: ReactNode; right?: ReactNode; gap?: string }) {
  const pos = c.rd.logoPosition;
  // Legacy: no logo means the right-hand item sits first, exactly as before.
  if (!logo && c.rd.legacy) return <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap }}>{right}</div>;
  if (pos === 'center')
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)', alignItems: 'center', gap }}>
        <span />
        <div style={{ minWidth: 0, display: 'flex', justifyContent: 'center' }}>{logo}</div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', minWidth: 0 }}>{right}</div>
      </div>
    );
  return (
    <div style={{ display: 'flex', flexDirection: pos === 'top-right' ? 'row-reverse' : 'row', justifyContent: 'space-between', alignItems: 'center', gap }}>
      <div style={{ minWidth: 0 }}>{logo}</div>
      {right}
    </div>
  );
}

function Meta({ label, value, labelColor, valueColor, size = 9, mono, center }: { label: string; value: ReactNode; labelColor: string; valueColor: string; size?: number; mono?: boolean; center?: boolean }) {
  return (
    <div style={{ minWidth: 0, textAlign: center ? 'center' : undefined }}>
      <div style={{ fontSize: `${size * 0.64}pt`, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: labelColor, marginBottom: '0.6mm' }}>{label}</div>
      <div style={{ fontSize: `${size}pt`, fontWeight: 700, color: valueColor, lineHeight: 1.2, fontFamily: mono ? MONO : undefined, ...clamp(2) }}>{value}</div>
    </div>
  );
}

/** The rows a template chose to show, in a sensible reading order, plus the design's custom lines. */
function metaRows(c: Ctx) {
  const { t, d } = c;
  const rows: { key: string; label: string; value: string; mono?: boolean }[] = [];
  if (t.fields.date) {
    rows.push({ key: 'date', label: 'Date', value: dayLong(d) });
    rows.push({ key: 'time', label: 'Time', value: timeRange(d) });
  }
  if (t.fields.venue) rows.push({ key: 'venue', label: d.online ? 'Where' : 'Venue', value: place(d) || '—' });
  if (t.fields.tier) rows.push({ key: 'tier', label: 'Ticket', value: d.tierName });
  if (t.fields.holder) rows.push({ key: 'holder', label: d.physical ? 'Issued as' : 'Name', value: d.holderName });
  if (t.fields.price) rows.push({ key: 'price', label: 'Price', value: price(d) });
  if (t.fields.orderId) rows.push({ key: 'order', label: d.physical ? 'Batch' : 'Order', value: `#${d.orderId.toUpperCase()}`, mono: true });
  c.rd.customLines.forEach((l, i) => rows.push({ key: `custom-${i}`, label: l.label || ' ', value: l.value || '—' }));
  return rows;
}

/** Title typography: the layout's base size/weight, adjusted by the design's scale, weight, case and alignment. */
function titleCss(c: Ctx, sizePt: number, weight: number): CSSProperties {
  const { rd } = c;
  if (rd.legacy) return { fontSize: `${sizePt}pt`, fontWeight: weight };
  return {
    fontSize: `${(sizePt * rd.titleScale).toFixed(2)}pt`,
    fontWeight: rd.titleWeight === 'regular' ? 500 : rd.titleWeight === 'black' ? 900 : weight,
    textTransform: rd.uppercaseTitle ? 'uppercase' : undefined,
    textAlign: rd.center ? 'center' : undefined,
  };
}

/** A pill like "VIP" or "Backstage", above the title. */
function BadgePill({ c, center }: { c: Ctx; center?: boolean }) {
  const { rd, t } = c;
  if (!rd.badgeText) return null;
  const bg = rd.badgeColor ?? t.colors.accent;
  return (
    <span
      data-badge
      style={{
        alignSelf: center || rd.center ? 'center' : 'flex-start',
        display: 'inline-block',
        background: bg,
        color: inkOn(bg),
        fontSize: '6.5pt',
        fontWeight: 800,
        letterSpacing: '0.16em',
        textTransform: 'uppercase',
        padding: '0.8mm 2.6mm',
        borderRadius: '10mm',
        whiteSpace: 'nowrap',
        lineHeight: 1.3,
        flex: 'none',
      }}
    >
      {rd.badgeText}
    </span>
  );
}

function bgStyle(c: Ctx, strength = 0.82): CSSProperties {
  const { t, rd } = c;
  const bg = t.colors.background;
  if (rd.legacy) {
    if (!t.backgroundImageUrl) return { background: bg };
    const o = rgba(bg, strength);
    return {
      backgroundColor: bg,
      backgroundImage: `linear-gradient(${o}, ${o}), url("${t.backgroundImageUrl}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    };
  }
  const c2 = rd.bgType !== 'solid' && rd.color2 ? rd.color2 : bg;
  const gradient = (a1: number, a2: number) => `linear-gradient(${rd.angle}deg, ${rgba(bg, a1)}, ${rgba(c2, a2)})`;
  if (!t.backgroundImageUrl) return rd.bgType === 'gradient' && c2 !== bg ? { backgroundColor: bg, backgroundImage: gradient(1, 1) } : { background: bg };
  // An image: in "image" mode its opacity and a darkening overlay are explicit; otherwise it's softened like before.
  const layers =
    rd.bgType === 'image'
      ? [`linear-gradient(rgba(0,0,0,${rd.overlay}), rgba(0,0,0,${rd.overlay}))`, gradient(1 - rd.imageOpacity, 1 - rd.imageOpacity)]
      : [gradient(strength, strength)];
  return {
    backgroundColor: bg,
    backgroundImage: `${layers.join(', ')}, url("${t.backgroundImageUrl}")`,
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
  return <div style={{ fontSize: `${size}pt`, lineHeight: 1.35, color, textAlign: c.rd.center ? 'center' : undefined, ...clamp(3) }}>{c.t.terms}</div>;
}

/* ------------------------------------------------------------------ decoration (patterns, watermark, sheen, border) */

/** Pattern tiles drawn in millimetres; `ink` is the template text colour so patterns work on light and dark grounds. */
export function PatternDefs({ id, kind, ink, accent, alt }: { id: string; kind: TicketPatternName; ink: string; accent: string; alt: string }) {
  switch (kind) {
    case 'dots':
      return (
        <pattern id={id} width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="0.55" fill={ink} />
        </pattern>
      );
    case 'grid':
      return (
        <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse">
          <path d="M5 0H0V5" fill="none" stroke={ink} strokeWidth="0.2" />
        </pattern>
      );
    case 'lines':
      return (
        <pattern id={id} width="2.6" height="2.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0V2.6" stroke={ink} strokeWidth="0.45" />
        </pattern>
      );
    case 'waves':
      return (
        <pattern id={id} width="12" height="4.5" patternUnits="userSpaceOnUse">
          <path d="M0 2.25 Q3 0 6 2.25 T12 2.25" fill="none" stroke={ink} strokeWidth="0.35" />
        </pattern>
      );
    case 'confetti':
      return (
        <pattern id={id} width="26" height="22" patternUnits="userSpaceOnUse">
          <rect x="2" y="3" width="3.2" height="1.1" rx="0.4" fill={accent} transform="rotate(-25 3.6 3.5)" />
          <circle cx="12" cy="5" r="0.9" fill={alt} />
          <rect x="18" y="2" width="1.2" height="3.4" rx="0.4" fill={ink} transform="rotate(30 18.6 3.7)" />
          <path d="M7 12l1.6 2.6h-3.2z" fill={alt} />
          <rect x="14" y="12" width="3.4" height="1.1" rx="0.4" fill={ink} transform="rotate(50 15.7 12.5)" />
          <circle cx="22.5" cy="13" r="1.1" fill={accent} />
          <rect x="3" y="18" width="1.2" height="3" rx="0.4" fill={alt} transform="rotate(-40 3.6 19.5)" />
          <circle cx="10.5" cy="19.5" r="0.7" fill={ink} />
          <rect x="18" y="18.5" width="3" height="1.1" rx="0.4" fill={accent} transform="rotate(15 19.5 19)" />
        </pattern>
      );
    case 'halftone':
      return (
        <pattern id={id} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <circle cx="1.5" cy="1.5" r="1.05" fill={ink} />
        </pattern>
      );
    default:
      return null;
  }
}

/** Topographic contour rings, deterministic so print and preview match. */
function topoPaths(w: number, h: number) {
  const centres = [
    [w * 0.82, h * 0.18, 0.3],
    [w * 0.12, h * 0.95, 1.7],
  ] as const;
  const out: string[] = [];
  const maxR = Math.hypot(w, h) * 0.55;
  for (const [cx, cy, seed] of centres) {
    for (let r = 3.5; r < maxR; r += 3.2) {
      let p = '';
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const k = 1 + 0.13 * Math.sin(3 * a + seed + r * 0.09) + 0.07 * Math.sin(5 * a - seed * 2 + r * 0.05);
        const x = cx + Math.cos(a) * r * k * 1.25;
        const y = cy + Math.sin(a) * r * k;
        p += `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`;
      }
      out.push(`${p}Z`);
    }
  }
  return out;
}

/** The pattern as a full-bleed SVG (also used for the editor's pattern thumbnails). */
export function PatternLayer({ kind, ink, accent, alt, opacity, widthMm, heightMm, id }: { kind: TicketPatternName; ink: string; accent: string; alt?: string; opacity: number; widthMm: number; heightMm: number; id?: string }) {
  const autoId = useId();
  const pid = `tkp${(id ?? autoId).replace(/[^a-zA-Z0-9_-]/g, '')}`;
  if (kind === 'none') return null;
  const w = widthMm;
  const h = heightMm;
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid slice" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}>
      <defs>
        <PatternDefs id={pid} kind={kind} ink={ink} accent={accent} alt={alt ?? accent} />
        {kind === 'halftone' && (
          <>
            <linearGradient id={`${pid}g`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#fff" />
              <stop offset="0.75" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <mask id={`${pid}m`} maskUnits="userSpaceOnUse" x="0" y="0" width={w} height={h}>
              <rect width={w} height={h} fill={`url(#${pid}g)`} />
            </mask>
          </>
        )}
      </defs>
      <g opacity={opacity}>
        {kind === 'topo' ? (
          <g fill="none" stroke={ink} strokeWidth="0.3">
            {topoPaths(w, h).map((p, i) => (
              <path key={i} d={p} />
            ))}
          </g>
        ) : (
          <rect width={w} height={h} fill={`url(#${pid})`} mask={kind === 'halftone' ? `url(#${pid}m)` : undefined} />
        )}
      </g>
    </svg>
  );
}

/** Pattern, watermark and foil: painted above the background and below the content. */
function Decor({ c }: { c: Ctx }) {
  const { rd, t, w, h } = c;
  const C = t.colors;
  const dark = luminance(C.background) < 0.35;
  return (
    <div aria-hidden="true" style={{ position: 'absolute', inset: 0, zIndex: -1, pointerEvents: 'none', overflow: 'hidden' }}>
      {rd.pattern !== 'none' && <PatternLayer kind={rd.pattern} ink={C.text} accent={C.accent} alt={rd.color2 ?? C.muted} opacity={rd.patternOpacity} widthMm={w} heightMm={h} id={c.uid} />}
      {rd.watermark && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span
            data-watermark
            style={{
              transform: 'rotate(-18deg)',
              fontSize: `${Math.min((w * 1.6) / Math.max(5, rd.watermark.length), h * 0.42)}mm`,
              fontWeight: 900,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
              color: C.text,
              opacity: 0.075,
              lineHeight: 1,
            }}
          >
            {rd.watermark}
          </span>
        </div>
      )}
      {rd.sheen && (
        <div
          className="tk-sheen"
          data-sheen
          style={{
            position: 'absolute',
            inset: 0,
            mixBlendMode: dark ? 'screen' : 'multiply',
            opacity: dark ? 0.34 : 0.28,
            backgroundImage: [
              'repeating-linear-gradient(115deg, rgba(255,255,255,0.18) 0 0.6mm, rgba(255,255,255,0) 0.6mm 2.4mm)',
              'linear-gradient(115deg, rgba(255,90,205,0) 18%, rgba(255,90,205,0.85) 34%, rgba(90,220,255,0.85) 48%, rgba(160,255,140,0.8) 60%, rgba(255,230,90,0.85) 72%, rgba(190,120,255,0.8) 84%, rgba(190,120,255,0) 96%)',
            ].join(', '),
          }}
        />
      )}
    </div>
  );
}

/** Border and the "printed ticket" mark: on top of everything, never blocking the QR. */
function Overlay({ c, markSide = 'right' }: { c: Ctx; markSide?: 'left' | 'right' }) {
  const { rd, t, d } = c;
  const bw = rd.border === 'double' ? 1.3 : rd.border === 'dashed' ? 0.5 : 0.45;
  return (
    <>
      {!rd.legacy && rd.border !== 'none' && (
        <div
          aria-hidden="true"
          data-border={rd.border}
          style={{ position: 'absolute', inset: '1.2mm', border: `${bw}mm ${rd.border} ${rd.borderColor ?? t.colors.accent}`, borderRadius: `${Math.max(0, rd.radiusMm - 1.2)}mm`, pointerEvents: 'none', zIndex: 4 }}
        />
      )}
      {d.physical && (
        <div
          data-physical-mark
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            [markSide]: '0.9mm',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            writingMode: 'vertical-rl',
            transform: markSide === 'left' ? 'rotate(180deg)' : undefined,
            fontFamily: MONO,
            fontSize: '4.4pt',
            fontWeight: 700,
            letterSpacing: '0.28em',
            textTransform: 'uppercase',
            color: t.colors.muted,
            opacity: 0.85,
            pointerEvents: 'none',
            zIndex: 4,
          }}
        >
          ◆ Printed ticket{d.serial ? ` · ${String(d.serial).padStart(4, '0')}` : ''}
        </div>
      )}
    </>
  );
}

/** A layout's root: background, decoration underneath, border and marks on top. Plain div in legacy mode. */
function Surface({ c, style, strength, markSide, children }: { c: Ctx; style: CSSProperties; strength?: number; markSide?: 'left' | 'right'; children: ReactNode }) {
  const { rd, d } = c;
  if (rd.legacy && !d.physical) return <div style={{ ...style, ...bgStyle(c, strength) }}>{children}</div>;
  return (
    <div style={{ position: 'relative', ...style, ...bgStyle(c, strength), isolation: 'isolate', borderRadius: rd.legacy ? style.borderRadius : `${rd.radiusMm}mm` }}>
      {!rd.legacy && <Decor c={c} />}
      {children}
      <Overlay c={c} markSide={markSide} />
    </div>
  );
}

/* ------------------------------------------------------------------ layouts */

function Classic(c: Ctx) {
  const { t, d, w, h, wide, rd } = c;
  const C = t.colors;
  const stubW = wide ? Math.min(58, w * (c.compact ? 0.4 : 0.3)) : 0;
  const rows = metaRows(c).filter((r) => r.key !== 'order');
  const qrSize = qrFit(c, wide ? Math.min(stubW - 14, h - 26) : Math.min(w * 0.42, h * 0.32), wide ? Math.min(stubW - 9, h - 22) : Math.min(w * 0.5, h * 0.38));
  const flip = t.qrPosition === 'left';
  const perf = rd.perforation ? `0.5mm dashed ${rgba(C.muted, 0.7)}` : undefined;
  const admit = rd.admitText.toUpperCase();
  const many = rows.length > 6;
  const stub = (
    <div
      style={{
        width: wide ? `${stubW}mm` : '100%',
        flex: 'none',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: rd.barcode ? '1.6mm' : '2.4mm',
        padding: rd.barcode ? '4mm 4mm' : '5mm 4mm',
        boxSizing: 'border-box',
        borderLeft: wide && !flip ? perf : undefined,
        borderRight: wide && flip ? perf : undefined,
        borderTop: wide ? undefined : perf,
      }}
    >
      {admit && <div style={{ fontSize: '6.5pt', fontWeight: 800, letterSpacing: '0.3em', color: C.accent, whiteSpace: 'nowrap' }}>{admit}</div>}
      <QrBlock c={c} size={qrSize} color={C.text} maxW={wide ? stubW - 8 : w - 16} />
      {t.fields.orderId && <div style={{ fontFamily: MONO, fontSize: '6pt', color: C.muted }}>{d.physical ? 'BATCH' : 'ORDER'} #{d.orderId.toUpperCase()}</div>}
    </div>
  );
  return (
    <Surface
      c={c}
      style={{ position: 'relative', display: 'flex', flexDirection: wide ? (flip ? 'row-reverse' : 'row') : 'column', width: '100%', height: '100%', ...(wide && rd.perforation ? notchMask(flip ? `${stubW}mm` : `calc(100% - ${stubW}mm)`) : {}) }}
    >
      {/* accent rail */}
      <div style={{ position: 'absolute', [flip ? 'right' : 'left']: 0, top: 0, bottom: 0, width: '2.2mm', background: C.accent }} />
      <div style={{ flex: 1, minWidth: 0, padding: wide ? (c.compact ? '5mm 4mm 5mm 6mm' : '6mm 7mm 6mm 9mm') : '7mm 7mm 5mm', display: 'flex', flexDirection: 'column', gap: many ? '2.2mm' : '3mm', boxSizing: 'border-box', ...yields(wide) }}>
        <HeaderRow
          c={c}
          gap="4mm"
          logo={<Logo c={c} color={C.text} height={5.5} />}
          right={
            t.fields.date && (
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '1.5mm', color: C.accent, fontWeight: 800, flex: 'none' }}>
                <span style={{ fontSize: '9pt', letterSpacing: '0.12em' }}>{monthShort(d)}</span>
                <span style={{ fontSize: '20pt', lineHeight: 1 }}>{dayNum(d)}</span>
              </div>
            )
          }
        />
        <BadgePill c={c} />
        <div style={{ ...titleCss(c, wide && !c.compact ? 19 : c.compact ? 14 : 17, 800), lineHeight: 1.05, letterSpacing: '-0.02em', color: C.text, flex: 'none', ...clamp(2) }}>{d.eventTitle}</div>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${wide && !c.compact ? 3 : 2}, minmax(0, 1fr))`, gap: many ? '1.8mm 5mm' : '2.6mm 5mm', marginTop: 'auto' }}>
          {rows.slice(0, rd.legacy ? 6 : 9).map((r) => (
            <Meta key={r.key} label={r.label} value={r.value} labelColor={C.muted} valueColor={C.text} size={many ? 7.6 : 8.5} center={rd.center} />
          ))}
        </div>
        <Terms c={c} color={C.muted} />
      </div>
      {stub}
    </Surface>
  );
}

function Festival(c: Ctx) {
  const { t, d, w, h, wide, rd } = c;
  const C = t.colors;
  const flip = t.qrPosition === 'left';
  const qrSize = qrFit(c, wide ? Math.min(h - 22, 44, c.compact ? w * 0.28 : 99) : Math.min(w * 0.45, h * 0.3), wide ? Math.min(h - 18, 52, c.compact ? w * 0.3 : 99) : Math.min(w * 0.5, h * 0.36));
  const rows = metaRows(c).filter((r) => r.key !== 'order' && r.key !== 'price');
  return (
    <Surface c={c} strength={0.78} markSide={flip ? 'left' : 'right'} style={{ position: 'relative', display: 'flex', flexDirection: wide ? (flip ? 'row-reverse' : 'row') : 'column', width: '100%', height: '100%', overflow: 'hidden' }}>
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
          {(rd.legacy ? d.tierName || 'FESTIVAL PASS' : d.tierName || rd.admitText || 'FESTIVAL PASS').toUpperCase()}
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 0, padding: flip ? '6mm 24mm 6mm 6mm' : '6mm 6mm 6mm 24mm', display: 'flex', flexDirection: 'column', gap: '2.4mm', boxSizing: 'border-box', ...yields(wide) }}>
        <HeaderRow
          c={c}
          logo={<Logo c={c} color={C.text} height={5} />}
          right={
            t.fields.price && (
              <span style={{ background: C.text, color: C.background, fontWeight: 800, fontSize: '8pt', padding: '1mm 2.6mm', borderRadius: '10mm', whiteSpace: 'nowrap' }}>{price(d)}</span>
            )
          }
        />
        <BadgePill c={c} />
        <div style={{ ...titleCss(c, wide && !c.compact ? 25 : c.compact ? 15 : 21, 700), flex: 'none', textTransform: 'uppercase', lineHeight: 0.95, letterSpacing: '0.005em', color: C.text, ...clamp(2) }}>{d.eventTitle}</div>
        {t.fields.date && (
          <div style={{ fontSize: '10pt', fontWeight: 700, color: C.text, textTransform: 'uppercase', letterSpacing: '0.04em', textAlign: rd.center ? 'center' : undefined }}>
            {weekday(d)} · {dayLong(d)} · <span style={{ background: C.accent, color: rd.legacy ? '#000' : inkOn(C.accent), padding: '0 1.4mm' }}>{timeRange(d)}</span>
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2mm 6mm', marginTop: 'auto', justifyContent: rd.center ? 'center' : undefined }}>
          {rows
            .filter((r) => r.key !== 'date' && r.key !== 'time')
            .map((r) => (
              <Meta key={r.key} label={r.label} value={r.value} labelColor={C.muted} valueColor={C.text} size={8.5} center={rd.center} />
            ))}
        </div>
        <Terms c={c} color={C.muted} />
      </div>
      <div style={{ flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1.5mm', padding: wide ? (c.compact ? '0 4mm' : '0 7mm') : flip ? '0 24mm 6mm 0' : '0 0 6mm 24mm' }}>
        <QrBlock c={c} size={qrSize} color={C.text} maxW={wide ? qrSize + 14 : w - 30} />
        {t.fields.orderId && <div style={{ fontFamily: MONO, fontSize: '6pt', color: C.muted }}>#{d.orderId.toUpperCase()}</div>}
      </div>
    </Surface>
  );
}

function Minimal(c: Ctx) {
  const { t, d, w, h, wide, rd } = c;
  const C = t.colors;
  const flip = t.qrPosition === 'left';
  const qrSize = qrFit(c, wide ? Math.min(h - 26, 42, c.compact ? w * 0.3 : 99) : Math.min(w * 0.42, h * 0.3), wide ? Math.min(h - 20, 50, c.compact ? w * 0.32 : 99) : Math.min(w * 0.5, h * 0.36));
  const rows = metaRows(c);
  const hairline = rd.legacy || rd.border === 'none' ? `0.25mm solid ${rgba(C.muted, 0.35)}` : undefined;
  return (
    <Surface c={c} strength={0.9} style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', boxSizing: 'border-box', border: hairline }}>
      <div style={{ height: '1.6mm', background: C.accent, flex: 'none' }} />
      <div style={{ flex: 1, display: 'flex', flexDirection: wide ? (flip ? 'row-reverse' : 'row') : 'column', gap: c.compact ? '4mm' : '7mm', padding: c.compact ? '5mm 5mm' : '6mm 8mm', minHeight: 0 }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2.4mm', ...yields(wide) }}>
          <HeaderRow
            c={c}
            logo={t.logoUrl || t.fields.organizer ? <Logo c={c} color={C.text} height={4.5} brand={t.fields.organizer} /> : null}
            right={<span style={{ fontSize: '6.5pt', letterSpacing: '0.3em', fontWeight: 700, color: C.muted, whiteSpace: 'nowrap' }}>{rd.legacy ? 'TICKET' : (rd.admitText || 'Ticket').toUpperCase()}</span>}
          />
          <BadgePill c={c} />
          <div style={{ ...titleCss(c, c.compact ? 13 : 16, 700), flex: 'none', lineHeight: 1.1, letterSpacing: '-0.015em', color: C.text, ...clamp(2) }}>{d.eventTitle}</div>
          <div style={{ marginTop: 'auto', display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', columnGap: '6mm' }}>
            {rows.map((r) => (
              <div key={r.key} style={{ gridColumn: c.compact ? '1 / -1' : undefined, display: 'flex', justifyContent: 'space-between', gap: '3mm', padding: rows.length > 8 ? '0.8mm 0' : '1.2mm 0', borderTop: `0.2mm solid ${rgba(C.muted, 0.3)}`, minWidth: 0 }}>
                <span style={{ fontSize: '6.5pt', color: C.muted, textTransform: 'uppercase', letterSpacing: '0.1em', flex: 'none' }}>{r.label}</span>
                <span style={{ fontSize: '7.5pt', fontWeight: 600, color: C.text, fontFamily: r.mono ? MONO : undefined, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.value}</span>
              </div>
            ))}
          </div>
          <Terms c={c} color={C.muted} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <QrBlock c={c} size={qrSize} color={C.text} frame="transparent" maxW={wide ? qrSize + 12 : w - 16} />
        </div>
      </div>
    </Surface>
  );
}

function Stub(c: Ctx) {
  const { t, d, w, h, wide, rd } = c;
  const C = t.colors;
  const flip = t.qrPosition === 'left';
  const stubW = wide ? Math.min(54, w * (c.compact ? 0.42 : 0.29)) : 0;
  const qrSize = qrFit(c, wide ? Math.min(stubW - 16, h - 36) : Math.min(w * 0.4, h * 0.26), wide ? Math.min(stubW - 10, h - 30) : Math.min(w * 0.46, h * 0.3));
  const rows = metaRows(c).filter((r) => r.key !== 'order');
  const serifTitle = { fontFamily: FONT_STACKS[t.font] };
  const admit = rd.admitText.toUpperCase();
  const serial = !rd.legacy && rd.numbering && d.serial ? formatSerial(d.serial) : `N° ${formatTicketCode(d.code)}`;
  return (
    <Surface
      c={c}
      strength={0.88}
      style={{ display: 'flex', flexDirection: wide ? (flip ? 'row-reverse' : 'row') : 'column', width: '100%', height: '100%', ...(wide && rd.perforation ? notchMask(flip ? `${stubW}mm` : `calc(100% - ${stubW}mm)`, 3.4) : {}) }}
    >
      {/* main ticket with an engraved double rule */}
      <div style={{ flex: 1, minWidth: 0, padding: c.compact ? '3mm' : '4mm', boxSizing: 'border-box', display: 'flex', ...yields(wide) }}>
        <div style={{ flex: 1, minWidth: 0, border: `0.5mm solid ${C.accent}`, outline: `0.25mm solid ${C.accent}`, outlineOffset: '-1.6mm', padding: c.compact ? '4mm 4mm' : '5mm 6mm', display: 'flex', flexDirection: 'column', gap: '2mm', boxSizing: 'border-box', minHeight: 0, overflow: 'hidden' }}>
          <HeaderRow
            c={c}
            logo={<Logo c={c} color={C.text} height={4.5} />}
            right={<span style={{ fontFamily: MONO, fontSize: '7pt', color: C.muted, whiteSpace: 'nowrap' }}>{serial}</span>}
          />
          {admit && <div style={{ textAlign: 'center', fontSize: '6.5pt', letterSpacing: '0.45em', color: C.muted, fontWeight: 700 }}>★ {admit} ★</div>}
          <BadgePill c={c} center />
          <div style={{ ...serifTitle, textAlign: 'center', ...titleCss(c, wide && !c.compact ? 19 : c.compact ? 13 : 17, 700), flex: 'none', lineHeight: 1.08, color: C.text, ...clamp(2) }}>{d.eventTitle}</div>
          <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: '1.5mm 6mm', marginTop: 'auto' }}>
            {rows.map((r) => (
              <Meta key={r.key} label={r.label} value={r.value} labelColor={C.muted} valueColor={C.text} size={rows.length > 6 ? 7.4 : 8} center={rd.center} />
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
          padding: rd.barcode ? '4mm 4mm' : '5mm 4mm',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: rd.barcode ? '1.4mm' : '2mm',
          ...(rd.perforation
            ? {
                backgroundImage: wide ? `linear-gradient(${C.muted} 50%, transparent 0)` : `linear-gradient(90deg, ${C.muted} 50%, transparent 0)`,
                backgroundSize: wide ? '0.5mm 2.4mm' : '2.4mm 0.5mm',
                backgroundRepeat: wide ? 'repeat-y' : 'repeat-x',
                backgroundPosition: wide ? (flip ? 'right top' : 'left top') : 'left top',
              }
            : {}),
        }}
      >
        <div style={{ ...serifTitle, fontSize: '8pt', fontWeight: 700, color: C.text, textAlign: 'center', ...clamp(2) }}>{d.eventTitle}</div>
        {t.fields.date && <div style={{ fontSize: '6.5pt', color: C.muted, textAlign: 'center' }}>{dayLong(d)}</div>}
        <QrBlock c={c} size={qrSize} color={C.text} maxW={wide ? stubW - 8 : w - 16} />
        {t.fields.tier && <div style={{ fontSize: '6.5pt', fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: C.accent, textAlign: 'center' }}>{d.tierName}</div>}
      </div>
    </Surface>
  );
}

function Thermal(c: Ctx) {
  const { t, d, w, h, rd } = c;
  const C = t.colors;
  // A receipt on a landscape face (ticket stock, sheets, badge): details on the left, the code on the right.
  const side = w / h > 1.1;
  const dash = <div style={{ borderTop: `0.35mm dashed ${C.text}`, margin: '1.6mm 0', flex: 'none' }} />;
  const qrSize = side ? qrFit(c, Math.min(h - 26, w * 0.3, 46), Math.min(h - 20, w * 0.34, 52)) : qrFit(c, Math.min(w - 22, h * 0.36), Math.min(w - 14, h * 0.42));
  const admit = rd.admitText.toUpperCase();
  const line = (k: string, v: string) => (
    <div key={k} style={{ display: 'flex', alignItems: 'baseline', gap: '1mm', fontSize: '7pt', lineHeight: 1.45, flex: 'none' }}>
      <span style={{ textTransform: 'uppercase', flex: 'none' }}>{k}</span>
      <span style={{ flex: 1, borderBottom: `0.3mm dotted ${C.muted}`, transform: 'translateY(-0.8mm)' }} />
      <span style={{ fontWeight: 700, textAlign: 'right', maxWidth: '64%', ...clamp(2) }}>{v}</span>
    </div>
  );
  const rows = metaRows(c);
  const header = (
    <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 'none' }}>
      {t.logoUrl ? (
        <img src={t.logoUrl} alt="" style={{ height: `${8 * rd.logoScale}mm`, maxWidth: '60%', objectFit: 'contain', margin: '0 auto 1mm', display: 'block', filter: 'grayscale(1) contrast(1.4)' }} />
      ) : (
        <div style={{ fontWeight: 800, fontSize: `${10 * rd.logoScale}pt` }}>{t.fields.organizer ? d.organizerName.toUpperCase() : 'STARTICKS'}</div>
      )}
      {admit && <div style={{ fontSize: '6.5pt', color: C.muted }}>*** {admit} ***</div>}
      {rd.badgeText && (
        <div style={{ marginTop: '1mm' }}>
          <BadgePill c={c} center />
        </div>
      )}
    </div>
  );
  const title = <div style={{ ...titleCss(c, 10, 800), textAlign: 'center', lineHeight: 1.15, flex: 'none', ...clamp(side ? 2 : 3) }}>{d.eventTitle}</div>;
  const qr = <QrBlock c={c} size={qrSize} color={C.text} radius={0} maxW={side ? qrSize + 10 : w - 14} />;
  const footer = (
    <div style={{ marginTop: 'auto', textAlign: 'center', flex: 'none' }}>
      <Terms c={c} color={C.muted} size={5.8} />
      <div style={{ fontSize: '5.8pt', color: C.muted, marginTop: '1mm' }}>Ticketing by starticks.com</div>
    </div>
  );
  if (side)
    return (
      <Surface c={c} strength={0.94} style={{ width: '100%', height: '100%', color: C.text, padding: '4mm 6mm', boxSizing: 'border-box', display: 'flex', flexDirection: t.qrPosition === 'left' ? 'row-reverse' : 'row', gap: '6mm', fontFamily: FONT_STACKS[t.font] }}>
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          {header}
          {dash}
          {title}
          {dash}
          {rows.map((r) => line(r.label, r.value))}
          {footer}
        </div>
        <div style={{ flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{qr}</div>
      </Surface>
    );
  return (
    <Surface c={c} strength={0.94} style={{ width: '100%', height: '100%', color: C.text, padding: '4mm 4.5mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', fontFamily: FONT_STACKS[t.font] }}>
      {header}
      {dash}
      {title}
      {dash}
      <div style={{ flex: '0 1 auto', minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>{rows.map((r) => line(r.label, r.value))}</div>
      {dash}
      <div style={{ display: 'flex', justifyContent: 'center', margin: '1mm 0', flex: 'none' }}>{qr}</div>
      {footer}
    </Surface>
  );
}

function Badge(c: Ctx) {
  const { t, d, w, h, rd } = c;
  const C = t.colors;
  const landscape = w / h > 1.15;
  const qrSize = qrFit(c, landscape ? Math.min(h * 0.42, w * 0.28) : Math.min(w * 0.36, h * 0.24), landscape ? Math.min(h * 0.5, w * 0.34) : Math.min(w * 0.42, h * 0.28));
  const holder = t.fields.holder ? d.holderName : d.tierName;
  // Physical tickets carry a batch label ("Box office"), not a person's name: keep it on one line.
  const [first, ...rest] = d.physical ? [holder] : holder.split(' ');
  const hairline = rd.legacy || rd.border === 'none' ? `0.25mm solid ${rgba(C.muted, 0.35)}` : undefined;
  const headInk = rd.legacy ? '#000' : inkOn(C.accent);
  return (
    <Surface
      c={c}
      strength={0.9}
      style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: '3mm', boxSizing: 'border-box', border: hairline }}
    >
      <div style={{ position: 'relative', background: C.accent, padding: '3.5mm 5mm 3mm', flex: 'none' }}>
        {/* lanyard slot */}
        <div style={{ position: 'absolute', left: '50%', top: '1.6mm', transform: 'translateX(-50%)', width: '14mm', height: '2.6mm', borderRadius: '2mm', background: '#fff', boxShadow: 'inset 0 0 0 0.3mm rgba(0,0,0,0.25)' }} />
        <div style={{ marginTop: '2mm' }}>
          <HeaderRow
            c={c}
            logo={<Logo c={c} color={headInk} height={4} />}
            right={t.fields.date && <div style={{ fontSize: '7pt', fontWeight: 800, color: headInk, whiteSpace: 'nowrap' }}>{dayLong(d)}</div>}
          />
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: landscape ? (t.qrPosition === 'left' ? 'row-reverse' : 'row') : 'column', gap: '4mm', padding: '4mm 5mm' }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '1.4mm', textAlign: rd.center ? 'center' : undefined }}>
          <BadgePill c={c} />
          <div style={{ ...titleCss(c, 21, 800), lineHeight: 0.98, letterSpacing: '-0.02em', color: C.text, ...clamp(1) }}>{first}</div>
          {rest.length > 0 && <div style={{ fontSize: `${12 * (rd.legacy ? 1 : rd.titleScale)}pt`, fontWeight: 700, color: C.text, textTransform: rd.uppercaseTitle ? 'uppercase' : undefined, ...clamp(1) }}>{rest.join(' ')}</div>}
          {t.fields.tier && (
            <span style={{ alignSelf: rd.center ? 'center' : 'flex-start', marginTop: '1mm', background: C.text, color: C.background, fontSize: '7pt', fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', padding: '0.9mm 2.4mm', borderRadius: '10mm' }}>
              {d.tierName}
            </span>
          )}
          {rd.customLines.length > 0 && (
            <div style={{ fontSize: '6.5pt', color: C.text, display: 'flex', flexWrap: 'wrap', gap: '0 3mm', justifyContent: rd.center ? 'center' : undefined }}>
              {rd.customLines.map((l, i) => (
                <span key={i}>
                  <span style={{ color: C.muted, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{l.label}</span> <strong>{l.value}</strong>
                </span>
              ))}
            </div>
          )}
          <div style={{ marginTop: 'auto', fontSize: '7.5pt', fontWeight: 700, color: C.text, ...clamp(2) }}>{d.eventTitle}</div>
          {t.fields.venue && <div style={{ fontSize: '6.5pt', color: C.muted, ...clamp(1) }}>{place(d)}</div>}
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <QrBlock c={c} size={qrSize} color={C.text} maxW={landscape ? qrSize + 10 : w - 12} />
        </div>
      </div>
    </Surface>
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
  qr: TicketQrRender;
  widthMm: number;
  heightMm: number;
  scale?: number;
  className?: string;
}) {
  const uid = useId();
  // The ticket typefaces live on Google Fonts; make sure the stylesheet is on the page wherever tickets render.
  if (typeof document !== 'undefined') void ensureTicketFonts();
  const rd = resolveDesign(template.design);
  const renderQr = (colors: { fg: string; bg: string }) => (typeof qr === 'function' ? (qr as (c: { fg: string; bg: string }) => ReactNode)(colors) : qr);
  const ratio = widthMm / heightMm;
  const wide = ratio >= 1.75 || (!rd.legacy && ratio >= 1.2);
  const ctx: Ctx = { t: template, d: ticket, qr: renderQr, w: widthMm, h: heightMm, wide, compact: wide && ratio < 1.75, rd, uid };
  const Layout = LAYOUTS[template.layout] ?? Classic;
  const face = (
    <div
      className={className}
      data-ticket-code={ticket.code}
      data-physical={ticket.physical ? '' : undefined}
      style={{
        width: `${widthMm}mm`,
        height: `${heightMm}mm`,
        position: 'relative',
        overflow: 'hidden',
        fontFamily: FONT_STACKS[template.font] ?? FONT_STACKS.jakarta,
        color: template.colors.text,
        boxSizing: 'border-box',
        borderRadius: rd.legacy ? undefined : `${rd.radiusMm}mm`,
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
@page { size: ${spec.pageCss}; margin: ${multi ? '8mm' : '0'}; }
@media print {
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  body > *:not(#${rootId}) { display: none !important; }
  #${rootId} { display: block !important; }
  #${rootId} * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  #${rootId} .tp-page {
    display: flex; flex-direction: column; align-items: center;
    justify-content: ${multi ? 'flex-start' : 'center'};
    gap: ${multi ? '4mm' : '0'};
    ${multi ? '' : `width: 100vw; height: 100vh; overflow: hidden;`}
    break-after: page; page-break-after: always;
  }
  #${rootId} .tp-page:last-child { break-after: auto; page-break-after: auto; }
  #${rootId} .tp-cut { outline: ${multi ? '0.2mm dashed #bbb' : 'none'}; outline-offset: 2mm; }
  /* Foil sheen: blend modes don't survive every print pipeline; a flat, lighter wash always does. */
  #${rootId} .tk-sheen { mix-blend-mode: normal !important; opacity: 0.22 !important; }
}`;
}
