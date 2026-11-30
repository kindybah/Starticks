import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

/* ---------------------------------------------------------------- Icons */
const ICONS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm9 16-4-4',
  pin: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  calendar: 'M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z',
  clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  heart: 'M12 20s-7.5-4.6-9.2-9.3C1.6 7.4 3.8 4 7.2 4c2 0 3.6 1.1 4.8 2.8C13.2 5.1 14.8 4 16.8 4c3.4 0 5.6 3.4 4.4 6.7C19.5 15.4 12 20 12 20Z',
  ticket: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 6v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-6V7Zm10-2v14',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
  chevronDown: 'm6 9 6 6 6-6',
  chevronRight: 'm9 6 6 6-6 6',
  chevronLeft: 'm15 6-6 6 6 6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  x: 'M6 6l12 12M18 6 6 18',
  check: 'm5 12 5 5L20 7',
  share: 'M12 3v12m0-12L8 7m4-4 4 4M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6',
  upload: 'M12 16V4m0 0L8 8m4-4 4 4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  chart: 'M4 20V10m6 10V4m6 16v-7m4 7H2',
  qr: 'M4 4h6v6H4V4Zm10 0h6v6h-6V4ZM4 14h6v6H4v-6Zm10 0h2v2h-2v-2Zm4 0h2v2h-2v-2Zm-4 4h2v2h-2v-2Zm4 0h2v2h-2v-2Z',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14.5 3h-4l-.4 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2l.4 2.6h4l.4-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z',
  home: 'M4 11 12 4l8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1v-9Z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  logout: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5m5 5H4',
  external: 'M14 4h6v6m0-6-9 9M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-9-9h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z',
  filter: 'M4 5h16l-6 7.5V19l-4 2v-8.5L4 5Z',
  edit: 'M4 20h4L19 9l-4-4L4 16v4Zm9-13 4 4',
  trash: 'M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  download: 'M12 4v12m0 0-4-4m4 4 4-4M4 20h16',
  menu: 'M4 6h16M4 12h16M4 18h16',
  image: 'M4 5h16v14H4V5Zm0 11 4-4 3 3 4-5 5 6M9 9.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
  copy: 'M9 9h10v10H9V9Zm-4 6V5h10',
  shield: 'M12 3 5 6v6c0 4.4 3 7.6 7 9 4-1.4 7-4.6 7-9V6l-7-3Z',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4V8Zm8 9a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  spark: 'M12 3l2.2 5.6L20 11l-5.8 2.4L12 19l-2.2-5.6L4 11l5.8-2.4L12 3Z',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0m1-9a3 3 0 1 0 0-6m2 15h3a5 5 0 0 0-4-5',
  dollar: 'M12 3v18m4-14H10a2.5 2.5 0 0 0 0 5h4a2.5 2.5 0 0 1 0 5H7',
  arrowRight: 'M5 12h14m-6-6 6 6-6 6',
  arrowLeft: 'M19 12H5m6-6-6 6 6 6',
  star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3Z',
  message: 'M4 5h16v11H9l-5 4V5Z',
  send: 'M21 3 10 14m11-11-7 18-4-7-7-4 18-7Z',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-11.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14m0 3h.01',
  verified: 'M12 2.5 14.6 4l3-.2 1 2.8 2.5 1.7-.9 2.9.9 2.9-2.5 1.7-1 2.8-3-.2L12 21.5 9.4 20l-3 .2-1-2.8L2.9 15.7l.9-2.9-.9-2.9 2.5-1.7 1-2.8 3 .2L12 2.5Zm-3.5 9.7 2.4 2.4 4.6-4.8',
  phone: 'M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2Z',
  mail: 'M3 5h18v14H3V5Zm0 1 9 7 9-7',
  file: 'M6 2h8l5 5v15H6V2Zm8 0v5h5',
  lock: 'M6 11h12v10H6V11Zm2 0V8a4 4 0 1 1 8 0v3',
  building: 'M4 21V4h10v17M14 9h6v12M8 8h2m-2 4h2m-2 4h2M3 21h18',
} as const;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20, className, style, filled }: { name: IconName; size?: number; className?: string; style?: CSSProperties; filled?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={{ flex: 'none', ...style }}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/* ---------------------------------------------------------------- Brand */
/**
 * Starticks mark: black squircle, yellow ticket with notches and a perforation, a black four-point
 * spark (the "star") and a teal check-in light on the stub. Drawn on a 64-unit grid so it stays
 * crisp from a 16px favicon to a 1024px app icon.
 */
export function LogoMark({ size = 32, onDark }: { size?: number; onDark?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={{ flex: 'none' }}>
      <rect width="64" height="64" rx="16" fill="#000" />
      {onDark && <rect x="0.5" y="0.5" width="63" height="63" rx="15.5" fill="none" stroke="rgb(255 255 255 / 0.22)" />}
      <path
        d="M17 18h30a5 5 0 0 1 5 5v5a4 4 0 0 0 0 8v5a5 5 0 0 1-5 5H17a5 5 0 0 1-5-5v-5a4 4 0 0 0 0-8v-5a5 5 0 0 1 5-5Z"
        fill="#FFC32C"
      />
      <path d="M40 21.5v21" stroke="#000" strokeWidth="2" strokeLinecap="round" strokeDasharray="0.5 4.2" />
      <path d="M26 22.5c.9 5.2 3.8 8.6 9 9.5-5.2.9-8.1 4.3-9 9.5-.9-5.2-3.8-8.6-9-9.5 5.2-.9 8.1-4.3 9-9.5Z" fill="#000" />
      <circle cx="44.5" cy="32" r="2.6" fill="#00D9C5" stroke="#000" strokeWidth="1.5" />
    </svg>
  );
}

/** Full lockup. `onDark` switches the wordmark to white for dark backgrounds. */
export function Logo({ product, size = 32, onDark }: { product?: string; size?: number; onDark?: boolean }) {
  return (
    <span className="row" style={{ gap: size * 0.3 }}>
      <LogoMark size={size} onDark={onDark} />
      <span
        style={{
          fontWeight: 800,
          fontSize: size * 0.7,
          letterSpacing: '-0.045em',
          lineHeight: 1,
          color: onDark ? '#fff' : 'var(--c-ink)',
        }}
      >
        starticks
      </span>
      {product && (
        <span
          className="badge"
          style={{ marginLeft: 2, background: 'var(--c-yellow)', color: 'var(--c-on-yellow)', textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 10 }}
        >
          {product}
        </span>
      )}
    </span>
  );
}

/* ---------------------------------------------------------------- Button */
type Variant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';
export function buttonClass(variant: Variant = 'primary', size: Size = 'md', opts: { block?: boolean; icon?: boolean } = {}) {
  return cx('btn', `btn--${variant}`, size !== 'md' && `btn--${size}`, opts.block && 'btn--block', opts.icon && 'btn--icon');
}

export function Button({
  variant = 'primary',
  size = 'md',
  block,
  loading,
  icon,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; block?: boolean; loading?: boolean; icon?: IconName }) {
  const iconOnly = !!icon && !children;
  return (
    <button
      type={type}
      className={cx(buttonClass(variant, size, { block, icon: iconOnly }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="spinner" /> : icon && <Icon name={icon} size={size === 'sm' ? 16 : 18} />}
      {children}
    </button>
  );
}

/* ---------------------------------------------------------------- Form */
export function Field({
  label,
  hint,
  error,
  children,
  optional,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  optional?: boolean;
  children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactElement;
}) {
  const id = useId();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
        {optional && <span className="muted" style={{ fontWeight: 500 }}> {uiT('optional')}</span>}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {error ? (
        <span className="field__error" id={`${id}-err`} role="alert">
          {error}
        </span>
      ) : (
        hint && (
          <span className="field__hint" id={`${id}-hint`}>
            {hint}
          </span>
        )
      )}
    </div>
  );
}

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx('input', p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...p} className={cx('input', p.className)} />
);
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx('input', p.className)} />;

/* ---------------------------------------------------------------- Display */
export function Badge({ tone, dot, children }: { tone?: 'brand' | 'success' | 'warning' | 'danger'; dot?: boolean; children: ReactNode }) {
  return (
    <span className={cx('badge', tone && `badge--${tone}`)}>
      {dot && <span className="badge__dot" />}
      {children}
    </span>
  );
}

const GRADIENTS = [
  ['#000000', '#2b2b31'],
  ['#ffc32c', '#ff9f1c'],
  ['#00d9c5', '#00897b'],
  ['#000000', '#00a896'],
  ['#1d1d22', '#ffc32c'],
  ['#00bfae', '#ffc32c'],
  ['#111114', '#3a3a42'],
] as const;
function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Event cover. Falls back to a deterministic brand gradient if the image is missing or fails to load. */
export function Cover({ src, alt, seed, ratio = '2 / 1', emoji, className, style }: { src?: string; alt: string; seed: string; ratio?: string; /** Fallback art when there's no image: an emoji or an element (e.g. a 3D category icon). */ emoji?: ReactNode; className?: string; style?: CSSProperties }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const [a, b] = GRADIENTS[hash(seed) % GRADIENTS.length]!;
  return (
    <div className={cx('cover', className)} style={{ '--ratio': ratio, '--cover-bg': `linear-gradient(135deg, ${a}, ${b})`, ...style } as CSSProperties}>
      {src && !failed ? (
        <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <div className="cover__fallback" role="img" aria-label={alt}>
          {emoji ?? <LogoMark size={48} />}
        </div>
      )}
    </div>
  );
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <span className="avatar" style={{ '--size': `${size}px` } as CSSProperties} aria-hidden="true">
      {initials || '?'}
    </span>
  );
}

export function Spinner({ label }: { label?: string }) {
  label ??= uiT('loading');
  return (
    <span role="status" style={{ color: 'var(--c-brand)', display: 'inline-flex' }}>
      <span className="spinner" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function PageSpinner() {
  return (
    <div style={{ display: 'grid', placeItems: 'center', padding: '96px 0' }}>
      <Spinner />
    </div>
  );
}

export function Skeleton({ h = 16, w = '100%', r }: { h?: number | string; w?: number | string; r?: number }) {
  return <div className="skeleton" style={{ height: h, width: w, borderRadius: r }} />;
}

export function EmptyState({ icon = 'spark', title, body, action }: { icon?: IconName; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty__icon">
        <Icon name={icon} size={28} />
      </div>
      <div className="empty__title">{title}</div>
      {body && <p className="empty__body">{body}</p>}
      {action}
    </div>
  );
}

export function Alert({ tone = 'info', children }: { tone?: 'info' | 'error' | 'warning'; children: ReactNode }) {
  return (
    <div className={cx('alert', `alert--${tone}`)} role={tone === 'error' ? 'alert' : undefined}>
      {children}
    </div>
  );
}

export function Progress({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

/* ---------------------------------------------------------------- Tabs */
export function Tabs<T extends string>({ items, value, onChange, label }: { items: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((i) => (
        <button key={i.value} role="tab" className="tab" aria-selected={i.value === value} onClick={() => onChange(i.value)}>
          {i.label}
          {i.count !== undefined && <span className="tab__count">{i.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- Quantity */
export function QtyStepper({ value, min = 0, max, onChange, label }: { value: number; min?: number; max: number; onChange: (n: number) => void; label: string }) {
  return (
    <div className="qty" role="group" aria-label={label}>
      <button className="qty__btn" onClick={() => onChange(value - 1)} disabled={value <= min} aria-label={uiT('fewer', { label })}>
        <Icon name="minus" size={16} />
      </button>
      <span className="qty__val" aria-live="polite">
        {value}
      </span>
      <button className="qty__btn" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={uiT('more', { label })}>
        <Icon name="plus" size={16} />
      </button>
    </div>
  );
}

/* ---------------------------------------------------------------- Modal */
export function Modal({ open, onClose, title, children, width, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; width?: number; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the latest onClose without re-running the open effect (which would steal focus) on every render.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'Tab' && ref.current) {
        const f = ref.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    ref.current?.querySelector<HTMLElement>('[data-autofocus], input, button')?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} ref={ref} style={{ '--modal-w': width ? `${width}px` : undefined } as CSSProperties}>
        <div className="modal__head">
          <div className="modal__title">{title}</div>
          <span className="spacer" />
          <Button variant="ghost" icon="x" aria-label={uiT('close')} onClick={onClose} />
        </div>
        <div className="modal__body">{children}</div>
        {footer && <div style={{ padding: '16px 24px', borderTop: '1px solid var(--c-line)' }}>{footer}</div>}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Toast */
type ToastT = { id: number; message: string; tone: 'success' | 'error' | 'info' };
const ToastCtx = createContext<(message: string, tone?: ToastT['tone']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastT[]>([]);
  const push = useCallback((message: string, tone: ToastT['tone'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={cx('toast', `toast--${t.tone}`)}>
            {t.tone === 'success' && <Icon name="check" />}
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------------------------------------------------------------- Hooks */
/** Minimal data loader: { data, error, loading, reload }. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: Error; loading: boolean }>({ loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    fn().then(
      (data) => live && setState({ data, loading: false }),
      (error: Error) => live && setState({ error, loading: false }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload, setData: (data: T) => setState({ data, loading: false }) };
}

/* ---------------------------------------------------------------- Theme */
export { applyTheme, currentTheme, initTheme, ThemePicker, ThemeSelect, useTheme, useThemeSetting, DEFAULT_THEME, THEME_STORAGE_KEY } from './theme';
export type { ThemeOption, ThemeSaveStatus } from './theme';
import { uiT } from './i18n';
export { uiT, useUiT, currentLanguage, I18nProvider, LanguageSwitch, applyLanguage, hasChosenLanguage, useI18n, useLanguage, useT } from './i18n';
