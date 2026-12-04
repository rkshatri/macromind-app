import type { GoalProjection, Progress, ProgressDay } from '../shared/types';
import { projectGoal } from '../core/goal';
import { safetyRules } from '../core/nutrition';
import { adaptiveTdee, type DayIntake } from '../core/nutrition';
import { addDays } from '../core/util';
import type { Env } from './env';
import { getProfile, setAdaptiveTdee } from './userdata';

interface DayAgg { date: string; kcal: number; protein: number; carbs: number; fat: number; n: number }

async function dailyTotals(env: Env, userId: string, from: string, to: string): Promise<Map<string, DayAgg>> {
  const rows = await env.DB.prepare(
    `SELECT date, SUM(kcal) kcal, SUM(protein) protein, SUM(carbs) carbs, SUM(fat) fat, COUNT(*) n
     FROM logs WHERE user_id = ? AND date BETWEEN ? AND ? GROUP BY date`,
  ).bind(userId, from, to).all<DayAgg>();
  return new Map(rows.results.map((r) => [r.date, r]));
}

async function weightsBetween(env: Env, userId: string, from: string, to: string) {
  const rows = await env.DB.prepare('SELECT date, kg FROM weights WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date').bind(userId, from, to).all<{ date: string; kg: number }>();
  return rows.results;
}

/** A day counts toward the energy-balance estimate only if it looks fully logged. */
function isLogged(d: DayAgg | undefined, targetKcal: number): boolean {
  return !!d && d.n >= 2 && d.kcal >= targetKcal * 0.5;
}

export async function refreshAdaptive(env: Env, userId: string, today: string) {
  const profile = await getProfile(env, userId);
  if (!profile) return null;
  const from = addDays(today, -28);
  const yesterday = addDays(today, -1);
  const [totals, weights] = await Promise.all([dailyTotals(env, userId, from, yesterday), weightsBetween(env, userId, from, today)]);
  const days: DayIntake[] = [];
  for (let d = from; d <= yesterday; d = addDays(d, 1)) {
    const t = totals.get(d);
    days.push({ date: d, kcal: t?.kcal ?? 0, logged: isLogged(t, profile.targets.kcal) });
  }
  const res = adaptiveTdee(days, weights, profile.formulaTdee);
  await setAdaptiveTdee(env, userId, res.tdee);
  return res;
}

export async function getProgress(env: Env, userId: string, today: string, nDays: number): Promise<Progress> {
  const adaptive = await refreshAdaptive(env, userId, today);
  const profile = await getProfile(env, userId);
  if (!profile || !adaptive) throw new Error('no profile');
  const from = addDays(today, -(nDays - 1));
  const [totals, weights, adherenceRow] = await Promise.all([
    dailyTotals(env, userId, from, today),
    weightsBetween(env, userId, from, today),
    env.DB.prepare(
      `SELECT SUM(CASE WHEN pm.status='eaten' THEN 1 ELSE 0 END) eaten, COUNT(*) total
       FROM plan_meals pm JOIN plans p ON p.id = pm.plan_id WHERE p.user_id = ? AND p.date BETWEEN ? AND ? AND p.date < ?`,
    ).bind(userId, from, today, today).first<{ eaten: number | null; total: number }>(),
  ]);
  const wmap = new Map(weights.map((w) => [w.date, w.kg]));
  const days: ProgressDay[] = [];
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const t = totals.get(d);
    days.push({
      date: d, logged: !!t && t.n > 0,
      kcal: Math.round(t?.kcal ?? 0), protein: Math.round(t?.protein ?? 0), carbs: Math.round(t?.carbs ?? 0), fat: Math.round(t?.fat ?? 0),
      weightKg: wmap.get(d) ?? null,
    });
  }
  // Streak: consecutive days with any log, counting back from today (or yesterday if today is empty so far).
  let streak = 0;
  let d = totals.get(today) ? today : addDays(today, -1);
  const streakTotals = await dailyTotals(env, userId, addDays(today, -365), today);
  while (streakTotals.get(d)) { streak++; d = addDays(d, -1); }
  return {
    days,
    targets: profile.targets,
    formulaTdee: profile.formulaTdee,
    adaptiveTdee: adaptive.tdee,
    tdeeNote: adaptive.note,
    trendKgPerWeek: adaptive.trendKgPerWeek,
    streak,
    adherence: adherenceRow && adherenceRow.total > 0 ? +((adherenceRow.eaten ?? 0) / adherenceRow.total).toFixed(2) : null,
  };
}

/** Where the user's goal weight stands: kg to go, pace (planned or real trend) and an estimated date. */
export async function getGoal(env: Env, userId: string, today: string): Promise<GoalProjection | null> {
  const profile = await getProfile(env, userId);
  if (!profile?.goalWeightKg) return null;
  const [recent, latest] = await Promise.all([
    weightsBetween(env, userId, addDays(today, -28), today),
    env.DB.prepare('SELECT kg FROM weights WHERE user_id = ? AND date <= ? ORDER BY date DESC LIMIT 1').bind(userId, today).first<{ kg: number }>(),
  ]);
  const s = safetyRules(profile);
  return projectGoal({
    goalKg: profile.goalWeightKg, startKg: profile.goalStartKg, currentKg: latest?.kg ?? profile.weightKg,
    goal: s.effectiveGoal, rate: s.rate, weights: recent, today,
  });
}
