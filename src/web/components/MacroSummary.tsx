import type React from 'react';
import type { Macros, Targets } from '../../shared/types';
import { useHideNumbers } from '../hooks/useMe';
import { fmt0 } from '../lib/format';
import { shortBy } from '../../core/topup';

const MACROS = [
  { key: 'protein', label: 'Protein', kcalPerG: 4 },
  { key: 'carbs', label: 'Carbs', kcalPerG: 4 },
  { key: 'fat', label: 'Fat', kcalPerG: 9 },
] as const;

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
const frac = (v: number, t: number) => (t > 0 ? clamp01(v / t) : 0);

interface SummaryProps {
  targets: Targets;
  eaten: Macros;
  projected: Macros;
  mealsDone?: number;
  mealsTotal?: number;
  /** Estimated daily burn, when losing: lets the note say "over target, still in a deficit". */
  burn?: number | null;
  /** One line about the goal weight, under the plate. */
  goalLine?: React.ReactNode;
}

/** Polar point (0° = 12 o'clock, clockwise). */
function pt(r: number, deg: number) {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
}
function wedge(r: number, a0: number, a1: number) {
  if (r <= 0.5) return '';
  return `M0 0L${pt(r, a0)}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${pt(r, a1)}Z`;
}
function arc(r: number, a0: number, a1: number) {
  if (a1 - a0 <= 0.2) return '';
  if (a1 - a0 >= 359.9) a1 = a0 + 359.9;
  return `M${pt(r, a0)}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${pt(r, a1)}`;
}

/**
 * The plate. Like the dietitian's "plate method": each macro gets a section of the plate sized by its share
 * of today's calories. Sections fill from the middle out as you eat (area grows with what you've eaten);
 * the paler fill is what's still planned. The rim is calories.
 */
export function Plate({ targets, eaten, projected, size = 176 }: { targets: Targets; eaten: Macros; projected: Macros; size?: number }) {
  const shares = MACROS.map((m) => Math.max(1, targets[m.key] * m.kcalPerG));
  const total = shares.reduce((a, b) => a + b, 0);
  const GAP = 3;
  const WELL = 62;
  let a = 0;
  const sections = MACROS.map((m, i) => {
    const span = (360 * shares[i]) / total;
    const a0 = a + GAP / 2;
    const a1 = a + span - GAP / 2;
    a += span;
    return {
      key: m.key,
      a0,
      a1,
      eaten: WELL * Math.sqrt(frac(eaten[m.key], targets[m.key])),
      planned: WELL * Math.sqrt(frac(projected[m.key], targets[m.key])),
    };
  });
  const rimEaten = 360 * frac(eaten.kcal, targets.kcal);
  const rimPlanned = 360 * frac(projected.kcal, targets.kcal);
  return (
    <svg className="plate" viewBox="-128 -100 256 200" width={size * 1.28} height={size} aria-hidden="true">
      {/* place setting: fork and knife */}
      <g className="cutlery">
        <path d="M-120 -54v26a6 6 0 0 0 12 0v-26M-114 -54v26M-114 -22v80" />
        <path d="M114 58v-112c-8 6-10 24-10 44 0 8 3 12 10 12" />
      </g>
      <circle r="94" className="plate-rim" />
      <circle r="94" className="plate-edge" />
      <circle r="83" className="rim-track" />
      <path d={arc(83, 0, rimPlanned)} className="rim-planned" />
      <path d={arc(83, 0, rimEaten)} className="rim-eaten" />
      <circle r="72" className="plate-well" />
      {sections.map((s) => (
        <g key={s.key} className={`sec sec-${s.key}`}>
          <path d={wedge(WELL, s.a0, s.a1)} className="sec-empty" />
          <path d={wedge(s.planned, s.a0, s.a1)} className="sec-planned" />
          <path d={wedge(s.eaten, s.a0, s.a1)} className="sec-eaten" />
        </g>
      ))}
    </svg>
  );
}

function PlateNote({ targets, projected, burn }: { targets: Targets; projected: Macros; burn?: number | null }) {
  const gap = projected.kcal - targets.kcal;
  // Over target but still below what you burn: you're still losing, so say so.
  const stillDeficit = burn && gap >= 25 && projected.kcal < burn - 50 ? Math.round((burn - projected.kcal) / 10) * 10 : null;
  if (Math.abs(gap) <= targets.kcal * 0.05)
    return <p className="plate-note">the plan lands right on target{stillDeficit ? `, still a ${fmt0(stillDeficit)} kcal deficit` : ''}</p>;
  if (shortBy(targets, projected).kcal) return <p className="plate-note">plan comes up {fmt0(-gap)} short</p>;
  if (gap < 0) return <p className="plate-note">plan is {fmt0(-gap)} under: room for a little extra</p>;
  if (stillDeficit) return <p className="plate-note">{fmt0(gap)} over target, still a {fmt0(stillDeficit)} kcal deficit</p>;
  return <p className="plate-note">plan runs {fmt0(gap)} over</p>;
}

/** Number-free plate for eating-disorder-safe mode: balance, never amounts. */
function QualitativeSummary({ targets, eaten, projected, mealsDone, mealsTotal }: SummaryProps) {
  const ratio = targets.kcal > 0 ? projected.kcal / targets.kcal : 1;
  const onTrack = ratio >= 0.85 && ratio <= 1.15;
  return (
    <section className="card plate-card" aria-label="How today is going">
      <div className="plate-head">
        <p className="plate-big">{onTrack ? 'On track' : 'Adjusting'}</p>
        {mealsTotal != null && mealsTotal > 0 && (
          <p className="plate-small">
            {mealsDone ?? 0} of {mealsTotal} meals
          </p>
        )}
      </div>
      <div className="plate-wrap" role="img" aria-label={onTrack ? 'Today is on track' : 'Today’s plan will adjust'}>
        <Plate targets={targets} eaten={eaten} projected={projected} size={190} />
      </div>
      <p className="plate-note">a balanced plate, all day</p>
    </section>
  );
}

export function MacroSummary(props: SummaryProps) {
  const hide = useHideNumbers();
  if (hide) return <QualitativeSummary {...props} />;
  const { targets, eaten, projected } = props;
  const left = targets.kcal - eaten.kcal;
  return (
    <section className="card plate-card" aria-label="Today's totals">
      <div className="plate-head">
        <p className="plate-big">
          {fmt0(Math.abs(left))}
          <span>{left < 0 ? ' kcal over' : ' kcal left'}</span>
        </p>
        <p className="plate-small">
          {fmt0(eaten.kcal)} of {fmt0(targets.kcal)} eaten
        </p>
      </div>
      <div
        className="plate-wrap"
        role="img"
        aria-label={`Calories: ${fmt0(eaten.kcal)} of ${fmt0(targets.kcal)} eaten, ${fmt0(projected.kcal)} with the rest of today's plan.`}
      >
        <Plate targets={targets} eaten={eaten} projected={projected} size={190} />
      </div>
      <ul className="plate-legend">
        {MACROS.map((m) => (
          <li key={m.key} aria-label={`${m.label}: ${fmt0(eaten[m.key])} of ${fmt0(targets[m.key])} grams eaten, ${fmt0(projected[m.key])} grams with the rest of the plan.`}>
            <span className="pl-name">
              <span className={`swatch swatch-${m.key}`} aria-hidden="true" />
              {m.label}
            </span>
            <span className="pl-val" aria-hidden="true">
              <strong>{fmt0(eaten[m.key])}</strong> / {fmt0(targets[m.key])} g
            </span>
          </li>
        ))}
      </ul>
      <PlateNote targets={targets} projected={projected} burn={props.burn} />
      {props.goalLine}
    </section>
  );
}

/** Inline "520 kcal · P 42 · C 55 · F 14" with macro swatches (text stays in text color). */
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
