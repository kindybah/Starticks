import { Spinner, useT } from '@starticks/ui';
import type { RefundReason } from '@starticks/shared';

/** Custom checkout: GET /orders/:id/status every 2 s (it asks Stripe directly if the webhook is late). */
export const STATUS_POLL_MS = 2000;

/** Return URL of the USD custom checkout: Stripe adds session_id; our own navigation after confirm() adds elements=1. */
export const isElementsReturn = (params: URLSearchParams) => params.has('session_id') || params.get('elements') === '1';

/** Refund copy: a late payment for seats that sold out meanwhile is refunded automatically. */
export const refundCopy = (reason: RefundReason | undefined, amount: string, t: (k: string, v?: Record<string, string>) => string) =>
  reason === 'sold_out_after_expiry' ? t('result.refundedSoldOut', { amount }) : t('result.refundedBody', { amount });

/** "Confirming payment…" while the order status is polled (shared by the signed-in and guest return pages). */
export function ConfirmingPayment() {
  const t = useT();
  return (
    <div className="container page checkout-result" aria-busy="true">
      <div className="checkout-result__card" role="status" aria-live="polite">
        <div className="checkout-result__pulse"><Spinner label={t('result.confirming')} /></div>
        <h1>{t('result.confirming')}…</h1>
        <p className="muted">{t('result.fewSeconds')}</p>
      </div>
    </div>
  );
}
