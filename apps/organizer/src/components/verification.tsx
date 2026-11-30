import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import type { VerificationStatus } from '@starticks/shared';
import { Button, Icon, Modal, buttonClass, cx } from '@starticks/ui';
import { useAuth } from '../auth';

export const STATUS_META: Record<VerificationStatus, { label: string; tone: 'neutral' | 'warning' | 'success' | 'danger' }> = {
  unverified: { label: 'Not verified', tone: 'neutral' },
  pending: { label: 'Under review', tone: 'warning' },
  approved: { label: 'Verified', tone: 'success' },
  rejected: { label: 'Needs changes', tone: 'danger' },
};

/** The signed-in organizer's verification status (demo accounts count as approved, like the API). */
export function useVerificationStatus(): VerificationStatus {
  const { user } = useAuth();
  return user?.organizerVerification ?? 'unverified';
}

/** Small teal "verified" seal, shown next to the organizer name. */
export function VerifiedSeal({ size = 16, label = 'Verified organizer' }: { size?: number; label?: string }) {
  return (
    <span className="vseal" role="img" aria-label={label} title={label}>
      <Icon name="verified" size={size} />
    </span>
  );
}

/** Dot for the sidebar item (hidden from screen readers; the link text carries the status). */
export function StatusDot({ status }: { status: VerificationStatus }) {
  if (status === 'approved')
    return (
      <span className="navlink__end navlink__ok" aria-hidden="true">
        <Icon name="check" size={14} />
      </span>
    );
  return <span className={cx('navlink__end statusdot', `statusdot--${status}`)} aria-hidden="true" />;
}

const COPY: Record<Exclude<VerificationStatus, 'approved'>, { icon: 'shield' | 'clock' | 'x'; title: string; body: string; cta: string }> = {
  unverified: {
    icon: 'shield',
    title: 'Verify your organizer account to publish',
    body: 'Before an event goes live, we confirm who’s behind it. It keeps attendees safe and makes sure you get paid. It takes about 5 minutes, and your event is saved as a draft in the meantime.',
    cta: 'Start verification',
  },
  rejected: {
    icon: 'x',
    title: 'Your verification needs a few changes',
    body: 'We couldn’t approve your organizer account yet. See what to fix, update your details and resubmit. Your event is saved as a draft.',
    cta: 'Fix and resubmit',
  },
  pending: {
    icon: 'clock',
    title: 'Your verification is under review',
    body: 'Thanks for submitting your details. Reviews usually take 1–2 business days. We’ll let you know as soon as you’re approved, and then you can publish. Your event is saved as a draft.',
    cta: 'View status',
  },
};

/**
 * Turns the API's "publish needs verification" refusal (403 with issues.verification) into a friendly dialog.
 * `check(err)` returns true when it handled the error.
 */
export function useVerificationGate() {
  const [status, setStatus] = useState<VerificationStatus | null>(null);
  const { refresh } = useAuth();
  const check = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 403 && err.issues?.verification) {
        const s = err.issues.verification as VerificationStatus;
        setStatus(s === 'approved' ? 'pending' : s);
        void refresh().catch(() => undefined);
        return true;
      }
      return false;
    },
    [refresh],
  );
  const c = status && status !== 'approved' ? COPY[status] : null;
  const dialog = (
    <Modal
      open={!!c}
      onClose={() => setStatus(null)}
      title={c?.title ?? ''}
      width={480}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <Button variant="secondary" onClick={() => setStatus(null)}>
            {status === 'pending' ? 'Got it' : 'Not now'}
          </Button>
          <Link to="/verification" className={buttonClass('primary')} onClick={() => setStatus(null)} data-autofocus>
            {c?.cta} <Icon name="arrowRight" size={18} />
          </Link>
        </div>
      }
    >
      {c && (
        <div className="gate">
          <span className={cx('gate__icon', `gate__icon--${status}`)} aria-hidden="true">
            <Icon name={c.icon} size={24} />
          </span>
          <p>{c.body}</p>
        </div>
      )}
    </Modal>
  );
  return { check, dialog };
}
