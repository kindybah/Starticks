import type { ReactElement } from 'react';

/**
 * Full-bleed hero artwork: a live-show scene in the brand palette (black, #FFC32C, #00D9C5).
 * Stage light beams, haze, bokeh and a crowd silhouette, drawn as inline SVG so it is crisp at any size,
 * costs no image request, and needs no third-party photo licence.
 */
function rand(seed: number) {
  // Small deterministic PRNG so the crowd looks the same on every render (and in SSR snapshots).
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const W = 1440;
const H = 720;

function Crowd() {
  const r = rand(42);
  const people: ReactElement[] = [];
  // Two rows: a back row (smaller, lighter) and a front row (larger, pure black).
  const rows = [
    { y: H - 90, scale: 0.75, fill: '#0b0b0d', step: 34 },
    { y: H - 30, scale: 1.05, fill: '#000', step: 46 },
  ];
  rows.forEach((row, ri) => {
    for (let x = -20; x < W + 40; x += row.step * (0.75 + r() * 0.5)) {
      const s = row.scale * (0.85 + r() * 0.3);
      const headR = 14 * s;
      const shoulderW = 46 * s;
      const top = row.y - 70 * s - r() * 14 * s;
      const key = `${ri}-${Math.round(x)}`;
      const armUp = r() < 0.32;
      const phone = armUp && r() < 0.35;
      people.push(
        <g key={key} fill={row.fill}>
          {/* head */}
          <circle cx={x} cy={top} r={headR} />
          {/* shoulders / torso */}
          <path
            d={`M${x - shoulderW / 2} ${H} L${x - shoulderW / 2} ${top + headR * 2.2} Q${x - shoulderW / 2} ${top + headR * 1.2} ${x} ${top + headR * 1.2} Q${x + shoulderW / 2} ${top + headR * 1.2} ${x + shoulderW / 2} ${top + headR * 2.2} L${x + shoulderW / 2} ${H} Z`}
          />
          {armUp && (
            <>
              <path
                d={`M${x + shoulderW * 0.38} ${top + headR * 2.2} L${x + shoulderW * 0.62} ${top - headR * 3.2}`}
                stroke={row.fill}
                strokeWidth={9 * s}
                strokeLinecap="round"
              />
              {phone && (
                <rect
                  x={x + shoulderW * 0.62 - 6 * s}
                  y={top - headR * 4.4}
                  width={12 * s}
                  height={20 * s}
                  rx={2.5 * s}
                  fill="#00D9C5"
                  opacity={0.9}
                />
              )}
            </>
          )}
        </g>,
      );
    }
  });
  return <g>{people}</g>;
}

function Bokeh() {
  const r = rand(7);
  return (
    <g>
      {Array.from({ length: 38 }, (_, i) => {
        const yellow = r() < 0.55;
        return (
          <circle
            key={i}
            cx={r() * W}
            cy={60 + r() * (H * 0.55)}
            r={2 + r() * 9}
            fill={yellow ? '#FFC32C' : '#00D9C5'}
            opacity={0.08 + r() * 0.32}
          />
        );
      })}
    </g>
  );
}

export function HeroBackdrop() {
  return (
    <svg
      className="hero__backdrop"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="hb-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#07070a" />
          <stop offset="0.6" stopColor="#101015" />
          <stop offset="1" stopColor="#000" />
        </linearGradient>
        <linearGradient id="hb-beam-teal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#00D9C5" stopOpacity="0.75" />
          <stop offset="1" stopColor="#00D9C5" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="hb-beam-yellow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFC32C" stopOpacity="0.8" />
          <stop offset="1" stopColor="#FFC32C" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="hb-stage" cx="0.5" cy="1" r="0.6">
          <stop offset="0" stopColor="#FFC32C" stopOpacity="0.45" />
          <stop offset="0.5" stopColor="#FFC32C" stopOpacity="0.08" />
          <stop offset="1" stopColor="#FFC32C" stopOpacity="0" />
        </radialGradient>
        <filter id="hb-blur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="14" />
        </filter>
      </defs>

      <rect width={W} height={H} fill="url(#hb-sky)" />
      {/* stage glow behind the crowd */}
      <ellipse cx={W * 0.62} cy={H} rx={W * 0.55} ry={H * 0.55} fill="url(#hb-stage)" />

      {/* light beams from the rig */}
      <g filter="url(#hb-blur)" style={{ mixBlendMode: 'screen' }}>
        <polygon points={`${W * 0.58},0 ${W * 0.61},0 ${W * 0.95},${H} ${W * 0.7},${H}`} fill="url(#hb-beam-teal)" opacity="0.55" />
        <polygon points={`${W * 0.62},0 ${W * 0.65},0 ${W * 0.48},${H} ${W * 0.3},${H}`} fill="url(#hb-beam-yellow)" opacity="0.5" />
        <polygon points={`${W * 0.84},0 ${W * 0.87},0 ${W * 0.62},${H} ${W * 0.46},${H}`} fill="url(#hb-beam-teal)" opacity="0.4" />
        <polygon points={`${W * 0.38},0 ${W * 0.41},0 ${W * 0.66},${H} ${W * 0.5},${H}`} fill="url(#hb-beam-yellow)" opacity="0.3" />
        <polygon points={`${W * 0.96},0 ${W * 0.99},0 ${W * 0.82},${H} ${W * 0.7},${H}`} fill="url(#hb-beam-yellow)" opacity="0.35" />
      </g>
      {/* rig lamps */}
      {[0.395, 0.595, 0.635, 0.855, 0.975].map((p, i) => (
        <circle key={i} cx={W * p} cy={4} r={10} fill={i % 2 ? '#00D9C5' : '#FFC32C'} />
      ))}

      <Bokeh />
      <Crowd />
    </svg>
  );
}
