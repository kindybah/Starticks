import { Icon, Skeleton } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import type { CampaignPerformance } from '@starticks/shared';
import { CHANNEL_LABEL, isMeta, money, num } from './format';
import { RangeBar, type Range } from './Range';
import { ChannelGlyph, Delta, SectionCard, Stat } from './ui';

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
        <Icon name="help" size={16} /> An order counts when the buyer clicked this campaign’s ad in the 7 days before ordering (last click wins, once per order, same event).
      </p>

      <div>
        <h2 className="ws-group-title">Starticks-attributed results</h2>
        <div className="ws-stats ws-stats--3">
          {!t ? (
            Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={104} r={16} />)
          ) : (
            <>
              <Stat label="Attributed orders" value={num(t.attributedOrders)} sub="Includes refunded orders" delta={<Delta cur={t.attributedOrders} prev={pv(p?.attributedOrders)} />} />
              <Stat
                label="Net attributed orders"
                value={num(t.netAttributedOrders)}
                sub="Fully refunded orders removed"
                delta={<Delta cur={t.netAttributedOrders} prev={pv(p?.netAttributedOrders)} />}
              />
              <Stat label="Tickets" value={num(t.attributedTickets)} sub="In net attributed orders" delta={<Delta cur={t.attributedTickets} prev={pv(p?.attributedTickets)} />} />
              <Stat
                label="Net ticket revenue"
                value={money(t.netRevenueCents)}
                sub="Ticket prices, refunds deducted, no fees or tax"
                delta={<Delta cur={t.netRevenueCents} prev={pv(p?.netRevenueCents)} format={money} />}
              />
              <Stat
                label="Cost per attributed order"
                value={t.costPerOrderCents === null ? '—' : money(t.costPerOrderCents)}
                sub={`${money(t.spendCents)} spend ÷ net orders`}
                delta={<Delta cur={t.costPerOrderCents} prev={pv(p?.costPerOrderCents)} inverse format={money} />}
              />
              <Stat
                label="ROAS"
                value={t.roas === null ? '—' : `${t.roas.toFixed(2)}×`}
                sub="Net ticket revenue ÷ spend"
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
              Total event sales
            </h2>
            <p className="muted text-sm">
              Every paid order for {c.eventTitle} in this range, from any source: ads, links, search or direct. This is a separate number. Ad-attributed orders aren’t added to it or taken from it.
            </p>
          </div>
          <dl className="ws-total__nums">
            <div>
              <dt>Orders</dt>
              <dd className="tnum">{num(t.totalEventOrders)}</dd>
            </div>
            <div>
              <dt>Ticket revenue</dt>
              <dd className="tnum">{money(t.totalEventRevenueCents)}</dd>
            </div>
          </dl>
        </section>
      )}

      <SectionCard title="By channel" id="sales-ch" sub="Reach is counted by each platform separately and can’t be added up across platforms.">
        {!perf ? (
          <Skeleton h={180} r={12} />
        ) : (
          <>
            <ul className="ws-chfunds ws-show-sm" aria-label="Attributed results by channel">
              {rows.map((r) => (
                <li key={r.channel}>
                  <strong className="row" style={{ '--gap': '8px' } as React.CSSProperties}>
                    <ChannelGlyph channel={r.channel} size={20} /> {CHANNEL_LABEL[r.channel]}
                  </strong>
                  <dl>
                    <div>
                      <dt>Spend</dt>
                      <dd className="tnum">{money(r.spendCents)}</dd>
                    </div>
                    <div>
                      <dt>Clicks</dt>
                      <dd className="tnum">{num(r.clicks)}</dd>
                    </div>
                    <div>
                      <dt>Reach ({CHANNEL_LABEL[r.channel]} only)</dt>
                      <dd className="tnum">{r.reach !== undefined ? num(r.reach) : 'Not reported'}</dd>
                    </div>
                    <div>
                      <dt>Starticks-attributed orders</dt>
                      <dd className="tnum">{num(r.attributedOrders)}</dd>
                    </div>
                    <div>
                      <dt>Net ticket revenue</dt>
                      <dd className="tnum">{money(r.netRevenueCents)}</dd>
                    </div>
                    {isMeta(r.channel) && (
                      <div className="ws-td-meta ws-metabox">
                        <dt>Meta-reported conversions (not Starticks orders)</dt>
                        <dd className="tnum">{num(r.providerConversions ?? 0)}</dd>
                      </div>
                    )}
                  </dl>
                </li>
              ))}
            </ul>
            <div className="table-wrap hide-sm">
              <table className="table ws-table">
                <caption className="sr-only">Attributed results by channel</caption>
                <thead>
                  <tr>
                    <th scope="col">Channel</th>
                    <th scope="col" className="num">
                      Spend
                    </th>
                    <th scope="col" className="num">
                      Clicks
                    </th>
                    <th scope="col" className="num">
                      Reach (per platform)
                    </th>
                    <th scope="col" className="num">
                      Starticks-attributed orders
                    </th>
                    <th scope="col" className="num">
                      Net ticket revenue
                    </th>
                    {hasMeta && (
                      <th scope="col" className="num ws-th-meta">
                        Meta-reported conversions <span className="ws-th-note">(not Starticks orders)</span>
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
                      <td className="num tnum">{r.reach !== undefined ? num(r.reach) : <span className="muted">Not reported</span>}</td>
                      <td className="num tnum">{num(r.attributedOrders)}</td>
                      <td className="num tnum">{money(r.netRevenueCents)}</td>
                      {hasMeta && <td className="num tnum ws-td-meta">{isMeta(r.channel) ? num(r.providerConversions ?? 0) : <span className="muted">—</span>}</td>}
                    </tr>
                  ))}
                </tbody>
                {t && (
                  <tfoot>
                    <tr>
                      <th scope="row">All channels</th>
                      <td className="num tnum">{money(t.spendCents)}</td>
                      <td className="num tnum">{num(t.clicks)}</td>
                      <td className="num muted">Not summed</td>
                      <td className="num tnum">{num(t.attributedOrders)}</td>
                      <td className="num tnum">{money(t.netRevenueCents)}</td>
                      {hasMeta && <td className="num muted">Not summed</td>}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </>
        )}
        {hasMeta && (
          <p className="text-xs muted ws-foot">Meta counts conversions with its own rules (different windows, view-throughs). They’re shown for reference and never added to Starticks orders.</p>
        )}
      </SectionCard>
    </div>
  );
}
