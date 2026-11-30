import { Icon, Skeleton } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import type { CampaignPerformance } from '@starticks/shared';
import { CHANNEL_LABEL, isMeta, money, num } from './format';
import { RangeBar, type Range } from './Range';
import { ChannelGlyph, Delta, SectionCard, Stat } from './ui';
import { t as tr } from '../../../i18n';

export function SalesTab({ view, perf, range, setRange }: { view: CampaignView; perf?: CampaignPerformance; range: Range; setRange: (r: Range) => void }) {
  const c = view.campaign;
  const t = perf?.totals;
  const p = range.compare ? perf?.previous : undefined;
  const pv = (n: number | null | undefined) => (range.compare ? (n ?? null) : undefined);
  const rows = (perf?.byChannel ?? []).filter((r) => c.channels.some((x) => x.channel === r.channel && x.enabled));
  const hasMeta = rows.some((r) => isMeta(r.channel));

  return (
    <div className="stack ws-tab" style={{ '--gap': '20px' } as React.CSSProperties}>
      <RangeBar value={range} onChange={setRange} campaign={c} />
      <p className="ws-attrib text-sm">
        <Icon name="help" size={16} /> {tr('sales.orderCountsWhenBuyer')}
      </p>

      <div>
        <h2 className="ws-group-title">{tr('sales.starticksAttributedResults')}</h2>
        <div className="ws-stats ws-stats--3">
          {!t ? (
            Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={104} r={16} />)
          ) : (
            <>
              <Stat label={tr('common.attributedOrders')} value={num(t.attributedOrders)} sub={tr('sales.includesRefundedOrders')} delta={<Delta cur={t.attributedOrders} prev={pv(p?.attributedOrders)} />} />
              <Stat
                label={tr('sales.netAttributedOrders')}
                value={num(t.netAttributedOrders)}
                sub={tr('sales.fullyRefundedOrdersRemoved')}
                delta={<Delta cur={t.netAttributedOrders} prev={pv(p?.netAttributedOrders)} />}
              />
              <Stat label={tr('common.tickets')} value={num(t.attributedTickets)} sub={tr('sales.netAttributedOrders2')} delta={<Delta cur={t.attributedTickets} prev={pv(p?.attributedTickets)} />} />
              <Stat
                label={tr('sales.netTicketRevenue')}
                value={money(t.netRevenueCents)}
                sub={tr('sales.ticketPricesRefundsDeducted')}
                delta={<Delta cur={t.netRevenueCents} prev={pv(p?.netRevenueCents)} format={money} />}
              />
              <Stat
                label={tr('sales.costPerAttributedOrder')}
                value={t.costPerOrderCents === null ? '—' : money(t.costPerOrderCents)}
                sub={tr('sales.spendcentsSpendNetOrders', { spendCents: money(t.spendCents) })}
                delta={<Delta cur={t.costPerOrderCents} prev={pv(p?.costPerOrderCents)} inverse format={money} />}
              />
              <Stat
                label="ROAS"
                value={t.roas === null ? '—' : `${t.roas.toFixed(2)}×`}
                sub={tr('sales.netTicketRevenueSpend')}
                delta={<Delta cur={t.roas} prev={pv(p?.roas)} format={(n) => `${n.toFixed(2)}×`} />}
              />
            </>
          )}
        </div>
      </div>

      {t && (
        <section className="card ws-total" aria-labelledby="sales-total">
          <div>
            <h2 id="sales-total" className="ws-total__title">
              {tr('sales.totalEventSales')}
            </h2>
            <p className="muted text-sm">
              {tr('sales.everyPaidOrderEventtitle', { eventTitle: c.eventTitle })}
            </p>
          </div>
          <dl className="ws-total__nums">
            <div>
              <dt>{tr('common.orders')}</dt>
              <dd className="tnum">{num(t.totalEventOrders)}</dd>
            </div>
            <div>
              <dt>{tr('sales.ticketRevenue')}</dt>
              <dd className="tnum">{money(t.totalEventRevenueCents)}</dd>
            </div>
          </dl>
        </section>
      )}

      <SectionCard title={tr('sales.channel')} id="sales-ch" sub={tr('sales.reachCountedEachPlatform')}>
        {!perf ? (
          <Skeleton h={180} r={12} />
        ) : (
          <>
            <ul className="ws-chfunds ws-show-sm" aria-label={tr('sales.attributedResultsChannel')}>
              {rows.map((r) => (
                <li key={r.channel}>
                  <strong className="row" style={{ '--gap': '8px' } as React.CSSProperties}>
                    <ChannelGlyph channel={r.channel} size={20} /> {CHANNEL_LABEL[r.channel]}
                  </strong>
                  <dl>
                    <div>
                      <dt>{tr('common.spend')}</dt>
                      <dd className="tnum">{money(r.spendCents)}</dd>
                    </div>
                    <div>
                      <dt>{tr('common.clicks')}</dt>
                      <dd className="tnum">{num(r.clicks)}</dd>
                    </div>
                    <div>
                      <dt>{tr('sales.reachChannelLabelOnly', { CHANNEL_LABEL: CHANNEL_LABEL[r.channel] })}</dt>
                      <dd className="tnum">{r.reach !== undefined ? num(r.reach) : tr('sales.notReported')}</dd>
                    </div>
                    <div>
                      <dt>{tr('sales.starticksAttributedOrders')}</dt>
                      <dd className="tnum">{num(r.attributedOrders)}</dd>
                    </div>
                    <div>
                      <dt>{tr('sales.netTicketRevenue')}</dt>
                      <dd className="tnum">{money(r.netRevenueCents)}</dd>
                    </div>
                    {isMeta(r.channel) && (
                      <div className="ws-td-meta ws-metabox">
                        <dt>{tr('sales.metaReportedConversionsNot')}</dt>
                        <dd className="tnum">{num(r.providerConversions ?? 0)}</dd>
                      </div>
                    )}
                  </dl>
                </li>
              ))}
            </ul>
            <div className="table-wrap hide-sm">
              <table className="table ws-table">
                <caption className="sr-only">{tr('sales.attributedResultsChannel')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{tr('common.channel')}</th>
                    <th scope="col" className="num">
                      {tr('common.spend')}
                    </th>
                    <th scope="col" className="num">
                      {tr('common.clicks')}
                    </th>
                    <th scope="col" className="num">
                      {tr('sales.reachPerPlatform')}
                    </th>
                    <th scope="col" className="num">
                      {tr('sales.starticksAttributedOrders')}
                    </th>
                    <th scope="col" className="num">
                      {tr('sales.netTicketRevenue')}
                    </th>
                    {hasMeta && (
                      <th scope="col" className="num ws-th-meta">
                        {tr('sales.metaReportedConversions')}{' '}<span className="ws-th-note">{tr('sales.notStarticksOrders')}</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.channel}>
                      <th scope="row">
                        <span className="row" style={{ '--gap': '8px' } as React.CSSProperties}>
                          <ChannelGlyph channel={r.channel} size={20} /> {CHANNEL_LABEL[r.channel]}
                        </span>
                      </th>
                      <td className="num tnum">{money(r.spendCents)}</td>
                      <td className="num tnum">{num(r.clicks)}</td>
                      <td className="num tnum">{r.reach !== undefined ? num(r.reach) : <span className="muted">{tr('sales.notReported')}</span>}</td>
                      <td className="num tnum">{num(r.attributedOrders)}</td>
                      <td className="num tnum">{money(r.netRevenueCents)}</td>
                      {hasMeta && <td className="num tnum ws-td-meta">{isMeta(r.channel) ? num(r.providerConversions ?? 0) : <span className="muted">—</span>}</td>}
                    </tr>
                  ))}
                </tbody>
                {t && (
                  <tfoot>
                    <tr>
                      <th scope="row">{tr('sales.allChannels')}</th>
                      <td className="num tnum">{money(t.spendCents)}</td>
                      <td className="num tnum">{num(t.clicks)}</td>
                      <td className="num muted">{tr('sales.notSummed')}</td>
                      <td className="num tnum">{num(t.attributedOrders)}</td>
                      <td className="num tnum">{money(t.netRevenueCents)}</td>
                      {hasMeta && <td className="num muted">{tr('sales.notSummed')}</td>}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </>
        )}
        {hasMeta && (
          <p className="text-xs muted ws-foot">{tr('sales.metaCountsConversionsOwn')}</p>
        )}
      </SectionCard>
    </div>
  );
}
