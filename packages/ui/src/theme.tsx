import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from 'react';

/**
 * Colour themes. The token values live in themes.css (`html[data-theme="…"]`); the list of themes
 * (ids, labels, swatches) lives in @starticks/shared THEMES and is passed to ThemePicker by each app.
 */
export const THEME_STORAGE_KEY = 'starticks.theme';
export const DEFAULT_THEME = 'light';
const EVENT = 'starticks:theme';

/** Shape of an entry in @starticks/shared THEMES. */
export interface ThemeOption<T extends string = string> {
  id: T;
  label: string;
  description: string;
  dark: boolean;
  /** [background, surface, text, accent] */
  swatch: readonly string[];
}

function readStored(): string | null {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** The theme currently applied to <html>. */
export function currentTheme(): string {
  if (typeof document === 'undefined') return DEFAULT_THEME;
  return document.documentElement.dataset.theme || DEFAULT_THEME;
}

function syncMetaColor() {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) return;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--c-surface').trim();
  if (bg) meta.content = bg;
}

/** Applies a theme to the page, remembers it on this device and tells any open ThemePicker. */
export function applyTheme(id: string, opts: { persist?: boolean } = {}) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const changed = root.dataset.theme !== id;
  root.dataset.theme = id;
  if (opts.persist !== false) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, id);
    } catch {
      /* storage blocked (private mode): the theme still applies for this visit */
    }
  }
  syncMetaColor();
  if (changed) window.dispatchEvent(new CustomEvent(EVENT, { detail: id }));
}

let initialised = false;
/**
 * Applies the stored theme. Call once, synchronously, before the first render so there is no
 * flash of the default theme. Also keeps tabs in sync and follows the OS for "auto".
 */
export function initTheme(fallback: string = DEFAULT_THEME) {
  if (typeof document === 'undefined') return;
  applyTheme(readStored() || fallback, { persist: false });
  if (initialised) return;
  initialised = true;
  window.addEventListener('storage', (e) => {
    if (e.key === THEME_STORAGE_KEY && e.newValue) applyTheme(e.newValue, { persist: false });
  });
  try {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (currentTheme() === 'auto') syncMetaColor();
    });
  } catch {
    /* old browsers */
  }
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

/** The applied theme id, re-rendering when it changes anywhere (picker, sign-in, another tab). */
export function useTheme(): string {
  return useSyncExternalStore(subscribe, currentTheme, () => DEFAULT_THEME);
}

export type ThemeSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

/**
 * Theme choice with optional account sync: applies instantly, then (debounced, so arrowing through
 * the picker doesn't spam the API) calls `save`. On failure the local choice is kept and status is
 * 'error'.
 */
export function useThemeSetting(save?: (id: string) => Promise<unknown>) {
  const theme = useTheme();
  const [status, setStatus] = useState<ThemeSaveStatus>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => () => clearTimeout(timer.current), []);
  const choose = useCallback((id: string) => {
    applyTheme(id);
    const fn = saveRef.current;
    if (!fn) return;
    clearTimeout(timer.current);
    setStatus('saving');
    timer.current = setTimeout(() => {
      fn(id).then(
        () => setStatus('saved'),
        () => setStatus('error'),
      );
    }, 450);
  }, []);
  return { theme, choose, status };
}

/* ---------------------------------------------------------------- Picker */

function MiniPreview({ swatch }: { swatch: readonly string[] }) {
  const [bg, surface, text, accent] = swatch;
  return (
    <span className="tpreview__pane" style={{ '--p-bg': bg, '--p-surface': surface, '--p-text': text, '--p-accent': accent } as CSSProperties}>
      <span className="tpreview__bar">
        <span className="tpreview__dot" />
        <span className="tpreview__line" style={{ width: '34%' }} />
      </span>
      <span className="tpreview__card">
        <span className="tpreview__img" />
        <span className="tpreview__line" style={{ width: '80%' }} />
        <span className="tpreview__line tpreview__line--soft" style={{ width: '55%' }} />
        <span className="tpreview__cta" />
      </span>
    </span>
  );
}

/**
 * Grid of theme cards with a live mini preview. A single-select radiogroup: Tab enters at the selected
 * card, arrow keys (in grid order), Home and End move and select, Space/Enter select.
 */
export function ThemePicker<T extends string>({
  themes,
  value,
  onChange,
  label = 'Colour theme',
  compact,
}: {
  themes: readonly ThemeOption<T>[];
  value: string;
  onChange: (id: T) => void;
  label?: string;
  /** Smaller cards, for menus and dialogs. */
  compact?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const idx = Math.max(0, themes.findIndex((t) => t.id === value));
  const darkSwatch = themes.find((t) => t.id === 'dark')?.swatch;

  const columns = () => {
    const items = ref.current?.querySelectorAll<HTMLElement>('[role="radio"]');
    if (!items?.length) return 1;
    const top = items[0]!.offsetTop;
    let n = 0;
    for (const el of items) if (el.offsetTop === top) n++;
    return Math.max(1, n);
  };

  const move = (to: number) => {
    const n = themes.length;
    const next = ((to % n) + n) % n;
    onChange(themes[next]!.id);
    ref.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const k = e.key;
    let to: number | null = null;
    if (k === 'ArrowRight') to = idx + 1;
    else if (k === 'ArrowLeft') to = idx - 1;
    else if (k === 'ArrowDown') to = Math.min(themes.length - 1, idx + columns());
    else if (k === 'ArrowUp') to = Math.max(0, idx - columns());
    else if (k === 'Home') to = 0;
    else if (k === 'End') to = themes.length - 1;
    if (to === null) return;
    e.preventDefault();
    move(to);
  };

  return (
    <div ref={ref} className={`tpicker${compact ? ' tpicker--compact' : ''}`} role="radiogroup" aria-label={label} onKeyDown={onKey}>
      {themes.map((t, i) => {
        const on = i === idx;
        return (
          <div
            key={t.id}
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            className="tcard"
            data-dark={t.dark || undefined}
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault();
                onChange(t.id);
              }
            }}
          >
            <span className="tpreview" aria-hidden="true">
              <MiniPreview swatch={t.swatch} />
              {t.id === 'auto' && darkSwatch && (
                <span className="tpreview__half">
                  <MiniPreview swatch={darkSwatch} />
                </span>
              )}
              <span className="tcard__check">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m5 12 5 5L20 7" />
                </svg>
              </span>
            </span>
            <span className="tcard__text">
              <span className="tcard__label">
                <span className="tcard__dots" aria-hidden="true">
                  {t.swatch.slice(0, 4).map((c, j) => (
                    <span key={j} style={{ background: c }} />
                  ))}
                </span>
                {t.label}
              </span>
              {!compact && <span className="tcard__desc">{t.description}</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Compact native select, for footers and signed-out visitors. */
export function ThemeSelect<T extends string>({ themes, value, onChange, label = 'Theme', className }: { themes: readonly ThemeOption<T>[]; value: string; onChange: (id: T) => void; label?: string; className?: string }) {
  const current = themes.find((t) => t.id === value) ?? themes[0];
  return (
    <label className={`tselect${className ? ` ${className}` : ''}`}>
      <span className="tselect__dot" aria-hidden="true" style={{ background: current ? `linear-gradient(135deg, ${current.swatch[0]} 50%, ${current.swatch[3]} 50%)` : undefined }} />
      <span className="tselect__label" aria-hidden="true">{label}</span>
      <span aria-hidden="true">{current?.label}</span>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {themes.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>
      <svg className="tselect__chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </label>
  );
}
