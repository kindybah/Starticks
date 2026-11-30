import type { TicketTemplateInput } from '@starticks/shared';
import { contrastRatio, inkOn, luminance } from '@starticks/ui/ticket';

export { contrastRatio, inkOn, luminance };

const toRgb = (hex: string) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
};
const toHex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/** Linear blend: t = 0 → a, t = 1 → b. */
export function mix(a: string, b: string, t: number) {
  const x = toRgb(a);
  const y = toRgb(b);
  return toHex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t);
}

function saturation(hex: string) {
  const [r, g, b] = toRgb(hex).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}
const dist = (a: string, b: string) => {
  const x = toRgb(a);
  const y = toRgb(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};

/**
 * Dominant colours of an image, sampled on a small canvas. Pixels are bucketed (5 bits per channel), transparent
 * pixels skipped, and near-duplicates merged. Rejects if the image can't be read (e.g. no CORS on its host).
 */
export async function dominantColors(url: string, max = 5): Promise<string[]> {
  // Uploaded images can come back as an absolute API URL without CORS headers; the same path through this app's own
  // origin (the /api proxy) is readable, so try that as a fallback.
  const candidates = [url];
  try {
    const u = new URL(url, window.location.href);
    if (u.origin !== window.location.origin && u.pathname.startsWith('/api/')) candidates.push(`${window.location.origin}${u.pathname}${u.search}`);
  } catch {
    /* not a URL */
  }
  let lastError: Error = new Error('Couldn’t load the logo');
  for (const src of candidates) {
    try {
      return await sampleImage(src, max);
    } catch (e) {
      lastError = e instanceof Error ? e : lastError;
    }
  }
  throw lastError;
}

async function sampleImage(url: string, max: number): Promise<string[]> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Couldn’t load the logo. If it’s hosted elsewhere, upload the file instead.'));
    img.src = url;
  });
  const size = 64;
  const canvas = document.createElement('canvas');
  const ratio = Math.min(1, size / Math.max(img.naturalWidth || size, img.naturalHeight || size));
  canvas.width = Math.max(1, Math.round((img.naturalWidth || size) * ratio));
  canvas.height = Math.max(1, Math.round((img.naturalHeight || size) * ratio));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  } catch {
    throw new Error('This logo’s host doesn’t allow colour sampling. Upload the file instead.');
  }
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) continue;
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++;
    e.r += r;
    e.g += g;
    e.b += b;
    buckets.set(key, e);
  }
  const ranked = [...buckets.values()].sort((a, b) => b.n - a.n).map((e) => toHex(e.r / e.n, e.g / e.n, e.b / e.n));
  const out: string[] = [];
  for (const c of ranked) {
    if (out.every((o) => dist(o, c) > 48)) out.push(c);
    if (out.length >= max) break;
  }
  if (!out.length) throw new Error('The logo has no visible colours');
  return out;
}

export interface PaletteSuggestion {
  name: string;
  colors: TicketTemplateInput['colors'];
  color2: string;
}

/** Turns a logo's dominant colours into three ready-to-use ticket palettes (dark, light, bold). */
export function suggestPalettes(cols: string[]): PaletteSuggestion[] {
  const bySat = [...cols].sort((a, b) => saturation(b) - saturation(a));
  const accent = bySat[0]!;
  const second = bySat.find((c) => dist(c, accent) > 60) ?? mix(accent, '#000000', 0.35);
  const darkest = [...cols].sort((a, b) => luminance(a) - luminance(b))[0]!;
  const lightest = [...cols].sort((a, b) => luminance(b) - luminance(a))[0]!;
  const darkBg = luminance(darkest) < 0.06 ? darkest : mix(darkest, '#000000', 0.82);
  const lightBg = luminance(lightest) > 0.85 ? lightest : mix(lightest, '#FFFFFF', 0.9);
  const ensure = (c: string, bg: string) => (contrastRatio(c, bg) >= 3 ? c : mix(c, inkOn(bg), 0.45));
  const boldInk = inkOn(accent);
  return [
    { name: 'Logo · dark', colors: { background: darkBg, text: '#FFFFFF', accent: ensure(accent, darkBg), muted: mix('#FFFFFF', darkBg, 0.4) }, color2: mix(accent, darkBg, 0.7) },
    { name: 'Logo · light', colors: { background: lightBg, text: '#111114', accent: ensure(accent, lightBg), muted: mix('#111114', lightBg, 0.45) }, color2: mix(second, lightBg, 0.8) },
    { name: 'Logo · bold', colors: { background: accent, text: boldInk, accent: ensure(second, accent), muted: mix(boldInk, accent, 0.35) }, color2: second },
  ];
}

export interface ContrastCheck {
  key: string;
  label: string;
  ratio: number;
  min: number;
  ok: boolean;
  note?: string;
}

/**
 * Contrast of the template's text colours against its background (the worse of both gradient ends), and of the QR
 * code when its white frame is off. WCAG AA: 4.5 for small text, 3 for large display text.
 */
export function contrastChecks(t: TicketTemplateInput): ContrastCheck[] {
  const bgs = [t.colors.background];
  const bg = t.design.background;
  if (bg.type === 'gradient' && bg.color2) bgs.push(bg.color2);
  const worst = (fg: string) => Math.min(...bgs.map((b) => contrastRatio(fg, b)));
  const out: ContrastCheck[] = [];
  const add = (key: string, label: string, fg: string, min: number, note?: string) => {
    const ratio = worst(fg);
    out.push({ key, label, ratio, min, ok: ratio >= min, note });
  };
  add('text', 'Title & details', t.colors.text, 4.5);
  add('muted', 'Labels (secondary text)', t.colors.muted, 4.5);
  add('accent', 'Accent (dates, rails)', t.colors.accent, 3);
  if (!t.design.qr.frame) {
    const fg = t.colors.text;
    const ratio = worst(fg);
    const inverted = bgs.some((b) => luminance(fg) > luminance(b));
    const photo = !!t.backgroundImageUrl;
    const ok = ratio >= 7 && !inverted && !photo;
    out.push({
      key: 'qr',
      label: 'QR code (no frame)',
      ratio,
      min: 7,
      ok,
      note: photo
        ? 'A photo behind an unframed QR code can stop it scanning. Turn the white frame on.'
        : inverted
          ? 'Light-on-dark QR codes don’t scan on many phones. Turn the white frame on.'
          : ratio < 7
            ? 'Too little contrast for reliable scanning. Turn the white frame on or darken the text colour.'
            : undefined,
    });
  }
  return out;
}
