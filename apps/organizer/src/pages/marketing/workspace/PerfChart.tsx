import { useEffect, useId, useRef, useState } from 'react';
import type { CampaignPerformance } from '@starticks/shared';
import { dateShort, money, moneyShort, num } from './format';
import { t } from '../../../i18n';

type Metric = 'impressions' | 'clicks' | 'spendCents' | 'attributedOrders';
const METRICS: {
  id: Metric;
  label: string;
  fmt: (n: number) => string;
  axis: (n: number) => string;
}[] = [
  {
    id: 'impressions',
    get label() { return t('common.impressions'); },
    fmt: num,
    axis: (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n)),
  },
  { id: 'clicks', get label() { return t('common.clicks'); }, fmt: num, axis: String },
  { id: 'spendCents', get label() { return t('common.spend'); }, fmt: money, axis: moneyShort },
  {
    id: 'attributedOrders',
    get label() { return t('common.attributedOrders'); },
    fmt: num,
    axis: String,
  },
];

function niceMax(v: number, money = false) {
  if (v <= 0) return money ? 1000 : 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * pow;
}

type Day = CampaignPerformance['daily'][number];

/** Daily performance: one metric at a time (one axis), bars with a hover/focus tooltip and a table view. */
export function PerfChart({ daily }: { daily: Day[] }) {
  const [metric, setMetric] = useState<Metric>('impressions');
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const tipId = useId();
  const m = METRICS.find((x) => x.id === metric)!;
  const wrap = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(760);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && e.contentRect.width > 0 && setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [table, daily.length]);
  const H = W < 480 ? 200 : 240;
  const pad = { l: 48, r: 4, t: 14, b: 28 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const max = niceMax(Math.max(0, ...daily.map((d) => d[metric])), metric === 'spendCents');
  const bw = iw / Math.max(daily.length, 1);
  const barW = Math.max(2, Math.min(bw * 0.6, 36));
  const ticks = [0, 0.25, 0.5, 0.75, 1].filter((t) => metric === 'spendCents' || metric === 'impressions' || Number.isInteger(max * t));
  const every = Math.ceil(daily.length / Math.max(2, Math.floor(W / 90)));
  const h = hover !== null ? daily[hover] : undefined;
  const total = daily.reduce((n, d) => n + d[metric], 0);

  const onKey = (e: React.KeyboardEvent) => {
    if (!daily.length) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setHover((i) => {
        const cur = i ?? (e.key === 'ArrowRight' ? -1 : daily.length);
        return Math.max(0, Math.min(daily.length - 1, cur + (e.key === 'ArrowRight' ? 1 : -1)));
      });
    }
    if (e.key === 'Home') setHover(0);
    if (e.key === 'End') setHover(daily.length - 1);
    if (e.key === 'Escape') setHover(null);
  };

  return (
    <div className="ws-chart">
      <div className="ws-chart__bar">
        <div className="ws-seg" role="radiogroup" aria-label={t('perfChart.chartMetric')}>
          {METRICS.map((x) => (
            <button key={x.id} role="radio" aria-checked={metric === x.id} className="ws-seg__opt" onClick={() => setMetric(x.id)}>
              {x.label}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <button className="linkbtn text-sm" aria-pressed={table} onClick={() => setTable((t) => !t)}>
          {table ? t('perfChart.showChart') : t('perfChart.showTable')}
        </button>
      </div>
      <p className="ws-chart__total">
        <strong className="tnum">{m.fmt(total)}</strong>{' '}
        <span className="muted text-sm">
          {t('perfChart.tolowercaseRange', { toLowerCase: m.label.toLowerCase() })}{metric === 'attributedOrders' ? t('perfChart.starticksAttributed') : metric === 'spendCents' ? t('perfChart.starticksMetaReported') : ''}
        </span>
      </p>
      {!daily.length ? (
        <p className="muted text-sm ws-chart__empty">{t('perfChart.noDeliveryDateRange')}</p>
      ) : table ? (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">{t('perfChart.dailyPerformance')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('common.date')}</th>
                <th scope="col" className="num">
                  {t('common.impressions')}
                </th>
                <th scope="col" className="num">
                  {t('common.clicks')}
                </th>
                <th scope="col" className="num">
                  {t('common.spend')}
                </th>
                <th scope="col" className="num">
                  {t('common.attributedOrders')}
                </th>
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.date}>
                  <th scope="row">{dateShort(d.date)}</th>
                  <td className="num tnum">{num(d.impressions)}</td>
                  <td className="num tnum">{num(d.clicks)}</td>
                  <td className="num tnum">{money(d.spendCents)}</td>
                  <td className="num tnum">{d.attributedOrders}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="ws-chart__wrap" ref={wrap}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            tabIndex={0}
            aria-label={t('perfChart.dailyTolowercaseDateshortDateshort2', { toLowerCase: m.label.toLowerCase(), dateShort: dateShort(daily[0]!.date), dateShort2: dateShort(daily[daily.length - 1]!.date), total: m.fmt(total) })}
            aria-describedby={h ? tipId : undefined}
            onMouseLeave={() => setHover(null)}
            onKeyDown={onKey}
            onBlur={() => setHover(null)}
          >
            {ticks.map((t) => {
              const y = pad.t + ih - t * ih;
              return (
                <g key={t}>
                  <line x1={pad.l} x2={W - pad.r} y1={y} y2={y} stroke="var(--c-line)" strokeDasharray={t === 0 ? undefined : '2 4'} />
                  <text x={pad.l - 8} y={y + 4} textAnchor="end" fontSize="11" fill="var(--c-ink-3)">
                    {m.axis(Math.round(max * t))}
                  </text>
                </g>
              );
            })}
            {daily.map((d, i) => {
              const v = d[metric];
              const bh = Math.max((v / max) * ih, v > 0 ? 2 : 0);
              const x = pad.l + i * bw;
              const r = Math.min(4, barW / 2, bh);
              const y0 = pad.t + ih;
              return (
                <g key={d.date} onMouseEnter={() => setHover(i)}>
                  <rect x={x} y={pad.t} width={bw} height={ih} fill={hover === i ? 'var(--c-surface-2)' : 'transparent'} />
                  {bh > 0 && (
                    <path
                      d={`M${x + (bw - barW) / 2},${y0} v${-(bh - r)} q0,${-r} ${r},${-r} h${barW - 2 * r} q${r},0 ${r},${r} v${bh - r} z`}
                      fill={hover === i ? 'var(--c-teal-ink, #00897b)' : 'var(--c-ink)'}
                    />
                  )}
                  {(i % every === 0 || i === daily.length - 1) && (
                    <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--c-ink-3)">
                      {dateShort(d.date)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          {h && hover !== null && (
            <div
              id={tipId}
              role="status"
              className="chart__tip ws-tip"
              style={{
                left: `${Math.min(88, Math.max(12, ((pad.l + (hover + 0.5) * bw) / W) * 100))}%`,
              }}
            >
              <strong>{dateShort(h.date)}</strong>
              <span>
                {t('perfChart.numImpressionsNum2Clicks', { num: num(h.impressions), num2: num(h.clicks) })}
              </span>
              <span>{t('perfChart.spendcentsSpend', { spendCents: money(h.spendCents) })}</span>
              <span>
                {t('perfChart.attributedordersAttributedOrder', { count: h.attributedOrders })}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
