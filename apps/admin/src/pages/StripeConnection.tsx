import { Badge, Button, Skeleton, useAsync } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { t } from '../i18n';

const Yes = ({ ok, children }: { ok: boolean; children: string }) => <Badge tone={ok ? 'success' : 'warning'} dot>{children}</Badge>;

/** Read-only: which Stripe account the site uses, its mode and whether it can take payments and pay out. */
export function StripeConnection() {
  const { data: s, error, reload, loading } = useAsync(() => api.admin.stripeStatus(), []);
  const a = s?.account;
  const ready = !!a && a.chargesEnabled && a.payoutsEnabled && a.detailsSubmitted;
  return (
    <section className="card" aria-labelledby="stripe-conn-title" style={{ padding: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 id="stripe-conn-title" style={{ margin: 0, fontSize: 18 }}>{t('stripeConn.title')}</h2>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {s?.mode && <Badge tone={s.mode === 'live' ? 'success' : 'warning'}>{s.mode === 'live' ? t('stripeConn.live') : t('stripeConn.test')}</Badge>}
          <Button variant="ghost" size="sm" onClick={reload} disabled={loading}>{t('stripeConn.refresh')}</Button>
        </div>
      </div>
      {loading && !s && <Skeleton h={80} />}
      {error && <p className="muted">{errorMessage(error)}</p>}
      {s && !s.configured && <p className="muted">{t('stripeConn.notConfigured')}</p>}
      {s?.error && <p className="muted">{t('stripeConn.unreachable', { error: s.error })}</p>}
      {a && (
        <>
          <p className="muted" style={{ margin: '6px 0 14px' }}>{ready ? t('stripeConn.ready') : t('stripeConn.notReady')}</p>
          <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(140px, max-content) 1fr', gap: '8px 16px', margin: 0 }}>
            <dt>{t('stripeConn.account')}</dt>
            <dd style={{ margin: 0 }}><code>{a.id}</code>{a.name ? ` · ${a.name}` : ''}</dd>
            <dt>{t('stripeConn.country')}</dt>
            <dd style={{ margin: 0 }}>{[a.country, a.defaultCurrency?.toUpperCase()].filter(Boolean).join(' · ')}</dd>
            <dt>{t('stripeConn.activation')}</dt>
            <dd style={{ margin: 0, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <Yes ok={a.detailsSubmitted}>{t('stripeConn.details')}</Yes>
              <Yes ok={a.chargesEnabled}>{t('stripeConn.charges')}</Yes>
              <Yes ok={a.payoutsEnabled}>{t('stripeConn.payouts')}</Yes>
            </dd>
            {(a.currentlyDue.length > 0 || a.pastDue.length > 0 || a.disabledReason) && (
              <>
                <dt>{t('stripeConn.due')}</dt>
                <dd style={{ margin: 0 }}>{[...a.pastDue, ...a.currentlyDue].join(', ') || a.disabledReason}</dd>
              </>
            )}
            <dt>{t('stripeConn.checkout')}</dt>
            <dd style={{ margin: 0 }}>{s.customCheckout ? t('stripeConn.checkoutCustom') : t('stripeConn.checkoutHosted')}</dd>
            <dt>{t('stripeConn.tax')}</dt>
            <dd style={{ margin: 0 }}>
              {s.automaticTax
                ? t('stripeConn.taxStripe', { regs: a.tax?.registrations.join(', ') || t('stripeConn.none') })
                : t('stripeConn.taxFlat', { rate: ((s.flatTaxRateBps ?? 0) / 100).toString() })}
            </dd>
          </dl>
        </>
      )}
    </section>
  );
}
