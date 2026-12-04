import type { DayPlan, Food, LogEntry, Macros, MealItem, MealOption, MealStatus, PlannedMeal, Profile, Shortfall, SlotKind, TopUpOption } from '../shared/types';
import { moreMealsSuggestion, shortBy, topUp } from '../core/topup';
import { buildSlots, dayScheduleFor, DEFAULT_SCHEDULE, type Slot } from '../core/schedule';
import { alternatives, ALGO_VERSION, fitPortions, itemMacros, planDay, slotTargets, totalsOf, type ItemRef, type PlanFood, type PlannedSlot } from '../core/planner';
import { sample } from '../core/learner';
import { addM, fromMin, rngFrom, roundM, sumM, toMin, ZERO } from '../core/util';
import type { Env } from './env';
import { HttpError } from './env';
import { randomId } from './auth';
import { CATALOG, dietOk, getFoods, userCustomFoods } from './foods';
import { getProfile, getSchedule, loadPrefs, myFoodStatuses, type PrefState } from './userdata';
import { refreshAdaptive } from './progress';
import { foodAllowed, validatePlan, type Constraints } from '../core/validate';

interface PlanRow { id: string; user_id: string; date: string; targets: string; excluded: string; seed: number }
interface MealRow { id: string; plan_id: string; idx: number; kind: SlotKind; time: string; label: string; status: MealStatus; items: string; why: string; meta: string | null }
interface LogRow { estimated?: number; id: string; date: string; time: string; food_id: string; portion: number; kcal: number; protein: number; carbs: number; fat: number; name: string; serving: string; source: LogEntry['source']; meal_id: string | null }

type SlotMeta = Pick<Slot, 'mealType' | 'share' | 'proteinBias' | 'isMeal' | 'onTheGo' | 'minutes' | 'afterWorkout' | 'beforeWorkout'>;
interface MealMeta { slot: SlotMeta; pref?: number; loss?: number; algo?: string; pinned?: boolean; /** Set by a one-tap top-up: re-plans leave it alone. */ locked?: boolean }

interface Ctx {
  constraints: Constraints;
  profile: Profile;
  pool: PlanFood[];
  prefs: PrefState;
  statuses: Map<string, 'keep' | 'ban'>;
}

async function buildCtx(env: Env, userId: string, excluded: string[] = []): Promise<Ctx> {
  const [profile, statuses, custom, prefs] = await Promise.all([
    getProfile(env, userId), myFoodStatuses(env, userId), userCustomFoods(env, userId), loadPrefs(env, userId),
  ]);
  if (!profile) throw new HttpError(409, 'Finish setup first', 'No profile yet.');
  const ex = new Set(excluded);
  const kept = new Set([...statuses].filter(([, s]) => s === 'keep').map(([id]) => id));
  for (const f of custom) if (statuses.get(f.id) !== 'ban') kept.add(f.id);
  const extra = await getFoods(env, [...kept].filter((id) => !CATALOG.some((c) => c.id === id)));
  const byId = new Map<string, Food>();
  for (const f of CATALOG) if (dietOk(f, profile.diet)) byId.set(f.id, f);
  for (const f of custom) byId.set(f.id, f);
  for (const f of extra.values()) byId.set(f.id, f);
  // Foods you explicitly keep are always eligible even if tagged outside your diet filter.
  for (const id of kept) { const c = CATALOG.find((x) => x.id === id); if (c) byId.set(id, c); }
  const constraints: Constraints = {
    allergies: profile.allergies ?? [],
    diet: profile.diet,
    banned: new Set([...statuses].filter(([, s]) => s === 'ban').map(([id]) => id)),
    trusted: new Set([...kept, ...custom.map((f) => f.id)]),
  };
  const pool: PlanFood[] = [];
  for (const f of byId.values()) {
    if (ex.has(f.id) || foodAllowed(f, constraints)) continue; // hard safety filter (allergens, bans, diet)
    pool.push({ ...f, kept: kept.has(f.id) });
  }
  return { profile, pool, prefs, statuses, constraints };
}

/**
 * Validate before saving. Hard violations (should be impossible given the filtered pool, but this is
 * defense in depth for anything health-related) strip the offending items; all violations are logged.
 */
async function checkPlan<T extends PlannedSlot>(env: Env, userId: string, ctx: Ctx, planned: T[], full: boolean): Promise<T[]> {
  const foods = new Map(ctx.pool.map((f) => [f.id, f as Food]));
  const missing = planned.flatMap((p) => p.items.map((i) => i.foodId)).filter((id) => !foods.has(id));
  if (missing.length) for (const [id, f] of await getFoods(env, missing)) foods.set(id, f);
  const violations = validatePlan(planned, foods, ctx.profile.targets, ctx.constraints, { checkTotals: full });
  if (!violations.length) return planned;
  const hard = violations.filter((v) => v.severity === 'hard');
  await env.DB.prepare('INSERT INTO events (user_id, type, payload) VALUES (?,?,?)')
    .bind(userId, hard.length ? 'plan_violation' : 'plan_soft_miss', JSON.stringify(violations.slice(0, 20))).run();
  if (!hard.length) return planned;
  return planned.map((p, i) => {
    const bad = new Set(hard.filter((v) => v.meal === i && v.foodId).map((v) => v.foodId!));
    if (!bad.size) return p;
    const items = p.items.filter((it) => !bad.has(it.foodId));
    return { ...p, items, totals: roundM(sumM(items.map((it) => itemMacros(foods.get(it.foodId)!, it.portion)))) };
  });
}

function scorer(ctx: Ctx, seed: string) {
  const rng = rngFrom(seed);
  const memo = new Map<string, number>();
  return (foodId: string, slot: Slot) => {
    const key = `${foodId}|${slot.kind}`;
    let v = memo.get(key);
    if (v === undefined) { v = sample(ctx.prefs.beliefs(foodId, slot.kind), rng); memo.set(key, v); }
    return v;
  };
}

function metaOf(slot: Slot, p?: PlannedSlot, pinned = false): string {
  const m: MealMeta = {
    pinned,
    slot: { mealType: slot.mealType, share: slot.share, proteinBias: slot.proteinBias, isMeal: slot.isMeal, onTheGo: slot.onTheGo, minutes: slot.minutes, afterWorkout: slot.afterWorkout, beforeWorkout: slot.beforeWorkout },
    pref: p?.meta.pref, loss: p?.meta.loss, algo: ALGO_VERSION,
  };
  return JSON.stringify(m);
}

function slotFromRow(r: MealRow): Slot {
  const meta = r.meta ? (JSON.parse(r.meta) as MealMeta) : null;
  const s = meta?.slot ?? { mealType: r.kind === 'breakfast' || r.kind === 'lunch' || r.kind === 'dinner' ? r.kind : 'snack', share: 0.25, proteinBias: 1, isMeal: ['breakfast', 'lunch', 'dinner'].includes(r.kind), onTheGo: false, minutes: toMin(r.time) };
  return { kind: r.kind, label: r.label, time: r.time, ...s, mealType: s.mealType };
}

async function loadRows(env: Env, userId: string, date: string) {
  const plan = await env.DB.prepare('SELECT id, user_id, date, targets, excluded, seed FROM plans WHERE user_id = ? AND date = ?').bind(userId, date).first<PlanRow>();
  const [meals, logs] = await Promise.all([
    plan ? env.DB.prepare('SELECT * FROM plan_meals WHERE plan_id = ? ORDER BY idx').bind(plan.id).all<MealRow>() : Promise.resolve({ results: [] as MealRow[] }),
    env.DB.prepare('SELECT * FROM logs WHERE user_id = ? AND date = ? ORDER BY time, created_at').bind(userId, date).all<LogRow>(),
  ]);
  return { plan, meals: meals.results, logs: logs.results };
}

export async function generatePlan(env: Env, userId: string, date: string): Promise<void> {
  await refreshAdaptive(env, userId, date);
  const ctx = await buildCtx(env, userId);
  const schedule = (await getSchedule(env, userId)) ?? DEFAULT_SCHEDULE;
  const slots = buildSlots(dayScheduleFor(schedule, date), ctx.profile.mealsPerDay, ctx.prefs.timing);
  const { recent, yesterday } = await history(env, userId, date);
  const planned = await planWithPins(env, userId, ctx, slots, ctx.profile.targets, {
    score: scorer(ctx, `${userId}|${date}|0`), recent, yesterday,
  });
  const checked = await checkPlan(env, userId, ctx, planned, true);
  const planId = 'p_' + randomId(10);
  const stmts = [
    env.DB.prepare('INSERT OR IGNORE INTO plans (id, user_id, date, targets, algo_version) VALUES (?,?,?,?,?)')
      .bind(planId, userId, date, JSON.stringify(ctx.profile.targets), ALGO_VERSION),
    ...checked.map((p, i) =>
      env.DB.prepare('INSERT INTO plan_meals (id, plan_id, user_id, idx, kind, time, label, items, why, meta) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM plans WHERE id = ?)')
        .bind('m_' + randomId(10), planId, userId, i, p.slot.kind, p.slot.time, p.slot.label, JSON.stringify(p.items), p.why, metaOf(p.slot, p, p.pinned), planId),
    ),
  ];
  await env.DB.batch(stmts);
  // Remember days the plan couldn't reach the targets: after a few, we suggest one more meal a day.
  const short = shortBy(ctx.profile.targets, sumM(checked.map((p) => p.totals)));
  if (short.kcal || short.protein)
    await env.DB.prepare("INSERT INTO events (user_id, type, payload) VALUES (?, 'plan_short', ?)")
      .bind(userId, JSON.stringify({ date, mealsPerDay: ctx.profile.mealsPerDay, ...short })).run();
}

type PinnedSlot = PlannedSlot & { pinned?: boolean };

/**
 * Meal-prep pins: pinned slots keep their foods (portions re-fit to the slot's share), and the
 * rest of the day is optimized around them. Pinned foods that became unsafe (allergy added, banned) are dropped.
 */
async function planWithPins(
  env: Env, userId: string, ctx: Ctx, slots: Slot[], targets: Macros,
  opts: { score: (id: string, s: Slot) => number; recent?: Set<string>; yesterday?: Set<string>; current?: (ItemRef[] | undefined)[] },
): Promise<PinnedSlot[]> {
  const rows = await env.DB.prepare('SELECT slot_kind, items FROM pins WHERE user_id = ?').bind(userId).all<{ slot_kind: SlotKind; items: string }>();
  const pins = new Map(rows.results.map((r) => [r.slot_kind, JSON.parse(r.items) as ItemRef[]]));
  const byId = new Map(ctx.pool.map((f) => [f.id, f]));
  const sTargets = slotTargets(slots, targets);
  const fixed = new Map<number, PinnedSlot>();
  slots.forEach((slot, i) => {
    const pin = pins.get(slot.kind)?.filter((it) => byId.has(it.foodId));
    if (!pin?.length) return;
    const foods = pin.map((it) => byId.get(it.foodId)!);
    const portions = fitPortions(foods, sTargets[i], ctx.prefs.portionMult);
    const items = foods.map((f, k) => ({ foodId: f.id, portion: portions[k] }));
    fixed.set(i, { slot, items, totals: roundM(totalsOf(items, byId)), why: 'Your meal prep.', hasNewFood: false, meta: { pref: 0, loss: 0 }, pinned: true });
  });
  const freeIdx = slots.map((_, i) => i).filter((i) => !fixed.has(i));
  const pinnedTotals = sumM([...fixed.values()].map((p) => p.totals));
  // Never plan a pinned meal a second time in the same day.
  const pinnedIds = new Set([...fixed.values()].flatMap((p) => p.items.map((it) => it.foodId)));
  const rest = planDay({
    slots: freeIdx.map((i) => slots[i]), foods: ctx.pool.filter((f) => !pinnedIds.has(f.id)), targets: addM(targets, pinnedTotals, -1),
    score: opts.score, portionMult: ctx.prefs.portionMult, recent: opts.recent, liked: ctx.prefs.liked,
    yesterday: opts.yesterday, variety: ctx.profile.variety,
    current: opts.current ? freeIdx.map((i) => opts.current![i]) : undefined,
  });
  return slots.map((_, i) => fixed.get(i) ?? rest[freeIdx.indexOf(i)]);
}

/** What was planned recently (last ~3 days of meals) and on the previous day specifically. */
async function history(env: Env, userId: string, date: string): Promise<{ recent: Set<string>; yesterday: Set<string> }> {
  const prev = new Date(date + 'T12:00:00Z');
  prev.setUTCDate(prev.getUTCDate() - 1);
  const yDate = prev.toISOString().slice(0, 10);
  const rows = await env.DB.prepare(
    `SELECT p.date, pm.items FROM plan_meals pm JOIN plans p ON p.id = pm.plan_id WHERE p.user_id = ? AND p.date < ? ORDER BY p.date DESC LIMIT 12`,
  ).bind(userId, date).all<{ date: string; items: string }>();
  const recent = new Set<string>(), yesterday = new Set<string>();
  for (const r of rows.results) for (const i of JSON.parse(r.items) as ItemRef[]) {
    recent.add(i.foodId);
    if (r.date === yDate) yesterday.add(i.foodId);
  }
  return { recent, yesterday };
}

export async function getOrCreatePlan(env: Env, userId: string, date: string, now?: string, opts: { generate?: boolean } = {}): Promise<DayPlan> {
  let rows = await loadRows(env, userId, date);
  if (!rows.plan && opts.generate !== false) {
    await generatePlan(env, userId, date);
    rows = await loadRows(env, userId, date);
  }
  return hydrate(env, userId, date, rows, now);
}

export async function hydrate(env: Env, userId: string, date: string, rows?: Awaited<ReturnType<typeof loadRows>>, now?: string, notice?: string | null): Promise<DayPlan> {
  rows ??= await loadRows(env, userId, date);
  const profile = await getProfile(env, userId);
  const targets = profile?.targets ?? (rows.plan ? JSON.parse(rows.plan.targets) : { ...ZERO });
  const ids = rows.meals.flatMap((m) => (JSON.parse(m.items) as ItemRef[]).map((i) => i.foodId));
  const foods = await getFoods(env, ids);
  const meals: PlannedMeal[] = rows.meals.map((m) => {
    const items: MealItem[] = (JSON.parse(m.items) as ItemRef[]).flatMap((i) => {
      const f = foods.get(i.foodId);
      if (!f) return [];
      const mac = roundM(itemMacros(f, i.portion));
      const parts = f.source === 'recipe' && f.recipe && f.recipe.servings === 1 && !f.recipe.cookedGrams
        ? f.recipe.ingredients.map((g) => ({ name: g.name, serving: g.serving, portion: Math.round(g.portion * i.portion * 100) / 100 }))
        : undefined;
      return [{ foodId: f.id, name: f.name, serving: f.serving, portion: i.portion, ...mac, ...(parts ? { parts } : {}) }];
    });
    return {
      id: m.id, index: m.idx, kind: m.kind, time: m.time, label: m.label, status: m.status, items,
      totals: roundM(sumM(items)), why: m.why, hasNewFood: false,
      pinned: !!(m.meta && (JSON.parse(m.meta) as MealMeta).pinned),
    };
  });
  // Flag suggested foods the user hasn't added yet.
  const statuses = await myFoodStatuses(env, userId);
  const customIds = new Set((await userCustomFoods(env, userId)).map((f) => f.id));
  for (const m of meals) m.hasNewFood = m.status === 'planned' && m.items.some((i) => statuses.get(i.foodId) !== 'keep' && !customIds.has(i.foodId));

  const logs: LogEntry[] = rows.logs.map((l) => ({
    id: l.id, date: l.date, time: l.time, foodId: l.food_id, name: l.name, serving: l.serving, portion: l.portion,
    kcal: Math.round(l.kcal), protein: Math.round(l.protein), carbs: Math.round(l.carbs), fat: Math.round(l.fat), mealId: l.meal_id, source: l.source, estimated: !!l.estimated,
  }));
  const eaten = roundM(sumM(logs));
  const projected = roundM(meals.filter((m) => m.status === 'planned').reduce((a, m) => addM(a, m.totals), eaten));
  if (!notice && now && meals.some((m) => m.status === 'planned' && m.items.length === 0)) notice = 'Some meals are empty. Add a few more meals you like in your pantry.';
  const pendingConfirm = now ? meals.filter((m) => m.status === 'planned' && m.items.length && toMin(m.time) < toMin(now) - 15).length : 0;
  let shortfall: Shortfall | null = null;
  let suggestMeals: number | null = null;
  if (now && profile) {
    const short = shortBy(targets, projected);
    if (short.kcal || short.protein) shortfall = (await findShortfall(env, userId, date, rows, now, targets, projected))?.shortfall ?? null;
    suggestMeals = await mealsSuggestion(env, userId, profile.mealsPerDay);
  }
  return { date, targets, meals, logs, eaten, projected, notice: notice ?? null, pendingConfirm, shortfall, suggestMeals };
}

/** Plans came up short on 3+ of the last 7 days at the current meals-a-day setting. */
async function mealsSuggestion(env: Env, userId: string, mealsPerDay: number): Promise<number | null> {
  if (mealsPerDay >= 5) return null;
  const r = await env.DB.prepare(
    `SELECT COUNT(DISTINCT json_extract(payload, '$.date')) AS n FROM events
     WHERE user_id = ? AND type = 'plan_short' AND ts >= datetime('now', '-7 days') AND json_extract(payload, '$.mealsPerDay') = ?`,
  ).bind(userId, mealsPerDay).first<{ n: number }>();
  return moreMealsSuggestion(r?.n ?? 0, mealsPerDay);
}

async function findShortfall(
  env: Env, userId: string, date: string, rows: Awaited<ReturnType<typeof loadRows>>, now: string, targets: Macros, projected: Macros,
): Promise<{ shortfall: Shortfall; ctx: Ctx } | null> {
  const excluded = rows.plan ? (JSON.parse(rows.plan.excluded) as string[]) : [];
  const ctx = await buildCtx(env, userId, excluded);
  const schedule = (await getSchedule(env, userId)) ?? DEFAULT_SCHEDULE;
  const sleep = toMin(dayScheduleFor(schedule, date).sleep);
  const mealItems = rows.meals.map((m) => ({ id: m.id, kind: m.kind, label: m.label, time: m.time, status: m.status, items: JSON.parse(m.items) as ItemRef[] }));
  const foods = new Map<string, Food>(ctx.pool.map((f) => [f.id, f]));
  const missing = mealItems.flatMap((m) => m.items.map((i) => i.foodId)).filter((id) => !foods.has(id));
  if (missing.length) for (const [id, f] of await getFoods(env, missing)) foods.set(id, f);
  const shortfall = topUp({
    targets, projected, meals: mealItems, foods, snacks: ctx.pool.filter((f) => f.role === 'snack'),
    nowMin: toMin(now), latestMin: Math.min(21 * 60 + 30, (sleep < 4 * 60 ? sleep + 1440 : sleep) - 60),
  });
  return shortfall ? { shortfall, ctx } : null;
}

/** Apply one of today's top-up options. Recomputed server-side so the client can only pick, not invent. */
export async function applyTopUp(env: Env, userId: string, date: string, now: string, kind: TopUpOption['kind']): Promise<void> {
  const rows = await loadRows(env, userId, date);
  if (!rows.plan) throw new HttpError(404, 'No plan for that day');
  const day = await hydrate(env, userId, date, rows);
  const found = await findShortfall(env, userId, date, rows, now, day.targets, day.projected);
  const opt = found?.shortfall.options.find((o) => o.kind === kind);
  if (!found || !opt) throw new HttpError(409, 'Your plan already reaches your targets.');
  if (opt.kind === 'bigger') {
    const row = rows.meals.find((m) => m.id === opt.mealId)!;
    const meta: MealMeta = row.meta ? JSON.parse(row.meta) : { slot: slotFromRow(row) };
    await env.DB.prepare("UPDATE plan_meals SET items = ?, meta = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(JSON.stringify([{ foodId: opt.foodId, portion: opt.to }]), JSON.stringify({ ...meta, locked: true }), row.id).run();
  } else {
    const t = found.ctx.profile.targets;
    const slot: SlotMeta = { mealType: 'snack', share: Math.max(0.03, opt.add.kcal / Math.max(1, t.kcal)), proteinBias: opt.protein ? 1.5 : 1, isMeal: false, onTheGo: false, minutes: 10 };
    const meta: MealMeta = { slot, locked: true, algo: ALGO_VERSION };
    const why = opt.protein ? 'Extra protein so your day reaches its target.' : 'An extra snack so your day reaches its target.';
    await env.DB.prepare('INSERT INTO plan_meals (id, plan_id, user_id, idx, kind, time, label, items, why, meta) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind('m_' + randomId(10), rows.plan.id, userId, rows.meals.length, 'snack', opt.time, 'Extra snack', JSON.stringify([{ foodId: opt.foodId, portion: opt.portion }]), why, JSON.stringify(meta)).run();
    // Keep meals in time order.
    const all = await env.DB.prepare('SELECT id, time FROM plan_meals WHERE plan_id = ?').bind(rows.plan.id).all<{ id: string; time: string }>();
    const sorted = all.results.sort((a, b) => toMin(a.time) - toMin(b.time));
    await env.DB.batch(sorted.map((m, i) => env.DB.prepare('UPDATE plan_meals SET idx = ? WHERE id = ?').bind(i, m.id)));
  }
}

interface ReplanOpts {
  now?: string;
  fixed?: Set<string>;     // meal ids not to touch
  sticky?: boolean;        // prefer keeping current meals (default true)
  seedSuffix?: string;
  /** Re-plan these meals even if pinned (e.g. "not today" on a meal-prep food). */
  force?: Set<string>;
  /** Also re-plan meals a top-up changed (a fresh plan for the day). */
  unlock?: boolean;
}

/**
 * Re-optimize the remaining planned meals so the day still lands on target after the user deviates
 * (ate something else, skipped, swapped, said "not today"). Past meals that were never tapped are
 * assumed eaten as planned, so forgetting to tap doesn't balloon dinner.
 */
export async function replan(env: Env, userId: string, date: string, opts: ReplanOpts = {}): Promise<string | null> {
  const rows = await loadRows(env, userId, date);
  if (!rows.plan) return null;
  const excluded = JSON.parse(rows.plan.excluded) as string[];
  const ctx = await buildCtx(env, userId, excluded);
  const nowMin = opts.now ? toMin(opts.now) : -1;
  const allSlots = rows.meals.map(slotFromRow);
  const foods = await getFoods(env, rows.meals.flatMap((m) => (JSON.parse(m.items) as ItemRef[]).map((i) => i.foodId)));
  const mealTotals = (m: MealRow) => sumM((JSON.parse(m.items) as ItemRef[]).flatMap((i) => { const f = foods.get(i.foodId); return f ? [itemMacros(f, i.portion)] : []; }));

  const eaten = sumM(rows.logs.map((l) => ({ kcal: l.kcal, protein: l.protein, carbs: l.carbs, fat: l.fat })));
  const future: { row: MealRow; slot: Slot }[] = [];
  let assumed: Macros = { ...ZERO };
  rows.meals.forEach((m, i) => {
    if (m.status !== 'planned') return;
    const isPast = nowMin >= 0 && toMin(m.time) < nowMin - 15;
    const mm = m.meta ? (JSON.parse(m.meta) as MealMeta) : null;
    const pinned = !opts.force?.has(m.id) && !!(mm?.pinned || (mm?.locked && !opts.unlock));
    if (isPast || pinned || opts.fixed?.has(m.id)) assumed = addM(assumed, mealTotals(m));
    else future.push({ row: m, slot: allSlots[i] });
  });
  if (!future.length) return null;

  const targets = ctx.profile.targets;
  const shareFuture = future.reduce((a, f) => a + f.slot.share, 0);
  const expected = { kcal: targets.kcal * shareFuture, protein: targets.protein * shareFuture, carbs: targets.carbs * shareFuture, fat: targets.fat * shareFuture };
  const rem = addM(addM(targets, eaten, -1), assumed, -1);
  const clamp = (r: number, e: number, hi = 1.4) => Math.min(e * hi, Math.max(e * 0.35, r));
  const goal: Macros = { kcal: clamp(rem.kcal, expected.kcal), protein: clamp(rem.protein, expected.protein, 1.6), carbs: clamp(rem.carbs, expected.carbs), fat: clamp(rem.fat, expected.fat) };
  let notice: string | null = null;
  if (rem.kcal < expected.kcal * 0.6) notice = "You're ahead on calories today, so the rest of your day is lighter.";
  else if (rem.kcal > expected.kcal * 1.3) notice = 'You have room left today, so your remaining meals are a bit bigger.';

  const slots = future.map((f) => f.slot);
  const futureIds = new Set(future.map((f) => f.row.id));
  const usedToday = new Set(rows.meals.filter((m) => !futureIds.has(m.id)).flatMap((m) => (JSON.parse(m.items) as ItemRef[]).map((i) => i.foodId)));
  const { yesterday } = await history(env, userId, date);
  const planned = planDay({
    slots, foods: ctx.pool.filter((f) => !usedToday.has(f.id)), targets: goal, yesterday, variety: ctx.profile.variety,
    score: scorer(ctx, `${userId}|${date}|${rows.plan.seed}|${opts.seedSuffix ?? Date.now()}`),
    portionMult: ctx.prefs.portionMult, liked: ctx.prefs.liked,
    current: opts.sticky === false ? undefined : future.map((f) => JSON.parse(f.row.items) as ItemRef[]),
  });
  const checked = await checkPlan(env, userId, ctx, planned, false);
  await env.DB.batch(checked.map((p, i) =>
    env.DB.prepare("UPDATE plan_meals SET items = ?, why = ?, meta = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(JSON.stringify(p.items), p.why, metaOf(future[i].slot, p), future[i].row.id),
  ));
  return notice;
}

export async function mealRow(env: Env, userId: string, mealId: string): Promise<MealRow & { date: string; excluded: string; seed: number }> {
  const row = await env.DB.prepare(
    'SELECT pm.*, p.date, p.excluded, p.seed FROM plan_meals pm JOIN plans p ON p.id = pm.plan_id WHERE pm.id = ? AND pm.user_id = ?',
  ).bind(mealId, userId).first<MealRow & { date: string; excluded: string; seed: number }>();
  if (!row) throw new HttpError(404, 'Meal not found');
  return row;
}

export async function mealAlternatives(env: Env, userId: string, mealId: string): Promise<MealOption[]> {
  const meal = await mealRow(env, userId, mealId);
  const rows = await loadRows(env, userId, meal.date);
  const ctx = await buildCtx(env, userId, JSON.parse(meal.excluded));
  const slots = rows.meals.map(slotFromRow);
  const idx = rows.meals.findIndex((m) => m.id === mealId);
  const foods = await getFoods(env, rows.meals.flatMap((m) => (JSON.parse(m.items) as ItemRef[]).map((i) => i.foodId)));
  let other: Macros = sumM(rows.logs.filter((l) => l.meal_id !== mealId).map((l) => ({ kcal: l.kcal, protein: l.protein, carbs: l.carbs, fat: l.fat })));
  rows.meals.forEach((m) => {
    if (m.id === mealId || m.status !== 'planned') return;
    for (const i of JSON.parse(m.items) as ItemRef[]) { const f = foods.get(i.foodId); if (f) other = addM(other, itemMacros(f, i.portion)); }
  });
  // Swaps never offer something already on today's plan, nor (in variety mode) yesterday's meals.
  const usedToday = new Set(rows.meals.filter((m) => m.id !== mealId).flatMap((m) => (JSON.parse(m.items) as ItemRef[]).map((i) => i.foodId)));
  const { yesterday } = await history(env, userId, meal.date);
  const opts = alternatives(
    { slots, foods: ctx.pool.filter((f) => !usedToday.has(f.id)), targets: ctx.profile.targets, yesterday, variety: ctx.profile.variety, score: scorer(ctx, `${userId}|${mealId}|alt|${Date.now()}`), portionMult: ctx.prefs.portionMult, liked: ctx.prefs.liked },
    idx, other, ctx.profile.targets, JSON.parse(meal.items) as ItemRef[], 3,
  );
  const all = await getFoods(env, opts.flatMap((o) => o.items.map((i) => i.foodId)));
  return opts.map((o) => {
    const items: MealItem[] = o.items.map((i) => { const f = all.get(i.foodId)!; return { foodId: f.id, name: f.name, serving: f.serving, portion: i.portion, ...roundM(itemMacros(f, i.portion)) }; });
    return { items, totals: o.totals, why: o.why };
  });
}

/** Nearest planned slot kind for a time (for attributing quick logs to a slot). */
export function slotForTime(meals: { kind: SlotKind; time: string }[], time: string): SlotKind {
  const t = toMin(time);
  let best: SlotKind = 'snack', bd = Infinity;
  for (const m of meals) { const d = Math.abs(toMin(m.time) - t); if (d < bd) { bd = d; best = m.kind; } }
  if (bd > 90) return 'snack';
  return best;
}

export { loadRows, fromMin };
export type { MealRow, LogRow };
