import { useId, useState } from 'react';
import type { Activity, DietTag, Goal, Profile, ProfileInput, Sex } from '../../shared/types';
import { cmToFtIn, DIET_LABEL, DIET_ORDER, fmt1, inToCm, kgToLb, lbToKg, type Units } from '../lib/format';
import { Segmented } from './Segmented';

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
}

export function defaultProfileDraft(): ProfileDraft {
  const imperial = typeof navigator !== 'undefined' && /^en-(US|LR|MM)/i.test(navigator.language);
  return {
    goal: 'lose',
    sex: 'male',
    birthYear: new Date().getFullYear() - 30,
    heightCm: 175,
    weightKg: 80,
    activity: 'light',
    mealsPerDay: 4,
    diet: [],
    ratePct: 0.5,
    units: imperial ? 'imperial' : 'metric',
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
  };
}

export function validateProfile(d: ProfileDraft): string | null {
  const y = new Date().getFullYear();
  if (!(d.birthYear >= y - 100 && d.birthYear <= y - 13)) return 'Enter a birth year between ' + (y - 100) + ' and ' + (y - 13) + '.';
  if (!(d.heightCm >= 120 && d.heightCm <= 240)) return 'Height looks off. Check the number and units.';
  if (!(d.weightKg >= 30 && d.weightKg <= 350)) return 'Weight looks off. Check the number and units.';
  return null;
}

const GOALS: { value: Goal; title: string; desc: string }[] = [
  { value: 'lose', title: 'Lose fat', desc: 'Steady deficit, high protein' },
  { value: 'maintain', title: 'Maintain', desc: 'Eat at your energy needs' },
  { value: 'gain', title: 'Build muscle', desc: 'Small surplus, high protein' },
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
        ]}
        onChange={(s) => set('sex', s)}
      />

      <div className="grid-2" key={draft.units}>
        <NumInput label="Birth year" value={draft.birthYear} onChange={(n) => set('birthYear', n)} min={1920} max={new Date().getFullYear() - 13} />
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
    </div>
  );
}
