import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon, Input, cx } from '@starticks/ui';
import { FONT_STACKS, PatternLayer, type TicketFontName, type TicketPatternName } from '@starticks/ui/ticket';
import { BRAND_SWATCHES, HEX } from './lib';
import { t } from '../i18n';

/* ------------------------------------------------------------------ inspector panel */

export function Panel({
  id,
  title,
  icon,
  open,
  onToggle,
  onReset,
  resetDisabled,
  children,
}: {
  id: string;
  title: string;
  icon?: ReactNode;
  open: boolean;
  onToggle: () => void;
  onReset?: () => void;
  resetDisabled?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={cx('ipanel', open && 'ipanel--open')} aria-labelledby={`${id}-h`}>
      <div className="ipanel__head">
        <h3 id={`${id}-h`} className="ipanel__title">
          <button type="button" className="ipanel__toggle" aria-expanded={open} aria-controls={`${id}-body`} onClick={onToggle}>
            {icon && <span className="ipanel__icon" aria-hidden="true">{icon}</span>}
            <span>{title}</span>
            <svg className="ipanel__chev" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </h3>
        {onReset && open && (
          <button type="button" className="ipanel__reset" onClick={onReset} disabled={resetDisabled} aria-label={t('controls.resetTitle', { title })}>
            {t('controls.reset')}
          </button>
        )}
      </div>
      {open && (
        <div className="ipanel__body" id={`${id}-body`}>
          {children}
        </div>
      )}
    </section>
  );
}

export function Row({ label, htmlFor, children, hint, error }: { label: ReactNode; htmlFor?: string; children: ReactNode; hint?: ReactNode; error?: string }) {
  return (
    <div className="irow">
      {htmlFor ? (
        <label className="irow__label" htmlFor={htmlFor}>
          {label}
        </label>
      ) : (
        <span className="irow__label">{label}</span>
      )}
      <div className="irow__ctl">{children}</div>
      {error ? (
        <span className="field__error irow__msg" role="alert">
          {error}
        </span>
      ) : (
        hint && <span className="irow__msg muted">{hint}</span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ radio-like choices */

/** Arrow keys move the selection inside a radiogroup (roving tabindex). */
function useRoving<T>(options: readonly T[], value: T, onChange: (v: T) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const i = options.indexOf(value);
    let n = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % options.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + options.length) % options.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = options.length - 1;
    if (n < 0) return;
    e.preventDefault();
    onChange(options[n]!);
    requestAnimationFrame(() => ref.current?.querySelectorAll<HTMLElement>('[role="radio"]')[n]?.focus());
  };
  return { ref, onKeyDown };
}

export function Segmented<T extends string>({ label, options, value, onChange, labels, size }: { label: string; options: readonly T[]; value: T; onChange: (v: T) => void; labels?: Partial<Record<T, ReactNode>>; size?: 'sm' }) {
  const r = useRoving(options, value, onChange);
  return (
    <div ref={r.ref} className={cx('seg', size === 'sm' && 'seg--sm')} role="radiogroup" aria-label={label} onKeyDown={r.onKeyDown}>
      {options.map((o) => (
        <button key={o} type="button" role="radio" aria-checked={value === o} tabIndex={value === o ? 0 : -1} className="seg__opt" onClick={() => onChange(o)}>
          {labels?.[o] ?? o}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className="itoggle">
      <span className="itoggle__text">
        <span id={`${id}-l`} className="itoggle__label">
          {label}
        </span>
        {hint && (
          <span id={`${id}-h`} className="text-xs muted">
            {hint}
          </span>
        )}
      </span>
      <button type="button" role="switch" aria-checked={checked} aria-labelledby={`${id}-l`} aria-describedby={hint ? `${id}-h` : undefined} className="st-switch" onClick={() => onChange(!checked)}>
        <span className="st-switch__knob" />
      </button>
    </div>
  );
}

export function Slider({ label, value, min, max, step = 1, onChange, format = (v) => String(v) }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  const id = useId();
  return (
    <div className="islider">
      <div className="islider__top">
        <label htmlFor={id} className="irow__label">
          {label}
        </label>
        <output htmlFor={id} className="islider__val">
          {format(value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={format(value)}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ '--pct': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
      />
    </div>
  );
}

/** A circular dial for gradient angles; drag, click, or use arrow keys (Shift = 15°). */
export function AngleDial({ value, onChange, colors }: { value: number; onChange: (deg: number) => void; colors: [string, string] }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const fromPointer = (x: number, y: number) => {
    const r = ref.current!.getBoundingClientRect();
    const a = (Math.atan2(y - (r.top + r.height / 2), x - (r.left + r.width / 2)) * 180) / Math.PI + 90;
    onChange(Math.round(((a + 360) % 360) / 5) * 5);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 15 : 5;
    let n: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') n = value + step;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') n = value - step;
    if (e.key === 'Home') n = 0;
    if (e.key === 'End') n = 355;
    if (n === null) return;
    e.preventDefault();
    onChange(((n % 360) + 360) % 360);
  };
  return (
    <div className="dialwrap">
      <div
        ref={ref}
        className="dial"
        role="slider"
        tabIndex={0}
        aria-label={t('controls.gradientAngle')}
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={value}
        aria-valuetext={t('controls.valueDegrees', { value })}
        onKeyDown={onKey}
        onPointerDown={(e) => {
          drag.current = true;
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          fromPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => drag.current && fromPointer(e.clientX, e.clientY)}
        onPointerUp={() => (drag.current = false)}
        style={{ background: `linear-gradient(${value}deg, ${colors[0]}, ${colors[1]})` }}
      >
        <span className="dial__hand" style={{ transform: `rotate(${value}deg)` }}>
          <span />
        </span>
      </div>
      <div className="dialwrap__num">
        <Input aria-label={t('controls.gradientAngleDegrees')} type="number" min={0} max={360} step={5} value={value} onChange={(e) => onChange(Math.max(0, Math.min(360, Math.round(Number(e.target.value) || 0))))} />
        <span className="muted text-sm">°</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ colour */

interface EyeDropperCtor {
  new (): { open: () => Promise<{ sRGBHex: string }> };
}
const eyeDropper = (): EyeDropperCtor | undefined => (typeof window !== 'undefined' ? (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper : undefined);

/** Normalises "#abc", "abc" or "rgb(…)" from the EyeDropper into #RRGGBB. */
function normHex(v: string) {
  const s = v.trim();
  const rgb = /rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(s);
  if (rgb) return `#${rgb.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  let h = s.startsWith('#') ? s.slice(1) : s;
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return `#${h}`.toUpperCase();
}

export function ColorField({ label, value, onChange, error, swatches = BRAND_SWATCHES, compact }: { label: string; value: string; onChange: (v: string) => void; error?: string; swatches?: string[]; compact?: boolean }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const valid = HEX.test(text);
  const ED = eyeDropper();
  const id = useId();
  async function pick() {
    if (!ED) return;
    try {
      const r = await new ED().open();
      onChange(normHex(r.sRGBHex));
    } catch {
      /* cancelled */
    }
  }
  return (
    <div className={cx('cfield', compact && 'cfield--compact')}>
      <div className="cfield__top">
        <label htmlFor={`${id}-hex`} className="irow__label">
          {label}
        </label>
        <div className="cfield__ctl">
          <label className="cfield__well" style={{ background: HEX.test(value) ? value : '#fff' }}>
            <span className="sr-only">{t('controls.labelColourPicker', { label })}</span>
            <input type="color" value={HEX.test(value) ? value.toLowerCase() : '#000000'} onChange={(e) => onChange(e.target.value.toUpperCase())} />
          </label>
          <Input
            id={`${id}-hex`}
            aria-invalid={!valid || !!error || undefined}
            aria-describedby={!valid || error ? `${id}-err` : undefined}
            className="cfield__hex"
            value={text}
            maxLength={7}
            spellCheck={false}
            onChange={(e) => {
              let v = e.target.value.trim().toUpperCase();
              if (v && !v.startsWith('#')) v = `#${v}`;
              setText(v);
              if (HEX.test(v)) onChange(v);
            }}
            onBlur={() => !HEX.test(text) && setText(value)}
          />
          {ED && (
            <button type="button" className="st-iconbtn" onClick={pick} aria-label={t('controls.pickTolowercaseColourScreen', { toLowerCase: label.toLowerCase() })} title={t('controls.eyedropper')}>
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <path d="m14 7 3 3m-9.5 9.5L4 21l1.5-3.5L14.5 8.5l3 3-10 8Zm8.5-14.5a2.1 2.1 0 0 1 3 3L18 9l-3-3 1.5-1.5Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </div>
      </div>
      {!compact && (
        <div className="cfield__swatches">
          {swatches.map((s) => (
            <button key={s} type="button" className={cx('swatch', s === value.toUpperCase() && 'swatch--on')} style={{ background: s }} aria-label={`${label}: ${s}`} aria-pressed={s === value.toUpperCase()} onClick={() => onChange(s)} />
          ))}
        </div>
      )}
      {(!valid || error) && (
        <span id={`${id}-err`} className="field__error" role="alert">
          {error ?? t('controls.useHexColourLike')}
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ pickers */

export const PATTERN_LABELS: Record<TicketPatternName, string> = {
  get none() { return t('controls.none'); },
  get dots() { return t('controls.dots'); },
  get grid() { return t('controls.grid'); },
  get lines() { return t('controls.lines'); },
  get waves() { return t('controls.waves'); },
  get confetti() { return t('controls.confetti'); },
  get halftone() { return t('controls.halftone'); },
  get topo() { return t('controls.topo'); },
};

export function PatternPicker({ value, onChange, colors }: { value: TicketPatternName; onChange: (v: TicketPatternName) => void; colors: { background: string; text: string; accent: string; alt: string } }) {
  const options = Object.keys(PATTERN_LABELS) as TicketPatternName[];
  const r = useRoving(options, value, onChange);
  return (
    <div ref={r.ref} className="patpick" role="radiogroup" aria-label={t('controls.backgroundPattern')} onKeyDown={r.onKeyDown}>
      {options.map((p) => (
        <button key={p} type="button" role="radio" aria-checked={value === p} tabIndex={value === p ? 0 : -1} className="patpick__opt" onClick={() => onChange(p)}>
          <span className="patpick__art" style={{ background: colors.background }}>
            {p === 'none' ? (
              <span className="patpick__none" style={{ color: colors.text }}>
                <Icon name="x" size={16} />
              </span>
            ) : (
              <PatternLayer kind={p} ink={colors.text} accent={colors.accent} alt={colors.alt} opacity={0.6} widthMm={22} heightMm={14} />
            )}
          </span>
          <span className="patpick__name">{PATTERN_LABELS[p]}</span>
        </button>
      ))}
    </div>
  );
}

export function FontPicker({ value, onChange, labels }: { value: TicketFontName; onChange: (v: TicketFontName) => void; labels: Record<TicketFontName, string> }) {
  const options = Object.keys(labels) as TicketFontName[];
  const r = useRoving(options, value, onChange);
  return (
    <div ref={r.ref} className="fontpick" role="radiogroup" aria-label={t('controls.typeface')} onKeyDown={r.onKeyDown}>
      {options.map((f) => (
        <button key={f} type="button" role="radio" aria-checked={value === f} tabIndex={value === f ? 0 : -1} className="fontpick__opt" onClick={() => onChange(f)}>
          <span className="fontpick__aa" style={{ fontFamily: FONT_STACKS[f] }} aria-hidden="true">
            Aa
          </span>
          <span className="fontpick__name">{labels[f]}</span>
        </button>
      ))}
    </div>
  );
}
