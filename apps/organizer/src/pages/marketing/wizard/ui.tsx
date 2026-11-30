import type { CSSProperties, ReactNode } from 'react';
import type { AdsCatalogue } from '@starticks/client';
import type { AdPackage, PublicEvent } from '@starticks/shared';
import type { Draft, allowedChannels } from './model';

export const gap = (g: number) => ({ '--gap': `${g}px` }) as CSSProperties;

export interface WizardCtx {
  catalogue: AdsCatalogue;
  events: PublicEvent[];
  event?: PublicEvent;
  pkg?: AdPackage;
  allowed: ReturnType<typeof allowedChannels>;
  isNew: boolean;
  organizer: string;
}

export interface StepProps {
  draft: Draft;
  update: (patch: Partial<Draft> | ((d: Draft) => Partial<Draft>)) => void;
  issues: Record<string, string>;
  ctx: WizardCtx;
}

export function Panel({ title, sub, children, id }: { title: string; sub?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="card panel" aria-labelledby={id}>
      <header>
        <h2 id={id}>{title}</h2>
        {sub && <p className="muted">{sub}</p>}
      </header>
      <div className="stack" style={gap(20)}>
        {children}
      </div>
    </section>
  );
}

/** Group-level error (role=alert so it's announced). */
export function GroupError({ children }: { children?: string }) {
  if (!children) return null;
  return (
    <span className="field__error" role="alert">
      {children}
    </span>
  );
}

/** Dollar input that edits integer cents. */
export function MoneyInput({ cents, onChange, id, max, ...rest }: { cents: number; onChange: (c: number) => void; id?: string; max?: number; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) {
  return (
    <div className="money">
      <span aria-hidden="true">$</span>
      <input
        {...rest}
        id={id}
        className="input"
        inputMode="decimal"
        defaultValue={(cents / 100).toFixed(2)}
        key={cents}
        onBlur={(e) => {
          const v = Math.round(Number(e.target.value.replace(/[^0-9.]/g, '')) * 100);
          const c = Number.isFinite(v) ? Math.min(max ?? Infinity, Math.max(0, v)) : cents;
          if (c !== cents) onChange(c);
          else e.target.value = (cents / 100).toFixed(2);
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </div>
  );
}
