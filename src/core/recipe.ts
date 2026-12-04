import type { Allergen, DietTag, Food, Nutrients, RecipeInput } from '../shared/types';
import { NUTRIENT_KEYS } from '../shared/types';
import { itemMacros } from './planner';
import { sumM } from './util';

/**
 * Home-cooked recipe → a Food whose macros are per serving.
 * Allergens: union (unknown if any ingredient is unknown). Diet: intersection. Nutrients: summed
 * (unknown for a nutrient if any ingredient lacks it).
 */
export function buildRecipeFood(id: string, input: RecipeInput, ingredients: Food[]): Food {
  const byId = new Map(ingredients.map((f) => [f.id, f]));
  const rows = input.ingredients.map((i) => ({ food: byId.get(i.foodId)!, portion: i.portion }));
  const total = sumM(rows.map((r) => itemMacros(r.food, r.portion)));
  const per = (x: number) => Math.round((x / input.servings) * 10) / 10;
  const allergens: Allergen[] | null = rows.some((r) => r.food.allergens == null)
    ? null
    : [...new Set(rows.flatMap((r) => r.food.allergens ?? []))];
  const diet = (['vegetarian', 'vegan', 'gluten_free', 'dairy_free', 'pescatarian'] as DietTag[]).filter((d) => rows.every((r) => r.food.diet.includes(d)));
  const nutrients: Nutrients = {};
  for (const k of NUTRIENT_KEYS) {
    const vals = rows.map((r) => r.food.nutrients?.[k]);
    nutrients[k] = vals.every((v) => typeof v === 'number') ? per((vals as number[]).reduce((a, v, i) => a + v * rows[i].portion, 0)) : null;
  }
  const fiberVals = rows.map((r) => r.food.fiber);
  const gramsPerServing = input.cookedGrams ? Math.round(input.cookedGrams / input.servings) : null;
  const snackOnly = !!input.mealTypes?.length && input.mealTypes.every((t) => t === 'snack');
  // A one-serving recipe is a combo: "oatmeal + a protein drink" eaten together as one meal.
  const single = input.servings === 1 && !gramsPerServing;
  return {
    id, name: input.name.trim(), brand: null, category: 'meal',
    serving: gramsPerServing ? `1 serving (${gramsPerServing} g cooked)` : single ? (snackOnly ? '1 snack' : '1 meal') : `1 of ${input.servings} servings`,
    grams: gramsPerServing,
    kcal: Math.round(total.kcal / input.servings), protein: per(total.protein), carbs: per(total.carbs), fat: per(total.fat),
    fiber: fiberVals.every((v) => typeof v === 'number') ? per((fiberVals as number[]).reduce((a, v, i) => a + v * rows[i].portion, 0)) : null,
    mealTypes: input.mealTypes?.length ? input.mealTypes : ['lunch', 'dinner'],
    role: snackOnly ? 'snack' : 'meal', prep: 5, diet,
    portion: { min: 0.5, max: 2, step: 0.25 },
    source: 'recipe', allergens, nutrients, quality: 'recipe_estimate', usda: null,
    recipe: {
      servings: input.servings, cookedGrams: input.cookedGrams ?? null,
      ingredients: rows.map((r) => ({ foodId: r.food.id, name: r.food.name, portion: r.portion, serving: r.food.serving })),
    },
  };
}
