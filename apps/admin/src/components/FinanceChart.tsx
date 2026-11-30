import { useState } from 'react';
import type { FinanceSummary } from '@starticks/shared';
import { money } from '../lib';
import { t, locale } from '../i18n';

type Point = FinanceSummary['series'][number];

const niceMax = (v: number) => {
  const p = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / p) * p;
};
const day = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso + 'T00:00:00Z').toLocaleDateString(locale(), { ...opts, timeZone: 'UTC' });

/** 30-day money flow: gross sales as bars, platform fees and refunds as lines (all on one money axis). */
export function FinanceChart({ series, currency }: { series: Point[]; currency: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 760;
  const H = 260;
  const pad = { l: 60, r: 16, t: 16, b: 32 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const n = series.length || 1;
  const step = iw / n;
  const max = niceMax(Math.max(1000, ...series.map((p) => Math.max(p.gross, p.fees, p.refunds))));
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const x = (i: number) => pad.l + i * step + step / 2;
  const line = (key: 'fees' | 'refunds') => series.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p[key])}`).join(' ');
  const h = hover !== null ? series[hover] : null;
  const total = (k: keyof Omit<Point, 'date'>) => series.reduce((s, p) => s + p[k], 0);

  return (
    <div className="chart">
      <div className="chart__legend">
        <span>
          <i className="chart__swatch chart__swatch--bar" /> {' '}{t('common.gross')}{' '}{money(total('gross'), currency)}
        </span>
        <span>
          <i className="chart__swatch chart__swatch--orders" /> {' '}{t('financeChart.fees')}{' '}{money(total('fees'), currency)}
        </span>
        <span>
          <i className="chart__swatch chart__swatch--refunds" /> {' '}{t('financeChart.refunds')}{' '}{money(total('refunds'), currency)}
        </span>
      </div>
      <div className="chart__wrap">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={t('financeChart.aria', { gross: money(total('gross'), currency), fees: money(total('fees'), currency), refunds: money(total('refunds'), currency) })}
          onMouseLeave={() => setHover(null)}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t * max)} y2={y(t * max)} className="chart__grid" />
              <text x={pad.l - 8} y={y(t * max) + 4} textAnchor="end" className="chart__axis">
                {money(t * max, currency)}
              </text>
            </g>
          ))}
          {series.map((p, i) => {
            const bh = (p.gross / max) * ih;
            return (
              <g key={p.date}>
                <rect
                  x={pad.l + i * step + step * 0.18}
                  y={pad.t + ih - bh}
                  width={step * 0.64}
                  height={Math.max(bh, p.gross ? 2 : 0)}
                  rx={3}
                  className={`chart__bar ${hover === i ? 'is-active' : ''}`}
                />
                <rect x={pad.l + i * step} y={pad.t} width={step} height={ih} fill="transparent" onMouseEnter={() => setHover(i)} />
                {i % 5 === 0 && (
                  <text x={x(i)} y={H - 10} textAnchor="middle" className="chart__axis">
                    {day(p.date, { month: 'short', day: 'numeric' })}
                  </text>
                )}
              </g>
            );
          })}
          <path d={line('fees')} className="chart__line chart__line--orders" />
          <path d={line('refunds')} className="chart__line chart__line--refunds" />
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} className="chart__cursor" />}
        </svg>
        {h && hover !== null && (
          <div className="chart__tip" style={{ left: `${Math.min(85, Math.max(15, (x(hover) / W) * 100))}%` }}>
            <strong>{day(h.date, { weekday: 'short', month: 'short', day: 'numeric' })}</strong>
            <span>{t('financeChart.grossGross', { gross: money(h.gross, currency) })}</span>
            <span>{t('financeChart.feesFees', { fees: money(h.fees, currency) })}</span>
            <span>{t('financeChart.taxTax', { tax: money(h.tax, currency) })}</span>
            <span>{t('financeChart.refundsRefunds', { refunds: money(h.refunds, currency) })}</span>
          </div>
        )}
      </div>
    </div>
  );
}
