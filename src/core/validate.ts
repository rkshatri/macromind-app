/**
 * Plan validator: runs on EVERY plan the server produces, not just in tests.
 *   hard: must never ship (allergen, banned food, diet violation, portion out of bounds). Offending items
 *         are removed before the plan is saved, and the event is logged.
 *   soft: quality misses (calories/protein off target, a lopsided meal). Logged so we can measure
 *         "plan validity rate" in production and catch regressions.
 */
import type { Allergen, DietTag, Food, Macros } from '../shared/types';
import type { Slot } from './schedule';
import { itemMacros, type ItemRef } from './planner';
import { sumM } from './util';

export interface Violation {
  severity: 'hard' | 'soft';
  code: 'allergen' | 'allergen_unknown' | 'banned' | 'diet' | 'portion' | 'kcal' | 'protein' | 'meal_size' | 'empty_meal' | 'unknown_food';
  message: string;
  meal?: number;
  foodId?: string;
}

export interface Constraints {
  allergies: Allergen[];
  diet: DietTag[];
  banned: Set<string>;
  /** Foods the user created/kept explicitly: their allergen info may be unknown, they vouched for them. */
  trusted: Set<string>;
}

export function foodAllowed(f: Food, c: Constraints): Violation | null {
  if (c.banned.has(f.id)) return { severity: 'hard', code: 'banned', message: `${f.name} is on your never list`, foodId: f.id };
  if (c.allergies.length) {
    if (f.allergens == null) {
      if (!c.trusted.has(f.id)) return { severity: 'hard', code: 'allergen_unknown', message: `${f.name} has unknown allergens`, foodId: f.id };
    } else {
      const hit = f.allergens.filter((a) => c.allergies.includes(a));
      if (hit.length) return { severity: 'hard', code: 'allergen', message: `${f.name} contains ${hit.join(', ')}`, foodId: f.id };
    }
  }
  if (!c.trusted.has(f.id)) {
    const missing = c.diet.filter((d) => !f.diet.includes(d));
    if (missing.length) return { severity: 'hard', code: 'diet', message: `${f.name} is not ${missing.join('/')}`, foodId: f.id };
  }
  return null;
}

export function validatePlan(
  meals: { slot: Pick<Slot, 'label' | 'share' | 'isMeal'>; items: ItemRef[] }[],
  foods: Map<string, Food>,
  targets: Macros,
  c: Constraints,
  opts: { checkTotals?: boolean } = { checkTotals: true },
): Violation[] {
  const v: Violation[] = [];
  const totals: Macros[] = [];
  meals.forEach((m, i) => {
    if (!m.items.length) v.push({ severity: 'soft', code: 'empty_meal', message: `${m.slot.label} has no foods`, meal: i });
    for (const it of m.items) {
      const f = foods.get(it.foodId);
      if (!f) { v.push({ severity: 'hard', code: 'unknown_food', message: `Unknown food ${it.foodId}`, meal: i, foodId: it.foodId }); continue; }
      const bad = foodAllowed(f, c);
      if (bad) v.push({ ...bad, meal: i });
      if (it.portion < f.portion.min - 1e-6 || it.portion > f.portion.max + 1e-6) {
        v.push({ severity: 'hard', code: 'portion', message: `${f.name} portion ${it.portion} outside ${f.portion.min}–${f.portion.max}`, meal: i, foodId: f.id });
      }
    }
    const t = sumM(m.items.flatMap((it) => { const f = foods.get(it.foodId); return f ? [itemMacros(f, it.portion)] : []; }));
    totals.push(t);
    if (targets.kcal > 0 && t.kcal > targets.kcal * (m.slot.isMeal ? 0.5 : 0.3)) {
      v.push({ severity: 'soft', code: 'meal_size', message: `${m.slot.label} is ${Math.round(t.kcal)} kcal, unusually large`, meal: i });
    }
  });
  if (opts.checkTotals !== false && targets.kcal > 0) {
    const day = sumM(totals);
    const k = (day.kcal - targets.kcal) / targets.kcal;
    if (Math.abs(k) > 0.1) v.push({ severity: 'soft', code: 'kcal', message: `Day is ${Math.round(k * 100)}% off the calorie target` });
    if (targets.protein > 0 && day.protein < targets.protein * 0.85) v.push({ severity: 'soft', code: 'protein', message: `Protein ${Math.round(day.protein)} g is under 85% of ${targets.protein} g` });
  }
  return v;
}
