import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Icon, buttonClass, useToast } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import { api } from '../../../api';
import { CAMPAIGN_STATUS, dateLong, errMsg, money, tierName } from './format';
import { ConfirmDialog, StatusBadge } from './ui';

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
            <dt>Event</dt>
            <dd>
              <Icon name="ticket" size={15} /> <span className="truncate">{c.eventTitle}</span>
            </dd>
          </div>
          <div>
            <dt>Schedule</dt>
            <dd>
              <Icon name="calendar" size={15} /> {dateLong(c.schedule.start)} – {dateLong(c.schedule.end)} <span className="muted">· {days} days</span>
            </dd>
          </div>
          {c.endReason && (
            <div>
              <dt>Ended because</dt>
              <dd>{c.endReason}</dd>
            </div>
          )}
        </dl>
      </div>
      <div className="ws-header__actions">
        {editable && (
          <Button variant="accent" loading={busy === 'pay'} onClick={pay}>
            <Icon name={c.funding.model === 'postpaid' ? 'check' : 'dollar'} size={18} />
            {c.funding.model === 'postpaid' ? 'Submit for review' : c.status === 'awaiting_payment' ? 'Complete payment' : `Submit and pay ${money(price)}`}
          </Button>
        )}
        {editable && (
          <Link className={buttonClass('secondary')} to={`/marketing/campaigns/${c.id}/edit`}>
            <Icon name="edit" size={18} /> Edit
          </Link>
        )}
        {canPause && (
          <Button variant="secondary" icon="clock" loading={busy === 'pause'} onClick={() => setDialog('pause')}>
            Pause
          </Button>
        )}
        {c.status === 'paused' && (
          <Button
            variant="primary"
            loading={busy === 'resume'}
            onClick={() => run('resume', () => api.organizer.ads.resume(c.id), meta ? 'Resumed. Facebook and Instagram restart once Meta confirms.' : 'Campaign resumed')}
          >
            <Icon name="arrowRight" size={18} /> Resume
          </Button>
        )}
        <Button
          variant="ghost"
          icon="copy"
          loading={busy === 'dup'}
          onClick={() =>
            run('dup', async () => {
              const copy = await api.organizer.ads.duplicate(c.id);
              toast('Copy created as a draft');
              nav(`/marketing/campaigns/${copy.id}`);
            })
          }
        >
          Duplicate
        </Button>
        {canEnd && (
          <Button variant="ghost" className="ws-danger-ghost" icon="x" onClick={() => setDialog('end')}>
            {editable ? 'Cancel campaign' : 'End campaign'}
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={dialog === 'pause'}
        title="Pause this campaign?"
        confirmLabel="Pause campaign"
        onClose={() => setDialog(null)}
        onConfirm={() => run('pause', () => api.organizer.ads.pause(c.id), 'Campaign paused')}
      >
        <p>Starticks placements stop straight away.</p>
        {meta && <p>Facebook and Instagram show “Pause requested” until Meta confirms. That usually takes a few minutes, and a small amount of spend can still be reported meanwhile.</p>}
        <p>Your remaining budget stays on the campaign. You can resume any time before the schedule ends.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'end'}
        danger
        title={editable ? 'Cancel this campaign?' : 'End this campaign?'}
        confirmLabel={editable ? 'Cancel campaign' : 'End campaign'}
        onClose={() => setDialog(null)}
        onConfirm={() => run('end', () => api.organizer.ads.end(c.id), editable ? 'Campaign cancelled' : 'Campaign ended')}
      >
        {editable ? (
          <p>The draft is closed and can’t be submitted. You haven’t been charged for it.</p>
        ) : (
          <>
            <p>Delivery stops and can’t be restarted. {meta ? 'Starticks placements stop at once; Facebook and Instagram stop once Meta confirms.' : 'Starticks placements stop at once.'}</p>
            {c.funding.model === 'prepaid' ? (
              <p>
                Unused media budget is {c.funding.package.unusedMedia === 'credit' ? 'kept as Starticks Ads credit' : 'refunded to your card'} after provider costs settle (usually 3 days). The service
                fee isn’t refundable once delivery has started.
              </p>
            ) : (
              <p>Spend so far is deducted from your ticket sales. Nothing more is deducted after it ends.</p>
            )}
          </>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'postpaid'}
        title="Submit with a spending limit"
        confirmLabel="Submit for review"
        consent={`I authorise Starticks to deduct up to ${money(c.funding.model === 'postpaid' ? c.funding.capCents : 0)} for qualified impressions from my ticket-sales balance.`}
        onClose={() => setDialog(null)}
        onConfirm={() => run('pay', () => api.organizer.ads.submit(c.id, true), 'Submitted for review')}
      >
        <p>Pay-from-sales campaigns run on Starticks placements. Spend is deducted from your ticket-sales payouts and never goes above your limit.</p>
      </ConfirmDialog>
    </header>
  );
}
