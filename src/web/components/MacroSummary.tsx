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

const FLAMES = 28;
const flame = 'M0,-9 C2.6,-5.6 3.6,-3.2 3.6,-1.4 A3.6,3.6 0 0 1 -3.6,-1.4 C-3.6,-3.2 -2.6,-5.6 0,-9Z';

/**
 * One gas burner. The ring of flames is the progress meter: lit flames = eaten, outlined = still on
 * today's menu (planned), tiny pilot dots = room left. Boiling over (> target) turns the steam on.
 */
function Burner({
  eaten, projected, target, macro, size, label, center, sub, note, ariaLabel,
}: {
  eaten: number; projected: number; target: number; macro: 'kcal' | 'protein' | 'carbs' | 'fat';
  size: number; label: string; center: string; sub: string; note?: string; ariaLabel: string;
}) {
  const lit = Math.round(pct(eaten, target) * FLAMES);
  const planned = Math.round(pct(projected, target) * FLAMES);
  const over = target > 0 && eaten > target * 1.05;
  const R = 41;
  return (
    <figure className={`burner burner-${macro} ${over ? 'is-over' : ''} ${lit > 0 ? 'is-lit' : ''}`} role="img" aria-label={ariaLabel} style={{ width: size }}>
      <svg viewBox="-60 -60 120 120" width={size} height={size} aria-hidden="true">
        <circle r="56" className="b-pan" />
        <circle r="56" className="b-pan-rim" />
        <g className="b-grate">
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <rect key={a} x="-2" y="-52" width="4" height="22" rx="2" transform={`rotate(${a + 30})`} />
          ))}
        </g>
        {Array.from({ length: FLAMES }, (_, i) => {
          const state = i < lit ? 'lit' : i < planned ? 'planned' : 'pilot';
          const a = (360 / FLAMES) * i;
          return (
            <g key={i} transform={`rotate(${a}) translate(0 ${-R})`}>
              {state === 'pilot' ? (
                <circle r="1.3" className="b-pilot" />
              ) : (
                <path d={flame} className={`b-flame is-${state}`} style={{ animationDelay: `${(i * 137) % 900}ms` }} />
              )}
            </g>
          );
        })}
        <circle r="31" className="b-ring" />
        <circle r="25" className="b-cap" />
      </svg>
      <div className="b-center" aria-hidden="true">
        <span className="b-num">{center}</span>
        {sub && <span className="b-sub">{sub}</span>}
      </div>
      {over && (
        <span className="b-steam" aria-hidden="true">
          <i /> <i /> <i />
        </span>
      )}
      <figcaption className="b-label" aria-hidden="true">
        {label}
        {note && <small>{note}</small>}
      </figcaption>
    </figure>
  );
}

/** Stove knob: the pointer turns with how much of today's plan is cooked (eaten). */
function Knob({ frac }: { frac: number }) {
  return (
    <span className="knob" aria-hidden="true">
      <span className="knob-pointer" style={{ transform: `rotate(${-135 + 270 * Math.max(0, Math.min(1, frac))}deg)` }} />
    </span>
  );
}

/** Number-free summary for eating-disorder-safe mode: how the day is going, never how much. */
function QualitativeSummary({ targets, eaten, projected, mealsDone, mealsTotal }: SummaryProps) {
  const ratio = targets.kcal > 0 ? projected.kcal / targets.kcal : 1;
  const onTrack = ratio >= 0.85 && ratio <= 1.15;
  const progress = targets.kcal > 0 ? Math.max(0, Math.min(1, eaten.kcal / targets.kcal)) : 0;
  return (
    <section className="stove stove-q" aria-label="How today is going">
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
  const { targets, eaten, projected, mealsDone, mealsTotal } = props;
  const left = targets.kcal - eaten.kcal;
  const planGap = projected.kcal - targets.kcal;
  return (
    <section className="stove" aria-label="Today's totals">
      <div className="stove-back">
        <span className="stove-badge">MacroMind</span>
        {mealsTotal != null && mealsTotal > 0 && (
          <span className="stove-clock">
            {mealsDone ?? 0}/{mealsTotal} <small>meals</small>
          </span>
        )}
      </div>
      <div className="stove-top">
        <div className="stove-main">
          <Burner
            macro="kcal"
            size={156}
            eaten={eaten.kcal}
            projected={projected.kcal}
            target={targets.kcal}
            label="calories"
            center={fmt0(Math.abs(left))}
            sub={left < 0 ? 'kcal over' : 'kcal left'}
            ariaLabel={`Calories: ${fmt0(eaten.kcal)} of ${fmt0(targets.kcal)} eaten, ${fmt0(projected.kcal)} with the rest of today's plan.`}
          />
          <div className="stove-readout">
            <p className="readout-big">
              <strong>{fmt0(eaten.kcal)}</strong> <span>of {fmt0(targets.kcal)}</span>
            </p>
            <p className="readout-hand">
              {Math.abs(planGap) <= targets.kcal * 0.05
                ? 'the plan lands right on target'
                : planGap < 0
                  ? `plan is ${fmt0(-planGap)} under, room for a treat`
                  : `plan runs ${fmt0(planGap)} over`}
            </p>
            <p className="stove-key" aria-hidden="true">
              <span className="k-lit" /> eaten <span className="k-planned" /> planned
            </p>
          </div>
        </div>
        <div className="stove-row">
          {MACROS.map((m) => {
            const t = targets[m.key];
            const e = eaten[m.key];
            const p = projected[m.key];
            return (
              <div className="stove-cell" key={m.key}>
                <Burner
                  macro={m.key}
                  size={96}
                  eaten={e}
                  projected={p}
                  target={t}
                  label={m.label.toLowerCase()}
                  center={fmt0(e)}
                  sub=""
                  note={`of ${fmt0(t)} g`}
                  ariaLabel={`${m.label}: ${fmt0(e)} of ${fmt0(t)} grams eaten, ${fmt0(p)} grams with the rest of the plan.`}
                />
              </div>
            );
          })}
        </div>
      </div>
      <div className="stove-front" aria-hidden="true">
        {(['kcal', 'protein', 'carbs', 'fat'] as const).map((k) => (
          <Knob key={k} frac={targets[k] > 0 ? eaten[k] / targets[k] : 0} />
        ))}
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
