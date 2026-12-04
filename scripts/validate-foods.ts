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
 * Provenance: quality is 'reference' (usda = SR Legacy/Foundation description string) or
 * 'recipe_estimate' (usda = null). Nutrients: object with NUTRIENT_KEYS, each a number >= 0 or null,
 * satfat <= fat + 0.5 and sugar <= carbs + 0.5.
 * Alcoholic drinks are exempt from the energy check (alcohol supplies ~7 kcal/g).
 */
import foodsJson from '../data/foods.json';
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
  if ((f.quality === 'reference' || f.quality === 'usda_verified') && (typeof f.usda !== 'string' || f.usda.trim().length < 3)) err(id, 'reference foods need a usda description');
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

// Onboarding coverage: vegetarians and vegans need enough starter foods, including protein anchors.
const starters = foods.filter((f) => f.starter);
for (const d of ['vegetarian', 'vegan'] as const) {
  const s = starters.filter((f) => f.diet.includes(d));
  const proteinMains = s.filter((f) => f.role === 'main' && f.protein >= 10);
  if (s.length < 15) errors.push(`starters: only ${s.length} ${d} starters (need >= 15)`);
  if (proteinMains.length < 5) errors.push(`starters: only ${proteinMains.length} ${d} high-protein mains`);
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

if (errors.length) {
  console.error(`\n${errors.length} problem(s):\n` + errors.map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}
console.log('\nOK: catalog is valid.');
