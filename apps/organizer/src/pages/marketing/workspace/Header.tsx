import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Icon, buttonClass, useToast } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import { api } from '../../../api';
import { CAMPAIGN_STATUS, dateLong, errMsg, money, tierName } from './format';
import { ConfirmDialog, StatusBadge } from './ui';
import { t } from '../../../i18n';

type Dialog = null | 'end' | 'postpaid' | 'pause';

/** Campaign name, event, tier, schedule, parent status and the campaign-level actions. */
export function WorkspaceHeader({ view, onChange }: { view: CampaignView; onChange: () => void }) {
  const c = view.campaign;
  const toast = useToast();
  const nav = useNavigate();
  const [busy, setBusy] = useState<string>('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const st = CAMPAIGN_STATUS[c.status];
  const editable = c.status === 'draft' || c.status === 'awaiting_payment';
  const canPause = ['active', 'scheduled', 'in_review'].includes(c.status);
  const canEnd = !['ended', 'canceled'].includes(c.status);
  const meta = c.channels.some((x) => x.enabled && x.channel !== 'starticks');
  const price = c.funding.model === 'prepaid' ? c.funding.package.priceCents : 0;

  const run = async (key: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try {
      await fn();
      if (done) toast(done);
      onChange();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };

  const pay = async () => {
    if (c.funding.model === 'postpaid') return setDialog('postpaid');
    setBusy('pay');
    try {
      const r = await api.organizer.ads.submit(c.id);
      if (r.checkoutUrl) window.location.assign(r.checkoutUrl);
      else {
        setBusy('');
        onChange();
      }
    } catch (e) {
      setBusy('');
      toast(errMsg(e), 'error');
    }
  };

  const days = Math.max(1, Math.round((Date.parse(c.schedule.end) - Date.parse(c.schedule.start)) / 86_400_000));

  return (
    <header className="card ws-header">
      <div className="ws-header__main">
        <div className="ws-header__eyebrow">
          <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
          <span className="ws-tier">{tierName(c)}</span>
        </div>
        <h2 className="ws-header__name">{c.name}</h2>
        <dl className="ws-header__meta">
          <div>
            <dt>{t('common.event')}</dt>
            <dd>
              <Icon name="ticket" size={15} /> <span className="truncate">{c.eventTitle}</span>
            </dd>
          </div>
          <div>
            <dt>{t('common.schedule')}</dt>
            <dd>
              <Icon name="calendar" size={15} /> {dateLong(c.schedule.start)} – {dateLong(c.schedule.end)} <span className="muted">{t('header.daysDays', { days })}</span>
            </dd>
          </div>
          {c.endReason && (
            <div>
              <dt>{t('header.endedBecause')}</dt>
              <dd>{c.endReason}</dd>
            </div>
          )}
        </dl>
      </div>
      <div className="ws-header__actions">
        {editable && (
          <Button variant="accent" loading={busy === 'pay'} onClick={pay}>
            <Icon name={c.funding.model === 'postpaid' ? 'check' : 'dollar'} size={18} />
            {c.funding.model === 'postpaid' ? t('common.submitReview') : c.status === 'awaiting_payment' ? t('header.completePayment') : t('header.submitPayPrice', { price: money(price) })}
          </Button>
        )}
        {editable && (
          <Link className={buttonClass('secondary')} to={`/marketing/campaigns/${c.id}/edit`}>
            <Icon name="edit" size={18} /> {t('common.edit')}</Link>
        )}
        {canPause && (
          <Button variant="secondary" icon="clock" loading={busy === 'pause'} onClick={() => setDialog('pause')}>
            {t('header.pause')}</Button>
        )}
        {c.status === 'paused' && (
          <Button
            variant="primary"
            loading={busy === 'resume'}
            onClick={() => run('resume', () => api.organizer.ads.resume(c.id), meta ? t('header.resumedFacebookInstagramRestart') : t('header.campaignResumed'))}
          >
            <Icon name="arrowRight" size={18} /> {t('header.resume')}</Button>
        )}
        <Button
          variant="ghost"
          icon="copy"
          loading={busy === 'dup'}
          onClick={() =>
            run('dup', async () => {
              const copy = await api.organizer.ads.duplicate(c.id);
              toast(t('header.copyCreatedDraft'));
              nav(`/marketing/campaigns/${copy.id}`);
            })
          }
        >
          {t('common.duplicate')}</Button>
        {canEnd && (
          <Button variant="ghost" className="ws-danger-ghost" icon="x" onClick={() => setDialog('end')}>
            {editable ? t('header.cancelCampaign') : t('header.endCampaign')}
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={dialog === 'pause'}
        title={t('header.pauseCampaign')}
        confirmLabel={t('header.pauseCampaign2')}
        onClose={() => setDialog(null)}
        onConfirm={() => run('pause', () => api.organizer.ads.pause(c.id), t('header.campaignPaused'))}
      >
        <p>{t('header.starticksPlacementsStopStraight')}</p>
        {meta && <p>{t('header.facebookInstagramShowPause')}</p>}
        <p>{t('header.remainingBudgetStaysCampaign')}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'end'}
        danger
        title={editable ? t('header.cancelCampaign2') : t('header.endCampaign2')}
        confirmLabel={editable ? t('header.cancelCampaign') : t('header.endCampaign')}
        onClose={() => setDialog(null)}
        onConfirm={() => run('end', () => api.organizer.ads.end(c.id), editable ? t('header.campaignCancelled') : t('header.campaignEnded'))}
      >
        {editable ? (
          <p>{t('header.draftClosedCantSubmitted')}</p>
        ) : (
          <>
            <p>{t('header.deliveryStopsCantRestarted')}{' '}{meta ? 'Starticks placements stop at once; Facebook and Instagram stop once Meta confirms.' : t('header.starticksPlacementsStopOnce')}</p>
            {c.funding.model === 'prepaid' ? (
              <p>
                {t('header.unusedMediaBudget')}{' '}{c.funding.package.unusedMedia === 'credit' ? t('header.keptStarticksAdsCredit') : t('header.refundedCard')} {t('header.afterProviderCostsSettle')}</p>
            ) : (
              <p>{t('header.spendSoFarDeducted')}</p>
            )}
          </>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'postpaid'}
        title={t('header.submitSpendingLimit')}
        confirmLabel={t('common.submitReview')}
        consent={`I authorise Starticks to deduct up to ${money(c.funding.model === 'postpaid' ? c.funding.capCents : 0)} for qualified impressions from my ticket-sales balance.`}
        onClose={() => setDialog(null)}
        onConfirm={() => run('pay', () => api.organizer.ads.submit(c.id, true), t('header.submittedReview'))}
      >
        <p>{t('header.paySalesCampaignsRun')}</p>
      </ConfirmDialog>
    </header>
  );
}
