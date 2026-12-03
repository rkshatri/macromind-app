// Debug helper: print a plan + per-slot options for a synthetic user.  npx tsx scripts/debug-plan.ts [diet]
import catalog from '../data/foods.json';
import type { Food } from '../src/shared/types';
import { buildSlots } from '../src/core/schedule';
import { planDay, slotOptions, slotTargets, type PlanFood } from '../src/core/planner';
import { priorBeliefs, sample } from '../src/core/learner';
import { rngFrom } from '../src/core/util';
const diet = process.argv[2] ? [process.argv[2]] : ['vegetarian'];
const all = (catalog as Omit<Food, 'source'>[]).map((f) => ({ ...f, source: 'catalog' as const })).filter((f) => diet.every((d) => (f.diet as string[]).includes(d)));
const keptIds = new Set(all.filter((f) => f.starter).slice(0, 20).map((f) => f.id));
const foods: PlanFood[] = all.map((f) => ({ ...f, kept: keptIds.has(f.id) }));
const slots = buildSlots({ wake: '07:00', sleep: '23:00', blocks: [{ start: '09:00', end: '17:00', kind: 'work' }, { start: '18:00', end: '19:00', kind: 'workout' }] }, 4);
const targets = { kcal: 1830, protein: 140, carbs: 189, fat: 57 };
const rng = rngFrom('x'); const memo = new Map<string, number>();
const score = (id: string, s: { kind: string }) => { const k = id + s.kind; if (!memo.has(k)) memo.set(k, sample(priorBeliefs(), rng)); return memo.get(k)!; };
const input = { slots, foods, targets, score };
const byId = new Map(foods.map((f) => [f.id, f]));
const st = slotTargets(slots, targets);
slots.forEach((s, i) => {
  console.log(`\n${s.time} ${s.label} target ${Math.round(st[i].kcal)} kcal ${Math.round(st[i].protein)}P`);
  for (const o of slotOptions(s, st[i], input, byId)) console.log(`   obj ${o.obj.toFixed(2)} loss ${o.loss.toFixed(2)} pref ${o.pref.toFixed(2)} | ${o.items.map((x) => `${x.portion}×${x.foodId}${byId.get(x.foodId)!.kept ? '' : '*'}`).join(' + ')} = ${Math.round(o.totals.kcal)}kcal ${Math.round(o.totals.protein)}P`);
});
console.log('\nPLAN');
for (const p of planDay(input)) console.log(`${p.slot.time} ${p.slot.label}: ${p.items.map((x) => `${x.portion}×${x.foodId}${byId.get(x.foodId)!.kept ? '' : '*'}`).join(' + ')} ${p.totals.kcal}kcal ${p.totals.protein}P`);
