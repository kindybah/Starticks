import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Avatar, Badge, Cover, Icon, type IconName } from '@starticks/ui';
import { type PublicEvent } from '@starticks/shared';
import { CATEGORIES } from '../i18n/shared';
import { displayUrl, phaseOf } from '../lib';
import { t } from '../i18n';

export function StatusBadge({ event }: { event: Pick<PublicEvent, 'status' | 'endsAt' | 'soldOut'> }) {
  const p = phaseOf(event);
  if (p === 'draft') return <Badge dot>{t('common.draft')}</Badge>;
  if (p === 'ended') return <Badge>{t('common.ended')}</Badge>;
  if (p === 'sold_out') return <Badge tone="warning" dot>{t('bits.soldOut')}</Badge>;
  return <Badge tone="success" dot>{t('bits.sale')}</Badge>;
}

export const emojiFor = (category: string) => CATEGORIES.find((c) => c.id === category)?.icon;

export function Thumb({ event, size = 56 }: { event: Pick<PublicEvent, 'id' | 'coverUrl' | 'title' | 'category'>; size?: number }) {
  return (
    <Cover
      src={event.coverUrl}
      alt=""
      seed={event.id}
      ratio="1 / 1"
      emoji={emojiFor(event.category)}
      className="thumb"
      style={{ width: size, borderRadius: 10, flex: 'none', '--thumb-fs': `${Math.round(size * 0.45)}px` } as React.CSSProperties}
    />
  );
}

export interface MenuItem {
  label: string;
  icon: IconName;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  danger?: boolean;
}

/** Small kebab action menu. */
export function ActionMenu({ items, label }: { items: MenuItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div className="actions" ref={ref}>
      <button className="btn btn--ghost btn--sm btn--icon" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </button>
      {open && (
        <div className="menu" role="menu">
          {items.map((i) =>
            i.href && !i.disabled ? (
              <a key={i.label} role="menuitem" className="menu__item" href={i.href} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
                <Icon name={i.icon} size={18} /> {i.label}
              </a>
            ) : (
              <button
                key={i.label}
                role="menuitem"
                className={`menu__item ${i.danger ? 'menu__item--danger' : ''}`}
                disabled={i.disabled}
                onClick={() => {
                  setOpen(false);
                  i.onClick?.();
                }}
              >
                <Icon name={i.icon} size={18} /> {i.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

export function Kpi({ icon, label, value, sub }: { icon: IconName; label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card kpi">
      <div className="kpi__icon">
        <Icon name={icon} size={18} />
      </div>
      <div className="kpi__label">{label}</div>
      <div className="kpi__value">{value}</div>
      {sub && <div className="kpi__sub">{sub}</div>}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="searchbox">
      <Icon name="search" size={18} />
      <span className="sr-only">{placeholder}</span>
      <input type="search" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** Avatar with a photo when there is one (falls back to initials if it's missing or fails to load). */
export function UserAvatar({ name, url, size = 36, square }: { name: string; url?: string; size?: number; square?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  if (!url || failed) return <span className={square ? 'uavatar-fb uavatar-fb--square' : 'uavatar-fb'}><Avatar name={name} size={size} /></span>;
  return <img className={square ? 'uavatar uavatar--square' : 'uavatar'} src={displayUrl(url)} alt="" width={size} height={size} style={{ width: size, height: size }} onError={() => setFailed(true)} />;
}
