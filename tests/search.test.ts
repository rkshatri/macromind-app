import { describe, expect, it } from 'vitest';
import { editDistance, rankFoods } from '../src/core/search';
import { CATALOG, browseCatalog } from '../src/worker/foods';

const top = (q: string, n = 5) => rankFoods(q, CATALOG, n).map((f) => f.name.toLowerCase());

describe('forgiving search', () => {
  it('handles typos, plurals and partial words', () => {
    expect(top('chiken')[0]).toContain('chicken');
    expect(top('salmn').some((n) => n.includes('salmon'))).toBe(true);
    expect(top('protien bar')[0]).toContain('protein bar');
    expect(top('eggs').some((n) => n.includes('egg'))).toBe(true);
    expect(top('chick')[0]).toMatch(/^chick/);
  });
  it('understands short forms and other names', () => {
    expect(top('oj')[0]).toContain('orange juice');
    expect(top('pbj')[0]).toContain('peanut butter and jelly');
    expect(top('garbanzo').some((n) => n.includes('chickpea'))).toBe(true);
    expect(top('courgette')[0]).toContain('zucchini');
    expect(top('mac n cheese')[0]).toContain('mac and cheese');
  });
  it('finds meals by cuisine', () => {
    expect(rankFoods('indian', CATALOG, 10).filter((f) => f.cuisine === 'indian').length).toBeGreaterThan(5);
  });
  it("doesn't match unrelated foods", () => {
    expect(top('zzzz')).toEqual([]);
    expect(editDistance('kitten', 'sitting')).toBe(3);
  });
});

describe('browse', () => {
  it('lists each shelf with filters and paging', () => {
    const b = browseCatalog({ shelf: 'main' });
    expect(b.total).toBeGreaterThan(250);
    expect(b.foods).toHaveLength(40);
    expect(b.filters).toContain('quick');
    expect(b.filters).toContain('mexican');
    const mex = browseCatalog({ shelf: 'main', filter: 'mexican' });
    expect(mex.foods.every((f) => f.cuisine === 'mexican')).toBe(true);
    const snacks = browseCatalog({ shelf: 'snack', filter: 'protein' });
    expect(snacks.foods.every((f) => f.role === 'snack' && f.protein >= 10)).toBe(true);
    expect(browseCatalog({ shelf: 'breakfast' }).total).toBeGreaterThan(90);
  });
});

import { estimateDish } from '../src/worker/parse';
describe('describe a dish', () => {
  it('matches plain foods, not snacks that contain them', async () => {
    const r = await estimateDish({} as never, '2 eggs and toast');
    expect(r.parts.map((p) => p.foodId)).toEqual(['egg', 'white-bread']);
    expect(r.parts[0].portion).toBe(2);
    const s = await estimateDish({} as never, 'a cup of rice, a chicken breast and broccoli');
    expect(s.parts.map((p) => p.foodId)).toContain('white-rice');
  });
});

import { buildRecipeFood } from '../src/core/recipe';
import { portionServing } from '../src/web/lib/format';
describe('combos', () => {
  const egg = CATALOG.find((f) => f.id === 'egg')!;
  const oj = CATALOG.find((f) => f.id === 'orange-juice')!;
  it('a one-serving recipe is one meal (or one snack)', () => {
    const m = buildRecipeFood('r1', { name: 'Eggs + OJ', servings: 1, ingredients: [{ foodId: 'egg', portion: 2 }, { foodId: 'orange-juice', portion: 1 }], mealTypes: ['breakfast'] }, [egg, oj]);
    expect(m.serving).toBe('1 meal');
    expect(m.role).toBe('meal');
    expect(m.kcal).toBe(Math.round(egg.kcal * 2 + oj.kcal));
    const s = buildRecipeFood('r2', { name: 'Egg + OJ', servings: 1, ingredients: [{ foodId: 'egg', portion: 1 }, { foodId: 'orange-juice', portion: 1 }], mealTypes: ['snack'] }, [egg, oj]);
    expect(s.role).toBe('snack');
    expect(s.serving).toBe('1 snack');
  });
  it('formats bigger portions plainly', () => {
    expect(portionServing(2, '1 meal')).toBe('2 meals');
    expect(portionServing(1.5, '1 plate')).toBe('1½ plates');
    expect(portionServing(2, '1 plate (estimated)')).toBe('2 plates (estimated)');
  });
});
