import jsQR from 'jsqr';
import { t } from './i18n';

/** Pulls the ticket code out of a scanned QR (which may hold a URL ending in the code). */
export function codeFromQr(raw: string): string {
  return (raw.match(/[A-Z0-9]{6,}/gi)?.pop() ?? raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };
declare global {
  interface Window {
    BarcodeDetector?: (new (opts: { formats: string[] }) => Detector) & { getSupportedFormats?: () => Promise<string[]> };
  }
}

/** Native BarcodeDetector when it can read QR codes (Chrome/Android), else null: callers fall back to jsQR. */
export async function nativeDetector(): Promise<Detector | null> {
  const BD = typeof window !== 'undefined' ? window.BarcodeDetector : undefined;
  if (!BD) return null;
  try {
    const formats = (await BD.getSupportedFormats?.()) ?? ['qr_code'];
    if (!formats.includes('qr_code')) return null;
    return new BD({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

/** Longest side of the image handed to the decoder: plenty for a ticket QR, small enough for ~10 fps on phones. */
const DECODE_SIZE = 640;

/**
 * Decodes one frame: draws the centre of the video (where the scanning frame is) to a canvas and reads it with
 * BarcodeDetector, or jsQR on browsers without it (iOS Safari, Firefox).
 */
export class FrameDecoder {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  private frame = 0;
  constructor(private detector: Detector | null) {}

  get engine() {
    return this.detector ? 'BarcodeDetector' : 'jsQR';
  }

  async decode(src: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement): Promise<string | null> {
    const w = src instanceof HTMLVideoElement ? src.videoWidth : src.width;
    const h = src instanceof HTMLVideoElement ? src.videoHeight : src.height;
    if (!w || !h) return null;
    // Centre square, 85% of the short side: matches the on-screen frame and ignores clutter at the edges.
    const side = Math.round(Math.min(w, h) * 0.85);
    const sx = Math.round((w - side) / 2);
    const sy = Math.round((h - side) / 2);
    const out = Math.min(side, DECODE_SIZE);
    if (this.canvas.width !== out) {
      this.canvas.width = out;
      this.canvas.height = out;
    }
    this.ctx.drawImage(src, sx, sy, side, side, 0, 0, out, out);
    if (this.detector) {
      try {
        const codes = await this.detector.detect(this.canvas);
        return codes[0]?.rawValue ?? null;
      } catch {
        // Some implementations throw on certain frames or GPUs: fall back to jsQR for good.
        this.detector = null;
      }
    }
    const img = this.ctx.getImageData(0, 0, out, out);
    // Inverted (light-on-dark) codes are rare; look for them on every third frame to keep the frame rate up.
    this.frame = (this.frame + 1) % 3;
    const hit = jsQR(img.data, out, out, { inversionAttempts: this.frame === 0 ? 'attemptBoth' : 'dontInvert' });
    return hit?.data || null;
  }
}

/* ---------------------------------------------------------------- Feedback */

let audio: AudioContext | null = null;
/** Create/resume the audio context from a user gesture (iOS only plays sound after one). */
export function primeAudio() {
  try {
    audio ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (audio.state === 'suspended') void audio.resume();
  } catch {
    audio = null;
  }
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.18) {
  if (!audio) return;
  const t = audio.currentTime + start;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export type Outcome = 'ok' | 'dupe' | 'error';

export function feedback(kind: Outcome, sound: boolean) {
  try {
    navigator.vibrate?.(kind === 'ok' ? 70 : kind === 'dupe' ? [90, 70, 90] : [220, 90, 220]);
  } catch {
    /* not supported */
  }
  if (!sound) return;
  primeAudio();
  if (kind === 'ok') {
    tone(880, 0, 0.12);
    tone(1320, 0.1, 0.16);
  } else if (kind === 'dupe') {
    tone(520, 0, 0.14, 'triangle');
    tone(520, 0.2, 0.14, 'triangle');
  } else {
    tone(196, 0, 0.32, 'square', 0.1);
  }
}

export const serialLabel = (n?: number) => (n ? `#${String(n).padStart(4, '0')}` : '');

/* ---------------------------------------------------------------- Results */

/** What the door sees for one scan: admit, already in, or stop. */
export type Verdict = 'valid' | 'duplicate' | 'invalid';

export const outcomeOf = (v: Verdict): Outcome => (v === 'valid' ? 'ok' : v === 'duplicate' ? 'dupe' : 'error');

/** Short labels for why a scan was refused (server `issues.code` / scan-history `reason`). */
const REASONS: Record<string, string> = {
  get not_found() { return t('scanner.notFound'); },
  get unpaid() { return t('scanner.notPaid'); },
  get refunded() { return t('scanner.refunded'); },
  get voided() { return t('scanner.voided'); },
  get other_organizer() { return t('scanner.differentOrganizerAccount'); },
  get other_event() { return t('scanner.wrongEvent'); },
  get not_assigned() { return t('scanner.notEvent'); },
  get offline() { return t('scanner.noConnection'); },
};
export const reasonLabel = (r?: string) => (r ? (REASONS[r] ?? r.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())) : '');

/** Ticket codes read in groups of four at the door: 7KQ2 MX9P LA. */
export const groupCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1 ');

/** Order ids are long: the tail is enough to find it in Orders. */
export const shortOrder = (id?: string) => (id ? `#${id.slice(-6).toUpperCase()}` : '');
