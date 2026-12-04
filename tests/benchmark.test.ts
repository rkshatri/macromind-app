/**
 * Planner benchmark: plans a day for a grid of personas and validates every plan.
 * - Hard violations (allergen, diet, ban, portion bounds) must be ZERO, always.
 * - Quality: % of plans within ±10% kcal and ≥85% protein. Tracked as a regression floor.
 * Prints a scorecard so changes to the planner can be compared.
 */
import { describe, expect, it } from 'vitest';
import type { Allergen, DaySchedule, DietTag, ProfileInput } from '../src/shared/types';
import { CATALOG } from '../src/worker/foods';
import { computeTargets, formulaTdee, safetyRules } from '../src/core/nutrition';
import { buildSlots } from '../src/core/schedule';
import { planDay, type PlanFood } from '../src/core/planner';
import { priorBeliefs, sample } from '../src/core/learner';
import { foodAllowed, validatePlan, type Constraints } from '../src/core/validate';
import { rngFrom, sumM, toMin } from '../src/core/util';
import { shortBy, topUp } from '../src/core/topup';

const NOW = new Date('2026-12-01');

const DIETS: DietTag[][] = [[], ['vegetarian'], ['vegan'], ['pescatarian'], ['gluten_free'], ['dairy_free']];
const ALLERGIES: Allergen[][] = [[], ['peanut', 'tree_nut'], ['dairy', 'egg'], ['wheat', 'soy'], ['fish', 'shellfish', 'sesame']];
const SCHEDULES: Record<string, DaySchedule> = {
  office: { wake: '07:00', sleep: '23:00', blocks: [{ start: '09:00', end: '17:00', kind: 'work' }] },
  gym_evening: { wake: '06:30', sleep: '22:30', blocks: [{ start: '08:30', end: '17:00', kind: 'work' }, { start: '17:30', end: '18:45', kind: 'workout' }] },
  gym_morning: { wake: '05:30', sleep: '22:00', blocks: [{ start: '06:00', end: '07:00', kind: 'workout' }, { start: '08:00', end: '16:30', kind: 'work' }] },
  night_shift: { wake: '15:00', sleep: '07:00', blocks: [{ start: '19:00', end: '05:00', kind: 'work' }] },
};
const BODIES: Pick<ProfileInput, 'sex' | 'birthYear' | 'heightCm' | 'weightKg' | 'activity' | 'goal' | 'rate'>[] = [
  { sex: 'male', birthYear: 1995, heightCm: 180, weightKg: 85, activity: 'moderate', goal: 'lose', rate: 0.005 },
  { sex: 'female', birthYear: 1990, heightCm: 163, weightKg: 62, activity: 'light', goal: 'maintain', rate: 0 },
  { sex: 'male', birthYear: 2001, heightCm: 175, weightKg: 70, activity: 'very_active', goal: 'gain', rate: 0.0025 },
  { sex: 'unspecified', birthYear: 1975, heightCm: 170, weightKg: 95, activity: 'sedentary', goal: 'lose', rate: 0.0075 },
];

interface Result { short?: boolean; fixes?: number; fixedKcal?: number; key: string; hard: number; kcalOk: boolean; proteinOk: boolean; empty: number; dups: number }

function runPersona(diet: DietTag[], allergies: Allergen[], body: (typeof BODIES)[number], sched: string, meals: 3 | 4 | 5, i: number): Result {
  const profile: ProfileInput = {
    ...body, diet, allergies, units: 'metric', mealsPerDay: meals,
    health: { pregnant: false, kidney: false, diabetes: false, eatingDisorder: false },
  };
  const targets = computeTargets(profile, formulaTdee(profile, NOW), NOW);
  const c: Constraints = { allergies, diet, banned: new Set(), trusted: new Set() };
  const allowed = CATALOG.filter((f) => !foodAllowed(f, c));
  // The user "keeps" the starter foods that fit them (what onboarding shows).
  const kept = new Set(allowed.filter((f) => f.starter).map((f) => f.id));
  const pool: PlanFood[] = allowed.map((f) => ({ ...f, kept: kept.has(f.id) }));
  const slots = buildSlots(SCHEDULES[sched], meals);
  const rng = rngFrom('bench' + i);
  const memo = new Map<string, number>();
  const plan = planDay({
    slots, foods: pool, targets,
    score: (id, s) => { const k = id + s.kind; if (!memo.has(k)) memo.set(k, sample(priorBeliefs(), rng)); return memo.get(k)!; },
  });
  // Validate against the FULL catalog, so a planner bug that leaks a filtered food is caught.
  const byId = new Map(CATALOG.map((f) => [f.id, f]));
  const v = validatePlan(plan, byId, targets, c);
  const tot = sumM(plan.map((p) => p.totals));
  const short = shortBy(targets, tot);
  let fixes = 0, fixedKcal = 0;
  if (short.kcal || short.protein) {
    const ms = plan.map((p, k) => ({ id: 'm' + k, kind: p.slot.kind, label: p.slot.label, time: p.slot.time, status: 'planned', items: p.items }));
    const t = topUp({ targets, projected: tot, meals: ms, foods: byId, snacks: pool.filter((f) => f.role === 'snack'), nowMin: toMin(SCHEDULES[sched].wake), latestMin: Math.min(21.5 * 60, toMin(SCHEDULES[sched].sleep) - 60) });
    fixes = t?.options.length ?? 0;
    fixedKcal = Math.max(0, ...(t?.options.map((o) => o.add.kcal) ?? [0]));
  }
  return {
    short: !!(short.kcal || short.protein), fixes, fixedKcal,
    key: `${diet.join('+') || 'any'}|${allergies.join('+') || 'none'}|${body.sex}-${body.goal}|${sched}|${meals}`,
    hard: v.filter((x) => x.severity === 'hard').length,
    kcalOk: Math.abs(tot.kcal - targets.kcal) / targets.kcal <= 0.1,
    proteinOk: tot.protein >= targets.protein * 0.85,
    empty: plan.filter((p) => !p.items.length).length,
    dups: (() => { const ids = plan.flatMap((p) => p.items.map((x) => x.foodId)); return ids.length - new Set(ids).size; })(),
  };
}

describe('planner benchmark', () => {
  const results: Result[] = [];
  let i = 0;
  for (const diet of DIETS) for (const allergies of ALLERGIES) for (const [b, body] of BODIES.entries()) {
    const sched = Object.keys(SCHEDULES)[(i + b) % 4];
    const meals = ([3, 4, 5] as const)[i % 3];
    results.push(runPersona(diet, allergies, body, sched, meals, i++));
  }

  it('never violates allergies, diet or portion bounds (hard constraints)', () => {
    const bad = results.filter((r) => r.hard > 0);
    expect(bad.map((r) => r.key)).toEqual([]);
  });

  it('never plans the same meal twice in a day', () => {
    expect(results.filter((r) => r.dups > 0).map((r) => r.key)).toEqual([]);
  });

  it('hits calories and protein for most personas', () => {
    const n = results.length;
    const kcal = results.filter((r) => r.kcalOk).length / n;
    const protein = results.filter((r) => r.proteinOk).length / n;
    const both = results.filter((r) => r.kcalOk && r.proteinOk).length / n;
    const empty = results.filter((r) => r.empty > 0).length;
    const misses = results.filter((r) => !(r.kcalOk && r.proteinOk)).map((r) => `${r.key}${r.kcalOk ? '' : ' kcal'}${r.proteinOk ? '' : ' protein'}`);
    console.log(`\nPlanner scorecard (${n} personas): kcal ±10% ${(kcal * 100).toFixed(0)}% · protein ≥85% ${(protein * 100).toFixed(0)}% · both ${(both * 100).toFixed(0)}% · plans with an empty meal: ${empty}`);
    if (misses.length) console.log('  misses:\n   ' + misses.join('\n   '));
    const shortOnes = results.filter((r) => r.short);
    console.log(`  short plans: ${shortOnes.length} · with a one-tap fix: ${shortOnes.filter((r) => r.fixes! > 0).length}`);
    for (const r of shortOnes) console.log(`   ${r.key}: ${r.fixes} fix(es), up to +${Math.round(r.fixedKcal!)} kcal`);
    expect(kcal).toBeGreaterThanOrEqual(0.95);
    expect(both).toBeGreaterThanOrEqual(0.85);
  });
});

describe('safety rules', () => {
  const base: ProfileInput = {
    sex: 'female', birthYear: 1995, heightCm: 165, weightKg: 60, activity: 'light', goal: 'lose', rate: 0.01,
    diet: [], units: 'metric', mealsPerDay: 3, allergies: [], health: { pregnant: false, kidney: false, diabetes: false, eatingDisorder: false },
  };
  it('blocks weight loss when underweight', () => {
    const r = safetyRules({ ...base, weightKg: 48 }, NOW);
    expect(r.effectiveGoal).toBe('maintain');
    expect(r.notes.join()).toMatch(/BMI/);
  });
  it('no deficit in pregnancy or with an eating-disorder history; ED hides numbers', () => {
    expect(safetyRules({ ...base, health: { ...base.health, pregnant: true } }, NOW).effectiveGoal).toBe('maintain');
    const ed = safetyRules({ ...base, health: { ...base.health, eatingDisorder: true } }, NOW);
    expect(ed.effectiveGoal).toBe('maintain');
    expect(ed.hideNumbers).toBe(true);
    expect(safetyRules({ ...base, hideNumbers: false, health: { ...base.health, eatingDisorder: true } }, NOW).hideNumbers).toBe(false);
  });
  it('caps protein for kidney disease and rate for diabetes', () => {
    const k = computeTargets({ ...base, health: { ...base.health, kidney: true } }, 2000, NOW);
    expect(k.protein).toBeLessThanOrEqual(Math.ceil(60 * 0.8));
    expect(safetyRules({ ...base, weightKg: 80, health: { ...base.health, diabetes: true } }, NOW).rate).toBe(0.005);
  });
  it('maintenance targets equal TDEE when the goal is overridden', () => {
    const t = computeTargets({ ...base, health: { ...base.health, pregnant: true } }, 2100, NOW);
    expect(t.kcal).toBe(2100);
  });
});
