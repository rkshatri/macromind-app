/**
 * Goal projection: "how long until I reach my goal weight, and when?"
 * Uses the user's planned pace (rate x bodyweight per week) until there are enough weigh-ins to
 * measure their real trend, then switches to the trend, as long as it's actually moving toward the goal.
 */
import type { GoalProjection } from '../shared/types';
import { addDays } from './util';

export interface GoalInput {
  goalKg: number | null | undefined;
  /** Weight when the goal was set (for the progress bar). */
  startKg?: number | null;
  /** Latest weigh-in, else the profile weight. */
  currentKg: number;
  /** lose | maintain | gain, after safety rules. */
  goal: 'lose' | 'maintain' | 'gain';
  /** Planned weekly change as a fraction of bodyweight (e.g. 0.005). */
  rate: number;
  /** Weigh-ins, oldest first (last ~4 weeks is plenty). */
  weights: { date: string; kg: number }[];
  today: string;
}

const REACHED_KG = 0.3;
const MIN_TREND_DAYS = 14;
const MIN_WEIGHINS = 3;

/** Least-squares slope in kg/week, or null if there isn't enough data. */
export function trendKgPerWeek(weights: { date: string; kg: number }[]): number | null {
  if (weights.length < MIN_WEIGHINS) return null;
  const t0 = Date.parse(weights[0].date);
  const xs = weights.map((w) => (Date.parse(w.date) - t0) / 86_400_000);
  if (xs[xs.length - 1] - xs[0] < MIN_TREND_DAYS) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = weights.reduce((a, w) => a + w.kg, 0) / weights.length;
  let num = 0, den = 0;
  xs.forEach((x, i) => { num += (x - mx) * (weights[i].kg - my); den += (x - mx) ** 2; });
  return den ? (num / den) * 7 : null;
}

export function projectGoal(i: GoalInput): GoalProjection | null {
  if (!i.goalKg) return null;
  const toGo = i.goalKg - i.currentKg; // negative = need to lose
  const direction = toGo < 0 ? 'lose' : 'gain';
  const start = i.startKg ?? i.currentKg;
  const span = Math.abs(i.goalKg - start);
  const progress = span > 0 ? Math.min(1, Math.max(0, 1 - Math.abs(toGo) / span)) : 1;
  const base = { goalKg: i.goalKg, currentKg: i.currentKg, startKg: start, toGoKg: Math.abs(toGo), direction, progress } as const;

  if (Math.abs(toGo) <= REACHED_KG) return { ...base, status: 'reached', basis: null, paceKgPerWeek: null, weeks: null, date: null };
  if (i.goal === 'maintain') return { ...base, status: 'paused', basis: null, paceKgPerWeek: null, weeks: null, date: null };
  if (i.goal !== direction) return { ...base, status: 'mismatch', basis: null, paceKgPerWeek: null, weeks: null, date: null };

  const plan = Math.abs(i.rate) * i.currentKg;
  const trend = trendKgPerWeek(i.weights);
  // The trend counts only if it's moving toward the goal at a meaningful rate.
  const trendToward = trend != null && (direction === 'lose' ? -trend : trend) >= 0.05 ? Math.abs(trend) : null;
  const pace = trendToward ?? plan;
  if (!(pace > 0)) return { ...base, status: 'paused', basis: null, paceKgPerWeek: null, weeks: null, date: null };
  const weeks = Math.abs(toGo) / pace;
  return {
    ...base,
    status: 'on_way',
    basis: trendToward != null ? 'trend' : 'plan',
    /** Weigh-ins exist but aren't moving toward the goal. */
    stalled: trend != null && trendToward == null,
    paceKgPerWeek: +pace.toFixed(2),
    weeks: +weeks.toFixed(1),
    date: addDays(i.today, Math.round(weeks * 7)),
  };
}
