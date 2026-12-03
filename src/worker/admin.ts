import type { AdminMetrics } from '../shared/types';
import type { Env } from './env';
import { CATALOG, catalogFood } from './foods';
import { sha256 } from './auth';

/**
 * Founder dashboard. Aggregates only: no individual user's health data is exposed.
 * North star: plan acceptance (planned meals actually eaten). Learner eval: acceptance should rise with the
 * learner's predicted score (calibration) and with how long the learner has known a user.
 */
export async function adminMetrics(env: Env): Promise<AdminMetrics> {
  const all = <T>(sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).all<T>().then((r) => r.results);
  const one = <T>(sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).first<T>();
  const n = (x: { n: number } | null) => x?.n ?? 0;
  const rate = (a: number | null | undefined, b: number | null | undefined) => (b ? +((a ?? 0) / b).toFixed(3) : null);

  // Past-day planned meals with their outcome. "Swapped" meals carry why = 'Your pick.'.
  const pastMeals = `SELECT pm.*, p.date, p.user_id puid FROM plan_meals pm JOIN plans p ON p.id = pm.plan_id WHERE p.date < date('now')`;

  const [
    users, onboarded, plans, mealsLogged, feedbackCount, dau, wau, mau,
    signupsDaily, activeDaily, logsDaily, confirmsDaily,
    funnelRow, retention, quality, validity, calib, byWeek, signals, rejected, eaten,
    pushUsers, sent, opened, customFoods, recipes, estShare, feedback,
  ] = await Promise.all([
    one<{ n: number }>('SELECT COUNT(*) n FROM users'),
    one<{ n: number }>('SELECT COUNT(*) n FROM profiles'),
    one<{ n: number }>('SELECT COUNT(*) n FROM plans'),
    one<{ n: number }>('SELECT COUNT(*) n FROM logs'),
    one<{ n: number }>('SELECT COUNT(*) n FROM feedback'),
    one<{ n: number }>("SELECT COUNT(DISTINCT user_id) n FROM events WHERE ts >= datetime('now','-1 day')"),
    one<{ n: number }>("SELECT COUNT(DISTINCT user_id) n FROM events WHERE ts >= datetime('now','-7 day')"),
    one<{ n: number }>("SELECT COUNT(DISTINCT user_id) n FROM events WHERE ts >= datetime('now','-30 day')"),
    all<{ d: string; n: number }>("SELECT date(created_at) d, COUNT(*) n FROM users WHERE created_at >= date('now','-29 day') GROUP BY d"),
    all<{ d: string; n: number }>("SELECT date(ts) d, COUNT(DISTINCT user_id) n FROM events WHERE ts >= date('now','-29 day') GROUP BY d"),
    all<{ d: string; plan: number; quick: number }>(
      "SELECT date(created_at) d, SUM(source = 'plan') plan, SUM(source = 'quick') quick FROM logs WHERE created_at >= date('now','-29 day') GROUP BY d",
    ),
    all<{ d: string; n: number }>("SELECT date(ts) d, COUNT(*) n FROM events WHERE type = 'confirm_all' AND ts >= date('now','-29 day') GROUP BY d"),
    one<Record<string, number>>(
      `SELECT COUNT(*) signed_up,
        SUM(u.consent_version IS NOT NULL) consented,
        SUM(EXISTS(SELECT 1 FROM profiles x WHERE x.user_id = u.id)) profile,
        SUM(EXISTS(SELECT 1 FROM user_foods x WHERE x.user_id = u.id AND x.status = 'keep')) foods,
        SUM(EXISTS(SELECT 1 FROM plans x WHERE x.user_id = u.id)) first_plan,
        SUM(EXISTS(SELECT 1 FROM logs x WHERE x.user_id = u.id)) first_log,
        SUM(EXISTS(SELECT 1 FROM events x WHERE x.user_id = u.id AND date(x.ts) > date(u.created_at))) came_back,
        SUM(EXISTS(SELECT 1 FROM plans x WHERE x.user_id = u.id GROUP BY x.user_id HAVING COUNT(*) >= 7)) week_of_plans
       FROM users u WHERE u.created_at >= datetime('now','-30 day')`,
    ),
    all<{ cohort: string; size: number; d1: number; d7: number; d30: number }>(
      `SELECT strftime('%Y-W%W', u.created_at) cohort, COUNT(*) size,
         SUM(EXISTS(SELECT 1 FROM events e WHERE e.user_id = u.id AND date(e.ts) = date(u.created_at, '+1 day'))) d1,
         SUM(EXISTS(SELECT 1 FROM events e WHERE e.user_id = u.id AND date(e.ts) BETWEEN date(u.created_at, '+6 day') AND date(u.created_at, '+8 day'))) d7,
         SUM(EXISTS(SELECT 1 FROM events e WHERE e.user_id = u.id AND date(e.ts) BETWEEN date(u.created_at, '+28 day') AND date(u.created_at, '+32 day'))) d30
       FROM users u WHERE u.created_at >= datetime('now','-120 day') GROUP BY cohort ORDER BY cohort DESC LIMIT 16`,
    ),
    one<{ meals: number; eaten: number; skipped: number; swapped: number }>(
      `SELECT COUNT(*) meals, SUM(status = 'eaten') eaten, SUM(status = 'skipped') skipped, SUM(why = 'Your pick.') swapped
       FROM (${pastMeals}) WHERE date >= date('now','-7 day')`,
    ),
    one<{ plans: number; soft: number; hard: number; confirms: number }>(
      `SELECT (SELECT COUNT(*) FROM plans WHERE created_at >= datetime('now','-7 day')) plans,
         (SELECT COUNT(*) FROM events WHERE type = 'plan_soft_miss' AND ts >= datetime('now','-7 day')) soft,
         (SELECT COUNT(*) FROM events WHERE type = 'plan_violation' AND ts >= datetime('now','-7 day')) hard,
         (SELECT COUNT(*) FROM events WHERE type = 'confirm_all' AND ts >= datetime('now','-7 day')) confirms`,
    ),
    all<{ bucket: string; meals: number; eaten: number }>(
      `SELECT CASE
          WHEN pref < 0 THEN '1: < 0' WHEN pref < 0.5 THEN '2: 0–0.5' WHEN pref < 1 THEN '3: 0.5–1'
          WHEN pref < 1.5 THEN '4: 1–1.5' ELSE '5: ≥ 1.5' END bucket,
         COUNT(*) meals, SUM(status = 'eaten') eaten
       FROM (SELECT json_extract(meta, '$.pref') pref, status FROM (${pastMeals}) WHERE meta IS NOT NULL AND date >= date('now','-60 day'))
       WHERE pref IS NOT NULL GROUP BY bucket ORDER BY bucket`,
    ),
    all<{ week: number; meals: number; eaten: number }>(
      `SELECT CAST((julianday(m.date) - julianday(date(u.created_at))) / 7 AS INTEGER) week, COUNT(*) meals, SUM(m.status = 'eaten') eaten
       FROM (${pastMeals}) m JOIN users u ON u.id = m.puid GROUP BY week HAVING week BETWEEN 0 AND 11 ORDER BY week`,
    ),
    all<{ type: string; n: number }>("SELECT type, COUNT(*) n FROM events WHERE ts >= datetime('now','-7 day') GROUP BY type ORDER BY n DESC"),
    all<{ food_id: string; n: number }>("SELECT food_id, COUNT(*) n FROM events WHERE type IN ('swap_out','dislike','never') AND ts >= datetime('now','-30 day') GROUP BY food_id ORDER BY n DESC LIMIT 15"),
    all<{ food_id: string; n: number }>("SELECT food_id, COUNT(*) n FROM events WHERE type IN ('ate','ate_adjusted','quick_logged','confirmed') AND ts >= datetime('now','-30 day') GROUP BY food_id ORDER BY n DESC LIMIT 15"),
    one<{ n: number }>('SELECT COUNT(DISTINCT user_id) n FROM push_subs'),
    one<{ n: number }>("SELECT COUNT(*) n FROM events WHERE type = 'reminder_sent' AND ts >= datetime('now','-7 day')"),
    one<{ n: number }>("SELECT COUNT(*) n FROM events WHERE type = 'open' AND ts >= datetime('now','-7 day')"),
    one<{ n: number }>("SELECT COUNT(*) n FROM foods WHERE owner_id IS NOT NULL AND source IN ('user','ai')"),
    one<{ n: number }>("SELECT COUNT(*) n FROM foods WHERE source = 'recipe'"),
    one<{ est: number; total: number }>("SELECT SUM(estimated) est, COUNT(*) total FROM logs WHERE created_at >= datetime('now','-30 day')"),
    all<{ ts: string; kind: string; message: string; rating: number | null; page: string | null }>('SELECT ts, kind, message, rating, page FROM feedback ORDER BY id DESC LIMIT 50'),
  ]);

  const days: AdminMetrics['daily'] = [];
  const m = (rows: { d: string; n: number }[]) => new Map(rows.map((r) => [r.d, r.n]));
  const [su, ac, cf] = [m(signupsDaily), m(activeDaily), m(confirmsDaily)];
  const lg = new Map(logsDaily.map((r) => [r.d, r]));
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    days.push({ date: d, signups: su.get(d) ?? 0, activeUsers: ac.get(d) ?? 0, mealsEaten: lg.get(d)?.plan ?? 0, quickLogs: lg.get(d)?.quick ?? 0, confirms: cf.get(d) ?? 0 });
  }

  const f = funnelRow ?? {};
  const funnel = [
    ['Signed up', f.signed_up], ['Accepted terms', f.consented], ['Set goal & body', f.profile], ['Picked foods', f.foods],
    ['Got first plan', f.first_plan], ['Logged a meal', f.first_log], ['Came back another day', f.came_back], ['7+ days of plans', f.week_of_plans],
  ].map(([step, users]) => ({ step: step as string, users: (users as number) ?? 0 }));

  const byQuality = new Map<string, number>();
  for (const food of CATALOG) byQuality.set(food.quality ?? 'reference', (byQuality.get(food.quality ?? 'reference') ?? 0) + 1);
  // Catalog foods by name; users' own foods stay anonymous (names can be personal).
  const name = (id: string) => catalogFood(id)?.name
    ?? (id.startsWith('r_') ? "(a user's recipe)" : id.startsWith('c_') || id.startsWith('ai_') ? "(a user's custom food)" : id.startsWith('off-') ? `Packaged product ${id.slice(4)}` : id);

  return {
    generatedAt: new Date().toISOString(),
    totals: { users: n(users), onboarded: n(onboarded), plans: n(plans), mealsLogged: n(mealsLogged), feedback: n(feedbackCount) },
    active: { dau: n(dau), wau: n(wau), mau: n(mau) },
    daily: days,
    funnel,
    retention: retention.map((r) => ({ ...r, d1: r.d1 / (r.size || 1), d7: r.d7 / (r.size || 1), d30: r.d30 / (r.size || 1) })),
    planQuality7d: {
      meals: quality?.meals ?? 0,
      acceptance: rate(quality?.eaten, quality?.meals),
      skipRate: rate(quality?.skipped, quality?.meals),
      swapRate: rate(quality?.swapped, quality?.meals),
      plans: validity?.plans ?? 0, softMisses: validity?.soft ?? 0, hardViolations: validity?.hard ?? 0, oneTapConfirms: validity?.confirms ?? 0,
    },
    learnerCalibration: calib.map((r) => ({ bucket: r.bucket.slice(3), meals: r.meals, acceptance: rate(r.eaten, r.meals) })),
    acceptanceByUserWeek: byWeek.map((r) => ({ week: r.week, meals: r.meals, acceptance: rate(r.eaten, r.meals) })),
    signals7d: signals,
    mostRejectedFoods: rejected.map((r) => ({ food: name(r.food_id), n: r.n })),
    mostEatenFoods: eaten.map((r) => ({ food: name(r.food_id), n: r.n })),
    reminders: { subscribedUsers: n(pushUsers), sent7d: n(sent), opened7d: n(opened) },
    data: {
      catalogFoods: CATALOG.length,
      byQuality: [...byQuality].map(([quality, count]) => ({ quality, n: count })),
      customFoods: n(customFoods), recipes: n(recipes),
      estimatedLogShare: rate(estShare?.est, estShare?.total),
    },
    feedback,
  };
}

/**
 * De-identified event export for offline analysis / re-training: user ids are replaced by a keyed hash,
 * payloads (which can contain free text) are dropped.
 */
export async function eventsCsv(env: Env, days: number): Promise<string> {
  const rows = await env.DB.prepare(
    `SELECT user_id, ts, type, food_id, slot_kind, reward FROM events WHERE ts >= datetime('now', ?) ORDER BY id LIMIT 200000`,
  ).bind(`-${days} day`).all<{ user_id: string; ts: string; type: string; food_id: string | null; slot_kind: string | null; reward: number | null }>();
  const salt = env.ADMIN_TOKEN ?? '';
  const ids = new Map<string, string>();
  const esc = (v: unknown) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = ['user,ts,type,food_id,slot,reward'];
  for (const r of rows.results) {
    let u = ids.get(r.user_id);
    if (!u) { u = (await sha256(salt + r.user_id)).slice(0, 12); ids.set(r.user_id, u); }
    lines.push([u, r.ts, r.type, r.food_id, r.slot_kind, r.reward].map(esc).join(','));
  }
  return lines.join('\n') + '\n';
}
