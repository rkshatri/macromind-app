/**
 * Day planner: picks one whole meal (or one simple snack) + a portion for each slot to hit macro
 * targets while maximizing learned preference. Two stages:
 *   1. Per slot: rank the eligible whole meals / snack items, fit each one's portion to the
 *      slot's share of the day, keep the best few. Never combines ingredients into a meal.
 *   2. Per day: coordinate descent over slot choices, then portion refinement so the
 *      whole day lands on target (protein under-shoot penalized hardest).
 * Deterministic given the RNG / preference samples, fast enough for a Worker request (~ms).
 */

import type { Food, Macros } from '../shared/types';
import type { Slot } from './schedule';
import { addM, roundM, scaleM, snap, sumM, ZERO } from './util';

export const ALGO_VERSION = 'meals-bandit-2';

export interface PlanFood extends Food { kept: boolean }
export interface ItemRef { foodId: string; portion: number }

export interface PlannerInput {
  slots: Slot[];
  foods: PlanFood[];
  /** Target for the given slots combined (i.e. remaining for the day). */
  targets: Macros;
  /** Preference score for a food in a slot. Should already be a Thompson sample (fixed per plan). */
  score: (foodId: string, slot: Slot) => number;
  /** Personal "usually eats this much" multiplier. */
  portionMult?: (foodId: string) => number;
  /** Foods eaten/planned recently (variety). */
  recent?: Set<string>;
  /** Existing items per slot (same order as slots) to prefer keeping when re-planning. */
  current?: (ItemRef[] | undefined)[];
  /** Foods the user has liked repeatedly, for explanation text. */
  liked?: Set<string>;
  /** Meals planned for the previous day. */
  yesterday?: Set<string>;
  /** 'varied' (default): never repeat yesterday's meals when there's an alternative. 'same': favour them. */
  variety?: 'varied' | 'same';
}

export interface PlannedSlot {
  slot: Slot;
  items: ItemRef[];
  totals: Macros;
  why: string;
  hasNewFood: boolean;
  meta: { pref: number; loss: number };
}

const W = { day: 10, slot: 4, pref: 0.35, size: 0.08, dup: 40, newFood: 0.4, extraNewFood: 2.0, newItem: 1.0, sticky: 0.5, balance: 0.4, onTheGo: 0.6, recent: 0.2, yesterday: 1.5, same: 0.6 };

interface Option { items: ItemRef[]; foods: PlanFood[]; totals: Macros; pref: number; size: number; loss: number; obj: number; sticky: boolean }

export function macroLoss(m: Macros, t: Macros): number {
  const rel = (a: number, b: number) => (b <= 1 ? (a > 5 ? 1 : 0) : (a - b) / b);
  const k = rel(m.kcal, t.kcal), p = rel(m.protein, t.protein), c = rel(m.carbs, t.carbs), f = rel(m.fat, t.fat);
  return 3 * k * k + 3 * (p < 0 ? 1.5 * p * p : 0.4 * p * p) + c * c + f * f;
}

function itemMacros(f: Food, portion: number): Macros {
  return scaleM({ kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat }, portion);
}

function totalsOf(items: ItemRef[], byId: Map<string, PlanFood>): Macros {
  return sumM(items.map((i) => itemMacros(byId.get(i.foodId)!, i.portion)));
}

function sizePenalty(items: ItemRef[], pm: (id: string) => number): number {
  return items.reduce((a, i) => a + W.size * (i.portion / pm(i.foodId) - 1) ** 2, 0);
}

/** Fit portions of a combo to a target with discrete coordinate descent. */
export function fitPortions(foods: Food[], target: Macros, pm: (id: string) => number): number[] {
  let p = foods.map((f) => snap(pm(f.id), f.portion.step, f.portion.min, f.portion.max));
  const base = sumM(foods.map((f, i) => itemMacros(f, p[i])));
  if (base.kcal > 0) {
    const s = target.kcal / base.kcal;
    p = p.map((x, i) => snap(x * s, foods[i].portion.step, foods[i].portion.min, foods[i].portion.max));
  }
  const cost = (q: number[]) =>
    macroLoss(sumM(foods.map((f, i) => itemMacros(f, q[i]))), target) +
    foods.reduce((a, f, i) => a + W.size * (q[i] / pm(f.id) - 1) ** 2, 0) / W.slot;
  let best = cost(p);
  for (let iter = 0; iter < 24; iter++) {
    let improved = false;
    for (let i = 0; i < foods.length; i++) {
      for (const d of [-1, 1]) {
        const f = foods[i];
        const q = [...p];
        q[i] = snap(p[i] + d * f.portion.step, f.portion.step, f.portion.min, f.portion.max);
        if (q[i] === p[i]) continue;
        const c = cost(q);
        if (c < best - 1e-9) { best = c; p = q; improved = true; }
      }
    }
    if (!improved) break;
  }
  return p;
}

/** A whole meal: catalog meals, home recipes, AI-described dishes (older rows may still say 'main'). */
export function isMeal(f: Food): boolean {
  return f.role === 'meal' || (f.role === 'main' && f.category === 'meal');
}

function eligible(f: PlanFood, slot: Slot): boolean {
  if (slot.isMeal) return isMeal(f) && f.mealTypes.includes(slot.mealType);
  return f.role === 'snack';
}

export function slotTargets(slots: Slot[], targets: Macros): Macros[] {
  const shareSum = slots.reduce((a, s) => a + s.share, 0) || 1;
  const pw = slots.map((s) => (s.share / shareSum) * s.proteinBias);
  const pwSum = pw.reduce((a, b) => a + b, 0) || 1;
  return slots.map((s, i) => {
    const share = s.share / shareSum;
    return { kcal: targets.kcal * share, protein: (targets.protein * pw[i]) / pwSum, carbs: targets.carbs * share, fat: targets.fat * share };
  });
}

/** Candidate meal options for one slot. */
export function slotOptions(
  slot: Slot,
  target: Macros,
  input: PlannerInput,
  byId: Map<string, PlanFood>,
  limit = 6,
  exclude?: Set<string>,
): Option[] {
  const pm = input.portionMult ?? (() => 1);
  const same = input.variety === 'same';
  const value = (f: PlanFood) =>
    input.score(f.id, slot) +
    (slot.onTheGo && f.prep > 10 ? -W.onTheGo : 0) +
    (input.recent?.has(f.id) && !same ? -W.recent : 0) +
    (input.yesterday?.has(f.id) ? (same ? W.same : -W.yesterday) : 0);

  let pool = input.foods.filter((f) => eligible(f, slot) && !exclude?.has(f.id));
  // Variety mode: yesterday's meals are off the table unless nothing else fits this slot.
  if (!same && input.yesterday?.size) {
    const fresh = pool.filter((f) => !input.yesterday!.has(f.id));
    if (fresh.length) pool = fresh;
  }
  const scored = pool.map((f) => ({ f, v: value(f) })).sort((a, b) => b.v - a.v);
  const v = new Map(scored.map((x) => [x.f.id, x.v]));

  // Candidates: the user's own meals first, then a few top-scored suggestions. One item per slot.
  const combos: PlanFood[][] = [
    ...scored.filter((x) => x.f.kept).slice(0, 10).map((x) => [x.f]),
    // New-food suggestions come only from the meal library and the curated snack list (no chips or juice).
    ...scored.filter((x) => !x.f.kept && (isMeal(x.f) || x.f.starter)).slice(0, 4).map((x) => [x.f]),
  ];

  const make = (foods: PlanFood[], portions: number[], sticky: boolean): Option => {
    const items = foods.map((f, i) => ({ foodId: f.id, portion: portions[i] }));
    const totals = totalsOf(items, byId);
    const pref = foods.reduce((a, f) => a + (v.get(f.id) ?? value(f)), 0) / foods.length;
    const size = sizePenalty(items, pm);
    const loss = macroLoss(totals, target);
    const newCount = foods.filter((f) => !f.kept).length;
    const obj = W.slot * loss - W.pref * pref + size + W.newItem * newCount - (sticky ? W.sticky : 0);
    return { items, foods, totals, pref, size, loss, obj, sticky };
  };

  const options = combos.map((c) => make(c, fitPortions(c, target, pm), false));

  // Keep the current meal as an option when re-planning so plans don't churn needlessly.
  const cur = input.current?.[input.slots.indexOf(slot)];
  if (cur && cur.length && cur.every((i) => byId.has(i.foodId) && !exclude?.has(i.foodId))) {
    const foods = cur.map((i) => byId.get(i.foodId)!);
    options.push(make(foods, fitPortions(foods, target, pm), true));
  }

  options.sort((a, b) => a.obj - b.obj);
  // Always offer the best combos made only of foods the user keeps; suggestions compete for the rest.
  const keptOnly = options.filter((o) => o.foods.every((f) => f.kept));
  const ordered = [...keptOnly.slice(0, Math.ceil(limit / 2)), ...options];
  const out: Option[] = [];
  for (const o of ordered) {
    if (out.some((x) => sameItems(x.items, o.items))) continue;
    out.push(o);
    if (out.length >= limit) break;
  }
  return out;
}

function sameItems(a: ItemRef[], b: ItemRef[]) {
  const ka = a.map((i) => i.foodId).sort().join('|');
  const kb = b.map((i) => i.foodId).sort().join('|');
  return ka === kb;
}

function dayObjective(chosen: Option[], targets: Macros, sTargets: Macros[]): number {
  const totals = sumM(chosen.map((o) => o.totals));
  let obj = W.day * macroLoss(totals, targets);
  const seen = new Map<string, number>();
  let newFoods = 0;
  chosen.forEach((o, i) => {
    obj += -W.pref * o.pref + o.size - (o.sticky ? W.sticky : 0);
    const k = (o.totals.kcal - sTargets[i].kcal) / Math.max(150, sTargets[i].kcal);
    obj += W.balance * k * k;
    for (const f of o.foods) {
      seen.set(f.id, (seen.get(f.id) ?? 0) + 1);
      if (!f.kept) newFoods++;
    }
  });
  for (const c of seen.values()) if (c > 1) obj += W.dup * (c - 1);
  if (newFoods > 0) obj += W.newFood + W.extraNewFood * (newFoods - 1);
  return obj;
}

function whyText(o: Option, slot: Slot, input: PlannerInput, target: Macros): string {
  const main = o.foods[0];
  const protein = Math.round(o.totals.protein);
  if (o.foods.some((f) => !f.kept)) {
    const nf = o.foods.find((f) => !f.kept)!;
    return `Trying ${nf.name.toLowerCase()}: it fits your macros. Tap "Not today" if it's not for you.`;
  }
  if (slot.kind === 'post_workout' || slot.afterWorkout != null || slot.label.includes('post-workout'))
    return `${protein} g protein to recover after ${slot.afterWorkout || 'your workout'}.`;
  if (slot.kind === 'pre_workout') return slot.beforeWorkout ? `Light, quick-digesting fuel before ${slot.beforeWorkout}.` : 'Light, quick-digesting fuel before you train.';
  if (input.liked?.has(main.id)) return `You've been enjoying ${main.name.toLowerCase()}, and it keeps you on track.`;
  if (slot.onTheGo && o.foods.every((f) => f.prep <= 5)) return 'Quick to grab during your workday.';
  if (o.totals.protein >= target.protein * 1.1 && protein >= 25) return `Protein-heavy (${protein} g) to keep your day on target.`;
  return `Fits your ${slot.label.toLowerCase().split(' ·')[0]} budget: ~${Math.round(o.totals.kcal)} kcal, ${protein} g protein.`;
}

/** Plan the given slots to hit `targets` in total. */
export function planDay(input: PlannerInput): PlannedSlot[] {
  const byId = new Map(input.foods.map((f) => [f.id, f]));
  const pm = input.portionMult ?? (() => 1);
  const targets = { ...input.targets, kcal: Math.max(0, input.targets.kcal), protein: Math.max(0, input.targets.protein), carbs: Math.max(0, input.targets.carbs), fat: Math.max(0, input.targets.fat) };
  if (!input.slots.length) return [];
  const sTargets = slotTargets(input.slots, targets);
  const options = input.slots.map((s, i) => slotOptions(s, sTargets[i], input, byId, 8));
  const valid = input.slots.map((_, i) => options[i].length > 0);

  // Stage 2a: choose one option per slot by coordinate descent.
  const pick = options.map(() => 0);
  const chosenOf = () => pick.map((p, i) => options[i][p]).filter(Boolean) as Option[];
  const tOf = () => sTargets.filter((_, i) => valid[i]);
  let best = dayObjective(chosenOf(), targets, tOf());
  for (let pass = 0; pass < 6; pass++) {
    let improved = false;
    for (let i = 0; i < options.length; i++) {
      if (!valid[i]) continue;
      for (let j = 0; j < options[i].length; j++) {
        if (j === pick[i]) continue;
        const prev = pick[i];
        pick[i] = j;
        const c = dayObjective(chosenOf(), targets, tOf());
        if (c < best - 1e-9) { best = c; improved = true; } else pick[i] = prev;
      }
    }
    if (!improved) break;
  }

  // Stage 2b: refine portions across the whole day.
  const chosen: (Option | null)[] = pick.map((p, i) => (valid[i] ? { ...options[i][p], items: options[i][p].items.map((x) => ({ ...x })) } : null));
  const recompute = (o: Option) => {
    o.totals = totalsOf(o.items, byId);
    o.size = sizePenalty(o.items, pm);
  };
  const live = () => chosen.filter(Boolean) as Option[];
  best = dayObjective(live(), targets, tOf());
  for (let iter = 0; iter < 40; iter++) {
    let improved = false;
    for (const o of live()) {
      for (const it of o.items) {
        const f = byId.get(it.foodId)!;
        for (const d of [-1, 1]) {
          const prev = it.portion;
          const next = snap(prev + d * f.portion.step, f.portion.step, f.portion.min, f.portion.max);
          if (next === prev) continue;
          it.portion = next;
          recompute(o);
          const c = dayObjective(live(), targets, tOf());
          if (c < best - 1e-9) { best = c; improved = true; } else { it.portion = prev; recompute(o); }
        }
      }
    }
    if (!improved) break;
  }

  return input.slots.map((slot, i) => {
    const o = chosen[i];
    if (!o) return { slot, items: [], totals: { ...ZERO }, why: 'Add a few meals you eat in your pantry.', hasNewFood: false, meta: { pref: 0, loss: 0 } };
    return {
      slot,
      items: o.items,
      totals: roundM(o.totals),
      why: whyText(o, slot, input, sTargets[i]),
      hasNewFood: o.foods.some((f) => !f.kept),
      meta: { pref: +o.pref.toFixed(3), loss: +macroLoss(o.totals, sTargets[i]).toFixed(4) },
    };
  });
}

/** Swap alternatives for one slot given everything else in the day stays fixed. */
export function alternatives(
  input: PlannerInput,
  slotIndex: number,
  otherTotals: Macros,
  dayTargets: Macros,
  currentItems: ItemRef[],
  count = 3,
): { items: ItemRef[]; totals: Macros; why: string }[] {
  const byId = new Map(input.foods.map((f) => [f.id, f]));
  const slot = input.slots[slotIndex];
  const shareT = slotTargets(input.slots, dayTargets)[slotIndex];
  const rem = addM(dayTargets, otherTotals, -1);
  // Aim at what the day still needs, but keep it within a sane range of a normal meal of this kind.
  const clampT = (r: number, s: number) => Math.min(s * 1.5, Math.max(s * 0.6, r));
  const target: Macros = {
    kcal: clampT(rem.kcal, shareT.kcal), protein: clampT(rem.protein, shareT.protein),
    carbs: clampT(rem.carbs, shareT.carbs), fat: clampT(rem.fat, shareT.fat),
  };
  const opts = slotOptions(slot, target, { ...input, current: undefined }, byId, 12);
  const curMain = currentItems[0]?.foodId;
  return opts
    .filter((o) => !sameItems(o.items, currentItems) && o.items[0].foodId !== curMain)
    .slice(0, count)
    .map((o) => ({ items: o.items, totals: roundM(o.totals), why: whyText(o, slot, input, target) }));
}

export { itemMacros, totalsOf };
