/**
 * Small SVG charts for the Care Console: stacked columns, single columns, a
 * line with gaps, and horizontal bars. Each sits in a ChartCard with a legend
 * (for two or more series) and a "Table" switch that shows the same numbers
 * as a table, for screen readers and for exact values.
 *
 * Series colours (styles.css, .viz) were checked for colour-blind separation
 * on this app's light and dark surfaces: talk blue, chat orange, mood aqua.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../ui';

export type Series = { key: string; label: string; color: string };

/** Tracks an element's width so charts draw at real pixel size. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(element);
    setWidth(Math.floor(element.getBoundingClientRect().width));
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A tidy axis maximum and 3–4 tick values. */
function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

/** A path for a bar with only its top corners rounded. */
function topRounded(x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h}V${y + radius}Q${x},${y} ${x + radius},${y}H${x + w - radius}Q${x + w},${y} ${x + w},${y + radius}V${y + h}Z`;
}

type Tip = { x: number; y: number; title: string; rows: { label: string; value: string; color?: string }[] } | null;

function Tooltip({ tip, width }: { tip: Tip; width: number }) {
  if (!tip) return null;
  const left = Math.min(Math.max(tip.x, 70), width - 70);
  return (
    <div className="viz-tip" style={{ left, top: tip.y }} role="presentation">
      <strong>{tip.title}</strong>
      {tip.rows.map((row) => (
        <span key={row.label}>
          {row.color && <i style={{ background: row.color }} />}
          {row.label}<b>{row.value}</b>
        </span>
      ))}
    </div>
  );
}

export function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="viz-legend">
      {series.map((s) => <li key={s.key}><i style={{ background: s.color }} />{s.label}</li>)}
    </ul>
  );
}

/** Card around a chart, with a title, optional legend and a chart/table switch. */
export function ChartCard({ title, subtitle, series, table, className = '', children, empty }: {
  title: string;
  subtitle?: string;
  series?: Series[];
  table: { columns: string[]; rows: (string | number)[][] };
  className?: string;
  children: ReactNode;
  empty?: boolean;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={`viz-card ${className}`}>
      <header className="viz-head">
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {!empty && (
          <button type="button" className="viz-switch" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>
            <Icon>{asTable ? 'bar_chart' : 'table_rows'}</Icon>{asTable ? 'Chart' : 'Table'}
          </button>
        )}
      </header>
      {empty ? (
        <p className="viz-empty"><Icon>hourglass_empty</Icon>No data in this period yet.</p>
      ) : asTable ? (
        <div className="viz-table-wrap">
          <table className="viz-table">
            <thead><tr>{table.columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>{table.rows.map((row, i) => <tr key={i}>{row.map((cell, j) => (j === 0 ? <th key={j} scope="row">{cell}</th> : <td key={j}>{cell}</td>))}</tr>)}</tbody>
          </table>
        </div>
      ) : (
        <>
          {series && <Legend series={series} />}
          {children}
        </>
      )}
    </section>
  );
}

const PAD = { top: 12, right: 8, bottom: 26, left: 34 };

/** Columns, stacked when there are several series. `labelEvery` thins the x labels. */
export function Columns({ data, series, height = 220, format = (n: number) => String(n), xLabel }: {
  data: { label: string; tip?: string; values: Record<string, number> }[];
  series: Series[];
  height?: number;
  format?: (n: number) => string;
  xLabel?: (label: string, index: number) => string | null;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip>(null);
  const [active, setActive] = useState<number | null>(null);
  const totals = data.map((d) => series.reduce((sum, s) => sum + (d.values[s.key] ?? 0), 0));
  const ticks = niceTicks(Math.max(...totals, 1));
  const top = ticks.at(-1)!;
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const slot = data.length ? plotW / data.length : 0;
  const barW = Math.max(2, Math.min(36, slot * 0.68));
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const everyLabel = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 44))));

  return (
    <div className="viz-plot" ref={ref} onMouseLeave={() => { setTip(null); setActive(null); }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`${series.map((s) => s.label).join(', ')} by ${data.length} periods`}>
          {ticks.map((t) => (
            <g key={t} className="viz-grid">
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
              <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end">{format(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = PAD.left + i * slot + (slot - barW) / 2;
            let base = 0;
            const parts = series.filter((s) => (d.values[s.key] ?? 0) > 0);
            const label = xLabel ? xLabel(d.label, i) : i % everyLabel === 0 ? d.label : null;
            return (
              <g key={d.label} className={active !== null && active !== i ? 'is-dim' : ''}>
                {parts.map((s, j) => {
                  const v = d.values[s.key];
                  const y0 = y(base);
                  const y1 = y(base + v);
                  base += v;
                  // 2px surface gap between stacked segments.
                  const h = Math.max(1, y0 - y1 - (j > 0 ? 2 : 0));
                  return j === parts.length - 1
                    ? <path key={s.key} d={topRounded(x, y1, barW, h, 4)} fill={s.color} />
                    : <rect key={s.key} x={x} y={y1} width={barW} height={h} fill={s.color} />;
                })}
                {label && <text className="viz-x" x={x + barW / 2} y={height - 8} textAnchor="middle">{label}</text>}
                <rect
                  className="viz-hit"
                  x={PAD.left + i * slot}
                  y={PAD.top}
                  width={slot}
                  height={plotH}
                  onMouseMove={() => {
                    setActive(i);
                    setTip({
                      x: x + barW / 2,
                      y: y(totals[i]) - 8,
                      title: d.tip ?? d.label,
                      rows: [
                        ...series.map((s) => ({ label: s.label, value: format(d.values[s.key] ?? 0), color: series.length > 1 ? s.color : undefined })),
                        ...(series.length > 1 ? [{ label: 'Total', value: format(totals[i]) }] : []),
                      ],
                    });
                  }}
                />
              </g>
            );
          })}
          <line className="viz-axis" x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} />
        </svg>
      )}
      <Tooltip tip={tip} width={width} />
    </div>
  );
}

/** A single line with gaps where there is no value, a crosshair and tooltip. */
export function Line({ data, color, min, max, height = 220, format, yLabels }: {
  data: { label: string; tip?: string; value: number | null }[];
  color: string;
  min: number;
  max: number;
  height?: number;
  format: (n: number) => string;
  yLabels: { value: number; label: string }[];
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const left = 92;
  const plotW = Math.max(0, width - left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const x = (i: number) => left + (data.length <= 1 ? plotW / 2 : (i / (data.length - 1)) * plotW);
  const y = (v: number) => PAD.top + plotH - ((v - min) / (max - min)) * plotH;
  const segments: string[] = [];
  let current = '';
  data.forEach((d, i) => {
    if (d.value === null) { if (current) segments.push(current); current = ''; return; }
    current += `${current ? 'L' : 'M'}${x(i)},${y(d.value)}`;
  });
  if (current) segments.push(current);
  const everyLabel = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 52))));
  const point = hover !== null ? data[hover] : null;

  return (
    <div
      className="viz-plot"
      ref={ref}
      onMouseLeave={() => setHover(null)}
      onMouseMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        const ratio = (event.clientX - box.left - left) / Math.max(1, plotW);
        setHover(Math.max(0, Math.min(data.length - 1, Math.round(ratio * (data.length - 1)))));
      }}
    >
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Average mood by day">
          {yLabels.map((t) => (
            <g key={t.value} className="viz-grid">
              <line x1={left} x2={width - PAD.right} y1={y(t.value)} y2={y(t.value)} />
              <text x={left - 8} y={y(t.value)} dy="0.32em" textAnchor="end">{t.label}</text>
            </g>
          ))}
          {segments.map((d) => <path key={d} d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
          {data.map((d, i) => (d.value !== null && (data[i - 1]?.value ?? null) === null && (data[i + 1]?.value ?? null) === null
            ? <circle key={d.label} cx={x(i)} cy={y(d.value)} r={4} fill={color} className="viz-dot" />
            : null))}
          {data.map((d, i) => (i % everyLabel === 0 ? <text key={d.label} className="viz-x" x={x(i)} y={height - 8} textAnchor="middle">{d.label}</text> : null))}
          {point && hover !== null && (
            <g className="viz-cross">
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} />
              {point.value !== null && <circle cx={x(hover)} cy={y(point.value)} r={5} fill={color} />}
            </g>
          )}
        </svg>
      )}
      {point && hover !== null && (
        <Tooltip
          width={width}
          tip={{ x: x(hover), y: point.value !== null ? y(point.value) - 10 : PAD.top + 10, title: point.tip ?? point.label, rows: [{ label: 'Average mood', value: point.value === null ? 'No check-ins' : format(point.value) }] }}
        />
      )}
    </div>
  );
}

/** Horizontal bars in plain HTML: label, bar, value, and an optional note. */
export function Bars({ data, color, format = (n: number) => String(n) }: {
  data: { label: string; value: number; note?: string }[];
  color: string;
  format?: (n: number) => string;
}) {
  const max = Math.max(...data.map((d) => d.value), 1);
  const notes = data.some((d) => d.note);
  return (
    <ul className={`viz-bars ${notes ? 'has-notes' : ''}`}>
      {data.map((d) => (
        <li key={d.label} title={`${d.label}: ${format(d.value)}${d.note ? ` · ${d.note}` : ''}`}>
          <span className="viz-bars-label">{d.label}</span>
          <span className="viz-bars-track"><span style={{ width: `${(d.value / max) * 100}%`, background: color }} /></span>
          <span className="viz-bars-value">{format(d.value)}</span>
          {notes && <span className="viz-bars-note">{d.note}</span>}
        </li>
      ))}
    </ul>
  );
}
