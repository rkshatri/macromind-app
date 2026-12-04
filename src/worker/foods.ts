import type { Allergen, DietTag, Food, MealType } from '../shared/types';
import catalogJson from '../../data/foods.json';
import mealsJson from '../../data/meals.json';
import { rankFoods } from '../core/search';
import { buildRecipeFood } from '../core/recipe';
import type { Env } from './env';

export interface MealDef {
  id: string; name: string; mealTypes: MealType[]; cuisine?: string; prep: number; starter?: boolean;
  ingredients: { foodId: string; portion: number }[];
}

/** Ingredients: used for typed logs, barcode matches and the recipe builder, never planned on their own. */
const INGREDIENTS: Food[] = (catalogJson as Omit<Food, 'source'>[]).map((f) => ({ quality: 'reference' as const, ...f, source: 'catalog' as const }));

/** Whole meals, built from catalog ingredients so their macros come from the ingredients' typical values. */
export function buildMeals(defs: MealDef[], ingredients: Food[]): Food[] {
  return defs.map((m) => ({
    ...buildRecipeFood(m.id, { name: m.name, servings: 1, ingredients: m.ingredients, mealTypes: m.mealTypes }, ingredients),
    serving: '1 plate', grams: null, prep: m.prep, starter: !!m.starter, source: 'catalog' as const, role: 'meal' as const, cuisine: m.cuisine ?? null,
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

const isPlannable = (f: Food) => f.role === 'meal' || f.role === 'snack' || (f.role === 'main' && f.category === 'meal');

/**
 * Local search: the catalog plus the user's own foods and packaged foods others already looked up.
 * Forgiving (typos, plurals, other names). Packaged-food lookups on Open Food Facts are a separate,
 * slower call so these results show instantly.
 */
export async function searchFoods(env: Env, userId: string, q: string, limit = 25, plannable = false): Promise<Food[]> {
  const query = q.trim().toLowerCase().slice(0, 80);
  if (!query) return [];
  const first = query.split(/\s+/)[0].slice(0, 4).replace(/[%_]/g, '');
  const own = await env.DB.prepare(
    `SELECT data FROM foods WHERE (owner_id = ? OR owner_id IS NULL) AND search LIKE ? LIMIT 60`,
  ).bind(userId, `%${first}%`).all<{ data: string }>();
  const keep = (f: Food) => !plannable || isPlannable(f);
  const dbFoods = own.results.map((r) => JSON.parse(r.data) as Food).filter(keep);
  // Your own foods first, then whole meals and snacks, then ingredients.
  const boost = (f: Food) => (f.source === 'user' || f.source === 'recipe' ? 0.12 : 0) + (isPlannable(f) ? 0.03 : 0);
  return rankFoods(query, [...dbFoods, ...CATALOG.filter(keep)], limit, boost);
}

/** Packaged and branded foods from Open Food Facts (only when asked: it's a network call). */
export async function searchPackaged(env: Env, q: string): Promise<Food[]> {
  const query = q.trim().slice(0, 80);
  if (query.length < 3) return [];
  const off = await openFoodFactsSearch(env, query).catch(() => [] as Food[]);
  const ranked = rankFoods(query, off, 8);
  return [...ranked, ...off.filter((f) => !ranked.includes(f))].slice(0, 8);
}

export type Shelf = 'breakfast' | 'main' | 'snack';
/** Snack shelf filters (meals filter by cuisine or "quick"). */
const SNACK_FILTERS: Record<string, (f: Food) => boolean> = {
  protein: (f) => f.protein >= 10,
  fruit: (f) => f.category === 'fruit' || f.category === 'vegetable',
  drink: (f) => f.category === 'drink',
  baked: (f) => f.category === 'grain' || (f.category === 'snack' && f.carbs > f.fat * 2),
  nuts: (f) => f.category === 'fat' || /nut|almond|seed|trail/i.test(f.name),
};

/** Browse the catalog without typing: by shelf, then cuisine / quick / snack type. */
export function browseCatalog(opts: { shelf: Shelf; filter?: string; offset?: number; limit?: number }): { foods: Food[]; total: number; filters: string[] } {
  const inShelf = (f: Food) =>
    opts.shelf === 'snack' ? f.role === 'snack'
      : f.role === 'meal' && (opts.shelf === 'breakfast' ? f.mealTypes.includes('breakfast') : f.mealTypes.some((t) => t === 'lunch' || t === 'dinner'));
  const shelf = CATALOG.filter(inShelf);
  const f = opts.filter;
  const match = !f ? () => true : f === 'quick' ? (x: Food) => x.prep <= 10 : SNACK_FILTERS[f] ?? ((x: Food) => x.cuisine === f);
  // Familiar picks first (onboarding starters), then alphabetical.
  const list = shelf.filter(match).sort((a, b) => Number(!!b.starter) - Number(!!a.starter) || a.name.localeCompare(b.name));
  const cuisines = [...new Set(shelf.map((x) => x.cuisine).filter((c): c is string => !!c))];
  // Most common cuisines first; tiny groups aren't worth a chip.
  const counts = new Map(cuisines.map((c) => [c, shelf.filter((x) => x.cuisine === c).length]));
  const filters = opts.shelf === 'snack'
    ? Object.keys(SNACK_FILTERS)
    : ['quick', ...cuisines.filter((c) => (counts.get(c) ?? 0) >= 4).sort((a, b) => counts.get(b)! - counts.get(a)!)];
  const offset = opts.offset ?? 0, limit = opts.limit ?? 40;
  return { foods: list.slice(offset, offset + limit), total: list.length, filters };
}

/** Foods the user logged recently, newest first (for one-tap repeats). */
export async function recentFoods(env: Env, userId: string, plannable = false, limit = 12): Promise<Food[]> {
  const rows = await env.DB.prepare(
    'SELECT food_id, MAX(created_at) AS t FROM logs WHERE user_id = ? GROUP BY food_id ORDER BY t DESC LIMIT 40',
  ).bind(userId).all<{ food_id: string }>();
  const foods = await getFoods(env, rows.results.map((r) => r.food_id));
  return rows.results.map((r) => foods.get(r.food_id)).filter((f): f is Food => !!f && (!plannable || isPlannable(f))).slice(0, limit);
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

async function offFetch(url: string, ms = 3000): Promise<unknown> {
  const res = await fetch(url, { headers: { 'User-Agent': OFF_UA }, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`OFF ${res.status}`);
  return res.json();
}

/**
 * Packaged foods by name. Open Food Facts' newer search service is much faster than the classic one
 * (which often takes 5+ seconds), so try it first and fall back.
 */
export async function openFoodFactsSearch(env: Env, q: string): Promise<Food[]> {
  let products: OffProduct[] = [];
  try {
    const data = (await offFetch(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=12&fields=${OFF_FIELDS}`, 4000)) as { hits?: OffProduct[] };
    products = data.hits ?? [];
  } catch {
    /* fall back below */
  }
  if (!products.length) {
    const data = (await offFetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&json=1&page_size=12&fields=${OFF_FIELDS}`, 7000)) as { products?: OffProduct[] };
    products = data.products ?? [];
  }
  const foods = products.map(offToFood).filter((f): f is Food => !!f);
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
