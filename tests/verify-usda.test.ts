import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { loadUsda, verify, report, parseCsv } from '../scripts/verify-usda';
import type { Food } from '../src/shared/types';

const usda = loadUsda(path.join(import.meta.dirname, 'fixtures/usda'));
const base: Omit<Food, 'id' | 'name' | 'usda' | 'kcal' | 'protein' | 'carbs' | 'fat' | 'grams'> = {
  brand: null, category: 'protein', serving: '100 g', fiber: 0, mealTypes: ['lunch'], role: 'main', prep: 0, diet: [],
  portion: { min: 0.5, max: 3, step: 0.5 }, source: 'catalog', allergens: [], quality: 'reference',
};

describe('USDA verification', () => {
  it('parses quoted CSV', () => {
    expect(parseCsv('a,"b, c","d ""e"""\n1,2,3\n')).toEqual([['a', 'b, c', 'd "e"'], ['1', '2', '3']]);
  });
  it('loads per-100g nutrients', () => {
    const chicken = usda.find((u) => u.fdcId === '171477')!;
    expect(chicken.per100.kcal).toBe(165);
    expect(chicken.per100.sodium_mg).toBe(74);
  });
  it('flags wrong values and corrects confident matches with --apply', () => {
    const catalog: Food[] = [
      { ...base, id: 'chicken', name: 'Chicken breast', usda: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted', grams: 100, kcal: 165, protein: 31, carbs: 0, fat: 3.6 },
      { ...base, id: 'rice', name: 'White rice', usda: 'Rice, white, long-grain, regular, enriched, cooked', grams: 200, kcal: 200, protein: 4, carbs: 45, fat: 0.4 },
      { ...base, id: 'stew', name: 'Beef stew', quality: 'recipe_estimate', usda: null, grams: 300, kcal: 400, protein: 30, carbs: 30, fat: 15 },
    ];
    const dry = verify(catalog, usda, false);
    expect(dry.rows.map((r) => r.status)).toEqual(['match', 'differs', 'recipe_estimate']);
    const wet = verify(catalog, usda, true);
    expect(wet.rows[1].status).toBe('corrected');
    const rice = wet.catalog[1];
    expect(rice.kcal).toBe(260);
    expect(rice.quality).toBe('usda_verified');
    expect(wet.catalog[0].nutrients?.sodium_mg).toBe(74);
    expect(report(wet.rows)).toContain('White rice');
  });
});
