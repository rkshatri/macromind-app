import { describe, expect, it } from 'vitest';
import type { Food } from '../src/shared/types';
import { CATALOG } from '../src/worker/foods';
import { moreMealsSuggestion, shortBy, topUp, type TopUpMeal } from '../src/core/topup';
import { sumM, scaleM } from '../src/core/util';

const meals = CATALOG.filter((f) => f.role === 'meal');
const snacks = CATALOG.filter((f) => f.role === 'snack');
const foods = new Map<string, Food>(CATALOG.map((f) => [f.id, f]));
const byMeal = (t: string) => meals.find((f) => f.mealTypes.includes(t as never))!;
const day = (portion = 1): TopUpMeal[] => [
  { id: 'b', kind: 'breakfast', label: 'Breakfast', time: '07:30', status: 'planned', items: [{ foodId: byMeal('breakfast').id, portion }] },
  { id: 'l', kind: 'lunch', label: 'Lunch', time: '12:30', status: 'planned', items: [{ foodId: byMeal('lunch').id, portion }] },
  { id: 'd', kind: 'dinner', label: 'Dinner', time: '19:00', status: 'planned', items: [{ foodId: byMeal('dinner').id, portion }] },
];
const totals = (ms: TopUpMeal[]) => sumM(ms.flatMap((m) => m.items.map((i) => { const f = foods.get(i.foodId)!; return scaleM(f, i.portion); })));

describe('short plans', () => {
  it('ignores small gaps', () => {
    expect(shortBy({ kcal: 2000, protein: 150, carbs: 0, fat: 0 }, { kcal: 1900, protein: 140, carbs: 0, fat: 0 })).toEqual({ kcal: 0, protein: 0 });
  });

  it('offers a bigger plate and a snack when calories are short', () => {
    const ms = day();
    const projected = totals(ms);
    const targets = { kcal: Math.round(projected.kcal + 600), protein: Math.round(projected.protein), carbs: 300, fat: 80 };
    const s = topUp({ targets, projected, meals: ms, foods, snacks, nowMin: 9 * 60 })!;
    expect(s.kcal).toBeGreaterThan(500);
    const bigger = s.options.find((o) => o.kind === 'bigger');
    expect(bigger && bigger.kind === 'bigger' && bigger.mealId !== 'b').toBe(true); // breakfast already passed
    if (bigger?.kind === 'bigger') expect(bigger.to).toBeGreaterThan(bigger.from);
    const snack = s.options.find((o) => o.kind === 'snack');
    expect(snack?.kind === 'snack' && snack.time >= '09:15' && snack.time <= '21:30').toBe(true);
    for (const o of s.options) expect(o.add.kcal).toBeLessThanOrEqual(s.kcal + targets.kcal * 0.05 + 50);
  });

  it('picks a protein-dense snack when protein is what is missing', () => {
    const ms = day();
    const projected = totals(ms);
    const targets = { kcal: Math.round(projected.kcal + 100), protein: Math.round(projected.protein + 35), carbs: 300, fat: 80 };
    const s = topUp({ targets, projected, meals: ms, foods, snacks, nowMin: 8 * 60 })!;
    const snack = s.options.find((o) => o.kind === 'snack');
    expect(snack?.kind === 'snack' && snack.protein).toBe(true);
    expect(snack!.add.protein / snack!.add.kcal).toBeGreaterThan(0.06); // ≥ 24% of calories from protein
    expect(s.options.some((o) => o.kind === 'bigger')).toBe(false); // calories are fine
  });

  it('offers nothing late at night with every meal done', () => {
    const ms = day().map((m) => ({ ...m, status: 'eaten' }));
    const projected = totals(ms);
    const targets = { kcal: projected.kcal + 600, protein: projected.protein, carbs: 300, fat: 80 };
    expect(topUp({ targets, projected, meals: ms, foods, snacks, nowMin: 22 * 60 })).toBeNull();
  });

  it('suggests one more meal a day after three short days', () => {
    expect(moreMealsSuggestion(2, 3)).toBeNull();
    expect(moreMealsSuggestion(3, 3)).toBe(4);
    expect(moreMealsSuggestion(5, 5)).toBeNull();
  });
});
