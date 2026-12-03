// Founder dashboard (not linked in the UI). Aggregate metrics only; token kept in sessionStorage.
import { useEffect, useState, type ReactNode } from 'react';
import type { AdminMetrics } from '../../shared/types';
import { api, friendlyError } from '../api';
import { useWidth } from '../components/Charts';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { Skel } from '../components/Skeleton';
import { useTitle } from '../hooks/useTitle';
import { fmt0, shortDate } from '../lib/format';

const TOKEN_KEY = 'mm_admin_token';

const pct = (v: number | null | undefined, digits = 0) => (v == null || !Number.isFinite(v) ? '–' : `${(v * 100).toFixed(digits)}%`);

export default function Admin() {
  useTitle('Admin');
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) ?? '');
  const [input, setInput] = useState('');
  const [data, setData] = useState<AdminMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [csvBusy, setCsvBusy] = useState(false);

  async function load(t = token) {
    if (!t) return;
    setLoading(true);
    setError(null);
    try {
      setData(await api.adminMetrics(t));
    } catch (e) {
      const msg = friendlyError(e);
      setError((e as { status?: number }).status === 401 || (e as { status?: number }).status === 403 ? 'That token was rejected.' : msg);
      if ((e as { status?: number }).status === 401) {
        sessionStorage.removeItem(TOKEN_KEY);
        setToken('');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (token) void load(token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function downloadCsv() {
    setCsvBusy(true);
    try {
      const blob = await api.adminEventsCsv(token);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `macromind-events-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setCsvBusy(false);
    }
  }

  if (!token) {
    return (
      <main className="center-screen" id="main">
        <form
          className="card stack admin-login"
          onSubmit={(e) => {
            e.preventDefault();
            const t = input.trim();
            if (!t) return;
            sessionStorage.setItem(TOKEN_KEY, t);
            setToken(t);
            void load(t);
          }}
        >
          <Logo />
          <h1 className="h2">Admin</h1>
          <label className="field">
            <span className="field-label">Admin token</span>
            <input className="input mono" type="password" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} />
          </label>
          <p className="hint">Kept for this tab only (sessionStorage).</p>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary">
            Open dashboard
          </button>
        </form>
      </main>
    );
  }

  return (
    <div className="admin">
      <header className="admin-head">
        <Logo />
        <span className="muted small">{data ? `Generated ${new Date(data.generatedAt).toLocaleString()}` : ''}</span>
        <div className="row gap-sm">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => load()} disabled={loading}>
            <Icon name="refresh" size={16} /> {loading ? 'Loading…' : 'Refresh'}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={downloadCsv} disabled={csvBusy}>
            <Icon name="download" size={16} /> {csvBusy ? 'Preparing…' : 'Download events CSV'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              sessionStorage.removeItem(TOKEN_KEY);
              setToken('');
              setData(null);
            }}
          >
            Sign out
          </button>
        </div>
      </header>
      <main id="main" className="admin-main">
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {!data && loading && (
          <div className="admin-grid">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="card stack-sm">
                <Skel w="40%" h={14} />
                <Skel h={80} />
              </div>
            ))}
          </div>
        )}
        {data && <Dashboard m={data} />}
      </main>
    </div>
  );
}

function Section({ title, sub, children, wide }: { title: string; sub?: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`card admin-sec ${wide ? 'is-wide' : ''}`}>
      <header>
        <h2 className="h3">{title}</h2>
        {sub && <p className="muted small">{sub}</p>}
      </header>
      {children}
    </section>
  );
}

function Tile({ label, value, tone, note }: { label: string; value: ReactNode; tone?: 'bad'; note?: string }) {
  return (
    <div className={`admin-tile ${tone === 'bad' ? 'is-bad' : ''}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {note && <span className="muted small">{note}</span>}
    </div>
  );
}

function Dashboard({ m }: { m: AdminMetrics }) {
  const pq = m.planQuality7d;
  const openRate = m.reminders.sent7d ? m.reminders.opened7d / m.reminders.sent7d : null;
  const series: { key: keyof AdminMetrics['daily'][number]; title: string }[] = [
    { key: 'signups', title: 'Signups' },
    { key: 'activeUsers', title: 'Active users' },
    { key: 'mealsEaten', title: 'Meals eaten' },
    { key: 'quickLogs', title: 'Quick logs' },
    { key: 'confirms', title: 'One-tap confirms' },
  ];
  return (
    <div className="admin-grid">
      <Section title="Overview" wide>
        <div className="tile-row">
          <Tile label="Users" value={fmt0(m.totals.users)} />
          <Tile label="Onboarded" value={fmt0(m.totals.onboarded)} note={m.totals.users ? pct(m.totals.onboarded / m.totals.users) : undefined} />
          <Tile label="DAU" value={fmt0(m.active.dau)} />
          <Tile label="WAU" value={fmt0(m.active.wau)} />
          <Tile label="MAU" value={fmt0(m.active.mau)} note={m.active.mau ? `DAU/MAU ${pct(m.active.dau / m.active.mau)}` : undefined} />
          <Tile label="Plans" value={fmt0(m.totals.plans)} />
          <Tile label="Meals logged" value={fmt0(m.totals.mealsLogged)} />
          <Tile label="Feedback" value={fmt0(m.totals.feedback)} />
        </div>
      </Section>

      <Section title="Last 30 days" sub="One chart per measure, each on its own scale." wide>
        <div className="multiples">
          {series.map((s) => (
            <SmallLine key={s.key} title={s.title} points={m.daily.map((d) => ({ x: d.date, v: Number(d[s.key]) || 0 }))} />
          ))}
        </div>
      </Section>

      <Section title="Activation funnel" sub="Users who signed up in the last 30 days.">
        <Funnel steps={m.funnel} />
      </Section>

      <Section title="Retention" sub="Share of each signup cohort active again on day 1, 7 and 30.">
        <Retention rows={m.retention} />
      </Section>

      <Section title="Plan quality (7 days)">
        <div className="tile-row">
          <Tile label="Acceptance" value={pct(pq.acceptance)} note={`${fmt0(pq.meals)} meals`} />
          <Tile label="Skip rate" value={pct(pq.skipRate)} />
          <Tile label="Swap rate" value={pct(pq.swapRate)} />
          <Tile label="Soft misses" value={fmt0(pq.softMisses)} note={`${fmt0(pq.plans)} plans`} />
          <Tile
            label="Hard violations"
            tone={pq.hardViolations > 0 ? 'bad' : undefined}
            value={
              pq.hardViolations > 0 ? (
                <>
                  <Icon name="ban" size={18} /> {fmt0(pq.hardViolations)}
                </>
              ) : (
                '0'
              )
            }
            note={pq.hardViolations > 0 ? 'Investigate: allergen, diet or safety rule broken' : 'None'}
          />
          <Tile label="One-tap confirms" value={fmt0(pq.oneTapConfirms)} />
        </div>
      </Section>

      <Section title="Learner calibration" sub="If the learner works, acceptance rises left → right.">
        <Columns bars={m.learnerCalibration.map((b) => ({ label: b.bucket, v: b.acceptance, n: b.meals }))} xLabel="Predicted preference score" />
      </Section>

      <Section title="Acceptance by user week" sub="Does it get better as it learns you?">
        <Columns bars={m.acceptanceByUserWeek.map((b) => ({ label: `W${b.week}`, v: b.acceptance, n: b.meals }))} xLabel="Weeks since signup" />
      </Section>

      <Section title="Signals (7 days)">
        <CountTable rows={m.signals7d.map((r) => ({ label: r.type, n: r.n }))} head="Signal" />
      </Section>

      <Section title="Most eaten foods">
        <CountTable rows={m.mostEatenFoods.map((r) => ({ label: r.food, n: r.n }))} head="Food" />
      </Section>

      <Section title="Most rejected foods">
        <CountTable rows={m.mostRejectedFoods.map((r) => ({ label: r.food, n: r.n }))} head="Food" />
      </Section>

      <Section title="Reminders">
        <div className="tile-row">
          <Tile label="Subscribed users" value={fmt0(m.reminders.subscribedUsers)} />
          <Tile label="Sent (7d)" value={fmt0(m.reminders.sent7d)} />
          <Tile label="Opened (7d)" value={fmt0(m.reminders.opened7d)} />
          <Tile label="Open rate" value={pct(openRate)} />
        </div>
      </Section>

      <Section title="Data">
        <div className="tile-row">
          <Tile label="Catalog foods" value={fmt0(m.data.catalogFoods)} />
          <Tile label="Custom foods" value={fmt0(m.data.customFoods)} />
          <Tile label="Recipes" value={fmt0(m.data.recipes)} />
          <Tile label="Logs estimated" value={pct(m.data.estimatedLogShare)} />
        </div>
        <CountTable rows={m.data.byQuality.map((r) => ({ label: r.quality, n: r.n }))} head="Catalog by quality" />
      </Section>

      <Section title="Feedback inbox" wide>
        {m.feedback.length === 0 ? (
          <p className="muted small">No feedback yet.</p>
        ) : (
          <ul className="inbox">
            {m.feedback.map((f, i) => (
              <li key={i}>
                <div className="row gap-sm wrap">
                  <span className="q-chip">{f.kind}</span>
                  {f.rating != null && <span className="small">{f.rating}/5</span>}
                  {f.page && <span className="muted small mono">{f.page}</span>}
                  <span className="muted small">{new Date(f.ts).toLocaleString()}</span>
                </div>
                <p>{f.message}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

// ---------- charts ----------
function niceMax(v: number) {
  if (v <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
}

/** Single-series daily line with a 10% area wash, end label and hover tooltip. */
function SmallLine({ title, points }: { title: string; points: { x: string; v: number }[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hi, setHi] = useState<number | null>(null);
  const H = 120;
  const pad = { t: 10, r: 36, b: 20, l: 30 };
  const n = points.length;
  const max = niceMax(Math.max(0, ...points.map((p) => p.v)));
  const iw = Math.max(0, width - pad.l - pad.r);
  const ih = H - pad.t - pad.b;
  const x = (i: number) => pad.l + (n > 1 ? (i / (n - 1)) * iw : iw / 2);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const line = points.map((p, i) => `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const area = n ? `M${x(0)},${y(0)} L${line.replace(/ /g, ' L')} L${x(n - 1)},${y(0)} Z` : '';
  const last = points[n - 1];
  const total = points.reduce((s, p) => s + p.v, 0);
  return (
    <figure className="chart small-multiple">
      <figcaption className="chart-head">
        <span className="chart-title">{title}</span>
        <span className="chart-sub muted">{fmt0(total)} total</span>
      </figcaption>
      <div className="chart-box" ref={ref} style={{ height: H }}>
        {width > 0 && n > 0 && (
          <svg
            width={width}
            height={H}
            className="chart-svg"
            role="img"
            aria-label={`${title} per day, last ${n} days. Latest ${fmt0(last.v)}, total ${fmt0(total)}.`}
            tabIndex={0}
            onPointerMove={(e) => {
              const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
              setHi(Math.max(0, Math.min(n - 1, Math.round(((px - pad.l) / iw) * (n - 1)))));
            }}
            onPointerLeave={() => setHi(null)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') setHi((h) => Math.min(n - 1, (h ?? -1) + 1));
              if (e.key === 'ArrowLeft') setHi((h) => Math.max(0, (h ?? n) - 1));
            }}
            onBlur={() => setHi(null)}
          >
            {[0, max / 2, max].map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} className="grid" />
                <text x={pad.l - 6} y={y(t)} dy="0.32em" textAnchor="end" className="axis">
                  {fmt0(t)}
                </text>
              </g>
            ))}
            <text x={pad.l} y={H - 4} className="axis">
              {shortDate(points[0].x)}
            </text>
            <text x={width - pad.r} y={H - 4} textAnchor="end" className="axis">
              {shortDate(last.x)}
            </text>
            <path d={area} className="area-wash" />
            <polyline points={line} className="w-line" />
            <circle cx={x(n - 1)} cy={y(last.v)} r={4} className="w-end" />
            <text x={x(n - 1) + 8} y={y(last.v)} dy="0.32em" className="ref-label">
              {fmt0(last.v)}
            </text>
            {hi !== null && (
              <>
                <line x1={x(hi)} x2={x(hi)} y1={pad.t} y2={H - pad.b} className="crosshair" />
                <circle cx={x(hi)} cy={y(points[hi].v)} r={4} className="w-end" />
              </>
            )}
          </svg>
        )}
        {hi !== null && (
          <div className="chart-tip" style={{ left: Math.max(0, Math.min(width - 130, x(hi) - 65)), width: 130 }} aria-hidden="true">
            <strong>{shortDate(points[hi].x)}</strong>
            <span>{fmt0(points[hi].v)}</span>
          </div>
        )}
      </div>
    </figure>
  );
}

function Funnel({ steps }: { steps: { step: string; users: number }[] }) {
  const top = steps[0]?.users || 1;
  return (
    <ol className="funnel">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1].users : null;
        return (
          <li key={s.step}>
            <div className="funnel-top">
              <span>{s.step}</span>
              <span className="small">
                <strong>{fmt0(s.users)}</strong>
                {prev != null && <span className="muted"> · {prev ? pct(s.users / prev) : '–'} of previous</span>}
              </span>
            </div>
            <div className="funnel-track">
              <span className="funnel-bar" style={{ width: `${Math.max(0.5, (s.users / top) * 100)}%` }} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Retention({ rows }: { rows: AdminMetrics['retention'] }) {
  if (!rows.length) return <p className="muted small">No cohorts yet.</p>;
  // Accept either fractions (0..1) or user counts.
  const frac = (v: number, size: number) => (v > 1 && size > 0 ? v / size : v);
  const cell = (v: number, size: number) => {
    const f = Math.max(0, Math.min(1, frac(v, size)));
    return (
      <td
        className="heat"
        style={{ background: `color-mix(in srgb, var(--protein) ${Math.round(f * 85)}%, var(--surface))`, color: f > 0.5 ? '#fff' : undefined }}
      >
        {pct(f)}
      </td>
    );
  };
  return (
    <div className="table-wrap">
      <table className="admin-table">
        <thead>
          <tr>
            <th scope="col">Cohort</th>
            <th scope="col">Users</th>
            <th scope="col">Day 1</th>
            <th scope="col">Day 7</th>
            <th scope="col">Day 30</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.cohort}>
              <th scope="row">{r.cohort}</th>
              <td>{fmt0(r.size)}</td>
              {cell(r.d1, r.size)}
              {cell(r.d7, r.size)}
              {cell(r.d30, r.size)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Vertical columns for a 0..1 rate per bucket, value on the cap, n in the tooltip/title. */
function Columns({ bars, xLabel }: { bars: { label: string; v: number | null; n: number }[]; xLabel: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const H = 170;
  const pad = { t: 18, r: 8, b: 34, l: 34 };
  const iw = Math.max(0, width - pad.l - pad.r);
  const ih = H - pad.t - pad.b;
  const band = bars.length ? iw / bars.length : 0;
  const bw = Math.min(24, Math.max(4, band - 6));
  const y = (v: number) => pad.t + ih - v * ih;
  if (!bars.length) return <p className="muted small">Not enough data yet.</p>;
  return (
    <figure className="chart">
      <div className="chart-box" ref={ref} style={{ height: H }}>
        {width > 0 && (
          <svg width={width} height={H} className="chart-svg" role="img" aria-label={bars.map((b) => `${b.label}: ${pct(b.v)} of ${b.n} meals`).join('; ')}>
            {[0, 0.5, 1].map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} className="grid" />
                <text x={pad.l - 6} y={y(t)} dy="0.32em" textAnchor="end" className="axis">
                  {t * 100}%
                </text>
              </g>
            ))}
            {bars.map((b, i) => {
              const cx = pad.l + i * band + band / 2;
              const v = b.v ?? 0;
              const h = y(0) - y(v);
              const r = Math.min(4, bw / 2, h);
              const x0 = cx - bw / 2;
              const top = y(v);
              return (
                <g key={b.label}>
                  <title>{`${b.label}: ${pct(b.v)} (${fmt0(b.n)} meals)`}</title>
                  {b.v != null && h > 0 && (
                    <path d={`M${x0},${y(0)}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${y(0)}Z`} className="col" />
                  )}
                  {b.v != null && (
                    <text x={cx} y={top - 5} textAnchor="middle" className="axis">
                      {pct(b.v)}
                    </text>
                  )}
                  <text x={cx} y={H - 18} textAnchor="middle" className="axis">
                    {b.label}
                  </text>
                </g>
              );
            })}
            <text x={pad.l + iw / 2} y={H - 3} textAnchor="middle" className="axis">
              {xLabel}
            </text>
          </svg>
        )}
      </div>
      <details className="chart-table">
        <summary>Show as table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Bucket</th>
              <th scope="col">Meals</th>
              <th scope="col">Acceptance</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((b) => (
              <tr key={b.label}>
                <th scope="row">{b.label}</th>
                <td>{fmt0(b.n)}</td>
                <td>{pct(b.v)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function CountTable({ rows, head }: { rows: { label: string; n: number }[]; head: string }) {
  if (!rows.length) return <p className="muted small">Nothing yet.</p>;
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <table className="admin-table">
      <thead>
        <tr>
          <th scope="col">{head}</th>
          <th scope="col" className="num">
            Count
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}>
            <th scope="row">
              <span className="inline-bar" style={{ width: `${(r.n / max) * 100}%` }} aria-hidden="true" />
              <span className="inline-label">{r.label}</span>
            </th>
            <td className="num">{fmt0(r.n)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
