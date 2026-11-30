import type { CSSProperties } from 'react';
import { CATEGORIES } from '@starticks/shared';

/** Per-category glow colour behind the 3D icon. */
export const CATEGORY_GLOW: Record<string, string> = {
  music: '#7C5CFF',
  nightlife: '#00D9C5',
  'performing-arts': '#FF8A3D',
  'food-drink': '#FFC32C',
  business: '#B07A55',
  hobbies: '#FF6FA8',
  'sports-fitness': '#8B7CFF',
  community: '#FFB020',
  tech: '#2FB5FF',
  family: '#FF4D6D',
};

/**
 * Premium 3D category icon (Fluent 3D emoji, MIT licence, self-hosted under /categories).
 * `animated`: gentle idle float (staggered per category) plus lift/tilt on hover; disabled for reduced motion.
 * Falls back to the category emoji if the image can't load.
 */
export function CategoryIcon({ id, size = 48, animated = false, className, label }: { id: string; size?: number; animated?: boolean; className?: string; label?: string }) {
  const cat = CATEGORIES.find((c) => c.id === id);
  if (!cat) return null;
  const i = CATEGORIES.indexOf(cat);
  return (
    <span
      className={`cicon${animated ? ' cicon--animated' : ''}${className ? ` ${className}` : ''}`}
      style={{ '--cicon-size': `${size}px`, '--cicon-glow': CATEGORY_GLOW[id] ?? '#FFC32C', '--cicon-delay': `${(i % 5) * -0.7}s` } as CSSProperties}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <img
        src={`/categories/${id}.webp`}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={(e) => {
          const el = e.currentTarget;
          el.replaceWith(Object.assign(document.createElement('span'), { className: 'cicon__emoji', textContent: cat.icon }));
        }}
      />
    </span>
  );
}
