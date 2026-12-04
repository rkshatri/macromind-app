import type { Food, MyFood, Profile, ProfileInput, Schedule, SlotKind } from '../shared/types';
import { computeTargets, formulaTdee, NO_HEALTH, safetyRules } from '../core/nutrition';
import { learn, learnPortion, learnTiming, priorBeliefs, REWARD, type Belief, type FoodSlotBeliefs, type Signal } from '../core/learner';
import type { Env } from './env';
import { getFoods, userCustomFoods } from './foods';

interface StoredProfile extends ProfileInput { adaptiveTdee?: number | null; goalStartKg?: number | null }

export async function getProfile(env: Env, userId: string): Promise<Profile | null> {
  const row = await env.DB.prepare('SELECT data FROM profiles WHERE user_id = ?').bind(userId).first<{ data: string }>();
  if (!row) return null;
  return toProfile(JSON.parse(row.data) as StoredProfile);
}

export function toProfile(stored: StoredProfile): Profile {
  // Profiles saved before a field existed get safe defaults.
  const p: StoredProfile = { ...stored, variety: stored.variety ?? 'varied', allergies: stored.allergies ?? [], health: { ...NO_HEALTH, ...(stored.health ?? {}) } };
  const formula = formulaTdee(p);
  const s = safetyRules(p);
  const tdee = p.adaptiveTdee ?? formula;
  const manual = p.manualTargets ?? null;
  return {
    ...p,
    manualTargets: manual,
    targets: manual ?? computeTargets(p, tdee),
    targetsMode: manual ? 'manual' : 'auto',
    formulaTdee: formula,
    adaptiveTdee: p.adaptiveTdee ?? null,
    goalStartKg: p.goalStartKg ?? null,
    effectiveGoal: s.effectiveGoal,
    safety: { notes: s.notes, goalOverridden: s.goalOverridden, hideNumbers: s.hideNumbers, seeClinician: s.seeClinician },
  };
}

export async function saveProfile(env: Env, userId: string, input: ProfileInput): Promise<Profile> {
  const prev = await env.DB.prepare('SELECT data FROM profiles WHERE user_id = ?').bind(userId).first<{ data: string }>();
  const old = prev ? (JSON.parse(prev.data) as StoredProfile) : null;
  const adaptiveTdee = old?.adaptiveTdee ?? null;
  // Forms that don't show the variety toggle leave it as it was.
  // Goal weight: forms that don't show it keep the old one; a new goal weight restarts the progress bar.
  const goalWeightKg = input.goalWeightKg === undefined ? old?.goalWeightKg ?? null : input.goalWeightKg;
  const goalStartKg = !goalWeightKg ? null : goalWeightKg === old?.goalWeightKg ? old?.goalStartKg ?? input.weightKg : input.weightKg;
  const stored: StoredProfile = { ...input, variety: input.variety ?? old?.variety ?? 'varied', goalWeightKg, goalStartKg, adaptiveTdee };
  await env.DB.prepare("INSERT INTO profiles (user_id, data, updated_at) VALUES (?,?,datetime('now')) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at")
    .bind(userId, JSON.stringify(stored)).run();
  return toProfile(stored);
}

export async function setAdaptiveTdee(env: Env, userId: string, tdee: number | null): Promise<void> {
  const row = await env.DB.prepare('SELECT data FROM profiles WHERE user_id = ?').bind(userId).first<{ data: string }>();
  if (!row) return;
  const p = JSON.parse(row.data) as StoredProfile;
  if ((p.adaptiveTdee ?? null) === tdee) return;
  p.adaptiveTdee = tdee;
  await env.DB.prepare('UPDATE profiles SET data = ? WHERE user_id = ?').bind(JSON.stringify(p), userId).run();
}

export async function getSchedule(env: Env, userId: string): Promise<Schedule | null> {
  const row = await env.DB.prepare('SELECT data FROM schedules WHERE user_id = ?').bind(userId).first<{ data: string }>();
  return row ? (JSON.parse(row.data) as Schedule) : null;
}

export async function saveSchedule(env: Env, userId: string, s: Schedule): Promise<void> {
  await env.DB.prepare("INSERT INTO schedules (user_id, data, updated_at) VALUES (?,?,datetime('now')) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at")
    .bind(userId, JSON.stringify(s)).run();
}

export async function myFoodStatuses(env: Env, userId: string): Promise<Map<string, 'keep' | 'ban'>> {
  const rows = await env.DB.prepare('SELECT food_id, status FROM user_foods WHERE user_id = ?').bind(userId).all<{ food_id: string; status: 'keep' | 'ban' }>();
  return new Map(rows.results.map((r) => [r.food_id, r.status]));
}

export async function myFoods(env: Env, userId: string): Promise<MyFood[]> {
  const statuses = await myFoodStatuses(env, userId);
  const foods = await getFoods(env, [...statuses.keys()]);
  const out: MyFood[] = [];
  for (const [id, status] of statuses) { const f = foods.get(id); if (f) out.push({ ...f, status }); }
  // Custom foods are always "mine" even if not explicitly kept.
  for (const f of await userCustomFoods(env, userId)) if (!statuses.has(f.id)) out.push({ ...f, status: 'keep' });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function setFoodStatus(env: Env, userId: string, foodId: string, status: 'keep' | 'ban' | null): Promise<void> {
  if (status === null) await env.DB.prepare('DELETE FROM user_foods WHERE user_id = ? AND food_id = ?').bind(userId, foodId).run();
  else await env.DB.prepare('INSERT INTO user_foods (user_id, food_id, status) VALUES (?,?,?) ON CONFLICT(user_id, food_id) DO UPDATE SET status = excluded.status').bind(userId, foodId, status).run();
}

// ---------- Learned preferences ----------

export interface PrefState {
  beliefs: (foodId: string, slot: SlotKind) => FoodSlotBeliefs;
  portionMult: (foodId: string) => number;
  timing: Partial<Record<SlotKind, { minutes: number; n: number }>>;
  liked: Set<string>;
}

interface PrefRow { food_id: string; slot_kind: string; mean: number; prec: number; n: number; portion_mult?: number }

// Population beliefs change slowly; cache them per isolate for a minute.
let globalCache: { at: number; map: Map<string, Belief> } | null = null;
async function globalBeliefs(env: Env): Promise<Map<string, Belief>> {
  if (globalCache && Date.now() - globalCache.at < 60_000) return globalCache.map;
  const rows = await env.DB.prepare('SELECT food_id, slot_kind, mean, prec, n FROM pref_global').all<PrefRow>();
  const map = new Map(rows.results.map((r) => [`${r.food_id}|${r.slot_kind}`, { mean: r.mean, prec: r.prec, n: r.n }]));
  globalCache = { at: Date.now(), map };
  return map;
}

export async function loadPrefs(env: Env, userId: string): Promise<PrefState> {
  const [g, u, t] = await Promise.all([
    globalBeliefs(env),
    env.DB.prepare('SELECT food_id, slot_kind, mean, prec, n, portion_mult FROM pref_user WHERE user_id = ?').bind(userId).all<PrefRow>(),
    env.DB.prepare('SELECT slot_kind, minutes, n FROM timing_user WHERE user_id = ?').bind(userId).all<{ slot_kind: SlotKind; minutes: number; n: number }>(),
  ]);
  const user = new Map(u.results.map((r) => [`${r.food_id}|${r.slot_kind}`, r]));
  const prior = priorBeliefs();
  const liked = new Set<string>();
  for (const r of u.results) if (r.slot_kind === '*' && r.n >= 2 && r.mean > 0.3) liked.add(r.food_id);
  const b = (row: PrefRow | Belief | undefined, def: Belief): Belief => (row ? { mean: row.mean, prec: row.prec, n: row.n } : def);
  return {
    beliefs: (foodId, slot) => ({
      globalFood: b(g.get(`${foodId}|*`), prior.globalFood),
      globalSlot: b(g.get(`${foodId}|${slot}`), prior.globalSlot),
      userFood: b(user.get(`${foodId}|*`), prior.userFood),
      userSlot: b(user.get(`${foodId}|${slot}`), prior.userSlot),
    }),
    portionMult: (foodId) => user.get(`${foodId}|*`)?.portion_mult ?? 1,
    timing: Object.fromEntries(t.results.map((r) => [r.slot_kind, { minutes: r.minutes, n: r.n }])),
    liked,
  };
}

export interface SignalInput {
  foodId: string;
  slot: SlotKind;
  signal: Signal;
  portion?: { suggested: number; actual: number };
  payload?: Record<string, unknown>;
}

/**
 * Record feedback signals: append raw events (for analytics / offline re-training) and update the
 * population + personal beliefs online. One D1 batch per call.
 */
export async function recordSignals(env: Env, userId: string, signals: SignalInput[]): Promise<void> {
  if (!signals.length) return;
  const prefs = await loadPrefs(env, userId);
  const stmts: D1PreparedStatement[] = [];
  const upU = env.DB.prepare(
    `INSERT INTO pref_user (user_id, food_id, slot_kind, mean, prec, n, portion_mult, updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'))
     ON CONFLICT(user_id, food_id, slot_kind) DO UPDATE SET mean=excluded.mean, prec=excluded.prec, n=excluded.n, portion_mult=excluded.portion_mult, updated_at=excluded.updated_at`,
  );
  const upG = env.DB.prepare(
    `INSERT INTO pref_global (food_id, slot_kind, mean, prec, n) VALUES (?,?,?,?,?)
     ON CONFLICT(food_id, slot_kind) DO UPDATE SET mean=excluded.mean, prec=excluded.prec, n=excluded.n`,
  );
  const ev = env.DB.prepare('INSERT INTO events (user_id, type, food_id, slot_kind, reward, payload) VALUES (?,?,?,?,?,?)');
  const touched = new Map<string, FoodSlotBeliefs>();
  const portions = new Map<string, number>();
  for (const s of signals) {
    const r = REWARD[s.signal];
    const key = `${s.foodId}|${s.slot}`;
    const before = touched.get(key) ?? prefs.beliefs(s.foodId, s.slot);
    const after = learn(before, r);
    touched.set(key, after);
    let pm = portions.get(s.foodId) ?? prefs.portionMult(s.foodId);
    if (s.portion) pm = learnPortion(pm, s.portion.suggested, s.portion.actual);
    portions.set(s.foodId, pm);
    stmts.push(ev.bind(userId, s.signal, s.foodId, s.slot, r, s.payload ? JSON.stringify(s.payload) : null));
  }
  for (const [key, b] of touched) {
    const [foodId, slot] = key.split('|');
    const pm = portions.get(foodId) ?? 1;
    stmts.push(upG.bind(foodId, '*', b.globalFood.mean, b.globalFood.prec, b.globalFood.n));
    stmts.push(upG.bind(foodId, slot, b.globalSlot.mean, b.globalSlot.prec, b.globalSlot.n));
    stmts.push(upU.bind(userId, foodId, '*', b.userFood.mean, b.userFood.prec, b.userFood.n, pm));
    stmts.push(upU.bind(userId, foodId, slot, b.userSlot.mean, b.userSlot.prec, b.userSlot.n, 1));
  }
  await env.DB.batch(stmts);
  globalCache = null;
}

export async function recordTiming(env: Env, userId: string, slot: SlotKind, minutes: number): Promise<void> {
  const prev = await env.DB.prepare('SELECT minutes, n FROM timing_user WHERE user_id = ? AND slot_kind = ?').bind(userId, slot).first<{ minutes: number; n: number }>();
  const next = learnTiming(prev ?? undefined, minutes);
  await env.DB.prepare('INSERT INTO timing_user (user_id, slot_kind, minutes, n) VALUES (?,?,?,?) ON CONFLICT(user_id, slot_kind) DO UPDATE SET minutes=excluded.minutes, n=excluded.n')
    .bind(userId, slot, next.minutes, next.n).run();
}

export async function recordEvent(env: Env, userId: string, type: string, payload?: Record<string, unknown>): Promise<void> {
  await env.DB.prepare('INSERT INTO events (user_id, type, payload) VALUES (?,?,?)').bind(userId, type, payload ? JSON.stringify(payload) : null).run();
}

export type { Food };
