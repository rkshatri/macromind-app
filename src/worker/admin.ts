import type { Env } from './env';
import { catalogFood } from './foods';

/**
 * Founder dashboard: is the product working, and what is the learner learning?
 * Acceptance rate (planned meals eaten as-is) is the north-star quality metric for the planner.
 */
export async function adminMetrics(env: Env) {
  const q = <T>(sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).all<T>().then((r) => r.results);
  const one = <T>(sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).first<T>();

  const validity = await one<{ plans: number; soft: number; hard: number }>(
    `SELECT (SELECT COUNT(*) FROM plans WHERE created_at >= datetime('now','-7 day')) plans,
            (SELECT COUNT(*) FROM events WHERE type = 'plan_soft_miss' AND ts >= datetime('now','-7 day')) soft,
            (SELECT COUNT(*) FROM events WHERE type = 'plan_violation' AND ts >= datetime('now','-7 day')) hard`,
  );
  const confirmAll = await one<{ n: number }>("SELECT COUNT(*) n FROM events WHERE type = 'confirm_all' AND ts >= datetime('now','-7 day')");
  const [users, onboarded, dau, wau, mau, events7, meals7, swappedOut, eatenTop, feedback, retention, signups] = await Promise.all([
    one<{ n: number }>('SELECT COUNT(*) n FROM users'),
    one<{ n: number }>('SELECT COUNT(*) n FROM profiles'),
    one<{ n: number }>("SELECT COUNT(DISTINCT user_id) n FROM events WHERE ts >= datetime('now','-1 day')"),
    one<{ n: number }>("SELECT COUNT(DISTINCT user_id) n FROM events WHERE ts >= datetime('now','-7 day')"),
    one<{ n: number }>("SELECT COUNT(DISTINCT user_id) n FROM events WHERE ts >= datetime('now','-30 day')"),
    q<{ type: string; n: number }>("SELECT type, COUNT(*) n FROM events WHERE ts >= datetime('now','-7 day') GROUP BY type ORDER BY n DESC"),
    one<{ eaten: number; skipped: number; total: number }>(
      `SELECT SUM(status='eaten') eaten, SUM(status='skipped') skipped, COUNT(*) total FROM plan_meals pm JOIN plans p ON p.id = pm.plan_id
       WHERE p.created_at >= datetime('now','-7 day') AND p.date < date('now')`,
    ),
    q<{ food_id: string; n: number }>("SELECT food_id, COUNT(*) n FROM events WHERE type IN ('swap_out','dislike','never') AND ts >= datetime('now','-30 day') GROUP BY food_id ORDER BY n DESC LIMIT 15"),
    q<{ food_id: string; n: number }>("SELECT food_id, COUNT(*) n FROM events WHERE type IN ('ate','ate_adjusted','quick_logged') AND ts >= datetime('now','-30 day') GROUP BY food_id ORDER BY n DESC LIMIT 15"),
    q<{ ts: string; kind: string; message: string; rating: number | null; page: string | null }>('SELECT ts, kind, message, rating, page FROM feedback ORDER BY id DESC LIMIT 25'),
    q<{ cohort: string; size: number; d1: number; d7: number }>(
      `SELECT date(u.created_at) cohort, COUNT(*) size,
         SUM(EXISTS(SELECT 1 FROM events e WHERE e.user_id = u.id AND date(e.ts) = date(u.created_at, '+1 day'))) d1,
         SUM(EXISTS(SELECT 1 FROM events e WHERE e.user_id = u.id AND date(e.ts) BETWEEN date(u.created_at, '+6 day') AND date(u.created_at, '+8 day'))) d7
       FROM users u WHERE u.created_at >= datetime('now','-30 day') GROUP BY cohort ORDER BY cohort DESC`,
    ),
    q<{ day: string; n: number }>("SELECT date(created_at) day, COUNT(*) n FROM users WHERE created_at >= datetime('now','-30 day') GROUP BY day ORDER BY day"),
  ]);
  const name = (id: string) => catalogFood(id)?.name ?? id;
  return {
    users: users?.n ?? 0,
    onboarded: onboarded?.n ?? 0,
    active: { dau: dau?.n ?? 0, wau: wau?.n ?? 0, mau: mau?.n ?? 0 },
    planQuality7d: {
      acceptance: meals7 && meals7.total ? +(meals7.eaten / meals7.total).toFixed(3) : null,
      skipRate: meals7 && meals7.total ? +(meals7.skipped / meals7.total).toFixed(3) : null,
      meals: meals7?.total ?? 0,
      plans: validity?.plans ?? 0,
      softMisses: validity?.soft ?? 0,
      // Should always be 0: a hard violation means an allergen/diet/ban filter failed upstream.
      hardViolations: validity?.hard ?? 0,
      oneTapConfirms: confirmAll?.n ?? 0,
    },
    events7d: events7,
    mostRejectedFoods: swappedOut.map((r) => ({ food: name(r.food_id), n: r.n })),
    mostEatenFoods: eatenTop.map((r) => ({ food: name(r.food_id), n: r.n })),
    retention,
    signups,
    feedback,
  };
}
