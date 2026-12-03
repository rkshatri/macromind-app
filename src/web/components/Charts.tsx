// Hand-written SVG charts for the Progress page. Single y-axis, hairline grid, thin marks,
// hover/keyboard tooltip, and a table view for every chart.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ProgressDay } from '../../shared/types';
import { fmt0, kgToLb, shortDate, longDate, type Units } from '../lib/format';

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  return [ref, w];
}

function niceStep(range: number, ticks = 4): number {
  const raw = range / ticks;
  const mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

/** Column with a 4px (or narrower) rounded data end and square baseline. */
function colPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

const PAD = { top: 16, right: 12, bottom: 26, left: 40 };
const H = 200;

function Frame({
  width,
  yTicks,
  y,
  xLabels,
  children,
  label,
  onMove,
  onLeave,
  onKey,
}: {
  width: number;
  yTicks: { v: number; label: string }[];
  y: (v: number) => number;
  xLabels: { x: number; label: string; anchor: 'start' | 'middle' | 'end' }[];
  children: ReactNode;
  label: string;
  onMove: (x: number) => void;
  onLeave: () => void;
  onKey: (e: React.KeyboardEvent) => void;
}) {
  return (
    <svg
      width={width}
      height={H}
      className="chart-svg"
      role="img"
      aria-label={label}
      tabIndex={0}
      onPointerMove={(e) => onMove(e.clientX - e.currentTarget.getBoundingClientRect().left)}
      onPointerDown={(e) => onMove(e.clientX - e.currentTarget.getBoundingClientRect().left)}
      onPointerLeave={onLeave}
      onBlur={onLeave}
      onKeyDown={onKey}
    >
      {yTicks.map((t) => (
        <g key={t.v}>
          <line x1={PAD.left} x2={width - PAD.right} y1={y(t.v)} y2={y(t.v)} className="grid" />
          <text x={PAD.left - 6} y={y(t.v)} dy="0.32em" textAnchor="end" className="axis">
            {t.label}
          </text>
        </g>
      ))}
      {xLabels.map((l, i) => (
        <text key={i} x={l.x} y={H - 8} textAnchor={l.anchor} className="axis">
          {l.label}
        </text>
      ))}
      {children}
    </svg>
  );
}

function useHover(n: number) {
  const [i, setI] = useState<number | null>(null);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setI((cur) => {
        const c = cur ?? (e.key === 'ArrowRight' ? -1 : n);
        return Math.max(0, Math.min(n - 1, c + (e.key === 'ArrowRight' ? 1 : -1)));
      });
    } else if (e.key === 'Escape') setI(null);
  };
  return { i, setI, onKey };
}

function Tooltip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  const w = 168;
  const left = Math.max(0, Math.min(width - w, x - w / 2));
  return (
    <div className="chart-tip" style={{ left, width: w }} aria-hidden="true">
      {children}
    </div>
  );
}

// ---------- Calories vs target ----------
export function CaloriesChart({ days, target }: { days: ProgressDay[]; target: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const n = days.length;
  const { i, setI, onKey } = useHover(n);
  const maxV = Math.max(target * 1.15, ...days.map((d) => d.kcal), 500);
  const step = niceStep(maxV);
  const top = Math.ceil(maxV / step) * step;
  const innerW = Math.max(0, width - PAD.left - PAD.right);
  const innerH = H - PAD.top - PAD.bottom;
  const band = n ? innerW / n : 0;
  const bw = Math.max(2, Math.min(24, band - 2)); // 2px surface gap between adjacent columns
  const x = (k: number) => PAD.left + k * band + (band - bw) / 2;
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const ticks = [];
  for (let v = 0; v <= top + 1e-6; v += step) ticks.push({ v, label: v >= 10000 ? `${fmt0(v / 1000)}K` : fmt0(v) });
  const logged = days.filter((d) => d.logged);
  const avg = logged.length ? logged.reduce((s, d) => s + d.kcal, 0) / logged.length : 0;
  const hov = i !== null ? days[i] : null;
  const summary = logged.length
    ? `Daily calories for the last ${n} days. ${logged.length} days logged, averaging ${fmt0(avg)} kcal against a ${fmt0(target)} kcal target.`
    : `No days logged in the last ${n} days.`;

  return (
    <figure className="chart">
      <figcaption className="chart-head">
        <span className="chart-title">Calories per day</span>
        <span className="chart-sub muted">{logged.length ? `avg ${fmt0(avg)} · target ${fmt0(target)}` : 'Log meals to see your history'}</span>
      </figcaption>
      <div className="chart-box" ref={ref}>
        {width > 0 && (
          <Frame
            width={width}
            yTicks={ticks}
            y={y}
            label={summary}
            xLabels={
              n
                ? [
                    { x: PAD.left, label: shortDate(days[0].date), anchor: 'start' },
                    { x: width - PAD.right, label: shortDate(days[n - 1].date), anchor: 'end' },
                  ]
                : []
            }
            onMove={(px) => setI(n ? Math.max(0, Math.min(n - 1, Math.floor((px - PAD.left) / band))) : null)}
            onLeave={() => setI(null)}
            onKey={onKey}
          >
            {days.map((d, k) =>
              d.logged && d.kcal > 0 ? (
                <path key={d.date} d={colPath(x(k), y(d.kcal), bw, y(0) - y(d.kcal))} className={`col ${i === k ? 'is-hover' : ''} ${i !== null && i !== k ? 'is-dim' : ''}`} />
              ) : (
                <rect key={d.date} x={x(k)} y={y(0) - 2} width={bw} height={2} className="col-empty" />
              ),
            )}
            <line x1={PAD.left} x2={width - PAD.right} y1={y(target)} y2={y(target)} className="ref-line" />
            <text x={width - PAD.right} y={y(target) - 6} textAnchor="end" className="ref-label">
              Target {fmt0(target)}
            </text>
          </Frame>
        )}
        {hov && i !== null && (
          <Tooltip x={x(i) + bw / 2} width={width}>
            <strong>{longDate(hov.date)}</strong>
            {hov.logged ? (
              <>
                <span>
                  {fmt0(hov.kcal)} kcal <span className="muted">({hov.kcal >= target ? '+' : '−'}{fmt0(Math.abs(hov.kcal - target))})</span>
                </span>
                <span className="muted">
                  P {fmt0(hov.protein)} · C {fmt0(hov.carbs)} · F {fmt0(hov.fat)}
                </span>
              </>
            ) : (
              <span className="muted">Not logged</span>
            )}
          </Tooltip>
        )}
      </div>
      <details className="chart-table">
        <summary>Show as table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">kcal</th>
              <th scope="col">Protein</th>
              <th scope="col">Carbs</th>
              <th scope="col">Fat</th>
            </tr>
          </thead>
          <tbody>
            {[...days].reverse().map((d) => (
              <tr key={d.date}>
                <th scope="row">{shortDate(d.date)}</th>
                {d.logged ? (
                  <>
                    <td>{fmt0(d.kcal)}</td>
                    <td>{fmt0(d.protein)} g</td>
                    <td>{fmt0(d.carbs)} g</td>
                    <td>{fmt0(d.fat)} g</td>
                  </>
                ) : (
                  <td colSpan={4} className="muted">
                    Not logged
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

// ---------- Weight trend ----------
/** Exponentially smoothed trend over weigh-ins (the classic "hacker's diet" style, 10% per day). */
function trendSeries(days: ProgressDay[]): (number | null)[] {
  let t: number | null = null;
  return days.map((d) => {
    if (d.weightKg != null) t = t === null ? d.weightKg : t + 0.1 * (d.weightKg - t);
    return t;
  });
}

export function WeightChart({ days, units }: { days: ProgressDay[]; units: Units }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const conv = (kg: number) => (units === 'imperial' ? kgToLb(kg) : kg);
  const unit = units === 'imperial' ? 'lb' : 'kg';
  const n = days.length;
  const { i, setI, onKey } = useHover(n);
  const weighed = days.map((d, k) => ({ d, k })).filter((p) => p.d.weightKg != null);
  const trend = trendSeries(days);

  if (weighed.length < 2) {
    return (
      <figure className="chart">
        <figcaption className="chart-head">
          <span className="chart-title">Weight trend</span>
        </figcaption>
        <div className="empty-chart">
          <p>{weighed.length === 0 ? 'No weigh-ins yet.' : 'One weigh-in so far.'}</p>
          <p className="muted small">Weigh in a few mornings a week. The trend line smooths out daily water swings.</p>
        </div>
      </figure>
    );
  }

  const vals = weighed.map((p) => conv(p.d.weightKg!));
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  const span = Math.max(hi - lo, units === 'imperial' ? 4 : 2);
  const mid = (hi + lo) / 2;
  lo = mid - span * 0.65;
  hi = mid + span * 0.65;
  const step = niceStep(hi - lo, 4);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const innerW = Math.max(0, width - PAD.left - PAD.right);
  const innerH = H - PAD.top - PAD.bottom;
  const x = (k: number) => PAD.left + (n > 1 ? (k / (n - 1)) * innerW : innerW / 2);
  const y = (v: number) => PAD.top + innerH - ((v - lo) / (hi - lo)) * innerH;
  const ticks = [];
  for (let v = lo; v <= hi + 1e-6; v += step) ticks.push({ v, label: Number.isInteger(step) ? fmt0(v) : v.toFixed(1) });

  const firstK = weighed[0].k;
  const linePts = trend
    .map((t, k) => (t !== null && k >= firstK ? `${x(k).toFixed(1)},${y(conv(t)).toFixed(1)}` : null))
    .filter(Boolean)
    .join(' ');
  const lastTrend = trend[n - 1];
  const hov = i !== null ? days[i] : null;
  const hovTrend = i !== null ? trend[i] : null;

  return (
    <figure className="chart">
      <figcaption className="chart-head">
        <span className="chart-title">Weight trend</span>
        <span className="chart-legend">
          <span className="lg">
            <span className="lg-dot" aria-hidden="true" /> Weigh-in
          </span>
          <span className="lg">
            <span className="lg-line" aria-hidden="true" /> Trend
          </span>
        </span>
      </figcaption>
      <div className="chart-box" ref={ref}>
        {width > 0 && (
          <Frame
            width={width}
            yTicks={ticks}
            y={y}
            label={`Weight over the last ${n} days: ${weighed.length} weigh-ins. Current trend ${lastTrend != null ? conv(lastTrend).toFixed(1) : '?'} ${unit}.`}
            xLabels={[
              { x: PAD.left, label: shortDate(days[0].date), anchor: 'start' },
              { x: width - PAD.right, label: shortDate(days[n - 1].date), anchor: 'end' },
            ]}
            onMove={(px) => setI(Math.max(0, Math.min(n - 1, Math.round(((px - PAD.left) / innerW) * (n - 1)))))}
            onLeave={() => setI(null)}
            onKey={onKey}
          >
            {i !== null && <line x1={x(i)} x2={x(i)} y1={PAD.top} y2={H - PAD.bottom} className="crosshair" />}
            {weighed.map((p) => (
              <circle key={p.d.date} cx={x(p.k)} cy={y(conv(p.d.weightKg!))} r={4} className="w-dot" />
            ))}
            <polyline points={linePts} className="w-line" />
            {lastTrend != null && (
              <>
                <circle cx={x(n - 1)} cy={y(conv(lastTrend))} r={4.5} className="w-end" />
                <text x={x(n - 1) - 8} y={y(conv(lastTrend)) - 10} textAnchor="end" className="ref-label">
                  {conv(lastTrend).toFixed(1)} {unit}
                </text>
              </>
            )}
            {i !== null && hovTrend != null && <circle cx={x(i)} cy={y(conv(hovTrend))} r={4.5} className="w-end" />}
          </Frame>
        )}
        {hov && i !== null && (
          <Tooltip x={x(i)} width={width}>
            <strong>{longDate(hov.date)}</strong>
            <span>{hov.weightKg != null ? `Weigh-in ${conv(hov.weightKg).toFixed(1)} ${unit}` : <span className="muted">No weigh-in</span>}</span>
            {hovTrend != null && <span className="muted">Trend {conv(hovTrend).toFixed(1)} {unit}</span>}
          </Tooltip>
        )}
      </div>
      <details className="chart-table">
        <summary>Show as table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Weigh-in</th>
              <th scope="col">Trend</th>
            </tr>
          </thead>
          <tbody>
            {weighed
              .slice()
              .reverse()
              .map((p) => (
                <tr key={p.d.date}>
                  <th scope="row">{shortDate(p.d.date)}</th>
                  <td>
                    {conv(p.d.weightKg!).toFixed(1)} {unit}
                  </td>
                  <td>
                    {trend[p.k] != null ? conv(trend[p.k]!).toFixed(1) : '–'} {unit}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
