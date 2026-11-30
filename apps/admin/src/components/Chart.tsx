import { useState } from 'react';
import type { AdminStats } from '@starticks/shared';
import { compact, money } from '../lib';
import { t, locale } from '../i18n';

type Point = AdminStats['series'][number];

/** 30-day platform activity: sales as bars (left axis), orders and signups as lines (right axis). */
export function ActivityChart({ series, currency }: { series: Point[]; currency: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 760;
  const H = 260;
  const pad = { l: 56, r: 40, t: 16, b: 32 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const n = series.length || 1;
  const step = iw / n;
  const maxSales = Math.max(100, ...series.map((p) => p.sales));
  const maxCount = Math.max(4, ...series.map((p) => Math.max(p.orders, p.signups)));
  const niceMax = (v: number) => {
    const p = 10 ** Math.floor(Math.log10(v));
    return Math.ceil(v / p) * p;
  };
  const sMax = niceMax(maxSales);
  const cMax = niceMax(maxCount);
  const y = (v: number, max: number) => pad.t + ih - (v / max) * ih;
  const x = (i: number) => pad.l + i * step + step / 2;
  const line = (key: 'orders' | 'signups') => series.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p[key], cMax)}`).join(' ');
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const h = hover !== null ? series[hover] : null;

  return (
    <div className="chart">
      <div className="chart__legend">
        <span>
          <i className="chart__swatch chart__swatch--bar" /> {' '}{t('chart.sales')}
        </span>
        <span>
          <i className="chart__swatch chart__swatch--orders" /> {' '}{t('common.orders')}
        </span>
        <span>
          <i className="chart__swatch chart__swatch--signups" /> {' '}{t('chart.signups')}
        </span>
      </div>
      <div className="chart__wrap">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('chart.salesOrdersSignupsOver')} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t * sMax, sMax)} y2={y(t * sMax, sMax)} className="chart__grid" />
              <text x={pad.l - 8} y={y(t * sMax, sMax) + 4} textAnchor="end" className="chart__axis">
                {money(t * sMax, currency).replace(/\.00$/, '')}
              </text>
              <text x={W - pad.r + 8} y={y(t * cMax, cMax) + 4} className="chart__axis">
                {compact(t * cMax)}
              </text>
            </g>
          ))}
          {series.map((p, i) => {
            const bh = (p.sales / sMax) * ih;
            return (
              <g key={p.date}>
                <rect
                  x={pad.l + i * step + step * 0.18}
                  y={pad.t + ih - bh}
                  width={step * 0.64}
                  height={Math.max(bh, p.sales ? 2 : 0)}
                  rx={3}
                  className={`chart__bar ${hover === i ? 'is-active' : ''}`}
                />
                <rect x={pad.l + i * step} y={pad.t} width={step} height={ih} fill="transparent" onMouseEnter={() => setHover(i)} />
                {i % 5 === 0 && (
                  <text x={x(i)} y={H - 10} textAnchor="middle" className="chart__axis">
                    {new Date(p.date + 'T00:00:00Z').toLocaleDateString(locale(), { month: 'short', day: 'numeric', timeZone: 'UTC' })}
                  </text>
                )}
              </g>
            );
          })}
          <path d={line('orders')} className="chart__line chart__line--orders" />
          <path d={line('signups')} className="chart__line chart__line--signups" />
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} className="chart__cursor" />}
        </svg>
        {h && hover !== null && (
          <div className="chart__tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
            <strong>{new Date(h.date + 'T00:00:00Z').toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}</strong>
            <span>{t('chart.salesSales', { sales: money(h.sales, currency) })}</span>
            <span>{t('chart.ordersOrders', { orders: h.orders })}</span>
            <span>{t('chart.signupsSignups', { signups: h.signups })}</span>
          </div>
        )}
      </div>
    </div>
  );
}
