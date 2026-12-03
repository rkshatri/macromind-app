import type { Macros, Targets } from '../../shared/types';
import { useHideNumbers } from '../hooks/useMe';
import { fmt0 } from '../lib/format';

const MACROS = [
  { key: 'protein', label: 'Protein', cls: 'protein' },
  { key: 'carbs', label: 'Carbs', cls: 'carbs' },
  { key: 'fat', label: 'Fat', cls: 'fat' },
] as const;

function pct(v: number, t: number) {
  return t > 0 ? Math.max(0, Math.min(1, v / t)) : 0;
}

function Ring({ eaten, projected, target }: { eaten: number; projected: number; target: number }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const e = pct(eaten, target);
  const p = pct(projected, target);
  const left = target - eaten;
  const over = left < 0;
  return (
    <div className="ring" role="img" aria-label={`Calories: ${fmt0(eaten)} of ${fmt0(target)} eaten, ${fmt0(projected)} with the rest of today's plan.`}>
      <svg viewBox="0 0 112 112" width="112" height="112" aria-hidden="true">
        <circle cx="56" cy="56" r={r} className="ring-track" />
        {p > 0 && <circle cx="56" cy="56" r={r} className="ring-proj" strokeDasharray={`${p * c} ${c}`} transform="rotate(-90 56 56)" />}
        {e > 0 && <circle cx="56" cy="56" r={r} className="ring-eaten" strokeDasharray={`${e * c} ${c}`} transform="rotate(-90 56 56)" />}
      </svg>
      <div className="ring-center" aria-hidden="true">
        <span className="ring-num">{fmt0(Math.abs(left))}</span>
        <span className="ring-unit">{over ? 'kcal over' : 'kcal left'}</span>
      </div>
    </div>
  );
}

/** Number-free summary for eating-disorder-safe mode: how the day is going, never how much. */
function QualitativeSummary({ targets, eaten, projected, mealsDone, mealsTotal }: SummaryProps) {
  const ratio = targets.kcal > 0 ? projected.kcal / targets.kcal : 1;
  const onTrack = ratio >= 0.85 && ratio <= 1.15;
  const progress = targets.kcal > 0 ? Math.max(0, Math.min(1, eaten.kcal / targets.kcal)) : 0;
  return (
    <section className="card summary-q" aria-label="How today is going">
      <div className="row between">
        <strong>{onTrack ? 'On track' : 'Your plan will adjust as you go'}</strong>
        {mealsTotal != null && mealsTotal > 0 && (
          <span className="muted small">
            {mealsDone ?? 0} of {mealsTotal} meals
          </span>
        )}
      </div>
      <div className="q-track" role="img" aria-label={onTrack ? 'Today is on track' : 'Today’s plan will adjust'}>
        <span className="q-fill" style={{ width: `${progress * 100}%` }} />
      </div>
      <p className="muted small">Eat regular meals and listen to your hunger. MacroMind takes care of the rest.</p>
    </section>
  );
}

interface SummaryProps {
  targets: Targets;
  eaten: Macros;
  projected: Macros;
  mealsDone?: number;
  mealsTotal?: number;
}

export function MacroSummary(props: SummaryProps) {
  const hide = useHideNumbers();
  if (hide) return <QualitativeSummary {...props} />;
  const { targets, eaten, projected } = props;
  return (
    <section className="card summary" aria-label="Today's totals">
      <div className="summary-ring">
        <Ring eaten={eaten.kcal} projected={projected.kcal} target={targets.kcal} />
        <p className="summary-kcal">
          <strong>{fmt0(eaten.kcal)}</strong>
          <span className="muted"> / {fmt0(targets.kcal)}</span>
        </p>
      </div>
      <div className="summary-bars">
        {MACROS.map((m) => {
          const t = targets[m.key];
          const e = eaten[m.key];
          const p = projected[m.key];
          const over = p - t;
          return (
            <div className="mbar" key={m.key}>
              <div className="mbar-top">
                <span className="mbar-label">
                  <span className={`dot dot-${m.cls}`} aria-hidden="true" />
                  {m.label}
                </span>
                <span className="mbar-val">
                  <strong>{fmt0(e)}</strong>
                  <span className="muted"> / {fmt0(t)} g</span>
                </span>
              </div>
              <div
                className={`mbar-track track-${m.cls}`}
                role="img"
                aria-label={`${m.label}: ${fmt0(e)} of ${fmt0(t)} grams eaten, ${fmt0(p)} grams with the rest of the plan.`}
              >
                <span className={`mbar-proj fill-${m.cls}`} style={{ width: `${pct(p, t) * 100}%` }} />
                <span className={`mbar-eaten fill-${m.cls}`} style={{ width: `${pct(e, t) * 100}%` }} />
              </div>
              {over > t * 0.08 && over >= 5 && <span className="mbar-note">Plan is {fmt0(over)} g over</span>}
            </div>
          );
        })}
        <p className="summary-key" aria-hidden="true">
          <span className="key-solid" /> eaten <span className="key-light" /> planned
        </p>
      </div>
    </section>
  );
}

/** Inline "520 kcal · P 42 · C 55 · F 14" with colored macro dots (text stays in text color). */
export function MacroLine({ m, compact }: { m: Macros; compact?: boolean }) {
  const hide = useHideNumbers();
  if (hide) return null;
  return (
    <span className={`macro-line ${compact ? 'is-compact' : ''}`}>
      <span className="ml-kcal">{fmt0(m.kcal)} kcal</span>
      <span className="ml-m" title="Protein">
        <span className="dot dot-protein" aria-hidden="true" />
        <span className="sr-only">protein </span>P {fmt0(m.protein)}
      </span>
      <span className="ml-m" title="Carbs">
        <span className="dot dot-carbs" aria-hidden="true" />
        <span className="sr-only">carbs </span>C {fmt0(m.carbs)}
      </span>
      <span className="ml-m" title="Fat">
        <span className="dot dot-fat" aria-hidden="true" />
        <span className="sr-only">fat </span>F {fmt0(m.fat)}
      </span>
    </span>
  );
}
