import type { Allergen, DietTag, Food, MealType } from '../shared/types';
import catalogJson from '../../data/foods.json';
import mealsJson from '../../data/meals.json';
import { bestMatches } from '../core/parser';
import { buildRecipeFood } from '../core/recipe';
import type { Env } from './env';

export interface MealDef {
  id: string; name: string; mealTypes: MealType[]; cuisine?: string; prep: number; starter?: boolean;
  ingredients: { foodId: string; portion: number }[];
}

/** Ingredients: used for typed logs, barcode matches and the recipe builder, never planned on their own. */
const INGREDIENTS: Food[] = (catalogJson as Omit<Food, 'source'>[]).map((f) => ({ quality: 'reference' as const, ...f, source: 'catalog' as const }));

/** Whole meals, built from catalog ingredients so their macros inherit the ingredients' (mostly USDA-verified) values. */
export function buildMeals(defs: MealDef[], ingredients: Food[]): Food[] {
  return defs.map((m) => ({
    ...buildRecipeFood(m.id, { name: m.name, servings: 1, ingredients: m.ingredients, mealTypes: m.mealTypes }, ingredients),
    serving: '1 plate', grams: null, prep: m.prep, starter: !!m.starter, source: 'catalog' as const, role: 'meal' as const,
    portion: { min: 0.5, max: 2, step: 0.25 },
  }));
}

/** The curated catalog ships inside the Worker bundle: zero DB reads, instant search. */
export const CATALOG: Food[] = [...buildMeals(mealsJson as MealDef[], INGREDIENTS), ...INGREDIENTS];
const CATALOG_BY_ID = new Map(CATALOG.map((f) => [f.id, f]));

export function catalogFood(id: string): Food | undefined {
  return CATALOG_BY_ID.get(id);
}

export function dietOk(f: Food, diet: DietTag[]): boolean {
  return diet.every((d) => f.diet.includes(d));
}

/** Resolve foods by id from catalog + DB (custom / Open Food Facts / AI foods). */
export async function getFoods(env: Env, ids: string[]): Promise<Map<string, Food>> {
  const out = new Map<string, Food>();
  const missing: string[] = [];
  for (const id of new Set(ids)) {
    const c = CATALOG_BY_ID.get(id);
    if (c) out.set(id, c);
    else missing.push(id);
  }
  for (let i = 0; i < missing.length; i += 50) {
    const chunk = missing.slice(i, i + 50);
    const rows = await env.DB.prepare(`SELECT data FROM foods WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all<{ data: string }>();
    for (const r of rows.results) { const f = JSON.parse(r.data) as Food; out.set(f.id, f); }
  }
  return out;
}

export async function userCustomFoods(env: Env, userId: string): Promise<Food[]> {
  const rows = await env.DB.prepare('SELECT data FROM foods WHERE owner_id = ?').bind(userId).all<{ data: string }>();
  return rows.results.map((r) => JSON.parse(r.data) as Food);
}

export async function saveFood(env: Env, food: Food, ownerId: string | null): Promise<void> {
  const search = `${food.name} ${food.brand ?? ''}`.toLowerCase();
  await env.DB.prepare('INSERT OR REPLACE INTO foods (id, owner_id, name, search, barcode, source, starter, data) VALUES (?,?,?,?,?,?,0,?)')
    .bind(food.id, ownerId, food.name, search, food.barcode ?? null, food.source, JSON.stringify(food))
    .run();
}

export async function searchFoods(env: Env, userId: string, q: string, limit = 25, plannable = false): Promise<Food[]> {
  const query = q.trim().toLowerCase().slice(0, 80);
  if (!query) return [];
  const own = await env.DB.prepare(
    `SELECT data FROM foods WHERE (owner_id = ? OR owner_id IS NULL) AND search LIKE ? LIMIT 40`,
  ).bind(userId, `%${query.replace(/[%_]/g, '')}%`).all<{ data: string }>();
  const keep = (f: Food) => !plannable || f.role === 'meal' || f.role === 'snack' || (f.role === 'main' && f.category === 'meal');
  const dbFoods = own.results.map((r) => JSON.parse(r.data) as Food).filter(keep);
  const ranked = bestMatches(query, [...CATALOG.filter(keep), ...dbFoods], undefined, limit).map((m) => m.food);
  // Substring hits the token matcher may have missed (e.g. partial words while typing).
  for (const f of [...CATALOG.filter(keep), ...dbFoods]) {
    if (ranked.length >= limit) break;
    if (!ranked.includes(f) && f.name.toLowerCase().includes(query)) ranked.push(f);
  }
  if (ranked.length < 5 && query.length >= 3) {
    const off = await openFoodFactsSearch(env, query).catch(() => []);
    for (const f of off) if (!ranked.some((r) => r.name.toLowerCase() === f.name.toLowerCase())) ranked.push(f);
  }
  return ranked.slice(0, limit);
}

// ---------- Open Food Facts (free, no key, ODbL) ----------
const OFF_UA = 'MacroMind/0.1 (meal planning app)';

interface OffProduct {
  allergens_tags?: string[]; traces_tags?: string[]; ingredients_text?: string;
  code?: string; product_name?: string; brands?: string; serving_size?: string; serving_quantity?: number | string;
  nutriments?: Record<string, number | string>;
}

export function offToFood(p: OffProduct): Food | null {
  const n = p.nutriments ?? {};
  const num = (k: string) => (n[k] === undefined || n[k] === '' ? NaN : Number(n[k]));
  const name = (p.product_name ?? '').trim();
  if (!name) return null;
  const sq = Number(p.serving_quantity);
  const hasServing = Number.isFinite(sq) && sq > 0 && Number.isFinite(num('energy-kcal_serving'));
  const per = hasServing ? '_serving' : '_100g';
  const kcal = num('energy-kcal' + per);
  if (!Number.isFinite(kcal)) return null;
  const grams = hasServing ? sq : 100;
  const val = (k: string) => { const v = num(k + per); return Number.isFinite(v) ? +v.toFixed(1) : 0; };
  return {
    id: `off-${p.code ?? name.toLowerCase().replace(/\W+/g, '-')}`,
    name: name.slice(0, 80),
    brand: p.brands?.split(',')[0]?.trim() || null,
    category: 'other',
    serving: hasServing ? (p.serving_size ?? `${grams} g`) : '100 g',
    grams,
    kcal: Math.round(kcal), protein: val('proteins'), carbs: val('carbohydrates'), fat: val('fat'), fiber: val('fiber'),
    mealTypes: ['breakfast', 'lunch', 'dinner', 'snack'],
    role: 'snack', prep: 0, diet: [],
    portion: { min: 0.5, max: 3, step: 0.5 },
    source: 'openfoodfacts', barcode: p.code ?? null,
    allergens: offAllergens(p),
    quality: 'label',
    nutrients: {
      sodium_mg: Number.isFinite(num('sodium' + per)) ? Math.round(num('sodium' + per) * 1000) : null,
      sugar_g: Number.isFinite(num('sugars' + per)) ? val('sugars') : null,
      satfat_g: Number.isFinite(num('saturated-fat' + per)) ? val('saturated-fat') : null,
      potassium_mg: Number.isFinite(num('potassium' + per)) ? Math.round(num('potassium' + per) * 1000) : null,
      calcium_mg: Number.isFinite(num('calcium' + per)) ? Math.round(num('calcium' + per) * 1000) : null,
      iron_mg: Number.isFinite(num('iron' + per)) ? +(num('iron' + per) * 1000).toFixed(1) : null,
    },
  };
}

const OFF_ALLERGEN: Record<string, Allergen> = {
  'en:peanuts': 'peanut', 'en:nuts': 'tree_nut', 'en:milk': 'dairy', 'en:eggs': 'egg', 'en:soybeans': 'soy',
  'en:gluten': 'wheat', 'en:fish': 'fish', 'en:crustaceans': 'shellfish', 'en:molluscs': 'shellfish', 'en:sesame-seeds': 'sesame',
};
/** Known allergens incl. "may contain" traces. Unknown (no ingredient data) → null, which is unsafe for allergic users. */
function offAllergens(p: OffProduct): Allergen[] | null {
  const tags = [...(p.allergens_tags ?? []), ...(p.traces_tags ?? [])];
  if (!tags.length && !p.ingredients_text) return null;
  return [...new Set(tags.map((t) => OFF_ALLERGEN[t]).filter((a): a is Allergen => !!a))];
}

const OFF_FIELDS = 'code,product_name,brands,serving_size,serving_quantity,nutriments,allergens_tags,traces_tags,ingredients_text';

async function offFetch(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { 'User-Agent': OFF_UA }, signal: AbortSignal.timeout(3000) });
  if (!res.ok) throw new Error(`OFF ${res.status}`);
  return res.json();
}

export async function openFoodFactsSearch(env: Env, q: string): Promise<Food[]> {
  const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&json=1&page_size=8&fields=${OFF_FIELDS}`;
  const data = (await offFetch(url)) as { products?: OffProduct[] };
  const foods = (data.products ?? []).map(offToFood).filter((f): f is Food => !!f);
  await Promise.all(foods.map((f) => saveFood(env, f, null).catch(() => undefined)));
  return foods;
}

export async function barcodeLookup(env: Env, code: string): Promise<Food | null> {
  const hit = await env.DB.prepare('SELECT data FROM foods WHERE barcode = ? LIMIT 1').bind(code).first<{ data: string }>();
  if (hit) return JSON.parse(hit.data) as Food;
  const catalogHit = CATALOG.find((f) => f.barcode === code);
  if (catalogHit) return catalogHit;
  try {
    const data = (await offFetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`)) as { status?: number; product?: OffProduct };
    if (!data.product) return null;
    const food = offToFood({ ...data.product, code });
    if (food) await saveFood(env, food, null);
    return food;
  } catch {
    return null;
  }
}
