import { useState } from 'react';
import { formatMoney } from '@starticks/shared';

interface Point {
  date: string;
  amount: number;
  tickets: number;
}

function niceMax(v: number) {
  if (v <= 0) return 10000;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
}

const label = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** 30-day sales bar chart in plain SVG with hover tooltip. */
export function SalesChart({ data, currency }: { data: Point[]; currency: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 240;
  const pad = { l: 56, r: 12, t: 12, b: 28 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const max = niceMax(Math.max(...data.map((d) => d.amount), 0));
  const bw = iw / Math.max(data.length, 1);
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const total = data.reduce((s, d) => s + d.amount, 0);
  const h = hover !== null ? data[hover] : undefined;

  return (
    <div className="chart">
      <div className="chart__summary">
        <span className="chart__total">{formatMoney(total, currency) === 'Free' ? formatMoney(0, currency).replace('Free', '$0') : formatMoney(total, currency)}</span>
        <span className="muted text-sm">gross sales · last 30 days</span>
      </div>
      <div className="chart__wrap">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Daily ticket sales for the last 30 days" onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => {
            const y = pad.t + ih - t * ih;
            return (
              <g key={t}>
                <line x1={pad.l} x2={W - pad.r} y1={y} y2={y} stroke="var(--c-line)" strokeDasharray={t === 0 ? undefined : '3 4'} />
                <text x={pad.l - 8} y={y + 4} textAnchor="end" fontSize="11" fill="var(--c-ink-3)">
                  {t === 0 ? '$0' : formatMoney(Math.round(max * t), currency)}
                </text>
              </g>
            );
          })}
          {data.map((d, i) => {
            const bh = (d.amount / max) * ih;
            const x = pad.l + i * bw;
            return (
              <g key={d.date} onMouseEnter={() => setHover(i)}>
                <rect x={x} y={pad.t} width={bw} height={ih} fill={hover === i ? 'var(--c-brand-soft)' : 'transparent'} />
                <rect
                  x={x + bw * 0.18}
                  y={pad.t + ih - Math.max(bh, d.amount > 0 ? 2 : 0)}
                  width={bw * 0.64}
                  height={Math.max(bh, d.amount > 0 ? 2 : 0)}
                  rx={3}
                  fill={hover === i ? 'var(--c-brand-press)' : 'var(--c-brand)'}
                />
                {((i % 7 === 0 && data.length - 1 - i >= 4) || i === data.length - 1) && (
                  <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--c-ink-3)">
                    {label(d.date)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {h && hover !== null && (
          <div className="chart__tip" style={{ left: `${((pad.l + (hover + 0.5) * bw) / W) * 100}%` }}>
            <strong>{label(h.date)}</strong>
            <span>{h.amount ? formatMoney(h.amount, currency) : '$0'}</span>
            <span className="muted">{h.tickets} ticket{h.tickets === 1 ? '' : 's'}</span>
          </div>
        )}
      </div>
    </div>
  );
}
