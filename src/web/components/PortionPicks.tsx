import { roundStep } from '../lib/format';

const PICKS = [
  { v: 0.75, label: 'Small', sub: '¾' },
  { v: 1, label: 'Normal', sub: '1' },
  { v: 1.5, label: 'Large', sub: '1½' },
  { v: 2, label: 'Double', sub: '2' },
];

/** "Not sure how much?" quick picks. Any pick (or the toggle) marks the amount as estimated. */
export function PortionPicks({
  value,
  estimated,
  onPick,
  onEstimated,
  min = 0,
  max = 10,
  base = 1,
}: {
  value: number;
  estimated: boolean;
  onPick: (v: number) => void;
  onEstimated: (on: boolean) => void;
  min?: number;
  max?: number;
  /** Picks are multiples of this (e.g. the planned portion). */
  base?: number;
}) {
  const at = (v: number) => roundStep(base * v, 0.25);
  return (
    <div className="picks" role="group" aria-label="Quick portion picks">
      {PICKS.filter((p) => at(p.v) >= min && at(p.v) <= max).map((p) => (
        <button
          key={p.v}
          type="button"
          className={`pick ${estimated && value === at(p.v) ? 'is-on' : ''}`}
          aria-pressed={estimated && value === at(p.v)}
          onClick={() => {
            onPick(at(p.v));
            onEstimated(true);
          }}
        >
          {p.label} <span className="muted">{p.sub}</span>
        </button>
      ))}
      <label className="pick pick-toggle">
        <input type="checkbox" checked={estimated} onChange={(e) => onEstimated(e.target.checked)} />
        Not sure
      </label>
    </div>
  );
}

export function HandGuide() {
  return (
    <details className="hand-guide">
      <summary>Eyeballing it? Use your hand</summary>
      <ul>
        <li>
          <strong>Palm</strong> = 1 protein serving (about 100 g cooked meat or fish)
        </li>
        <li>
          <strong>Fist</strong> = 1 cup of carbs (rice, pasta, cereal)
        </li>
        <li>
          <strong>Cupped hand</strong> = about ½ cup of snacks (nuts, chips, dried fruit)
        </li>
        <li>
          <strong>Thumb</strong> = 1 tbsp of fats (oil, butter, nut butter)
        </li>
      </ul>
    </details>
  );
}
