import { useId, useState } from 'react';
import { ALLERGENS, type Activity, type Allergen, type DietTag, type Goal, type HealthScreen, type Profile, type ProfileInput, type Sex } from '../../shared/types';
import { ALLERGEN_LABEL, cmToFtIn, DIET_LABEL, DIET_ORDER, fmt1, fmtDate, inToCm, kgToLb, lbToKg, localDate, weeksText, type Units } from '../lib/format';
import { projectGoal } from '../../core/goal';
import { Segmented, Toggle } from './Segmented';

export interface ProfileDraft {
  goal: Goal;
  sex: Sex;
  birthYear: number;
  heightCm: number;
  weightKg: number;
  activity: Activity;
  mealsPerDay: 3 | 4 | 5;
  diet: DietTag[];
  /** percent per week, e.g. 0.5 */
  ratePct: number;
  units: Units;
  allergies: Allergen[];
  health: HealthScreen;
  /** null = let the server decide (on by default for eating-disorder history). */
  hideNumbers: boolean | null;
  variety: 'varied' | 'same';
  /** Optional; null = no goal weight. */
  goalWeightKg: number | null;
}

export const NO_HEALTH: HealthScreen = { pregnant: false, kidney: false, diabetes: false, eatingDisorder: false };

export function defaultProfileDraft(): ProfileDraft {
  const imperial = typeof navigator !== 'undefined' && /^en-(US|LR|MM)/i.test(navigator.language);
  return {
    goal: 'lose',
    sex: 'male',
    birthYear: new Date().getFullYear() - 30,
    heightCm: 175,
    weightKg: 80,
    activity: 'moderate',
    mealsPerDay: 4,
    diet: [],
    ratePct: 0.5,
    units: imperial ? 'imperial' : 'metric',
    allergies: [],
    health: { ...NO_HEALTH },
    hideNumbers: null,
    variety: 'varied',
    goalWeightKg: null,
  };
}

export function draftFromProfile(p: Profile): ProfileDraft {
  return {
    goal: p.goal,
    sex: p.sex,
    birthYear: p.birthYear,
    heightCm: p.heightCm,
    weightKg: p.weightKg,
    activity: p.activity,
    mealsPerDay: p.mealsPerDay,
    diet: p.diet ?? [],
    ratePct: p.rate ? Math.round(Math.abs(p.rate) * 1000) / 10 : 0.5,
    units: p.units,
    allergies: p.allergies ?? [],
    health: { ...NO_HEALTH, ...(p.health ?? {}) },
    hideNumbers: p.hideNumbers ?? null,
    variety: p.variety ?? 'varied',
    goalWeightKg: p.goalWeightKg ?? null,
  };
}

export function toProfileInput(d: ProfileDraft, manualTargets: ProfileInput['manualTargets'] = null): ProfileInput {
  return {
    sex: d.sex,
    birthYear: Math.round(d.birthYear),
    heightCm: Math.round(d.heightCm * 10) / 10,
    weightKg: Math.round(d.weightKg * 10) / 10,
    activity: d.activity,
    goal: d.goal,
    // Fraction of bodyweight per week; 0 for maintain. Sign is implied by `goal`.
    rate: d.goal === 'maintain' ? 0 : Math.round(d.ratePct * 10) / 1000,
    diet: d.diet,
    units: d.units,
    mealsPerDay: d.mealsPerDay,
    manualTargets,
    allergies: d.allergies,
    health: d.health,
    hideNumbers: d.hideNumbers,
    variety: d.variety ?? 'varied',
    goalWeightKg: d.goal === 'maintain' || !d.goalWeightKg ? null : Math.round(d.goalWeightKg * 10) / 10,
  };
}

export const MINOR_MESSAGE =
  'MacroMind is built for adults, so you need to be 18 or older to use it. Thanks for understanding, and take care.';

export function validateProfile(d: ProfileDraft): string | null {
  const y = new Date().getFullYear();
  if (!(d.birthYear >= y - 110 && d.birthYear <= y)) return 'Please check your birth year.';
  if (y - d.birthYear < 18) return MINOR_MESSAGE;
  if (!(d.heightCm >= 120 && d.heightCm <= 240)) return 'Height looks off. Check the number and units.';
  if (!(d.weightKg >= 30 && d.weightKg <= 350)) return 'Weight looks off. Check the number and units.';
  return goalWeightProblem(d);
}

/** A goal weight that doesn't match the goal, or is below a healthy weight for the person's height. */
export function goalWeightProblem(d: ProfileDraft): string | null {
  const g = d.goalWeightKg;
  if (d.goal === 'maintain' || g == null) return null;
  if (!Number.isFinite(g) || g < 30 || g > 350) return 'Goal weight looks off. Check the number and units.';
  if (d.goal === 'lose' && g >= d.weightKg) return 'Your goal weight should be below your current weight when losing fat.';
  if (d.goal === 'gain' && g <= d.weightKg) return 'Your goal weight should be above your current weight when building muscle.';
  const minHealthy = 18.5 * (d.heightCm / 100) ** 2;
  if (g < minHealthy) {
    const shown = d.units === 'imperial' ? `${Math.ceil(kgToLb(minHealthy))} lb` : `${Math.ceil(minHealthy)} kg`;
    return `That’s below a healthy weight for your height. Pick ${shown} or more.`;
  }
  return null;
}

const GOALS: { value: Goal; title: string; desc: string }[] = [
  { value: 'lose', title: 'Lose fat', desc: 'Steady deficit, high protein' },
  { value: 'maintain', title: 'Maintain', desc: 'Eat at your energy needs' },
  { value: 'gain', title: 'Build muscle', desc: 'Small surplus, high protein' },
];

const HEALTH: { key: keyof HealthScreen; label: string }[] = [
  { key: 'pregnant', label: 'Pregnant or breastfeeding' },
  { key: 'kidney', label: 'Chronic kidney disease' },
  { key: 'diabetes', label: 'Diabetes treated with insulin or sulfonylureas' },
  { key: 'eatingDisorder', label: 'I have or have had an eating disorder' },
];

export const ACTIVITY: { value: Activity; title: string; desc: string }[] = [
  { value: 'sedentary', title: 'Mostly sitting', desc: 'Desk job, little exercise' },
  { value: 'light', title: 'Lightly active', desc: 'On your feet some, or exercise 1–3×/week' },
  { value: 'moderate', title: 'Moderately active', desc: 'Exercise 3–5×/week' },
  { value: 'active', title: 'Very active', desc: 'Hard training 6–7×/week' },
  { value: 'very_active', title: 'Athlete / physical job', desc: 'Training twice a day or manual labour' },
];

/** Number input that keeps its own text while typing; parent only sees parsed numbers. */
function NumInput({
  label,
  value,
  onChange,
  suffix,
  step = 1,
  min,
  max,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  suffix?: string;
  step?: number;
  min?: number;
  max?: number;
}) {
  const id = useId();
  const [text, setText] = useState(() => (Number.isFinite(value) ? String(value) : ''));
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="input-suffix">
        <input
          id={id}
          className="input"
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          max={max}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const n = parseFloat(e.target.value);
            onChange(Number.isFinite(n) ? n : NaN);
          }}
        />
        {suffix && <span className="suffix">{suffix}</span>}
      </div>
    </div>
  );
}

export function GoalPicker({ value, onChange }: { value: Goal; onChange: (g: Goal) => void }) {
  const name = useId();
  return (
    <fieldset className="field">
      <legend className="field-label">Your goal</legend>
      <div className="choice-grid choice-3">
        {GOALS.map((g) => (
          <label key={g.value} className={`choice ${value === g.value ? 'is-on' : ''}`}>
            <input type="radio" name={name} checked={value === g.value} onChange={() => onChange(g.value)} />
            <span className="choice-title">{g.title}</span>
            <span className="choice-desc">{g.desc}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function GoalWeightField({ draft, onChange }: { draft: ProfileDraft; onChange: (d: ProfileDraft) => void }) {
  const imperial = draft.units === 'imperial';
  const g = draft.goalWeightKg;
  const problem = g != null ? goalWeightProblem(draft) : null;
  const proj =
    g != null && !problem
      ? projectGoal({ goalKg: g, currentKg: draft.weightKg, goal: draft.goal, rate: draft.ratePct / 100, weights: [], today: localDate() })
      : null;
  const shown = g == null ? NaN : imperial ? Math.round(kgToLb(g)) : Math.round(g * 10) / 10;
  return (
    <div className="stack-sm">
      <NumInput
        key={draft.units}
        label="Goal weight (optional)"
        suffix={imperial ? 'lb' : 'kg'}
        step={imperial ? 1 : 0.1}
        value={shown}
        onChange={(n) => onChange({ ...draft, goalWeightKg: Number.isFinite(n) && n > 0 ? (imperial ? lbToKg(n) : n) : null })}
      />
      {problem ? (
        <p className="hint form-error">{problem}</p>
      ) : proj?.date ? (
        <p className="hint">
          At this pace that’s about <strong>{weeksText(proj.weeks!)}</strong>, around <strong>{fmtDate(proj.date)}</strong>.
        </p>
      ) : (
        <p className="hint">Add one to see roughly when you’ll get there.</p>
      )}
    </div>
  );
}

export function ProfileFields({ draft, onChange }: { draft: ProfileDraft; onChange: (d: ProfileDraft) => void }) {
  const set = <K extends keyof ProfileDraft>(k: K, v: ProfileDraft[K]) => onChange({ ...draft, [k]: v });
  const imperial = draft.units === 'imperial';
  const ft = cmToFtIn(draft.heightCm || 0);
  const activityName = useId();
  const weeklyKg = (draft.weightKg || 0) * (draft.ratePct / 100);

  return (
    <div className="stack-lg">
      <GoalPicker value={draft.goal} onChange={(g) => set('goal', g)} />

      {draft.goal !== 'maintain' && (
        <div className="field">
          <label className="field-label" htmlFor="rate">
            How fast? <strong>{fmt1(draft.ratePct)}% of bodyweight per week</strong>
          </label>
          <input
            id="rate"
            className="range"
            type="range"
            min={0.25}
            max={1}
            step={0.05}
            value={draft.ratePct}
            onChange={(e) => set('ratePct', parseFloat(e.target.value))}
            aria-valuetext={`${fmt1(draft.ratePct)} percent per week`}
          />
          <div className="range-ends muted small">
            <span>Gentle</span>
            <span>
              ≈ {imperial ? `${fmt1(kgToLb(weeklyKg))} lb` : `${fmt1(weeklyKg)} kg`} per week
            </span>
            <span>Aggressive</span>
          </div>
        </div>
      )}

      <Segmented
        label="Units"
        value={draft.units}
        options={[
          { value: 'metric', label: 'kg · cm' },
          { value: 'imperial', label: 'lb · ft' },
        ]}
        onChange={(u) => set('units', u)}
      />

      <Segmented
        label="Sex (used for the calorie formula)"
        value={draft.sex}
        options={[
          { value: 'female', label: 'Female' },
          { value: 'male', label: 'Male' },
          { value: 'unspecified', label: 'Prefer not to say' },
        ]}
        onChange={(s) => set('sex', s)}
      />
      {draft.sex === 'unspecified' && <p className="hint">No problem. We’ll use an average of the two formulas.</p>}

      <div className="grid-2" key={draft.units}>
        <NumInput label="Birth year" value={draft.birthYear} onChange={(n) => set('birthYear', n)} min={1920} max={new Date().getFullYear() - 18} />
        {imperial ? (
          <NumInput label="Weight" suffix="lb" value={Math.round(kgToLb(draft.weightKg))} onChange={(n) => set('weightKg', lbToKg(n))} />
        ) : (
          <NumInput label="Weight" suffix="kg" step={0.1} value={Math.round(draft.weightKg * 10) / 10} onChange={(n) => set('weightKg', n)} />
        )}
        {imperial ? (
          <>
            <NumInput label="Height, feet" suffix="ft" value={ft.ft} onChange={(n) => set('heightCm', inToCm((n || 0) * 12 + cmToFtIn(draft.heightCm || 0).inch))} />
            <NumInput label="Height, inches" suffix="in" value={ft.inch} onChange={(n) => set('heightCm', inToCm(cmToFtIn(draft.heightCm || 0).ft * 12 + (n || 0)))} />
          </>
        ) : (
          <NumInput label="Height" suffix="cm" value={Math.round(draft.heightCm)} onChange={(n) => set('heightCm', n)} />
        )}
      </div>

      {draft.goal !== 'maintain' && <GoalWeightField draft={draft} onChange={onChange} />}

      <fieldset className="field">
        <legend className="field-label">How active are you, outside planned workouts?</legend>
        <div className="choice-list">
          {ACTIVITY.map((a) => (
            <label key={a.value} className={`choice choice-row ${draft.activity === a.value ? 'is-on' : ''}`}>
              <input type="radio" name={activityName} checked={draft.activity === a.value} onChange={() => set('activity', a.value)} />
              <span className="choice-title">{a.title}</span>
              <span className="choice-desc">{a.desc}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <Segmented
        label="Meals per day (including snacks)"
        value={draft.mealsPerDay}
        options={[
          { value: 3, label: '3' },
          { value: 4, label: '4' },
          { value: 5, label: '5' },
        ]}
        onChange={(m) => set('mealsPerDay', m)}
      />

      <fieldset className="field">
        <legend className="field-label">
          Diet <span className="muted">(optional, pick any)</span>
        </legend>
        <div className="chips">
          {DIET_ORDER.map((t) => {
            const on = draft.diet.includes(t);
            return (
              <button
                type="button"
                key={t}
                className={`chip ${on ? 'is-on' : ''}`}
                aria-pressed={on}
                onClick={() => set('diet', on ? draft.diet.filter((x) => x !== t) : [...draft.diet, t])}
              >
                {DIET_LABEL[t]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend className="field-label">
          Allergies <span className="muted">(we’ll never suggest these)</span>
        </legend>
        <div className="chips">
          {ALLERGENS.map((a) => {
            const on = draft.allergies.includes(a);
            return (
              <button
                type="button"
                key={a}
                className={`chip ${on ? 'is-on' : ''}`}
                aria-pressed={on}
                onClick={() => set('allergies', on ? draft.allergies.filter((x) => x !== a) : [...draft.allergies, a])}
              >
                {ALLERGEN_LABEL[a]}
              </button>
            );
          })}
        </div>
        {draft.allergies.length > 0 && (
          <p className="hint">Foods with unknown ingredients are left out too. Always check labels; data can be incomplete.</p>
        )}
      </fieldset>

      <fieldset className="field">
        <legend className="field-label">Health check</legend>
        <p className="hint">Do any of these apply to you? This changes what MacroMind will suggest, to keep you safe. It isn’t shared.</p>
        <div className="subcard stack-sm">
          {HEALTH.map((h) => (
            <Toggle key={h.key} label={h.label} checked={draft.health[h.key]} onChange={(v) => set('health', { ...draft.health, [h.key]: v })} />
          ))}
        </div>
      </fieldset>
    </div>
  );
}
