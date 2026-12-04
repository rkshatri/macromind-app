import { Hono } from 'hono';
import { z } from 'zod';
import { ALLERGENS, CONSENT_VERSION, type Food, type Me, type ProfileInput, type Schedule } from '../shared/types';
import { isDate, isHHMM, toMin, snap } from '../core/util';
import { itemMacros, type ItemRef } from '../core/planner';
import type { Signal } from '../core/learner';
import { type AppEnv, HttpError } from './env';
import { createSession, createUser, endSession, normalizeCode, randomId, recoveryCode, requireUser, sha256, userFromCookie } from './auth';
import { barcodeLookup, browseCatalog, CATALOG, getFoods, recentFoods, saveFood, searchFoods, searchPackaged, type Shelf } from './foods';
import { getProfile, getSchedule, myFoods, myFoodStatuses, recordEvent, recordSignals, recordTiming, saveProfile, saveSchedule, setFoodStatus, type SignalInput } from './userdata';
import { applyTopUp, getOrCreatePlan, hydrate, loadRows, mealAlternatives, mealRow, replan, slotForTime } from './plan';
import { estimateDish, parseLog } from './parse';
import { getGoal, getProgress, refreshAdaptive } from './progress';
import { adminMetrics, eventsCsv } from './admin';
import { buildRecipeFood } from '../core/recipe';
import { eveningMessage, getReminders, localNow, morningMessage, pushConfigured, runReminders, saveReminders, saveSubscription, validEndpoint, validTimeZone } from './push';

const app = new Hono<AppEnv>().basePath('/api');

// ---------- cross-cutting ----------
app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message, detail: err.detail }, err.status as 400);
  if (err instanceof z.ZodError) return c.json({ error: 'Invalid input', detail: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }, 400);
  console.error(err);
  return c.json({ error: 'Something went wrong' }, 500);
});

app.use('*', async (c, next) => {
  // CSRF defense: state-changing requests must be JSON (cross-site forms can't send that without CORS preflight).
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && c.req.header('content-length') !== '0') {
    const ct = c.req.header('content-type') ?? '';
    if (c.req.raw.body && !ct.includes('application/json')) throw new HttpError(415, 'Expected JSON');
  }
  const len = Number(c.req.header('content-length') ?? 0);
  if (len > 64 * 1024) throw new HttpError(413, 'Request too large');
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

const body = async <T extends z.ZodType>(c: { req: { json: () => Promise<unknown> } }, schema: T): Promise<z.infer<T>> => {
  let raw: unknown = {};
  try { raw = await c.req.json(); } catch { raw = {}; }
  return schema.parse(raw);
};

const hhmm = z.string().refine(isHHMM, 'expected HH:MM');
const date = z.string().refine(isDate, 'expected YYYY-MM-DD');
const optNow = z.string().refine(isHHMM).optional();

app.get('/health', (c) => c.json({ ok: true }));

// ---------- session / me ----------
async function me(c: Parameters<typeof requireUser>[0], userId: string): Promise<Me> {
  const [user, profile, schedule, foods] = await Promise.all([
    c.env.DB.prepare('SELECT id, created_at, email, recovery_hash, consent_version, consent_at FROM users WHERE id = ?').bind(userId).first<{ id: string; created_at: string; email: string | null; recovery_hash: string | null; consent_version: string | null; consent_at: string | null }>(),
    getProfile(c.env, userId), getSchedule(c.env, userId), myFoodStatuses(c.env, userId),
  ]);
  const myFoodCount = [...foods.values()].filter((s) => s === 'keep').length;
  return {
    user: { id: userId, createdAt: user?.created_at ?? '', hasRecovery: !!user?.recovery_hash, email: user?.email ?? null },
    profile, schedule, myFoodCount,
    onboarded: !!profile && !!schedule && myFoodCount > 0,
    consent: user?.consent_version && user.consent_at ? { version: user.consent_version, at: user.consent_at } : null,
  };
}

app.post('/session', async (c) => {
  let userId = await userFromCookie(c);
  if (!userId) {
    userId = await createUser(c.env);
    await createSession(c, userId);
    await recordEvent(c.env, userId, 'signup', { ref: c.req.header('referer')?.slice(0, 200) ?? null });
  }
  return c.json(await me(c, userId));
});

app.use('/*', async (c, next) => {
  const open = ['/api/session', '/api/health', '/api/account/restore', '/api/feedback'];
  if (open.includes(c.req.path) || c.req.path.startsWith('/api/admin')) return next();
  return requireUser(c, next);
});

app.get('/me', async (c) => c.json(await me(c, c.var.userId)));

// ---------- profile / schedule ----------
const macros = z.object({ kcal: z.number().min(800).max(8000), protein: z.number().min(0).max(500), carbs: z.number().min(0).max(1200), fat: z.number().min(0).max(400) });
const profileSchema = z.object({
  sex: z.enum(['male', 'female', 'unspecified']),
  birthYear: z.number().int().min(1920).refine((y) => y <= new Date().getUTCFullYear() - 18, 'MacroMind is for adults 18 and over'),
  heightCm: z.number().min(120).max(250),
  weightKg: z.number().min(30).max(350),
  activity: z.enum(['sedentary', 'light', 'moderate', 'active', 'very_active']),
  goal: z.enum(['lose', 'maintain', 'gain']),
  rate: z.number().min(0).max(0.01),
  diet: z.array(z.enum(['vegetarian', 'vegan', 'gluten_free', 'dairy_free', 'pescatarian'])).max(5),
  units: z.enum(['metric', 'imperial']),
  mealsPerDay: z.union([z.literal(3), z.literal(4), z.literal(5)]),
  manualTargets: macros.nullable().optional(),
  allergies: z.array(z.enum(ALLERGENS as [string, ...string[]])).max(9).default([]),
  health: z.object({ pregnant: z.boolean(), kidney: z.boolean(), diabetes: z.boolean(), eatingDisorder: z.boolean() })
    .default({ pregnant: false, kidney: false, diabetes: false, eatingDisorder: false }),
  hideNumbers: z.boolean().nullable().optional(),
  variety: z.enum(['varied', 'same']).optional(),
  goalWeightKg: z.number().min(30).max(350).nullable().optional(),
});

app.post('/consent', async (c) => {
  const { version } = await body(c, z.object({ version: z.literal(CONSENT_VERSION) }));
  await c.env.DB.prepare("UPDATE users SET consent_version = ?, consent_at = datetime('now') WHERE id = ?").bind(version, c.var.userId).run();
  await recordEvent(c.env, c.var.userId, 'consent', { version });
  return c.json(await me(c, c.var.userId));
});

app.put('/profile', async (c) => {
  const consent = await c.env.DB.prepare('SELECT consent_version FROM users WHERE id = ?').bind(c.var.userId).first<{ consent_version: string | null }>();
  if (!consent?.consent_version) throw new HttpError(403, 'Please accept the Terms and health-data consent first');
  const input = (await body(c, profileSchema)) as ProfileInput;
  const profile = await saveProfile(c.env, c.var.userId, input);
  await recordEvent(c.env, c.var.userId, 'profile_saved', { goal: input.goal, manual: !!input.manualTargets });
  return c.json(profile);
});

const block = z.object({ start: hhmm, end: hhmm, kind: z.enum(['work', 'workout', 'busy']), label: z.string().max(40).optional(), intensity: z.enum(['light', 'moderate', 'hard']).optional() });
const daySchedule = z.object({ wake: hhmm, sleep: hhmm, blocks: z.array(block).max(8) });
const scheduleSchema = z.object({ default: daySchedule, weekdays: z.record(z.string().regex(/^[0-6]$/), daySchedule).default({}) });

app.put('/schedule', async (c) => {
  const s = (await body(c, scheduleSchema)) as Schedule;
  await saveSchedule(c.env, c.var.userId, s);
  return c.json(s);
});

// ---------- foods ----------
app.get('/foods/starter', (c) => c.json({ foods: CATALOG.filter((f) => f.starter) }));

app.get('/foods/search', async (c) => {
  const q = c.req.query('q') ?? '';
  return c.json({ foods: await searchFoods(c.env, c.var.userId, q, 25, c.req.query('kind') === 'plannable') });
});

app.get('/foods/packaged', async (c) => c.json({ foods: await searchPackaged(c.env, c.req.query('q') ?? '') }));

app.get('/foods/browse', (c) => {
  const shelf = c.req.query('shelf') as Shelf;
  if (!['breakfast', 'main', 'snack'].includes(shelf)) throw new HttpError(400, 'shelf must be breakfast, main or snack');
  const filter = (c.req.query('filter') || '').slice(0, 30) || undefined;
  const offset = Math.max(0, Math.min(2000, Number(c.req.query('offset') ?? 0) || 0));
  return c.json(browseCatalog({ shelf, filter, offset }));
});

app.get('/foods/recent', async (c) => c.json({ foods: await recentFoods(c.env, c.var.userId, c.req.query('kind') === 'plannable') }));

app.get('/foods/barcode/:code', async (c) => {
  const code = c.req.param('code');
  if (!/^\d{6,14}$/.test(code)) throw new HttpError(400, 'Barcodes are 6–14 digits');
  return c.json({ food: await barcodeLookup(c.env, code) });
});

const customFood = z.object({
  name: z.string().trim().min(1).max(80),
  brand: z.string().trim().max(60).nullable().optional(),
  serving: z.string().trim().min(1).max(60),
  grams: z.number().min(0).max(5000).nullable().optional(),
  kcal: z.number().min(0).max(5000), protein: z.number().min(0).max(500), carbs: z.number().min(0).max(1000), fat: z.number().min(0).max(500),
  fiber: z.number().min(0).max(200).nullable().optional(),
  mealTypes: z.array(z.enum(['breakfast', 'lunch', 'dinner', 'snack'])).min(1).max(4).default(['breakfast', 'lunch', 'dinner', 'snack']),
  // 'main'/'side' come from older clients: anything eaten as a meal is a whole meal now.
  role: z.enum(['meal', 'snack', 'main', 'side']).default('meal').transform((r) => (r === 'snack' ? 'snack' : 'meal') as 'meal' | 'snack'),
  prep: z.number().int().min(0).max(240).default(5),
  category: z.enum(['protein', 'grain', 'dairy', 'fruit', 'vegetable', 'snack', 'meal', 'drink', 'fat', 'legume', 'other']).optional(),
  barcode: z.string().regex(/^\d{6,14}$/).nullable().optional(),
  /** Numbers came from "describe your dish" (an AI-assisted estimate), not a label. */
  estimated: z.boolean().optional(),
});

app.post('/foods', async (c) => {
  const { estimated, ...input } = await body(c, customFood);
  const food: Food = {
    ...input, category: input.category ?? (input.role === 'meal' ? 'meal' : 'snack'), id: 'c_' + randomId(10), brand: input.brand ?? null, grams: input.grams ?? null, fiber: input.fiber ?? null,
    diet: [], portion: { min: 0.5, max: 2, step: 0.25 }, source: estimated ? 'ai' : 'user', barcode: input.barcode ?? null, quality: estimated ? 'ai_estimate' : 'user', allergens: null,
  };
  await saveFood(c.env, food, c.var.userId);
  await setFoodStatus(c.env, c.var.userId, food.id, 'keep');
  return c.json({ food });
});

/**
 * Make a found food (packaged, scanned, or any catalog food) one of the user's own, eaten the way they
 * say: as breakfast/lunch/dinner (a whole meal the planner can use) or as a snack. Label data,
 * allergens and barcode carry over.
 */
app.post('/foods/:id/adopt', async (c) => {
  const input = await body(c, z.object({ mealTypes: z.array(z.enum(['breakfast', 'lunch', 'dinner', 'snack'])).min(1).max(4) }));
  const src = (await getFoods(c.env, [c.req.param('id')])).get(c.req.param('id'));
  if (!src) throw new HttpError(404, 'Food not found');
  const asMeal = input.mealTypes.some((t) => t !== 'snack');
  const food: Food = {
    ...src,
    id: 'c_' + randomId(10),
    role: asMeal ? 'meal' : 'snack',
    category: asMeal ? 'meal' : src.category,
    mealTypes: asMeal ? input.mealTypes.filter((t) => t !== 'snack') : ['snack'],
    source: 'user',
    portion: asMeal ? { min: 0.5, max: 2, step: 0.25 } : src.portion,
    starter: false,
  };
  await saveFood(c.env, food, c.var.userId);
  await setFoodStatus(c.env, c.var.userId, food.id, 'keep');
  await recordEvent(c.env, c.var.userId, 'food_adopted', { from: src.source, asMeal });
  return c.json({ food });
});

const recipeSchema = z.object({
  name: z.string().trim().min(1).max(80),
  servings: z.number().min(1).max(50),
  cookedGrams: z.number().min(1).max(20000).nullable().optional(),
  ingredients: z.array(z.object({ foodId: z.string().max(80), portion: z.number().min(0.05).max(100) })).min(1).max(40),
  mealTypes: z.array(z.enum(['breakfast', 'lunch', 'dinner', 'snack'])).max(4).optional(),
});

async function saveRecipe(c: { env: AppEnv['Bindings']; var: { userId: string } }, id: string, input: z.infer<typeof recipeSchema>) {
  const foods = await getFoods(c.env, input.ingredients.map((i) => i.foodId));
  if (input.ingredients.some((i) => !foods.has(i.foodId))) throw new HttpError(400, 'Unknown ingredient');
  if (input.ingredients.some((i) => foods.get(i.foodId)!.source === 'recipe')) throw new HttpError(400, 'Recipes can\'t contain other recipes yet');
  const food = buildRecipeFood(id, input, [...foods.values()]);
  await saveFood(c.env, food, c.var.userId);
  await setFoodStatus(c.env, c.var.userId, food.id, 'keep');
  return food;
}

app.post('/recipes', async (c) => {
  const food = await saveRecipe(c, 'r_' + randomId(10), await body(c, recipeSchema));
  await recordEvent(c.env, c.var.userId, 'recipe_created', { ingredients: food.recipe?.ingredients.length });
  return c.json({ food });
});

app.put('/recipes/:id', async (c) => {
  const id = c.req.param('id');
  const own = await c.env.DB.prepare("SELECT 1 FROM foods WHERE id = ? AND owner_id = ? AND source = 'recipe'").bind(id, c.var.userId).first();
  if (!own) throw new HttpError(404, 'Recipe not found');
  return c.json({ food: await saveRecipe(c, id, await body(c, recipeSchema)) });
});

app.post('/events/open', async (c) => {
  const { src } = await body(c, z.object({ src: z.enum(['push']) }));
  await recordEvent(c.env, c.var.userId, 'open', { src });
  return c.json({ ok: true });
});

app.get('/my-foods', async (c) => c.json({ foods: await myFoods(c.env, c.var.userId) }));

app.put('/my-foods', async (c) => {
  const { keep } = await body(c, z.object({ keep: z.array(z.string().max(80)).max(500) }));
  const known = await getFoods(c.env, keep);
  const ids = keep.filter((id) => known.has(id));
  if (ids.length) {
    await c.env.DB.batch(ids.map((id) => c.env.DB.prepare("INSERT INTO user_foods (user_id, food_id, status) VALUES (?,?,'keep') ON CONFLICT(user_id, food_id) DO UPDATE SET status='keep'").bind(c.var.userId, id)));
    await recordSignals(c.env, c.var.userId, ids.map((id) => ({ foodId: id, slot: 'snack' as const, signal: 'added' as Signal }))).catch(() => undefined);
  }
  return c.json({ ok: true });
});

app.put('/my-foods/:foodId', async (c) => {
  const { status } = await body(c, z.object({ status: z.enum(['keep', 'ban']).nullable() }));
  const foodId = c.req.param('foodId');
  if (!(await getFoods(c.env, [foodId])).has(foodId)) throw new HttpError(404, 'Food not found');
  await setFoodStatus(c.env, c.var.userId, foodId, status);
  if (status === 'ban') await recordSignals(c.env, c.var.userId, [{ foodId, slot: 'snack', signal: 'never' }]);
  return c.json({ ok: true });
});

// ---------- plan ----------
app.get('/plan', async (c) => {
  const d = c.req.query('date') ?? '';
  if (!isDate(d)) throw new HttpError(400, 'date must be YYYY-MM-DD');
  let now = c.req.query('now');
  const today = c.req.query('today');
  // Viewing a past day: every planned meal is in the past.
  const past = !!today && isDate(today) && d < today;
  if (past) now = '23:59';
  // A day still to come: the whole day is ahead.
  if (today && isDate(today) && d > today) now = '00:00';
  // Never invent a plan for a day that's already over: there'd be nothing real to confirm.
  return c.json(await getOrCreatePlan(c.env, c.var.userId, d, now && isHHMM(now) ? now : undefined, { generate: !past }));
});

app.post('/plan/regenerate', async (c) => {
  const { date: d, now } = await body(c, z.object({ date, now: optNow }));
  const rows = await loadRows(c.env, c.var.userId, d);
  if (!rows.plan) return c.json(await getOrCreatePlan(c.env, c.var.userId, d, now));
  await c.env.DB.prepare('UPDATE plans SET seed = seed + 1 WHERE id = ?').bind(rows.plan.id).run();
  const notice = await replan(c.env, c.var.userId, d, { now, sticky: false, unlock: true, seedSuffix: String(rows.plan.seed + 1) });
  await recordEvent(c.env, c.var.userId, 'regenerate', { date: d });
  return c.json(await hydrate(c.env, c.var.userId, d, undefined, now, notice));
});

// One-tap fix for a plan that can't reach the targets: a bigger plate, or an extra snack.
app.post('/plan/topup', async (c) => {
  const input = await body(c, z.object({ date, now: hhmm, kind: z.enum(['bigger', 'snack']) }));
  await applyTopUp(c.env, c.var.userId, input.date, input.now, input.kind);
  await recordEvent(c.env, c.var.userId, 'topup', { date: input.date, kind: input.kind });
  return c.json(await hydrate(c.env, c.var.userId, input.date, undefined, input.now));
});

// One tap at the end of the day: everything still planned in the past was eaten as planned.
app.post('/plan/confirm', async (c) => {
  const input = await body(c, z.object({ date, now: optNow, today: date.optional() }));
  const userId = c.var.userId;
  if (input.today && input.date < input.today) input.now = '23:59';
  const rows = await loadRows(c.env, userId, input.date);
  const cutoff = input.now ? toMin(input.now) : 24 * 60;
  const pending = rows.meals.filter((m) => m.status === 'planned' && toMin(m.time) < cutoff);
  const foods = await getFoods(c.env, pending.flatMap((m) => (JSON.parse(m.items) as ItemRef[]).map((i) => i.foodId)));
  const stmts: D1PreparedStatement[] = [];
  const signals: SignalInput[] = [];
  for (const m of pending) {
    for (const it of JSON.parse(m.items) as ItemRef[]) {
      const f = foods.get(it.foodId);
      if (!f) continue;
      const mac = itemMacros(f, it.portion);
      stmts.push(c.env.DB.prepare('INSERT INTO logs (id, user_id, date, time, food_id, portion, kcal, protein, carbs, fat, name, serving, source, meal_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind('l_' + randomId(10), userId, input.date, m.time, f.id, it.portion, mac.kcal, mac.protein, mac.carbs, mac.fat, f.name, f.serving, 'plan', m.id));
      signals.push({ foodId: f.id, slot: m.kind, signal: 'confirmed' });
    }
    stmts.push(c.env.DB.prepare("UPDATE plan_meals SET status = 'eaten', updated_at = datetime('now') WHERE id = ?").bind(m.id));
  }
  if (stmts.length) await c.env.DB.batch(stmts);
  await recordSignals(c.env, userId, signals);
  await recordEvent(c.env, userId, 'confirm_all', { date: input.date, meals: pending.length });
  return c.json(await hydrate(c.env, userId, input.date, undefined, input.now));
});

function nowOr(now: string | undefined, fallback: string) { return now && isHHMM(now) ? now : fallback; }

app.post('/meals/:id/eat', async (c) => {
  const input = await body(c, z.object({ portions: z.record(z.string(), z.number().min(0).max(20)).optional(), time: hhmm.optional(), now: optNow, estimated: z.boolean().optional() }));
  const meal = await mealRow(c.env, c.var.userId, c.req.param('id'));
  if (meal.status === 'eaten') return c.json(await hydrate(c.env, c.var.userId, meal.date, undefined, input.now));
  const items = JSON.parse(meal.items) as ItemRef[];
  const foods = await getFoods(c.env, items.map((i) => i.foodId));
  const time = input.time ?? meal.time;
  const signals: SignalInput[] = [];
  const logStmts: D1PreparedStatement[] = [];
  let changed = false;
  for (const it of items) {
    const f = foods.get(it.foodId);
    if (!f) continue;
    const actual = input.portions?.[it.foodId] ?? it.portion;
    if (Math.abs(actual - it.portion) > 1e-6) changed = true;
    if (actual > 0) {
      const m = itemMacros(f, actual);
      logStmts.push(c.env.DB.prepare('INSERT INTO logs (id, user_id, date, time, food_id, portion, kcal, protein, carbs, fat, name, serving, source, meal_id, estimated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind('l_' + randomId(10), c.var.userId, meal.date, time, f.id, actual, m.kcal, m.protein, m.carbs, m.fat, f.name, f.serving, 'plan', meal.id, input.estimated ? 1 : 0));
    }
    // Eyeballed amounts still count as "ate", but don't teach the portion model.
    signals.push({ foodId: f.id, slot: meal.kind, signal: actual <= 0 ? 'skip' : Math.abs(actual - it.portion) > 1e-6 ? 'ate_adjusted' : 'ate', portion: input.estimated ? undefined : { suggested: it.portion, actual } });
  }
  logStmts.push(c.env.DB.prepare("UPDATE plan_meals SET status = 'eaten', updated_at = datetime('now') WHERE id = ?").bind(meal.id));
  await c.env.DB.batch(logStmts);
  await recordSignals(c.env, c.var.userId, signals);
  // Learn when they actually eat: the tap time (people tap right after eating).
  if (input.now) await recordTiming(c.env, c.var.userId, meal.kind, toMin(input.now));
  const notice = changed ? await replan(c.env, c.var.userId, meal.date, { now: input.now }) : null;
  return c.json(await hydrate(c.env, c.var.userId, meal.date, undefined, input.now, notice));
});

app.post('/meals/:id/skip', async (c) => {
  const { now } = await body(c, z.object({ now: optNow }));
  const meal = await mealRow(c.env, c.var.userId, c.req.param('id'));
  await c.env.DB.prepare("UPDATE plan_meals SET status = 'skipped', updated_at = datetime('now') WHERE id = ?").bind(meal.id).run();
  await recordSignals(c.env, c.var.userId, (JSON.parse(meal.items) as ItemRef[]).map((i) => ({ foodId: i.foodId, slot: meal.kind, signal: 'skip' as Signal })));
  const notice = await replan(c.env, c.var.userId, meal.date, { now });
  return c.json(await hydrate(c.env, c.var.userId, meal.date, undefined, now, notice));
});

app.post('/meals/:id/undo', async (c) => {
  const { now } = await body(c, z.object({ now: optNow }));
  const meal = await mealRow(c.env, c.var.userId, c.req.param('id'));
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM logs WHERE meal_id = ? AND user_id = ? AND source = ?').bind(meal.id, c.var.userId, 'plan'),
    c.env.DB.prepare("UPDATE plan_meals SET status = 'planned', updated_at = datetime('now') WHERE id = ?").bind(meal.id),
  ]);
  await recordEvent(c.env, c.var.userId, 'undo', { mealId: meal.id, from: meal.status });
  const notice = await replan(c.env, c.var.userId, meal.date, { now, fixed: new Set([meal.id]) });
  return c.json(await hydrate(c.env, c.var.userId, meal.date, undefined, now, notice));
});

app.get('/meals/:id/alternatives', async (c) => c.json({ options: await mealAlternatives(c.env, c.var.userId, c.req.param('id')) }));

const itemsSchema = z.array(z.object({ foodId: z.string().max(80), portion: z.number().min(0.1).max(20), estimated: z.boolean().optional() })).min(1).max(6);

app.post('/meals/:id/swap', async (c) => {
  const input = await body(c, z.object({ items: itemsSchema, now: optNow }));
  const meal = await mealRow(c.env, c.var.userId, c.req.param('id'));
  const foods = await getFoods(c.env, input.items.map((i) => i.foodId));
  if (input.items.some((i) => !foods.has(i.foodId))) throw new HttpError(400, 'Unknown food in swap');
  const old = JSON.parse(meal.items) as ItemRef[];
  const newIds = new Set(input.items.map((i) => i.foodId));
  const oldIds = new Set(old.map((i) => i.foodId));
  const signals: SignalInput[] = [
    ...old.filter((i) => !newIds.has(i.foodId)).map((i) => ({ foodId: i.foodId, slot: meal.kind, signal: 'swap_out' as Signal })),
    ...input.items.filter((i) => !oldIds.has(i.foodId)).map((i) => ({ foodId: i.foodId, slot: meal.kind, signal: 'swap_in' as Signal })),
  ];
  const items = input.items.map((i) => { const f = foods.get(i.foodId)!; return { foodId: i.foodId, portion: snap(i.portion, 0.25, 0.25, 20) || f.portion.min }; });
  await c.env.DB.prepare("UPDATE plan_meals SET items = ?, status = 'planned', why = ?, updated_at = datetime('now') WHERE id = ?")
    .bind(JSON.stringify(items), 'Your pick.', meal.id).run();
  await recordSignals(c.env, c.var.userId, signals);
  const notice = await replan(c.env, c.var.userId, meal.date, { now: input.now, fixed: new Set([meal.id]) });
  return c.json(await hydrate(c.env, c.var.userId, meal.date, undefined, input.now, notice));
});

app.post('/meals/:id/dislike', async (c) => {
  const input = await body(c, z.object({ foodId: z.string().max(80), never: z.boolean().optional(), now: optNow }));
  const meal = await mealRow(c.env, c.var.userId, c.req.param('id'));
  if (input.never) await setFoodStatus(c.env, c.var.userId, input.foodId, 'ban');
  else {
    const ex = new Set(JSON.parse(meal.excluded) as string[]);
    ex.add(input.foodId);
    await c.env.DB.prepare('UPDATE plans SET excluded = ? WHERE id = ?').bind(JSON.stringify([...ex]), meal.plan_id).run();
  }
  await recordSignals(c.env, c.var.userId, [{ foodId: input.foodId, slot: meal.kind, signal: input.never ? 'never' : 'dislike' }]);
  // Re-plan this meal (others stay put unless the day needs rebalancing).
  const notice = await replan(c.env, c.var.userId, meal.date, { now: undefined, fixed: new Set(await otherPlannedIds(c, meal.plan_id, meal.id)), force: new Set([meal.id]) });
  return c.json(await hydrate(c.env, c.var.userId, meal.date, undefined, input.now, notice));
});

async function otherPlannedIds(c: { env: AppEnv['Bindings'] }, planId: string, exceptId: string): Promise<string[]> {
  const rows = await c.env.DB.prepare("SELECT id FROM plan_meals WHERE plan_id = ? AND id != ? AND status = 'planned'").bind(planId, exceptId).all<{ id: string }>();
  return rows.results.map((r) => r.id);
}

// ---------- meal prep pins ----------
app.post('/meals/:id/pin', async (c) => {
  const { now } = await body(c, z.object({ now: optNow }));
  const meal = await mealRow(c.env, c.var.userId, c.req.param('id'));
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO pins (user_id, slot_kind, items) VALUES (?,?,?) ON CONFLICT(user_id, slot_kind) DO UPDATE SET items = excluded.items')
      .bind(c.var.userId, meal.kind, meal.items),
    c.env.DB.prepare("UPDATE plan_meals SET meta = json_set(COALESCE(meta, '{}'), '$.pinned', json('true')) WHERE id = ?").bind(meal.id),
  ]);
  await recordSignals(c.env, c.var.userId, (JSON.parse(meal.items) as ItemRef[]).map((i) => ({ foodId: i.foodId, slot: meal.kind, signal: 'swap_in' as Signal })));
  await recordEvent(c.env, c.var.userId, 'pin', { kind: meal.kind });
  return c.json(await hydrate(c.env, c.var.userId, meal.date, undefined, now));
});

app.post('/meals/:id/unpin', async (c) => {
  const { now } = await body(c, z.object({ now: optNow }));
  const meal = await mealRow(c.env, c.var.userId, c.req.param('id'));
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM pins WHERE user_id = ? AND slot_kind = ?').bind(c.var.userId, meal.kind),
    c.env.DB.prepare("UPDATE plan_meals SET meta = json_set(COALESCE(meta, '{}'), '$.pinned', json('false')) WHERE id = ?").bind(meal.id),
  ]);
  await recordEvent(c.env, c.var.userId, 'unpin', { kind: meal.kind });
  return c.json(await hydrate(c.env, c.var.userId, meal.date, undefined, now));
});

// ---------- reminders (web push) ----------
app.get('/push/key', (c) => c.json({ publicKey: pushConfigured(c.env) ? c.env.VAPID_PUBLIC_KEY! : null }));

app.put('/push/subscription', async (c) => {
  const { subscription } = await body(c, z.object({
    subscription: z.object({ endpoint: z.string().url().max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }),
  }));
  if (!validEndpoint(subscription.endpoint, c.env)) throw new HttpError(400, 'Unsupported push service');
  await saveSubscription(c.env, c.var.userId, subscription);
  await recordEvent(c.env, c.var.userId, 'push_subscribed');
  return c.json({ ok: true });
});

app.delete('/push/subscription', async (c) => {
  const { endpoint } = await body(c, z.object({ endpoint: z.string().max(1000) }));
  await c.env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?').bind(endpoint, c.var.userId).run();
  return c.json({ ok: true });
});

app.get('/reminders', async (c) => c.json(await getReminders(c.env, c.var.userId)));

app.put('/reminders', async (c) => {
  const input = await body(c, z.object({ tz: z.string().max(64).refine(validTimeZone, 'unknown timezone'), morning: hhmm.nullable(), evening: hhmm.nullable() }));
  await saveReminders(c.env, c.var.userId, input);
  return c.json(await getReminders(c.env, c.var.userId));
});

// The service worker calls this when an (empty) push arrives.
app.get('/push/message', async (c) => {
  const userId = c.var.userId;
  const r = await c.env.DB.prepare('SELECT tz, last_kind FROM reminders WHERE user_id = ?').bind(userId).first<{ tz: string; last_kind: string | null }>();
  const { date, time } = localNow(r?.tz ?? 'UTC');
  const profile = await getProfile(c.env, userId);
  if (!profile) return c.json({ title: 'MacroMind', body: 'Finish setting up to get your first plan.', url: '/start', tag: 'mm' });
  const plan = await getOrCreatePlan(c.env, userId, date, time);
  if (r?.last_kind === 'evening' && plan.pendingConfirm > 0) return c.json(eveningMessage(plan.pendingConfirm));
  const upcoming = plan.meals.filter((m) => m.status === 'planned' && m.time >= time);
  return c.json(morningMessage(upcoming.length ? upcoming : plan.meals, plan.projected.protein, profile.safety.hideNumbers));
});

// ---------- logging ----------
app.post('/dishes/estimate', async (c) => {
  const { text } = await body(c, z.object({ text: z.string().trim().min(2).max(300) }));
  const est = await estimateDish(c.env, text);
  await recordEvent(c.env, c.var.userId, 'dish_estimated', { parts: est.parts.length, grounded: est.grounded });
  return c.json(est);
});

app.post('/log/parse', async (c) => {
  const { text } = await body(c, z.object({ text: z.string().trim().min(1).max(500) }));
  return c.json({ items: await parseLog(c.env, c.var.userId, text) });
});

app.post('/log', async (c) => {
  const input = await body(c, z.object({ date, time: hhmm, items: itemsSchema.max(12), now: optNow }));
  const userId = c.var.userId;
  const foods = await getFoods(c.env, input.items.map((i) => i.foodId));
  if (input.items.some((i) => !foods.has(i.foodId))) throw new HttpError(400, 'Unknown food');
  const rows = await loadRows(c.env, userId, input.date);
  const slot = slotForTime(rows.meals, input.time);

  // If this replaces a nearby planned meal (similar time, similar size), mark that meal skipped.
  let replaced: string | null = null;
  const loggedKcal = input.items.reduce((a, i) => a + itemMacros(foods.get(i.foodId)!, i.portion).kcal, 0);
  const allFoods = await getFoods(c.env, rows.meals.flatMap((m) => (JSON.parse(m.items) as ItemRef[]).map((i) => i.foodId)));
  for (const m of rows.meals) {
    if (m.status !== 'planned' || Math.abs(toMin(m.time) - toMin(input.time)) > 75) continue;
    const mk = (JSON.parse(m.items) as ItemRef[]).reduce((a, i) => { const f = allFoods.get(i.foodId); return a + (f ? itemMacros(f, i.portion).kcal : 0); }, 0);
    if (loggedKcal >= mk * 0.4) { replaced = m.id; break; }
  }

  const statuses = await myFoodStatuses(c.env, userId);
  const stmts: D1PreparedStatement[] = input.items.map((i) => {
    const f = foods.get(i.foodId)!;
    const m = itemMacros(f, i.portion);
    return c.env.DB.prepare('INSERT INTO logs (id, user_id, date, time, food_id, portion, kcal, protein, carbs, fat, name, serving, source, meal_id, estimated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind('l_' + randomId(10), userId, input.date, input.time, f.id, i.portion, m.kcal, m.protein, m.carbs, m.fat, f.name, f.serving, 'quick', replaced, i.estimated ? 1 : 0);
  });
  for (const i of input.items) if (!statuses.has(i.foodId)) stmts.push(c.env.DB.prepare("INSERT OR IGNORE INTO user_foods (user_id, food_id, status) VALUES (?,?,'keep')").bind(userId, i.foodId));
  if (replaced) stmts.push(c.env.DB.prepare("UPDATE plan_meals SET status = 'skipped', updated_at = datetime('now') WHERE id = ?").bind(replaced));
  await c.env.DB.batch(stmts);

  const signals: SignalInput[] = input.items.map((i) => ({ foodId: i.foodId, slot, signal: 'quick_logged' as Signal }));
  if (replaced) {
    const m = rows.meals.find((x) => x.id === replaced)!;
    for (const i of JSON.parse(m.items) as ItemRef[]) if (!input.items.some((x) => x.foodId === i.foodId)) signals.push({ foodId: i.foodId, slot: m.kind, signal: 'swap_out' });
  }
  await recordSignals(c.env, userId, signals);
  if (rows.plan) await recordTiming(c.env, userId, slot, toMin(input.time));
  const notice = rows.plan ? await replan(c.env, userId, input.date, { now: nowOr(input.now, input.time) }) : null;
  if (!rows.plan) return c.json(await getOrCreatePlan(c.env, userId, input.date, input.now));
  return c.json(await hydrate(c.env, userId, input.date, undefined, input.now, notice));
});

app.delete('/log/:id', async (c) => {
  const now = c.req.query('now');
  const log = await c.env.DB.prepare('SELECT id, date, meal_id, source FROM logs WHERE id = ? AND user_id = ?').bind(c.req.param('id'), c.var.userId).first<{ id: string; date: string; meal_id: string | null; source: string }>();
  if (!log) throw new HttpError(404, 'Log not found');
  await c.env.DB.prepare('DELETE FROM logs WHERE id = ?').bind(log.id).run();
  if (log.meal_id) {
    const left = await c.env.DB.prepare('SELECT COUNT(*) n FROM logs WHERE meal_id = ?').bind(log.meal_id).first<{ n: number }>();
    if (!left?.n) await c.env.DB.prepare("UPDATE plan_meals SET status = 'planned' WHERE id = ? AND user_id = ?").bind(log.meal_id, c.var.userId).run();
  }
  const notice = await replan(c.env, c.var.userId, log.date, { now: now && isHHMM(now) ? now : undefined });
  return c.json(await hydrate(c.env, c.var.userId, log.date, undefined, now, notice));
});

// ---------- progress ----------
app.get('/progress', async (c) => {
  const today = c.req.query('today') ?? new Date().toISOString().slice(0, 10);
  if (!isDate(today)) throw new HttpError(400, 'today must be YYYY-MM-DD');
  const days = Math.min(120, Math.max(7, Number(c.req.query('days') ?? 30) || 30));
  if (!(await getProfile(c.env, c.var.userId))) throw new HttpError(409, 'Finish setup first');
  return c.json(await getProgress(c.env, c.var.userId, today, days));
});

app.get('/goal', async (c) => {
  const today = c.req.query('today') ?? '';
  if (!isDate(today)) throw new HttpError(400, 'today must be YYYY-MM-DD');
  return c.json({ goal: await getGoal(c.env, c.var.userId, today) });
});

app.put('/weight', async (c) => {
  const input = await body(c, z.object({ date, kg: z.number().min(25).max(400) }));
  await c.env.DB.prepare('INSERT INTO weights (user_id, date, kg) VALUES (?,?,?) ON CONFLICT(user_id, date) DO UPDATE SET kg = excluded.kg').bind(c.var.userId, input.date, input.kg).run();
  await refreshAdaptive(c.env, c.var.userId, input.date);
  return c.json({ ok: true });
});

// ---------- feedback ----------
app.post('/feedback', async (c) => {
  const input = await body(c, z.object({ kind: z.enum(['bug', 'idea', 'praise', 'other']), message: z.string().trim().min(1).max(4000), rating: z.number().int().min(1).max(5).nullable().optional(), page: z.string().max(200).optional() }));
  const userId = await userFromCookie(c);
  await c.env.DB.prepare('INSERT INTO feedback (user_id, kind, message, rating, page) VALUES (?,?,?,?,?)').bind(userId, input.kind, input.message, input.rating ?? null, input.page ?? null).run();
  return c.json({ ok: true });
});

// ---------- account ----------
app.post('/account/recovery', async (c) => {
  const code = recoveryCode();
  await c.env.DB.prepare('UPDATE users SET recovery_hash = ? WHERE id = ?').bind(await sha256(code), c.var.userId).run();
  await recordEvent(c.env, c.var.userId, 'recovery_created');
  return c.json({ code });
});

app.post('/account/restore', async (c) => {
  const { code } = await body(c, z.object({ code: z.string().max(60) }));
  const norm = normalizeCode(code);
  // Constant work regardless of input validity; codes have ~99 bits of entropy so guessing is infeasible.
  const hash = await sha256(norm || randomId(16));
  const row = norm ? await c.env.DB.prepare('SELECT id FROM users WHERE recovery_hash = ?').bind(hash).first<{ id: string }>() : null;
  if (!row) throw new HttpError(404, "That code didn't match an account");
  await endSession(c);
  await createSession(c, row.id);
  return c.json(await me(c, row.id));
});

app.post('/account/logout', async (c) => {
  await endSession(c);
  return c.json({ ok: true });
});

const USER_TABLES = ['logs', 'plan_meals', 'plans', 'user_foods', 'pref_user', 'timing_user', 'weights', 'profiles', 'schedules', 'events', 'pins', 'push_subs', 'reminders'] as const;

app.get('/account/export', async (c) => {
  const userId = c.var.userId;
  const out: Record<string, unknown> = { exportedAt: new Date().toISOString(), userId };
  for (const t of USER_TABLES) out[t] = (await c.env.DB.prepare(`SELECT * FROM ${t} WHERE user_id = ?`).bind(userId).all()).results;
  out.customFoods = (await c.env.DB.prepare('SELECT data FROM foods WHERE owner_id = ?').bind(userId).all<{ data: string }>()).results.map((r) => JSON.parse(r.data));
  c.header('Content-Disposition', 'attachment; filename="macromind-export.json"');
  return c.json(out);
});

app.delete('/account', async (c) => {
  const userId = c.var.userId;
  await c.env.DB.batch([
    ...USER_TABLES.map((t) => c.env.DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(userId)),
    c.env.DB.prepare('DELETE FROM foods WHERE owner_id = ?').bind(userId),
    c.env.DB.prepare('UPDATE feedback SET user_id = NULL WHERE user_id = ?').bind(userId),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId),
  ]);
  await endSession(c);
  return c.json({ ok: true });
});

// ---------- admin ----------
async function requireAdmin(c: { env: AppEnv['Bindings']; req: { header: (n: string) => string | undefined } }) {
  const token = c.env.ADMIN_TOKEN;
  const auth = c.req.header('authorization') ?? '';
  if (!token || token.length < 16) throw new HttpError(404, 'Not found');
  // Compare hashes so the check takes the same time regardless of where the strings differ.
  if ((await sha256(auth)) !== (await sha256(`Bearer ${token}`))) throw new HttpError(401, 'Unauthorized');
}

app.get('/admin/metrics', async (c) => {
  await requireAdmin(c);
  return c.json(await adminMetrics(c.env));
});

app.get('/admin/events.csv', async (c) => {
  await requireAdmin(c);
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', 'attachment; filename="macromind-events.csv"');
  return c.body(await eventsCsv(c.env, Math.min(90, Number(c.req.query('days') ?? 30) || 30)));
});

app.all('*', () => { throw new HttpError(404, 'Not found'); });

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runReminders(env).then((r) => console.log('reminders', JSON.stringify(r))));
  },
} satisfies ExportedHandler<AppEnv['Bindings']>;

export { app };
