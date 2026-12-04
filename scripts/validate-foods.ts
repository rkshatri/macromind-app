/**
 * Validates data/foods.json (the global food catalog).
 * Run: npx tsx scripts/validate-foods.ts
 *
 * Checks: exact key set, types, unique kebab-case ids, valid enums, diet-tag consistency,
 * portion ranges (min <= 1 <= max, step in {0.25, 0.5, 1}), and that kcal agrees with the macros:
 *   expected = 4*protein + 4*carbs + 9*fat - 2*fiber   (fiber ~2 kcal/g, not 4)
 *   |kcal - expected| <= max(12% of kcal, 15 kcal)
 * Allergens: valid, no duplicates, and consistent with diet tags (vegan: no dairy/egg/fish/shellfish;
 * vegetarian: no fish/shellfish; dairy_free: no dairy; gluten_free: no wheat).
 * Provenance: quality is 'usda_verified' (usda = SR Legacy/Foundation description string), 'reference' (typical values; usda optional) or
 * 'recipe_estimate' (usda = null). Nutrients: object with NUTRIENT_KEYS, each a number >= 0 or null,
 * satfat <= fat + 0.5 and sugar <= carbs + 0.5.
 * Alcoholic drinks are exempt from the energy check (alcohol supplies ~7 kcal/g).
 * Catalog starters are snack foods only (onboarding shows whole meals).
 *
 * Also validates data/meals.json (whole breakfast/lunch/dinner meals built from catalog ingredients):
 * key set, unique 'm-' ids not colliding with food ids, every foodId exists, mealTypes within
 * breakfast/lunch/dinner, valid cuisine, per-plate kcal (computed with buildRecipeFood, servings 1) within
 * the range of each meal type, minimum counts per slot and per diet, and >= 7 meals per diet per slot.
 */
import foodsJson from '../data/foods.json';
import mealsJson from '../data/meals.json';
import { buildRecipeFood } from '../src/core/recipe';
import { ALLERGENS, NUTRIENT_KEYS } from '../src/shared/types';
import type { Allergen, DataQuality, DietTag, Food, FoodCategory, FoodRole, MealType } from '../src/shared/types';

type CatalogFood = Omit<Food, 'source'>;
// Declared locally so the project's tsconfig (no @types/node) still typechecks this script.
declare const process: { exit(code: number): never };

const KEYS = ['id', 'name', 'brand', 'category', 'serving', 'grams', 'kcal', 'protein', 'carbs', 'fat', 'fiber',
  'mealTypes', 'role', 'prep', 'diet', 'allergens', 'quality', 'usda', 'nutrients', 'portion', 'starter'];
const DATA_QUALITIES: DataQuality[] = ['usda_verified', 'reference', 'recipe_estimate', 'label', 'ai_estimate', 'user'];
/** The shipped catalog may only hold recalled reference values or recipe estimates (verification upgrades later). */
const CATALOG_QUALITIES: DataQuality[] = ['usda_verified', 'reference', 'recipe_estimate'];
const CATEGORIES: FoodCategory[] = ['protein', 'grain', 'dairy', 'fruit', 'vegetable', 'snack', 'meal', 'drink', 'fat', 'legume', 'other'];
const ROLES: FoodRole[] = ['main', 'side', 'snack'];
const MEALS: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];
const DIETS: DietTag[] = ['vegetarian', 'vegan', 'gluten_free', 'dairy_free', 'pescatarian'];
const STEPS = [0.25, 0.5, 1];
const ALCOHOL_IDS = new Set(['beer', 'light-beer', 'red-wine']);

const foods = foodsJson as unknown as CatalogFood[];
const errors: string[] = [];
const err = (id: string, msg: string) => errors.push(`${id}: ${msg}`);
const oneDecimal = (n: number) => Math.abs(n * 10 - Math.round(n * 10)) < 1e-9;

if (!Array.isArray(foods)) throw new Error('foods.json must be a JSON array');

const ids = new Set<string>();
for (const [i, f] of foods.entries()) {
  const id = typeof f?.id === 'string' ? f.id : `#${i}`;
  const keys = Object.keys(f);
  const missing = KEYS.filter((k) => !keys.includes(k));
  const extra = keys.filter((k) => !KEYS.includes(k));
  if (missing.length) err(id, `missing keys ${missing.join(',')}`);
  if (extra.length) err(id, `unexpected keys ${extra.join(',')}`);

  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.id)) err(id, 'id must be kebab-case');
  if (ids.has(f.id)) err(id, 'duplicate id');
  ids.add(f.id);
  if (typeof f.name !== 'string' || !f.name.trim()) err(id, 'name required');
  if (f.brand !== null && typeof f.brand !== 'string') err(id, 'brand must be string or null');
  if (!CATEGORIES.includes(f.category)) err(id, `bad category ${f.category}`);
  if (!ROLES.includes(f.role)) err(id, `bad role ${f.role}`);
  if (typeof f.serving !== 'string' || !/\d/.test(f.serving)) err(id, 'serving must describe an amount');
  if (typeof f.grams !== 'number' || !(f.grams > 0)) err(id, 'grams must be > 0');
  if (!Number.isInteger(f.kcal) || f.kcal < 0) err(id, 'kcal must be a non-negative integer');
  for (const k of ['protein', 'carbs', 'fat', 'fiber'] as const) {
    const v = f[k];
    if (typeof v !== 'number' || v < 0 || !oneDecimal(v)) err(id, `${k} must be >= 0 with at most one decimal`);
  }
  if ((f.fiber ?? 0) > f.carbs) err(id, 'fiber exceeds carbs');
  if (!Array.isArray(f.mealTypes) || !f.mealTypes.length) err(id, 'mealTypes must be non-empty');
  else {
    for (const m of f.mealTypes) if (!MEALS.includes(m)) err(id, `bad mealType ${m}`);
    if (new Set(f.mealTypes).size !== f.mealTypes.length) err(id, 'duplicate mealTypes');
  }
  if (!Number.isInteger(f.prep) || f.prep < 0 || f.prep > 120) err(id, 'prep must be integer minutes 0..120');
  if (!Array.isArray(f.diet)) err(id, 'diet must be an array');
  else {
    for (const d of f.diet) if (!DIETS.includes(d)) err(id, `bad diet tag ${d}`);
    if (new Set(f.diet).size !== f.diet.length) err(id, 'duplicate diet tags');
    const has = (d: DietTag) => f.diet.includes(d);
    if (has('vegan') && !(has('vegetarian') && has('dairy_free'))) err(id, 'vegan must imply vegetarian + dairy_free');
    if (has('vegetarian') && !has('pescatarian')) err(id, 'vegetarian must imply pescatarian');
  }
  if (!Array.isArray(f.allergens)) err(id, 'allergens must be an array (use [] for none)');
  else {
    for (const a of f.allergens) if (!ALLERGENS.includes(a)) err(id, `bad allergen ${a}`);
    if (new Set(f.allergens).size !== f.allergens.length) err(id, 'duplicate allergens');
    const conflicts: [DietTag, Allergen[]][] = [
      ['vegan', ['dairy', 'egg', 'fish', 'shellfish']],
      ['vegetarian', ['fish', 'shellfish']],
      ['dairy_free', ['dairy']],
      ['gluten_free', ['wheat']],
    ];
    if (Array.isArray(f.diet)) {
      for (const [tag, banned] of conflicts) {
        const hit = banned.filter((a) => f.allergens!.includes(a));
        if (f.diet.includes(tag) && hit.length) err(id, `tagged ${tag} but contains ${hit.join(', ')}`);
      }
    }
  }
  if (!DATA_QUALITIES.includes(f.quality as DataQuality)) err(id, `bad quality ${f.quality}`);
  else if (!CATALOG_QUALITIES.includes(f.quality as DataQuality)) err(id, `quality ${f.quality} not allowed in catalog`);
  // Typical values are fine for casual planning; a USDA description is only needed to claim 'usda_verified'.
  if (f.quality === 'usda_verified' && (typeof f.usda !== 'string' || f.usda.trim().length < 3)) err(id, 'usda_verified foods need a usda description');
  if (f.quality === 'reference' && f.usda !== null && (typeof f.usda !== 'string' || f.usda.trim().length < 3)) err(id, 'usda must be a description or null');
  if (f.quality === 'recipe_estimate' && f.usda !== null) err(id, 'recipe_estimate foods must have usda: null');
  const n = f.nutrients;
  if (!n || typeof n !== 'object' || Array.isArray(n)) err(id, 'nutrients must be an object');
  else {
    const nk = Object.keys(n);
    const badKeys = nk.filter((k) => !(NUTRIENT_KEYS as string[]).includes(k));
    if (badKeys.length) err(id, `unexpected nutrient keys ${badKeys.join(',')}`);
    const missingKeys = NUTRIENT_KEYS.filter((k) => !nk.includes(k));
    if (missingKeys.length) err(id, `missing nutrient keys ${missingKeys.join(',')}`);
    for (const k of NUTRIENT_KEYS) {
      const v = n[k];
      if (v !== null && v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v < 0)) err(id, `nutrients.${k} must be a number >= 0 or null`);
    }
    if (typeof n.satfat_g === 'number' && n.satfat_g > f.fat + 0.5) err(id, `satfat ${n.satfat_g} > fat ${f.fat}`);
    // USDA values are authoritative (e.g. milk lactose can exceed carbs-by-difference slightly).
    if (f.quality !== 'usda_verified' && typeof n.sugar_g === 'number' && n.sugar_g > f.carbs + 0.5) err(id, `sugar ${n.sugar_g} > carbs ${f.carbs}`);
  }
  const p = f.portion;
  if (!p || typeof p !== 'object') err(id, 'portion required');
  else {
    if (!STEPS.includes(p.step)) err(id, `portion.step ${p.step} not in {0.25,0.5,1}`);
    if (!(p.min > 0 && p.min <= 1 && 1 <= p.max)) err(id, `portion must satisfy 0 < min <= 1 <= max (got ${p.min}..${p.max})`);
    const span = (p.max - p.min) / p.step;
    if (Math.abs(span - Math.round(span)) > 1e-9) err(id, 'portion max-min must be a multiple of step');
    if (Math.abs(((1 - p.min) / p.step) % 1) > 1e-9) err(id, 'portion 1 must be reachable from min by steps');
  }
  if (typeof f.starter !== 'boolean') err(id, 'starter must be boolean');

  // USDA uses food-specific energy factors, so the 4/4/9 check only applies to our own estimates.
  if (!ALCOHOL_IDS.has(f.id) && f.quality !== 'usda_verified') {
    const expected = 4 * f.protein + 4 * f.carbs + 9 * f.fat - 2 * (f.fiber ?? 0);
    const diff = Math.abs(f.kcal - expected);
    if (diff > Math.max(0.12 * f.kcal, 15)) {
      err(id, `kcal ${f.kcal} vs macros ${expected.toFixed(0)} (off ${((diff / Math.max(f.kcal, 1)) * 100).toFixed(0)}%)`);
    }
  }
}

// Onboarding coverage (foods): onboarding now shows whole meals; catalog starters are the common snacks.
const starters = foods.filter((f) => f.starter);
for (const f of starters) if (f.role !== 'snack') err(f.id, 'only snack foods may be catalog starters (meals carry onboarding)');
if (starters.length < 10 || starters.length > 25) errors.push(`starters: ${starters.length} snack starters (want 10..25)`);
if (starters.filter((f) => f.diet.includes('vegan')).length < 5) errors.push('starters: need >= 5 vegan snack starters');
for (const f of foods) {
  if (f.role === 'snack' && !f.mealTypes.includes('snack')) err(f.id, "role 'snack' must include 'snack' in mealTypes");
}

const count = <T extends string>(vals: T[]) => vals.reduce<Record<string, number>>((a, v) => ((a[v] = (a[v] ?? 0) + 1), a), {});
console.log(`foods: ${foods.length}, starters: ${starters.length}`);
console.log('category:', count(foods.map((f) => f.category)));
console.log('role:', count(foods.map((f) => f.role)));
console.log('diet:', count(foods.flatMap((f) => f.diet)));
console.log('allergens:', count(foods.flatMap((f) => f.allergens ?? [])), `(none: ${foods.filter((f) => !f.allergens?.length).length})`);
console.log('quality:', count(foods.map((f) => String(f.quality))));
console.log('nutrient nulls:', count(foods.flatMap((f) => NUTRIENT_KEYS.filter((k) => f.nutrients?.[k] == null))));
console.log('starter diet:', count(starters.flatMap((f) => f.diet)));

// ---------------------------------------------------------------------------------------------
// data/meals.json: whole meals for breakfast/lunch/dinner, composed from catalog ingredients.
// Macros/diet/allergens are derived with buildRecipeFood (servings: 1) exactly as the app does.
type MealEntry = {
  id: string; name: string; mealTypes: MealType[]; cuisine: string; prep: number; starter: boolean;
  ingredients: { foodId: string; portion: number }[];
};
const MEAL_KEYS = ['id', 'name', 'mealTypes', 'cuisine', 'prep', 'starter', 'ingredients'];
const MEAL_SLOTS: MealType[] = ['breakfast', 'lunch', 'dinner'];
const CUISINES = ['american', 'mexican', 'italian', 'asian', 'indian', 'mediterranean', 'middle-eastern', 'breakfast-classic', 'other'];
/** kcal per plate at portion 1 (the app scales meals 0.5x..2x). */
const KCAL_RANGE: Record<string, [number, number]> = { breakfast: [300, 650], lunch: [450, 850], dinner: [450, 850] };
const MIN_COUNTS: Record<string, number> = { breakfast: 40, lunch: 50, dinner: 50 };
const MIN_TOTAL = 120;
const MIN_DIET: Record<DietTag, number> = { vegetarian: 25, vegan: 15, gluten_free: 25, dairy_free: 25, pescatarian: 15 };
/** A user on any single diet must be able to fill a week of each slot without repeating a meal. */
const MIN_PER_SLOT_DIET = 7;

const meals = mealsJson as unknown as MealEntry[];
const foodById = new Map(foods.map((f) => [f.id, f as Food]));
if (!Array.isArray(meals)) throw new Error('meals.json must be a JSON array');
const mealIds = new Set<string>();
const built: { meal: MealEntry; food: Food }[] = [];
for (const [i, m] of meals.entries()) {
  const id = typeof m?.id === 'string' ? m.id : `meal#${i}`;
  const keys = Object.keys(m);
  const missing = MEAL_KEYS.filter((k) => !keys.includes(k));
  const extra = keys.filter((k) => !MEAL_KEYS.includes(k));
  if (missing.length) err(id, `missing keys ${missing.join(',')}`);
  if (extra.length) err(id, `unexpected keys ${extra.join(',')}`);
  if (!/^m-[a-z0-9]+(-[a-z0-9]+)*$/.test(m.id)) err(id, "meal id must be kebab-case starting with 'm-'");
  if (mealIds.has(m.id)) err(id, 'duplicate meal id');
  if (ids.has(m.id)) err(id, 'meal id collides with a food id');
  mealIds.add(m.id);
  if (typeof m.name !== 'string' || !m.name.trim()) err(id, 'name required');
  if (!Array.isArray(m.mealTypes) || !m.mealTypes.length) err(id, 'mealTypes must be non-empty');
  else {
    for (const t of m.mealTypes) if (!MEAL_SLOTS.includes(t)) err(id, `bad mealType ${t} (meals are breakfast/lunch/dinner only)`);
    if (new Set(m.mealTypes).size !== m.mealTypes.length) err(id, 'duplicate mealTypes');
  }
  if (!CUISINES.includes(m.cuisine)) err(id, `bad cuisine ${m.cuisine}`);
  if (!Number.isInteger(m.prep) || m.prep < 0 || m.prep > 120) err(id, 'prep must be integer minutes 0..120');
  if (typeof m.starter !== 'boolean') err(id, 'starter must be boolean');
  if (!Array.isArray(m.ingredients) || m.ingredients.length < 1) { err(id, 'ingredients required'); continue; }
  let ok = true;
  const seen = new Set<string>();
  for (const ing of m.ingredients) {
    if (!foodById.has(ing.foodId)) { err(id, `unknown foodId ${ing.foodId}`); ok = false; }
    if (seen.has(ing.foodId)) err(id, `duplicate ingredient ${ing.foodId}`);
    seen.add(ing.foodId);
    if (typeof ing.portion !== 'number' || !(ing.portion > 0) || ing.portion > 5 || Math.abs(ing.portion * 4 - Math.round(ing.portion * 4)) > 1e-9) {
      err(id, `${ing.foodId}: portion must be a positive multiple of 0.25 (<= 5)`);
    }
  }
  if (!ok) continue;
  const food = buildRecipeFood(m.id, { name: m.name, servings: 1, ingredients: m.ingredients, mealTypes: m.mealTypes }, m.ingredients.map((g) => foodById.get(g.foodId)!));
  for (const t of m.mealTypes ?? []) {
    const r = KCAL_RANGE[t];
    if (r && (food.kcal < r[0] || food.kcal > r[1])) err(id, `${food.kcal} kcal outside ${t} range ${r[0]}..${r[1]}`);
  }
  built.push({ meal: m, food });
}

const inSlot = (t: MealType) => built.filter((b) => b.meal.mealTypes.includes(t));
if (meals.length < MIN_TOTAL) errors.push(`meals: ${meals.length} total (need >= ${MIN_TOTAL})`);
for (const t of MEAL_SLOTS) {
  const n = inSlot(t).length;
  if (n < MIN_COUNTS[t]) errors.push(`meals: only ${n} ${t} meals (need >= ${MIN_COUNTS[t]})`);
}
for (const d of DIETS) {
  const n = built.filter((b) => b.food.diet.includes(d)).length;
  if (n < MIN_DIET[d]) errors.push(`meals: only ${n} ${d} meals (need >= ${MIN_DIET[d]})`);
  for (const t of MEAL_SLOTS) {
    const k = inSlot(t).filter((b) => b.food.diet.includes(d)).length;
    if (k < MIN_PER_SLOT_DIET) errors.push(`meals: only ${k} ${d} ${t} meals (need >= ${MIN_PER_SLOT_DIET} for a week without repeats)`);
  }
}

const pad = (v: string | number, w: number) => String(v).padStart(w);
const cols = ['all', ...DIETS] as const;
const header = `${'slot'.padEnd(10)}${cols.map((c) => pad(c, 12)).join('')}${pad('starter', 9)}${pad('P>=goal', 9)}`;
console.log(`\nmeals: ${meals.length} (starters: ${meals.filter((m) => m.starter).length})`);
console.log(header);
for (const t of MEAL_SLOTS) {
  const s = inSlot(t);
  const goal = t === 'breakfast' ? 20 : 30;
  console.log(`${t.padEnd(10)}${pad(s.length, 12)}${DIETS.map((d) => pad(s.filter((b) => b.food.diet.includes(d)).length, 12)).join('')}` +
    `${pad(s.filter((b) => b.meal.starter).length, 9)}${pad(s.filter((b) => b.food.protein >= goal).length, 9)}`);
}
console.log(`${'total'.padEnd(10)}${pad(built.length, 12)}${DIETS.map((d) => pad(built.filter((b) => b.food.diet.includes(d)).length, 12)).join('')}` +
  `${pad(built.filter((b) => b.meal.starter).length, 9)}`);
console.log('starter meals by diet:', count(built.filter((b) => b.meal.starter).flatMap((b) => b.food.diet)));
console.log('meal cuisine:', count(meals.map((m) => m.cuisine)));
console.log('meal allergens:', count(built.flatMap((b) => b.food.allergens ?? [])));

if (errors.length) {
  console.error(`\n${errors.length} problem(s):\n` + errors.map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}
console.log('\nOK: catalog and meals are valid.');
