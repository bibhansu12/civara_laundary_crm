import { useState } from 'react';

/**
 * Single-series vertical bar chart. data: [{ label, value, sub? }]
 * One hue (primary), recessive grid, hover tooltip per bar.
 */
export function BarChart({ data, format = (v) => v, height = 200, labelEvery = 1 }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const nice = niceMax(max);
  const ticks = [0, nice / 2, nice];

  return (
    <div className="bar-chart" style={{ height }}>
      <div className="bar-grid" aria-hidden="true">
        {ticks.slice().reverse().map((t) => (
          <div key={t} className="bar-grid-line">
            <span>{format(t)}</span>
          </div>
        ))}
      </div>
      <div className="bar-plot" role="img" aria-label="Bar chart">
        {data.map((d, i) => {
          const h = (d.value / nice) * 100;
          return (
            <div
              key={`${d.label}-${i}`}
              className={`bar-col ${hover === i ? 'is-hover' : ''}`}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              tabIndex={0}
              aria-label={`${d.label}: ${format(d.value)}`}
            >
              <div className="bar-fill" style={{ height: `${d.value > 0 ? Math.max(h, 1.5) : 0}%` }} />
              <span className={`bar-label ${i % labelEvery === 0 ? '' : 'is-hidden'}`}>{d.label}</span>
              {hover === i && (
                <div className="chart-tip" style={{ bottom: `calc(${h}% + 26px)` }}>
                  <strong>{format(d.value)}</strong>
                  <span>{d.sub ?? d.label}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Ranked horizontal bars. data: [{ label, value, sub? }] */
export function HBarList({ data, format = (v) => v, empty = 'No data for this period.' }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (data.length === 0) return <div className="empty-state">{empty}</div>;
  return (
    <div className="hbar-list">
      {data.map((d) => (
        <div key={d.label} className="hbar-row" title={`${d.label}: ${format(d.value)}`}>
          <div className="hbar-top">
            <span className="hbar-label">{d.label}</span>
            <span className="hbar-value">{format(d.value)}{d.sub ? <em> · {d.sub}</em> : null}</span>
          </div>
          <div className="hbar-track">
            <div className="hbar-fill" style={{ width: `${Math.max((d.value / max) * 100, d.value > 0 ? 2 : 0)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function niceMax(v) {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
}
