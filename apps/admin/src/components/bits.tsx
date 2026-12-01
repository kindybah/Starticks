import { useState, type ReactNode } from 'react';
import { Badge, Button, Icon, Modal, type IconName } from '@starticks/ui';
import type { EventStatus } from '@starticks/shared';
import { t } from '../i18n';

export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="pagehead">
      <div>
        <h2 className="pagehead__title">{title}</h2>
        {sub && <p className="muted pagehead__sub">{sub}</p>}
      </div>
      {actions && <div className="row pagehead__actions">{actions}</div>}
    </div>
  );
}

export function Kpi({ icon, label, value, hint, tone }: { icon: IconName; label: string; value: ReactNode; hint?: ReactNode; tone?: 'yellow' | 'teal' | 'ink' }) {
  return (
    <div className="kpi card">
      <span className={`kpi__icon kpi__icon--${tone ?? 'ink'}`}>
        <Icon name={icon} size={18} />
      </span>
      <span className="kpi__label">{label}</span>
      <span className="kpi__value">{value}</span>
      {hint && <span className="kpi__hint">{hint}</span>}
    </div>
  );
}

export function StatusBadge({ status }: { status: EventStatus }) {
  if (status === 'published')
    return (
      <Badge tone="success" dot>
        {t('common.published')}
      </Badge>
    );
  if (status === 'cancelled')
    return (
      <Badge tone="danger" dot>
        {t('common.cancelled')}
      </Badge>
    );
  return <Badge dot>{t('common.draft')}</Badge>;
}

export function SearchBox({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <div className="searchbox">
      <Icon name="search" size={16} />
      <input aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      {value && (
        <button aria-label={t('bits.clearSearch')} onClick={() => onChange('')}>
          <Icon name="x" size={14} />
        </button>
      )}
    </div>
  );
}

export interface ConfirmSpec {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** When set, the user must type this word (any case) to enable the button (for destructive actions). */
  typeToConfirm?: string;
  run: () => Promise<void>;
}

/** Confirmation modal that stays open and shows the API error if the action fails. */
export function useConfirm() {
  const [spec, setSpec] = useState<ConfirmSpec | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [typed, setTyped] = useState('');
  const close = () => {
    if (busy) return;
    setSpec(null);
    setError('');
    setTyped('');
  };
  const ask = (s: ConfirmSpec) => {
    setError('');
    setTyped('');
    setSpec(s);
  };
  const go = async () => {
    if (!spec) return;
    setBusy(true);
    setError('');
    try {
      await spec.run();
      setSpec(null);
      setTyped('');
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.somethingWentWrong'));
    } finally {
      setBusy(false);
    }
  };
  const blocked = !!spec?.typeToConfirm && typed.trim().toUpperCase() !== spec.typeToConfirm.toUpperCase();
  const node = (
    <Modal
      open={!!spec}
      onClose={close}
      title={spec?.title ?? ''}
      width={480}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="secondary" onClick={close} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant={spec?.danger ? 'danger' : 'primary'} onClick={go} loading={busy} disabled={blocked}>
            {spec?.confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="stack" style={{ '--gap': '14px' } as React.CSSProperties}>
        <div className="confirm__body">{spec?.body}</div>
        {spec?.typeToConfirm && (
          <label className="field">
            <span className="field__label">
              {t('bits.type')}{' '}<code className="code">{spec.typeToConfirm}</code> {' '}{t('bits.confirm')}
            </span>
            <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </label>
        )}
        {error && (
          <div className="alert alert--error" role="alert">
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
  return { ask, node };
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="card skel-table">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skel-row">
          <div className="skeleton" style={{ width: 36, height: 36, borderRadius: 8 }} />
          <div className="skeleton" style={{ flex: 2, height: 14 }} />
          <div className="skeleton" style={{ flex: 1, height: 14 }} />
          <div className="skeleton" style={{ flex: 1, height: 14 }} />
        </div>
      ))}
    </div>
  );
}

export function StarIcon({ filled, size = 18 }: { filled?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flex: 'none' }}>
      <path
        d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5Z"
        fill={filled ? '#FFC32C' : 'none'}
        stroke={filled ? '#000' : 'currentColor'}
        strokeWidth={filled ? 1.4 : 2}
        strokeLinejoin="round"
      />
    </svg>
  );
}

const VERIFICATION_BADGE: Record<string, { tone?: 'brand' | 'success' | 'warning' | 'danger'; label: string }> = {
  approved: { tone: 'success', get label() { return t('bits.verified'); } },
  pending: { tone: 'warning', get label() { return t('bits.pendingReview'); } },
  rejected: { tone: 'danger', get label() { return t('bits.rejected'); } },
  unverified: { get label() { return t('bits.notVerified'); } },
};

/** Organizer verification status (approved / pending / rejected / unverified). */
export function VerificationBadge({ status }: { status?: string }) {
  const b = VERIFICATION_BADGE[status ?? 'unverified'] ?? VERIFICATION_BADGE.unverified!;
  return (
    <Badge tone={b.tone} dot>
      {b.label}
    </Badge>
  );
}
