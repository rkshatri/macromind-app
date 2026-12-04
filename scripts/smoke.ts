/**
 * End-to-end API smoke test against a running Worker (default http://127.0.0.1:8787).
 *   npx tsx scripts/smoke.ts [baseUrl]
 * Walks a new user through onboarding, plan, eat/skip/swap/dislike, quick log, progress, recovery, delete.
 */
import { CONSENT_VERSION, type DayPlan, type Me, type Profile } from '../src/shared/types';

const BASE = process.argv[2] ?? 'http://127.0.0.1:8787';
let cookie = '';
let failures = 0;

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(BASE + '/api' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const json = await res.json();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(json)}`);
  return json as T;
}
function check(cond: unknown, msg: string) {
  console.log(`${cond ? '✓' : '✗'} ${msg}`);
  if (!cond) failures++;
}
const today = new Date().toISOString().slice(0, 10);
const pct = (a: number, b: number) => Math.round((100 * a) / b);

async function main() {
  const me0 = await api<Me>('POST', '/session');
  check(me0.user.id && !me0.onboarded, 'anonymous session created');

  let blocked = false;
  try { await api('PUT', '/profile', {}); } catch (e) { blocked = String(e).includes('403'); }
  check(blocked, 'profile blocked until consent');
  const meC = await api<Me>('POST', '/consent', { version: CONSENT_VERSION });
  check(meC.consent?.version === CONSENT_VERSION, 'consent recorded');
  let minor = false;
  try { await api('PUT', '/profile', { sex: 'female', birthYear: new Date().getFullYear() - 16, heightCm: 160, weightKg: 50, activity: 'light', goal: 'lose', rate: 0.005, diet: [], units: 'metric', mealsPerDay: 3 }); } catch (e) { minor = String(e).includes('18'); }
  check(minor, 'under-18 rejected');

  const profile = await api<Profile>('PUT', '/profile', {
    allergies: ['peanut', 'tree_nut', 'sesame'], health: { pregnant: false, kidney: false, diabetes: false, eatingDisorder: false },
    sex: 'female', birthYear: 1994, heightCm: 168, weightKg: 70, activity: 'moderate', goal: 'lose', rate: 0.005,
    diet: ['vegetarian'], units: 'metric', mealsPerDay: 4,
  });
  check(profile.targets.kcal > 1300 && profile.targets.protein > 90, `targets: ${JSON.stringify(profile.targets)}`);

  await api('PUT', '/schedule', {
    default: { wake: '07:00', sleep: '23:00', blocks: [{ start: '09:00', end: '17:00', kind: 'work' }, { start: '18:00', end: '19:00', kind: 'workout', intensity: 'moderate' }] },
    weekdays: {},
  });
  const starter = await api<{ foods: { id: string; diet: string[] }[] }>('GET', '/foods/starter');
  const veg = starter.foods.filter((f) => f.diet.includes('vegetarian')).map((f) => f.id);
  await api('PUT', '/my-foods', { keep: veg.slice(0, 20) });
  const me1 = await api<Me>('GET', '/me');
  check(me1.onboarded, `onboarded with ${me1.myFoodCount} foods`);

  const t0 = Date.now();
  let plan = await api<DayPlan>('GET', `/plan?date=${today}&now=08:00`);
  check(plan.meals.length >= 4, `plan generated in ${Date.now() - t0} ms: ${plan.meals.map((m) => `${m.time} ${m.label}`).join(' | ')}`);
  check(Math.abs(plan.projected.kcal - plan.targets.kcal) / plan.targets.kcal < 0.1, `projected kcal ${plan.projected.kcal} vs ${plan.targets.kcal} (${pct(plan.projected.kcal, plan.targets.kcal)}%)`);
  check(plan.projected.protein >= plan.targets.protein * 0.85, `projected protein ${plan.projected.protein} vs ${plan.targets.protein}`);
  for (const m of plan.meals) console.log(`    ${m.time} ${m.label}: ${m.items.map((i) => `${i.portion}× ${i.name}`).join(' + ')} — ${m.totals.kcal} kcal / ${m.totals.protein}P · ${m.why}`);

  const starterAll = await api<{ foods: { id: string; allergens?: string[] | null }[] }>('GET', '/foods/starter');
  const allergic = new Set(starterAll.foods.filter((f) => !f.allergens || f.allergens.some((a) => ['peanut', 'tree_nut', 'sesame'].includes(a))).map((f) => f.id));
  check(!plan.meals.some((m) => m.items.some((i) => allergic.has(i.foodId))), 'no allergen foods in plan');
  const again = await api<DayPlan>('GET', `/plan?date=${today}&now=08:00`);
  check(JSON.stringify(again.meals) === JSON.stringify(plan.meals), 'plan is stable across reloads');

  const [b, l] = plan.meals;
  plan = await api<DayPlan>('POST', `/meals/${b.id}/eat`, { now: '08:10' });
  check(plan.meals[0].status === 'eaten' && plan.eaten.kcal === b.totals.kcal, 'ate breakfast → logged');

  const alts = await api<{ options: { items: { foodId: string; portion: number }[] }[] }>('GET', `/meals/${l.id}/alternatives`);
  check(alts.options.length >= 2, `${alts.options.length} swap alternatives`);
  plan = await api<DayPlan>('POST', `/meals/${l.id}/swap`, { items: alts.options[0].items, now: '11:00' });
  check(plan.meals[1].items[0].foodId === alts.options[0].items[0].foodId, 'swapped lunch');

  const dinner = plan.meals.find((m) => m.kind === 'dinner' || m.label.startsWith('Dinner'))!;
  const disliked = dinner.items[0].foodId;
  plan = await api<DayPlan>('POST', `/meals/${dinner.id}/dislike`, { foodId: disliked, now: '11:00' });
  check(!plan.meals.find((m) => m.id === dinner.id)!.items.some((i) => i.foodId === disliked), 'dislike replaced the food');

  const parsed = await api<{ items: { food: { id: string } | null; portion: number; text: string }[] }>('POST', '/log/parse', { text: '2 eggs and a banana' });
  check(parsed.items.length === 2 && parsed.items.every((i) => i.food), `parsed: ${parsed.items.map((i) => `${i.portion}× ${i.food?.id}`).join(', ')}`);
  plan = await api<DayPlan>('POST', '/log', { date: today, time: '15:00', items: parsed.items.map((i) => ({ foodId: i.food!.id, portion: i.portion })), now: '15:00' });
  check(plan.logs.some((x) => x.source === 'quick'), `quick log added; notice: ${plan.notice ?? '—'}`);
  // Whole meals never shrink below half a plate, so an unplanned afternoon snack can leave the day ~15–20% over.
  check(Math.abs(plan.projected.kcal - plan.targets.kcal) / plan.targets.kcal < 0.2, `after deviations, projected ${plan.projected.kcal} vs ${plan.targets.kcal}`);

  const snack = plan.meals.find((m) => m.status === 'planned' && m.time > '15:00');
  if (snack) {
    plan = await api<DayPlan>('POST', `/meals/${snack.id}/skip`, { now: '15:05' });
    check(plan.meals.find((m) => m.id === snack.id)!.status === 'skipped', 'skipped a meal');
    plan = await api<DayPlan>('POST', `/meals/${snack.id}/undo`, { now: '15:05' });
    check(plan.meals.find((m) => m.id === snack.id)!.status === 'planned', 'undo skip');
  }
  const regen = await api<DayPlan>('POST', '/plan/regenerate', { date: today, now: '15:10' });
  check(regen.meals.filter((m) => m.status === 'eaten').length === 1, 'regenerate keeps eaten meals');

  // Meal prep: pin today's dinner; tomorrow's dinner should reuse the same foods.
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const dinnerNow = plan.meals.find((m) => m.kind === 'dinner')!;
  plan = await api<DayPlan>('POST', `/meals/${dinnerNow.id}/pin`, { now: '15:20' });
  const pinnedMeal = plan.meals.find((m) => m.id === dinnerNow.id)!;
  check(pinnedMeal.pinned, 'pinned dinner (meal prep)');
  const tmr = await api<DayPlan>('GET', `/plan?date=${tomorrow}&now=07:00`);
  const tmrDinner = tmr.meals.find((m) => m.kind === 'dinner')!;
  check(tmrDinner.pinned && tmrDinner.items.map((i) => i.foodId).join() === pinnedMeal.items.map((i) => i.foodId).join(), 'tomorrow repeats the meal-prep dinner');
  check(Math.abs(tmr.projected.kcal - tmr.targets.kcal) / tmr.targets.kcal < 0.1, `tomorrow still on target with the pin: ${tmr.projected.kcal}/${tmr.targets.kcal}`);
  await api<DayPlan>('POST', `/meals/${tmrDinner.id}/unpin`, {});

  const late = await api<DayPlan>('GET', `/plan?date=${today}&now=23:30`);
  check(late.pendingConfirm >= 1, `${late.pendingConfirm} meals pending confirmation at 23:30`);
  const confirmed = await api<DayPlan>('POST', '/plan/confirm', { date: today, now: '23:30' });
  check(confirmed.pendingConfirm === 0 && confirmed.meals.every((m) => m.status !== 'planned'), 'one tap confirmed the rest of the day');

  const search = await api<{ foods: { name: string }[] }>('GET', '/foods/search?q=chick');
  check(search.foods.length > 0, `search "chick": ${search.foods.slice(0, 3).map((f) => f.name).join(', ')}`);
  const custom = await api<{ food: { id: string } }>('POST', '/foods', { name: "Mom's lentil soup", serving: '1 bowl', kcal: 320, protein: 18, carbs: 45, fat: 7, role: 'meal', mealTypes: ['lunch', 'dinner'] });
  check(custom.food.id.startsWith('c_'), 'custom food created');

  // Home-cooked recipe: whole pot in, per-serving food out.
  const rec = await api<{ food: { id: string; kcal: number; protein: number; allergens: string[] | null; diet: string[]; quality: string; recipe: { servings: number } } }>('POST', '/recipes', {
    name: 'Chicken pasta bake', servings: 4, ingredients: [{ foodId: 'chicken-breast', portion: 4 }, { foodId: 'pasta', portion: 4 }, { foodId: 'milk-whole', portion: 1 }],
  });
  check(rec.food.id.startsWith('r_') && Math.abs(rec.food.kcal - 423) <= 1, `recipe per serving: ${rec.food.kcal} kcal / ${rec.food.protein} P`);
  check(JSON.stringify([...(rec.food.allergens ?? [])].sort()) === '["dairy","wheat"]' && rec.food.diet.length === 0, `recipe allergens = union (${rec.food.allergens}), diet = intersection`);
  check(rec.food.quality === 'recipe_estimate', 'recipe labelled as estimate');
  const rec2 = await api<{ food: { kcal: number } }>('PUT', `/recipes/${rec.food.id}`, { name: 'Chicken pasta bake', servings: 5, ingredients: [{ foodId: 'chicken-breast', portion: 4 }, { foodId: 'pasta', portion: 4 }, { foodId: 'milk-whole', portion: 1 }] });
  check(rec2.food.kcal < rec.food.kcal, 'recipe edited (5 servings → smaller portions)');
  const est = await api<DayPlan>('POST', '/log', { date: today, time: '21:00', items: [{ foodId: rec.food.id, portion: 1.5, estimated: true }], now: '23:45' });
  check(est.logs.some((l) => l.foodId === rec.food.id && l.estimated && l.portion === 1.5), 'logged 1.5 servings, flagged as an estimate');
  await api('POST', '/events/open', { src: 'push' });

  await api('PUT', '/weight', { date: today, kg: 70 });
  const prog = await api<{ days: unknown[]; streak: number; tdeeNote: string }>('GET', `/progress?days=30&today=${today}`);
  check(prog.days.length === 30 && prog.streak >= 1, `progress: streak ${prog.streak}; ${prog.tdeeNote}`);

  await api('POST', '/feedback', { kind: 'idea', message: 'Smoke test feedback', rating: 5, page: '/today' });
  const { code } = await api<{ code: string }>('POST', '/account/recovery');
  check(/^MM-/.test(code), 'recovery code issued');
  const oldCookie = cookie;
  cookie = '';
  const restored = await api<Me>('POST', '/account/restore', { code: code.toLowerCase().replace(/-/g, ' ') });
  check(restored.user.id === me0.user.id, 'restored account on a "new device" with the code');
  cookie = oldCookie;

  const ADMIN = process.env.ADMIN_TOKEN ?? 'dev-admin-token-0123456789';
  const noAdmin = await fetch(BASE + '/api/admin/metrics');
  check(noAdmin.status === 401, 'admin metrics need the token');
  const am = await fetch(BASE + '/api/admin/metrics', { headers: { authorization: `Bearer ${ADMIN}` } });
  const metrics = (await am.json()) as { totals: { users: number }; funnel: { step: string; users: number }[]; data: { recipes: number; estimatedLogShare: number } };
  check(am.ok && metrics.totals.users >= 1 && metrics.funnel.length >= 6, `admin metrics: ${metrics.totals?.users} users; funnel ${metrics.funnel?.map((f) => f.users).join('→')}`);
  check(metrics.data?.recipes >= 1, `admin data quality: ${metrics.data?.recipes} recipes, ${Math.round((metrics.data?.estimatedLogShare ?? 0) * 100)}% estimated logs`);
  const csv = await fetch(BASE + '/api/admin/events.csv?days=7', { headers: { authorization: `Bearer ${ADMIN}` } });
  const csvText = await csv.text();
  check(csv.ok && csvText.split('\n').length > 2 && !csvText.includes(me0.user.id), 'events CSV export is de-identified');

  const csrf = await fetch(BASE + '/api/feedback', { method: 'POST', headers: { 'content-type': 'text/plain', cookie }, body: 'x' });
  check(csrf.status === 415, 'non-JSON POST rejected (CSRF guard)');
  const noauth = await fetch(BASE + '/api/me');
  check(noauth.status === 401, 'unauthenticated /me → 401');

  await api('DELETE', '/account');
  const gone = await fetch(BASE + '/api/me', { headers: { cookie } });
  check(gone.status === 401, 'account deleted');

  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
