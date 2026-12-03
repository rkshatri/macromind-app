import type { Activity, ProfileInput, Targets } from '../shared/types';

export const ACTIVITY_FACTOR: Record<Activity, number> = {
  sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, very_active: 1.9,
};
export const KCAL_PER_KG = 7700;

export function age(birthYear: number, now = new Date()): number {
  return Math.max(13, Math.min(100, now.getUTCFullYear() - birthYear));
}

/** Mifflin-St Jeor resting energy expenditure. */
export function bmr(p: Pick<ProfileInput, 'sex' | 'birthYear' | 'heightCm' | 'weightKg'>, now = new Date()): number {
  const base = 10 * p.weightKg + 6.25 * p.heightCm - 5 * age(p.birthYear, now);
  return base + (p.sex === 'male' ? 5 : -161);
}

export function formulaTdee(p: ProfileInput, now = new Date()): number {
  return Math.round(bmr(p, now) * ACTIVITY_FACTOR[p.activity]);
}

/**
 * Calorie + macro targets from an energy expenditure estimate.
 * Protein is anchored to a reference weight (capped at BMI 25) so it stays sane for larger bodies.
 */
export function computeTargets(p: ProfileInput, tdee: number, now = new Date()): Targets {
  const weeklyKg = p.goal === 'maintain' ? 0 : p.rate * p.weightKg;
  let delta = (weeklyKg * KCAL_PER_KG) / 7;
  if (p.goal === 'lose') delta = -Math.min(delta, tdee * 0.25);
  if (p.goal === 'gain') delta = Math.min(delta, tdee * 0.15);
  const floor = Math.max(p.sex === 'male' ? 1500 : 1200, Math.round(bmr(p, now) * 0.95));
  const kcal = Math.round(Math.max(floor, tdee + delta) / 10) * 10;

  const refWeight = Math.min(p.weightKg, 25 * (p.heightCm / 100) ** 2);
  const gPerKg = p.goal === 'maintain' ? 1.6 : p.goal === 'lose' ? 2.0 : 1.8;
  const protein = Math.round(Math.min(250, refWeight * gPerKg));
  const fat = Math.round(Math.max(0.6 * p.weightKg, (kcal * 0.28) / 9));
  const carbs = Math.round(Math.max(50, (kcal - protein * 4 - fat * 9) / 4));
  return { kcal, protein, carbs, fat };
}

export interface DayIntake { date: string; kcal: number; logged: boolean }
export interface WeighIn { date: string; kg: number }

export interface AdaptiveResult { tdee: number | null; trendKgPerWeek: number | null; note: string }

function dayIndex(date: string): number {
  return Math.round(Date.parse(date + 'T00:00:00Z') / 86400000);
}

/** Least-squares slope (kg/day) through weigh-ins. */
export function weightSlope(w: WeighIn[]): number | null {
  if (w.length < 2) return null;
  const xs = w.map((x) => dayIndex(x.date));
  const ys = w.map((x) => x.kg);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  return den === 0 ? null : num / den;
}

/**
 * Adaptive TDEE: energy balance says intake - expenditure = Δstores.
 * expenditure ≈ avg logged intake - slope(kg/day) * 7700. Blended with the formula by data confidence,
 * and clamped to ±30% of the formula so one bad week of logging can't produce nonsense.
 */
export function adaptiveTdee(days: DayIntake[], weights: WeighIn[], formula: number): AdaptiveResult {
  const logged = days.filter((d) => d.logged);
  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const slope = weightSlope(sorted);
  const trend = slope === null ? null : +(slope * 7).toFixed(2);
  const span = sorted.length >= 2 ? dayIndex(sorted[sorted.length - 1].date) - dayIndex(sorted[0].date) : 0;

  const needDays = Math.max(0, 10 - logged.length);
  const needWeights = Math.max(0, 3 - sorted.length);
  if (needDays > 0 || needWeights > 0 || span < 10 || slope === null) {
    const parts: string[] = [];
    if (needDays > 0) parts.push(`${needDays} more fully-logged day${needDays === 1 ? '' : 's'}`);
    if (needWeights > 0) parts.push(`${needWeights} more weigh-in${needWeights === 1 ? '' : 's'}`);
    else if (span < 10) parts.push('weigh-ins spanning at least 10 days');
    return { tdee: null, trendKgPerWeek: trend, note: `Using the formula estimate for now. MacroMind learns your real burn after ${parts.join(' and ')}.` };
  }
  const avgIntake = logged.reduce((a, d) => a + d.kcal, 0) / logged.length;
  const observed = avgIntake - slope * KCAL_PER_KG;
  const confidence = Math.min(1, logged.length / 21) * Math.min(1, sorted.length / 8);
  const blended = confidence * observed + (1 - confidence) * formula;
  const tdee = Math.round(Math.min(formula * 1.3, Math.max(formula * 0.7, blended)) / 10) * 10;
  const pct = Math.round(confidence * 100);
  return {
    tdee,
    trendKgPerWeek: trend,
    note: `Measured from ${logged.length} logged days and ${sorted.length} weigh-ins (${pct}% confidence). Your targets adjust automatically.`,
  };
}
