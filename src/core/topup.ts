/**
 * Short plans: when the day's plan can't reach the targets (big eaters on few meals, plant-based diets
 * short on protein), work out concrete one-tap fixes: a bigger portion of a meal still to come, or an
 * extra snack at a sensible time. Nothing changes until the user picks one.
 */
import type { Food, Macros, Shortfall, TopUpOption } from '../shared/types';
import { isMeal } from './planner';
import { fromMin, roundM, scaleM, snap, toMin } from './util';

export interface TopUpMeal {
  id: string;
  kind: string;
  label: string;
  time: string;
  status: string;
  items: { foodId: string; portion: number }[];
}

export interface TopUpInput {
  targets: Macros;
  projected: Macros;
  meals: TopUpMeal[];
  foods: Map<string, Food>;
  /** Allowed snack foods (allergens, diet and bans already filtered), with whether the user keeps them. */
  snacks: (Food & { kept?: boolean })[];
  /** Minutes since midnight; meals earlier than this can't change. */
  nowMin: number;
  /** Latest time an extra snack makes sense (about an hour before bed). */
  latestMin?: number;
}

/** How far under target counts as "short" (smaller gaps get the plain "room for a little extra" note). */
export function shortBy(targets: Macros, projected: Macros): { kcal: number; protein: number } {
  const kcal = targets.kcal - projected.kcal;
  const protein = targets.protein - projected.protein;
  return {
    kcal: kcal > Math.max(150, targets.kcal * 0.07) ? Math.round(kcal) : 0,
    protein: protein > Math.max(15, targets.protein * 0.12) ? Math.round(protein) : 0,
  };
}

const macrosOf = (f: Food, portion: number): Macros => scaleM({ kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat }, portion);

/** Cost of the day after adding `add`: distance from target, with protein under-shoot and calorie over-shoot weighted up. */
function cost(gap: { kcal: number; protein: number }, add: Macros, t: Macros): number {
  const k = (gap.kcal - add.kcal) / t.kcal; // >0 still short, <0 over
  const p = (gap.protein - add.protein) / Math.max(1, t.protein);
  return (k < 0 ? 3 : 1) * k * k + 2 * Math.max(0, p) ** 2;
}

export function topUp(i: TopUpInput): Shortfall | null {
  const rawGap = { kcal: i.targets.kcal - i.projected.kcal, protein: i.targets.protein - i.projected.protein };
  const short = shortBy(i.targets, i.projected);
  if (!short.kcal && !short.protein) return null;
  const options: TopUpOption[] = [];
  const future = i.meals.filter((m) => m.status === 'planned' && m.items.length && toMin(m.time) >= i.nowMin - 15);
  const used = new Set(i.meals.flatMap((m) => m.items.map((it) => it.foodId)));

  // 1. A bigger plate of a meal still to come (calories short). Prefer the one that closes the most, later in the day on ties.
  if (short.kcal) {
    let best: (TopUpOption & { kind: 'bigger' }) | null = null;
    let bestCost = cost(rawGap, { kcal: 0, protein: 0, carbs: 0, fat: 0 }, i.targets);
    for (const m of future) {
      if (m.items.length !== 1) continue;
      const f = i.foods.get(m.items[0].foodId);
      if (!f || !isMeal(f) || !f.kcal) continue;
      const from = m.items[0].portion;
      if (from >= f.portion.max) continue;
      // Go only as far as the gap needs, at most a whole extra plate.
      const want = Math.min(f.portion.max, from + 1, from + rawGap.kcal / f.kcal);
      let to = snap(want, f.portion.step, f.portion.min, f.portion.max);
      // Rounding up is fine as long as it doesn't overshoot the day by much.
      if ((to - from) * f.kcal > rawGap.kcal + i.targets.kcal * 0.05) to = +(to - f.portion.step).toFixed(2);
      if (to <= from) continue;
      const add = roundM(macrosOf(f, to - from));
      if (add.kcal < 100) continue;
      const c = cost(rawGap, add, i.targets);
      if (c <= bestCost + 1e-9) { bestCost = c; best = { kind: 'bigger', mealId: m.id, mealLabel: m.label, foodId: f.id, name: f.name, serving: f.serving, from, to, add }; }
    }
    if (best) options.push(best);
  }

  // 2. An extra snack: protein-dense if protein is what's missing. Uses the user's own snacks first.
  const time = snackTime(i);
  if (time != null) {
    let best: (TopUpOption & { kind: 'snack' }) | null = null;
    let bestCost = Infinity;
    for (const f of i.snacks) {
      if (f.role !== 'snack' || used.has(f.id) || !f.kcal) continue;
      for (let p = f.portion.min; p <= f.portion.max + 1e-9; p += f.portion.step) {
        const portion = +p.toFixed(2);
        const add = macrosOf(f, portion);
        if (add.kcal > Math.max(rawGap.kcal, 0) + i.targets.kcal * 0.05 + 50) continue; // don't overshoot calories
        const c = cost(rawGap, add, i.targets) * (f.kept ? 1 : 1.35) + (portion > 1.5 ? 0.002 : 0);
        if (c < bestCost) { bestCost = c; best = { kind: 'snack', foodId: f.id, name: f.name, serving: f.serving, portion, time, add: roundM(add), protein: !!short.protein }; }
      }
    }
    // Only worth offering if it actually helps.
    if (best && bestCost < cost(rawGap, { kcal: 0, protein: 0, carbs: 0, fat: 0 }, i.targets) * 0.8) options.push(best);
  }

  if (!options.length) return null;
  return { kcal: short.kcal, protein: short.protein, options };
}

/** The roomiest gap between meals still ahead, else a couple of hours after the last one. */
function snackTime(i: TopUpInput): string | null {
  const latest = i.latestMin ?? 21 * 60 + 30;
  const earliest = Math.max(i.nowMin + 15, 7 * 60);
  const times = i.meals.filter((m) => m.status !== 'skipped').map((m) => toMin(m.time)).sort((a, b) => a - b);
  let pick: number | null = null, room = 0;
  for (let k = 0; k + 1 < times.length; k++) {
    const gap = times[k + 1] - times[k];
    const mid = Math.round((times[k] + gap / 2) / 15) * 15;
    if (gap >= 180 && mid >= earliest && mid <= latest && gap > room) { room = gap; pick = mid; }
  }
  if (pick == null && times.length) {
    const after = Math.max(times[times.length - 1] + 120, earliest);
    const t = Math.round(after / 15) * 15;
    if (t <= latest) pick = t;
  }
  return pick == null ? null : fromMin(pick);
}

/** Days-short counter → should we suggest one more meal a day? */
export function moreMealsSuggestion(shortDays: number, mealsPerDay: number): number | null {
  return shortDays >= 3 && mealsPerDay < 5 ? mealsPerDay + 1 : null;
}

