import { useState, type ReactNode } from 'react';
import { Alert, Badge, Button, Icon, Modal, type IconName } from '@starticks/ui';
import type { Tone } from './format';
import { errMsg } from './format';
import { t, locale } from '../../../i18n';

/** Confirm step for destructive or money-moving actions. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  danger,
  consent,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** When set, the user must tick this before confirming. */
  consent?: string;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);
  const [error, setError] = useState('');
  const close = () => {
    if (busy) return;
    setOk(false);
    setError('');
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      width={480}
      footer={
        <div className="ws-modal-actions">
          <Button variant="ghost" onClick={close} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={busy}
            disabled={!!consent && !ok}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await onConfirm();
                setOk(false);
                onClose();
              } catch (e) {
                setError(errMsg(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="stack" style={{ '--gap': '14px' } as React.CSSProperties}>
        <div className="text-sm ws-prose">{children}</div>
        {consent && (
          <label className="check ws-consent">
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
            <span>{consent}</span>
          </label>
        )}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    </Modal>
  );
}

export function StatusBadge({ tone, icon, children }: { tone: Tone; icon?: IconName; children: ReactNode }) {
  return (
    <Badge tone={tone} dot={!icon}>
      {icon && <Icon name={icon} size={13} />}
      {children}
    </Badge>
  );
}

/** Change vs the previous period, with an arrow and words (never colour alone). */
export function Delta({ cur, prev, inverse, format }: { cur: number | null; prev: number | null | undefined; inverse?: boolean; format?: (n: number) => string }) {
  if (prev === undefined) return null;
  if (cur === null || prev === null) return <span className="ws-delta">{t('workspaceUi.noComparison')}</span>;
  if (prev === 0) return <span className="ws-delta">{cur === 0 ? t('workspaceUi.noChange') : t('workspaceUi.newVsPreviousPeriod')}</span>;
  const d = (cur - prev) / Math.abs(prev);
  const up = d > 0;
  const good = inverse ? !up : up;
  const flat = Math.abs(d) < 0.005;
  return (
    <span className={`ws-delta ${flat ? '' : good ? 'ws-delta--good' : 'ws-delta--bad'}`}>
      {flat ? t('workspaceUi.noChange') : `${up ? '▲' : '▼'} ${Math.abs(d * 100).toFixed(0)}%`}
      <span className="muted"> {t('workspaceUi.vs')}{' '}{format ? format(prev) : prev.toLocaleString(locale())}</span>
    </span>
  );
}

export function Stat({ label, value, sub, note, delta, strong }: { label: string; value: ReactNode; sub?: ReactNode; note?: ReactNode; delta?: ReactNode; strong?: boolean }) {
  return (
    <div className={`card ws-stat ${strong ? 'ws-stat--strong' : ''}`}>
      <div className="ws-stat__label">{label}</div>
      <div className="ws-stat__value tnum">{value}</div>
      {delta}
      {sub && <div className="ws-stat__sub">{sub}</div>}
      {note && <div className="ws-stat__note">{note}</div>}
    </div>
  );
}

export function SectionCard({ title, sub, action, children, id }: { title: string; sub?: ReactNode; action?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="card section ws-section" aria-labelledby={id}>
      <div className="ws-section__head">
        <div className="ws-section__titles">
          <h2 id={id}>{title}</h2>
          {sub && <p className="muted text-sm">{sub}</p>}
        </div>
        {action && <div className="ws-section__action">{action}</div>}
      </div>
      {children}
    </section>
  );
}

export function ChannelGlyph({ channel, size = 28 }: { channel: 'starticks' | 'facebook' | 'instagram'; size?: number }) {
  const letter = channel === 'starticks' ? 'S' : channel === 'facebook' ? 'f' : 'IG';
  return (
    <span
      className={`ws-glyph ws-glyph--${channel}`}
      style={{
        width: size,
        height: size,
        fontSize: size * (letter.length > 1 ? 0.38 : 0.5),
      }}
      aria-hidden="true"
    >
      {letter}
    </span>
  );
}
