import type { ReactNode } from 'react';
import { type AdChannel, type MetaPosition, type StarticksPlacement } from '@starticks/shared';
import { PLACEMENT_LABELS } from '../../../i18n/shared';
import { Icon, cx } from '@starticks/ui';
import { CHANNEL_LABEL, ChannelMark, Switch, usd } from '../../../marketing-shared';
import { channelBudgets, isPostpaid, type MetaChannelDraft } from './model';
import { GroupError, Panel, gap, type StepProps } from './ui';
import { t } from '../../../i18n';

const PLACEMENT_HINT: Record<StarticksPlacement, string> = {
  get search() { return t('channelsStep.whereSearch'); },
  get discovery() { return t('channelsStep.whereDiscovery'); },
  get category() { return t('channelsStep.whereCategory'); },
  get related() { return t('channelsStep.whereRelated'); },
};
const POSITION_LABEL: Record<MetaPosition, string> = { get feed() { return t('common.feed'); }, get story() { return t('common.stories'); }, get reels() { return t('common.reels'); } };

export function ChannelsStep({ draft, update, issues, ctx }: StepProps) {
  const b = channelBudgets(draft, ctx.pkg, ctx.allowed);
  const killed = ctx.catalogue.controls;
  const why = (ch: AdChannel): string | undefined => {
    if (ctx.allowed[ch]) return undefined;
    if (killed[ch]) return t('channelsStep.adsUnavailable', { channel: CHANNEL_LABEL[ch] });
    if (isPostpaid(draft)) return t('channelsStep.paySalesCampaignsRun');
    if (ch !== 'starticks' && !ctx.catalogue.socialAvailable) return t('channelsStep.comingSoon');
    return ctx.pkg?.name ? t('channelsStep.notIncludedIn', { name: ctx.pkg.name }) : t('channelsStep.notIncludedThis');
  };
  const both = b.metaOn && draft.facebook.enabled && draft.instagram.enabled && ctx.allowed.facebook && ctx.allowed.instagram;
  const setMeta = (ch: 'facebook' | 'instagram', patch: Partial<MetaChannelDraft>) => update({ [ch]: { ...draft[ch], ...patch } });

  return (
    <>
      <Panel title={t('channelsStep.whereShouldAdsAppear')} sub={isPostpaid(draft) ? t('channelsStep.paySalesCampaignsRun2') : t('channelsStep.packageDecidesWhichChannels')} id="wz-channels">
        <GroupError>{issues.channels}</GroupError>
        <ChannelCard channel="starticks" on={draft.starticks.enabled && ctx.allowed.starticks} disabledReason={why('starticks')} onToggle={(v) => update({ starticks: { ...draft.starticks, enabled: v } })} budget={b.starticks} error={issues['channels.starticks']}>
          <fieldset className="wz-checks">
            <legend className="sr-only">{t('common.starticksPlacements')}</legend>
            {ctx.catalogue.placements.map((p) => (
              <label key={p} className="check wz-check">
                <input
                  type="checkbox"
                  checked={draft.starticks.placements.includes(p)}
                  onChange={(e) => update({ starticks: { ...draft.starticks, placements: e.target.checked ? [...draft.starticks.placements, p] : draft.starticks.placements.filter((x) => x !== p) } })}
                />
                <span>
                  <strong>{PLACEMENT_LABELS[p]}</strong>
                  <span className="muted text-xs">{PLACEMENT_HINT[p]}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="text-xs muted">{t('channelsStep.everySponsoredSpotShows')}</p>
        </ChannelCard>

        {(['facebook', 'instagram'] as const).map((ch) => (
          <ChannelCard
            key={ch}
            channel={ch}
            on={draft[ch].enabled && ctx.allowed[ch]}
            disabledReason={why(ch)}
            onToggle={(v) => setMeta(ch, { enabled: v })}
            budget={b.shared ? undefined : b[ch]}
            budgetNote={b.shared ? t('channelsStep.sharedBudget') : undefined}
            error={issues[`channels.${ch}`]}
          >
            <fieldset className="wz-checks wz-checks--row">
              <legend className="sr-only">{t('channelsStep.channelLabelPlacements', { CHANNEL_LABEL: CHANNEL_LABEL[ch] })}</legend>
              {(['feed', 'story', 'reels'] as MetaPosition[]).map((p) => (
                <label key={p} className="check wz-check">
                  <input type="checkbox" checked={draft[ch].positions.includes(p)} onChange={(e) => setMeta(ch, { positions: e.target.checked ? [...draft[ch].positions, p] : draft[ch].positions.filter((x) => x !== p) })} />
                  <span>
                    <strong>{POSITION_LABEL[p]}</strong>
                    <span className="muted text-xs">{p === 'feed' ? '1:1 or 4:5 image' : '9:16 image'}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          </ChannelCard>
        ))}
        {b.metaOn && <p className="text-xs muted">{t('channelsStep.facebookInstagramAdsRun', { organizer: ctx.organizer })}</p>}
      </Panel>

      {both && (
        <Panel title={t('channelsStep.facebookInstagramBudget')} id="wz-metabudget">
          <div className="segmented" role="radiogroup" aria-label={t('channelsStep.budgetMode')}>
            {(
              [
                ['shared', t('channelsStep.sharedBudget')],
                ['split', t('channelsStep.setSplit')],
              ] as const
            ).map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={draft.metaBudgetMode === v} className="segmented__opt" onClick={() => update({ metaBudgetMode: v })}>
                {l}
              </button>
            ))}
          </div>
          {draft.metaBudgetMode === 'shared' ? (
            <p className="text-sm muted">{t('channelsStep.recommendedMetaDecidesSplit')}</p>
          ) : (
            <div className="stack" style={gap(8)}>
              <div className="row text-sm" style={{ justifyContent: 'space-between' }}>
                <label htmlFor="wz-split">
                  Facebook <strong className="tnum">{draft.metaSplitFacebookBps / 100}%</strong> · {usd(b.facebook)}
                </label>
                <span>
                  Instagram <strong className="tnum">{100 - draft.metaSplitFacebookBps / 100}%</strong> · {usd(b.instagram)}
                </span>
              </div>
              <input
                id="wz-split"
                type="range"
                className="range range--split"
                min={1000}
                max={9000}
                step={500}
                value={draft.metaSplitFacebookBps}
                aria-valuetext={t('channelsStep.facebookMetasplitfacebookbpsInstagra', { metaSplitFacebookBps: draft.metaSplitFacebookBps / 100, value: 100 - draft.metaSplitFacebookBps / 100 })}
                onChange={(e) => update({ metaSplitFacebookBps: Number(e.target.value) })}
              />
              <GroupError>{issues.metaBudgetMode}</GroupError>
            </div>
          )}
        </Panel>
      )}

      <section className="card panel wz-inline-preview" aria-labelledby="wz-breakdown">
        <header>
          <h2 id="wz-breakdown">{t('channelsStep.budgetChannel')}</h2>
        </header>
        <BudgetBreakdown draft={draft} ctx={ctx} />
      </section>
    </>
  );
}

function ChannelCard({
  channel,
  on,
  disabledReason,
  onToggle,
  budget,
  budgetNote,
  error,
  children,
}: {
  channel: AdChannel;
  on: boolean;
  disabledReason?: string;
  onToggle: (v: boolean) => void;
  budget?: number;
  budgetNote?: string;
  error?: string;
  children: ReactNode;
}) {
  const unavailable = !!disabledReason;
  const id = `wz-ch-${channel}`;
  return (
    <section className={cx('chcard', on && 'is-on', unavailable && 'is-disabled')} aria-labelledby={`${id}-name`}>
      <header className="chcard__head">
        <ChannelMark channel={channel} size={28} />
        <span className="chcard__title">
          <strong id={`${id}-name`}>{CHANNEL_LABEL[channel]}</strong>
          {unavailable ? (
            <span className="text-xs muted">
              <Icon name="lock" size={12} /> {disabledReason}
            </span>
          ) : (
            <span className="text-xs muted">{on ? (budgetNote ?? (budget !== undefined ? t('channelsStep.usdBudget', { usd: usd(budget) }) : '')) : t('channelsStep.off')}</span>
          )}
        </span>
        <Switch checked={on} disabled={unavailable} onChange={onToggle} label={t('channelsStep.channelLabelAds', { CHANNEL_LABEL: CHANNEL_LABEL[channel] })} />
      </header>
      {on && <div className="chcard__body">{children}</div>}
      <GroupError>{error}</GroupError>
    </section>
  );
}

/** Live per-channel breakdown (also used in the sidebar summary). */
export function BudgetBreakdown({ draft, ctx }: Pick<StepProps, 'draft' | 'ctx'>) {
  const b = channelBudgets(draft, ctx.pkg, ctx.allowed);
  const rows: { k: string; label: ReactNode; v: number; note?: string }[] = [];
  if (b.starticks) rows.push({ k: 'st', label: <><ChannelMark channel="starticks" size={16} /> Starticks</>, v: b.starticks });
  if (b.shared) rows.push({ k: 'meta', label: <><ChannelMark channel="facebook" size={16} /><ChannelMark channel="instagram" size={16} /> {t('channelsStep.facebookInstagram')}</>, v: b.facebook + b.instagram, note: t('channelsStep.sharedBudgetMetaDecides') });
  else {
    if (b.facebook) rows.push({ k: 'fb', label: <><ChannelMark channel="facebook" size={16} /> Facebook</>, v: b.facebook });
    if (b.instagram) rows.push({ k: 'ig', label: <><ChannelMark channel="instagram" size={16} /> Instagram</>, v: b.instagram });
  }
  const unused = b.alloc.meta && !b.metaOn ? b.alloc.meta : 0;
  return (
    <table className="breakdown">
      <caption className="sr-only">{t('channelsStep.budgetChannel')}</caption>
      <tbody>
        {rows.map((r) => (
          <tr key={r.k}>
            <th scope="row">
              <span className="breakdown__ch">{r.label}</span>
              {r.note && <span className="breakdown__note muted text-xs">{r.note}</span>}
            </th>
            <td className="tnum">{usd(r.v)}</td>
          </tr>
        ))}
        {unused > 0 && (
          <tr className="breakdown__warn">
            <th scope="row">{t('channelsStep.socialBudgetNotUsed')}</th>
            <td className="tnum">{usd(unused)}</td>
          </tr>
        )}
        {b.alloc.fee > 0 && (
          <tr>
            <th scope="row" className="muted">
              {t('common.serviceFee')}
            </th>
            <td className="tnum muted">{usd(b.alloc.fee)}</td>
          </tr>
        )}
        <tr className="breakdown__total">
          <th scope="row">{isPostpaid(draft) ? t('common.spendingLimit') : t('channelsStep.total')}</th>
          <td className="tnum">{usd(b.alloc.total)}</td>
        </tr>
      </tbody>
    </table>
  );
}
