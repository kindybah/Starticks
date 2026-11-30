import { useState } from 'react';
import { Button, Icon, useToast } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import type { AdChannel, ChannelState } from '@starticks/shared';
import { api } from '../../../api';
import { CHANNEL_LABEL, CHANNEL_SUB, ago, canPauseChannel, canResumeChannel, channelStatus, errMsg, isMeta, money } from './format';
import { ChannelGlyph, StatusBadge } from './ui';
import { t } from '../../../i18n';

const ORDER: AdChannel[] = ['starticks', 'facebook', 'instagram'];

/** Always-visible per-channel status: each channel's own state, reason, action, budget, sync and lag. */
export function ChannelCards({ view, onChange }: { view: CampaignView; onChange: () => void }) {
  const c = view.campaign;
  const toast = useToast();
  const [busy, setBusy] = useState<AdChannel | null>(null);
  const channels = ORDER.map((ch) => c.channels.find((x) => x.channel === ch)).filter(Boolean) as ChannelState[];

  const act = async (ch: AdChannel, action: 'pause' | 'resume') => {
    setBusy(ch);
    try {
      await api.organizer.ads.channel(c.id, ch, action);
      toast(
        action === 'pause'
          ? isMeta(ch)
            ? t('channelCards.channelLabelPauseRequested', { CHANNEL_LABEL: CHANNEL_LABEL[ch] })
            : `${CHANNEL_LABEL[ch]} paused`
          : isMeta(ch)
            ? t('channelCards.channelLabelResumeRequested', { CHANNEL_LABEL: CHANNEL_LABEL[ch] })
            : `${CHANNEL_LABEL[ch]} resumed`,
      );
      onChange();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="ws-channels" aria-label={t('channelCards.channelStatus')}>
      {channels.map((st) => {
        const s = channelStatus(
          st,
          view.jobs.filter((j) => j.status === 'pending'),
        );
        const funds = view.funds.channels.find((x) => x.channel === st.channel);
        const budget = funds?.approved || st.budgetCents;
        const problem = s.tone === 'danger';
        return (
          <article key={st.channel} className={`card ws-ch ${problem ? 'ws-ch--problem' : ''} ${!st.enabled ? 'ws-ch--off' : ''}`} aria-labelledby={`ch-${st.channel}`}>
            <div className="ws-ch__head">
              <ChannelGlyph channel={st.channel} />
              <div className="ws-ch__titles">
                <h3 id={`ch-${st.channel}`}>{CHANNEL_LABEL[st.channel]}</h3>
                <span className="muted text-xs">{CHANNEL_SUB[st.channel]}</span>
              </div>
            </div>
            <div className="ws-ch__status">
              <StatusBadge tone={s.tone} icon={s.icon}>
                {s.label}
              </StatusBadge>
            </div>
            {(s.detail || (st.reason && st.reason !== 'Resume requested')) && (
              <p className={`ws-ch__reason ${problem ? 'ws-ch__reason--bad' : ''}`}>{st.reason && st.reason !== 'Resume requested' ? st.reason : s.detail}</p>
            )}
            {st.action && (
              <p className="ws-ch__action">
                <Icon name="arrowRight" size={14} /> <span>{st.action}</span>
              </p>
            )}
            {st.enabled && (
              <dl className="ws-ch__facts">
                <div>
                  <dt>{t('common.budget')}</dt>
                  <dd className="tnum">{money(budget)}</dd>
                </div>
                <div>
                  <dt>{t('channelCards.lastSync')}</dt>
                  <dd>{st.channel === 'starticks' ? (st.status === 'active' ? t('channelCards.live') : '—') : ago(st.lastSyncAt)}</dd>
                </div>
                <div className="ws-ch__lag">
                  <dt>{t('channelCards.reporting')}</dt>
                  <dd>{st.reportingLagHours ? t('channelCards.metaReportsUpReportinglaghours', { reportingLagHours: st.reportingLagHours }) : t('channelCards.realTimeStarticksMeasured')}</dd>
                </div>
              </dl>
            )}
            {(canPauseChannel(c, st) || canResumeChannel(c, st, view.jobs)) && (
              <div className="ws-ch__foot">
                {canPauseChannel(c, st) ? (
                  <Button size="sm" variant="secondary" loading={busy === st.channel} onClick={() => act(st.channel, 'pause')} aria-label={t('channelCards.pauseChannelLabel', { CHANNEL_LABEL: CHANNEL_LABEL[st.channel] })}>
                    {t('channelCards.pauseChannelLabel', { CHANNEL_LABEL: CHANNEL_LABEL[st.channel] })}
                  </Button>
                ) : (
                  <Button size="sm" variant="primary" loading={busy === st.channel} onClick={() => act(st.channel, 'resume')} aria-label={t('channelCards.resumeChannelLabel', { CHANNEL_LABEL: CHANNEL_LABEL[st.channel] })}>
                    {t('channelCards.resumeChannelLabel', { CHANNEL_LABEL: CHANNEL_LABEL[st.channel] })}
                  </Button>
                )}
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
