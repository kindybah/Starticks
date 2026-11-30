import { Fragment } from 'react';
import { Skeleton } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import { STARTICKS_PLACEMENTS, type AdChannel, type CampaignPerformance } from '@starticks/shared';
import { PLACEMENT_LABELS } from '../../../i18n/shared';
import { CHANNEL_LABEL, ctr, money, num } from './format';
import { RangeBar, type Range } from './Range';
import { ChannelGlyph, SectionCard } from './ui';
import { t } from '../../../i18n';

const META_POS: {
  key: string;
  label: string;
  cfg: 'feed' | 'story' | 'reels';
}[] = [
  { key: 'feed', get label() { return t('common.feed'); }, cfg: 'feed' },
  { key: 'story', get label() { return t('common.stories'); }, cfg: 'story' },
  { key: 'reels', get label() { return t('common.reels'); }, cfg: 'reels' },
];

interface Row {
  key: string;
  label: string;
  impressions: number;
  clicks: number;
  spendCents: number;
  off?: boolean;
  hasData: boolean;
}

export function PlacementsTab({ view, perf, range, setRange }: { view: CampaignView; perf?: CampaignPerformance; range: Range; setRange: (r: Range) => void }) {
  const c = view.campaign;
  const groups = (['starticks', 'facebook', 'instagram'] as AdChannel[])
    .map((ch) => {
      const st = c.channels.find((x) => x.channel === ch && x.enabled);
      if (!st) return null;
      const data = (perf?.byPlacement ?? []).filter((p) => p.channel === ch);
      const find = (k: string) => data.find((p) => p.key === k || (k === 'story' && p.key === 'stories'));
      const rows: Row[] =
        ch === 'starticks'
          ? STARTICKS_PLACEMENTS.map((k) => {
              const d = find(k);
              return {
                key: k,
                label: PLACEMENT_LABELS[k],
                impressions: d?.impressions ?? 0,
                clicks: d?.clicks ?? 0,
                spendCents: d?.spendCents ?? 0,
                off: !st.placements.includes(k),
                hasData: !!d,
              };
            })
          : META_POS.map((p) => {
              const d = find(p.key);
              return {
                key: p.key,
                label: p.label,
                impressions: d?.impressions ?? 0,
                clicks: d?.clicks ?? 0,
                spendCents: d?.spendCents ?? 0,
                off: !st.positions.includes(p.cfg),
                hasData: !!d,
              };
            });
      // Any provider position we don't have a label for still shows (never hide spend).
      for (const d of data)
        if (!rows.some((r) => r.key === d.key) && !(d.key === 'stories'))
          rows.push({
            key: d.key,
            label: d.key,
            impressions: d.impressions,
            clicks: d.clicks,
            spendCents: d.spendCents,
            hasData: true,
          });
      return { ch, rows };
    })
    .filter(Boolean) as { ch: AdChannel; rows: Row[] }[];
  const maxImp = Math.max(1, ...groups.flatMap((g) => g.rows.map((r) => r.impressions)));

  return (
    <div className="stack ws-tab" style={{ '--gap': '20px' } as React.CSSProperties}>
      <RangeBar value={range} onChange={setRange} campaign={c} />
      <SectionCard
        title={t('placements.whereAdAppeared')}
        id="pl-title"
        sub={t('placements.starticksPlacementsMeasuredStarticks')}
      >
        {!perf ? (
          <Skeleton h={300} r={12} />
        ) : (
          <div className="table-wrap">
            <table className="table ws-table">
              <caption className="sr-only">{t('placements.impressionsClicksClickThrough')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('placements.placement')}</th>
                  <th scope="col" className="num">
                    {t('common.impressions')}
                  </th>
                  <th scope="col" className="num">
                    {t('common.clicks')}
                  </th>
                  <th scope="col" className="num">
                    {t('placements.ctr')}
                  </th>
                  <th scope="col" className="num">
                    {t('common.spend')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const tot = g.rows.reduce(
                    (a, r) => ({
                      i: a.i + r.impressions,
                      c: a.c + r.clicks,
                      s: a.s + r.spendCents,
                    }),
                    { i: 0, c: 0, s: 0 },
                  );
                  return (
                    <Fragment key={g.ch}>
                      <tr className="ws-table__group">
                        <th scope="rowgroup" colSpan={5}>
                          <span className="row" style={{ '--gap': '8px' } as React.CSSProperties}>
                            <ChannelGlyph channel={g.ch} size={20} /> {CHANNEL_LABEL[g.ch]}
                            <span className="muted text-xs" style={{ fontWeight: 500 }}>
                              {g.ch === 'starticks' ? t('placements.starticksMeasured') : t('placements.metaReported')}
                            </span>
                          </span>
                        </th>
                      </tr>
                      {g.rows.map((r) => (
                        <tr key={r.key} className={r.off ? 'ws-row--off' : ''}>
                          <th scope="row">
                            <div className="ws-pl">
                              <span>{g.ch === 'starticks' ? r.label : `${CHANNEL_LABEL[g.ch]} ${r.label}`}</span>
                              {r.off ? (
                                <span className="muted text-xs">{t('placements.turnedOff')}</span>
                              ) : (
                                <span className="ws-pl__bar" aria-hidden="true">
                                  <span
                                    style={{
                                      width: `${(r.impressions / maxImp) * 100}%`,
                                    }}
                                  />
                                </span>
                              )}
                            </div>
                          </th>
                          <td className="num tnum">{r.hasData || !r.off ? num(r.impressions) : '—'}</td>
                          <td className="num tnum">{r.hasData || !r.off ? num(r.clicks) : '—'}</td>
                          <td className="num tnum">{ctr(r.clicks, r.impressions)}</td>
                          <td className="num tnum">{r.hasData || !r.off ? money(r.spendCents) : '—'}</td>
                        </tr>
                      ))}
                      <tr className="ws-table__sub">
                        <th scope="row">{t('placements.channelLabelTotal', { CHANNEL_LABEL: CHANNEL_LABEL[g.ch] })}</th>
                        <td className="num tnum">{num(tot.i)}</td>
                        <td className="num tnum">{num(tot.c)}</td>
                        <td className="num tnum">{ctr(tot.c, tot.i)}</td>
                        <td className="num tnum">{money(tot.s)}</td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs muted ws-foot">{t('placements.reelsOnlyShowsWhere')}</p>
      </SectionCard>
    </div>
  );
}
