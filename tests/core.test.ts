import { describe, expect, it } from 'vitest';
import type { Food, ProfileInput } from '../src/shared/types';
import { CATALOG } from '../src/worker/foods';
import { adaptiveTdee, computeTargets, formulaTdee } from '../src/core/nutrition';
import { buildSlots } from '../src/core/schedule';
import { isMeal, planDay, type PlanFood } from '../src/core/planner';
import { learn, priorBeliefs, REWARD, sample, expected, type FoodSlotBeliefs } from '../src/core/learner';
import { parseQuantity, ruleParse, toPortion } from '../src/core/parser';
import { addDays, rngFrom, sumM } from '../src/core/util';
import { dishName } from '../src/worker/parse';

const INGREDIENTS: Food[] = CATALOG.filter((f) => f.role !== 'meal');

const profile: ProfileInput = {
  sex: 'male', birthYear: 1996, heightCm: 180, weightKg: 82, activity: 'moderate', goal: 'lose', rate: 0.005,
  diet: [], units: 'metric', mealsPerDay: 4,
  allergies: [], health: { pregnant: false, kidney: false, diabetes: false, eatingDisorder: false },
};

describe('nutrition', () => {
  it('computes sane targets', () => {
    const tdee = formulaTdee(profile, new Date('2026-12-01'));
    expect(tdee).toBeGreaterThan(2500);
    expect(tdee).toBeLessThan(3000);
    const t = computeTargets(profile, tdee, new Date('2026-12-01'));
    expect(t.kcal).toBeLessThan(tdee);
    expect(t.protein).toBeGreaterThanOrEqual(150);
    const macroKcal = t.protein * 4 + t.carbs * 4 + t.fat * 9;
    expect(Math.abs(macroKcal - t.kcal) / t.kcal).toBeLessThan(0.05);
  });

  it('never goes below a safe floor', () => {
    const tiny: ProfileInput = { ...profile, sex: 'female', heightCm: 150, weightKg: 45, activity: 'sedentary', rate: 0.01 };
    expect(computeTargets(tiny, formulaTdee(tiny)).kcal).toBeGreaterThanOrEqual(1200);
  });

  it('learns real expenditure from intake + weight trend', () => {
    // User eats 2200/day and loses 0.5 kg/week → true TDEE ≈ 2200 + 550 = 2750.
    const start = '2026-11-01';
    const days = Array.from({ length: 28 }, (_, i) => ({ date: addDays(start, i), kcal: 2200, logged: true }));
    const weights = Array.from({ length: 10 }, (_, i) => ({ date: addDays(start, i * 3), kg: 85 - (0.5 / 7) * i * 3 }));
    const r = adaptiveTdee(days, weights, 2500);
    expect(r.tdee).not.toBeNull();
    expect(r.tdee!).toBeGreaterThan(2650);
    expect(r.tdee!).toBeLessThan(2800);
    expect(r.trendKgPerWeek).toBeCloseTo(-0.5, 1);
  });

  it('asks for more data before adapting', () => {
    const r = adaptiveTdee([{ date: '2026-11-01', kcal: 2000, logged: true }], [], 2500);
    expect(r.tdee).toBeNull();
    expect(r.note).toMatch(/more fully-logged days/);
  });
});

describe('schedule → slots', () => {
  it('places meals around work and a workout', () => {
    const slots = buildSlots(
      { wake: '06:30', sleep: '22:30', blocks: [{ start: '09:00', end: '17:00', kind: 'work' }, { start: '17:30', end: '18:30', kind: 'workout' }] },
      4,
    );
    const kinds = slots.map((s) => s.kind);
    expect(kinds[0]).toBe('breakfast');
    expect(slots.some((s) => s.label.includes('post-workout') || s.kind === 'post_workout')).toBe(true);
    // No meal inside the workout.
    for (const s of slots) expect(s.minutes < 17 * 60 || s.minutes > 18.5 * 60).toBe(true);
    expect(slots.reduce((a, s) => a + s.share, 0)).toBeCloseTo(1, 5);
    // Times strictly increasing and spaced.
    for (let i = 1; i < slots.length; i++) expect(slots[i].minutes - slots[i - 1].minutes).toBeGreaterThanOrEqual(60);
  });

  it('handles two workouts in a day (yoga 7am, CrossFit 9am)', () => {
    for (const wake of ['06:00', '06:45']) {
      const slots = buildSlots({ wake, sleep: '22:00', blocks: [
        { start: '07:00', end: '08:00', kind: 'workout', intensity: 'light' },
        { start: '09:00', end: '10:00', kind: 'workout', intensity: 'hard' },
      ] }, 4);
      const workouts = [[7 * 60, 8 * 60], [9 * 60, 10 * 60]];
      for (const s of slots) {
        for (const [a, b] of workouts) {
          expect(s.minutes <= a - 30 || s.minutes >= b).toBe(true); // nothing during or just before a session
          if (s.isMeal) expect(s.minutes <= a - 60 || s.minutes >= b).toBe(true); // full meals an hour clear
        }
      }
      expect(slots.some((s) => s.label === 'Between workouts')).toBe(true);
      expect(slots.find((s) => s.minutes >= 10 * 60 && s.isMeal)?.label).toMatch(/post-workout/);
    }
  });

  it('uses workout names in meal labels and keeps meals out of busy blocks', () => {
    const slots = buildSlots({ wake: '06:00', sleep: '22:00', blocks: [
      { start: '07:00', end: '08:00', kind: 'workout', label: 'Yoga' },
      { start: '09:00', end: '10:00', kind: 'workout', label: 'CrossFit' },
      { start: '12:00', end: '14:00', kind: 'busy', label: 'Team meeting' },
      { start: '18:30', end: '19:30', kind: 'busy', label: 'School pickup' },
    ] }, 4);
    const labels = slots.map((s) => s.label);
    expect(labels).toContain('Before Yoga');
    expect(labels).toContain('Between Yoga and CrossFit');
    expect(labels.some((l) => l.endsWith('after CrossFit'))).toBe(true);
    for (const s of slots) {
      expect(s.minutes <= 12 * 60 - 30 || s.minutes >= 14 * 60 + 15).toBe(true);
      expect(s.minutes <= 18.5 * 60 - 30 || s.minutes >= 19.5 * 60 + 15).toBe(true);
    }
    // Unnamed workouts keep the generic labels.
    const plain = buildSlots({ wake: '06:00', sleep: '22:00', blocks: [{ start: '07:00', end: '08:00', kind: 'workout', label: 'Workout' }] }, 3);
    expect(plain.some((s) => s.label === 'Pre-workout')).toBe(true);
  });

  it('handles night shifts (sleep after midnight)', () => {
    const slots = buildSlots({ wake: '14:00', sleep: '06:00', blocks: [] }, 3);
    expect(slots).toHaveLength(3);
    expect(slots[0].time).toBe('14:45');
  });
});

function pool(diet: string[] = [], keptIds?: string[]): PlanFood[] {
  const foods = CATALOG.filter((f) => diet.every((d) => (f.diet as string[]).includes(d)));
  const kept = new Set(keptIds ?? foods.filter((f) => f.starter).map((f) => f.id));
  return foods.map((f) => ({ ...f, kept: kept.has(f.id) }));
}

describe('planner', () => {
  const targets = computeTargets(profile, formulaTdee(profile));
  const slots = buildSlots({ wake: '07:00', sleep: '23:00', blocks: [{ start: '09:00', end: '17:00', kind: 'work' }] }, 4);

  for (const diet of [[], ['vegetarian'], ['vegan']]) {
    it(`hits targets for diet=${diet.join(',') || 'any'}`, () => {
      const rng = rngFrom('t' + diet.join());
      const memo = new Map<string, number>();
      const plan = planDay({
        slots, foods: pool(diet), targets,
        score: (id, s) => { const k = id + s.kind; if (!memo.has(k)) memo.set(k, sample(priorBeliefs(), rng)); return memo.get(k)!; },
      });
      const tot = sumM(plan.map((p) => p.totals));
      expect(plan).toHaveLength(slots.length);
      for (const p of plan) expect(p.items.length).toBeGreaterThan(0);
      expect(Math.abs(tot.kcal - targets.kcal) / targets.kcal).toBeLessThan(0.08);
      expect(tot.protein).toBeGreaterThan(targets.protein * (diet.includes('vegan') ? 0.8 : 0.9));
      // Mostly foods the user keeps.
      const newFoods = plan.flatMap((p) => p.items).filter((i) => !pool(diet).find((f) => f.id === i.foodId)!.kept);
      expect(newFoods.length).toBeLessThanOrEqual(2);
    });
  }

  it('only uses breakfast-appropriate foods at breakfast', () => {
    const plan = planDay({ slots, foods: pool(), targets, score: () => 0 });
    const byId = new Map(CATALOG.map((f) => [f.id, f]));
    for (const it of plan[0].items) expect(byId.get(it.foodId)!.mealTypes).toContain('breakfast');
  });

  it('plans one whole meal per meal slot and one simple item per snack', () => {
    const plan = planDay({ slots, foods: pool(), targets, score: () => 0 });
    const byId = new Map(CATALOG.map((f) => [f.id, f]));
    for (const p of plan) {
      expect(p.items).toHaveLength(1);
      const f = byId.get(p.items[0].foodId)!;
      if (p.slot.isMeal) expect(isMeal(f)).toBe(true);
      else expect(f.role).toBe('snack');
    }
  });

  it('never repeats a meal within a day', () => {
    for (const diet of [[], ['vegan']]) {
      for (let seed = 0; seed < 10; seed++) {
        const rng = rngFrom('dup' + seed + diet.join());
        const memo = new Map<string, number>();
        const plan = planDay({
          slots: buildSlots({ wake: '07:00', sleep: '23:00', blocks: [] }, 5), foods: pool(diet), targets,
          score: (id, s) => { const k = id + s.kind; if (!memo.has(k)) memo.set(k, sample(priorBeliefs(), rng)); return memo.get(k)!; },
        });
        const ids = plan.flatMap((p) => p.items.map((i) => i.foodId));
        expect(new Set(ids).size).toBe(ids.length);
      }
    }
  });

  it('variety mode avoids yesterday\'s meals; "same" mode brings them back', () => {
    const foods = pool();
    const day1 = planDay({ slots, foods, targets, score: () => 0 });
    const yesterday = new Set(day1.flatMap((p) => p.items.map((i) => i.foodId)));
    const day2 = planDay({ slots, foods, targets, score: () => 0, yesterday, variety: 'varied' });
    for (const p of day2) for (const i of p.items) expect(yesterday.has(i.foodId)).toBe(false);
    const same = planDay({ slots, foods, targets, score: () => 0, yesterday, variety: 'same' });
    expect(same.flatMap((p) => p.items).filter((i) => yesterday.has(i.foodId)).length).toBeGreaterThan(0);
  });

  it('falls back to yesterday\'s meal when it is the only option', () => {
    const foods = pool();
    const breakfasts = foods.filter((f) => isMeal(f) && f.mealTypes.includes('breakfast'));
    const only = breakfasts[0];
    const limited = foods.filter((f) => !(isMeal(f) && f.mealTypes.includes('breakfast')) || f.id === only.id);
    const plan = planDay({ slots, foods: limited, targets, score: () => 0, yesterday: new Set([only.id]), variety: 'varied' });
    expect(plan[0].items[0]?.foodId).toBe(only.id);
  });
});

describe('learner', () => {
  it('moves beliefs toward rewards and shares across users', () => {
    let b = priorBeliefs();
    for (let i = 0; i < 5; i++) b = learn(b, REWARD.ate);
    expect(expected(b)).toBeGreaterThan(0.6);
    expect(b.globalFood.mean).toBeGreaterThan(0);
  });

  /**
   * Simulated user: loves foods A, hates foods B. Every day we plan, the user eats what they love,
   * swaps away what they hate. Liked foods should come to dominate the plan.
   */
  it('learns a simulated user\'s taste within ~2 weeks', () => {
    // A realistic onboarding: ~5 breakfasts, ~8 lunch/dinner meals, a few snacks.
    const all = pool();
    const starters = all.filter((f) => f.starter);
    const picks = [
      ...starters.filter((f) => isMeal(f) && f.mealTypes.includes('breakfast')).slice(0, 5),
      ...starters.filter((f) => isMeal(f) && !f.mealTypes.includes('breakfast')).slice(0, 8),
      ...starters.filter((f) => f.role === 'snack').slice(0, 4),
    ].map((f) => f.id);
    const foods = pool([], picks);
    const kept = foods.filter((f) => f.kept);
    const mains = kept.filter((f) => isMeal(f));
    const loves = new Set(mains.filter((_, i) => i % 3 === 0).map((f) => f.id));
    const hates = new Set(mains.filter((_, i) => i % 3 === 1).map((f) => f.id));
    const beliefs = new Map<string, FoodSlotBeliefs>();
    const get = (id: string, slot: string) => beliefs.get(id + slot) ?? priorBeliefs();
    const targets = computeTargets(profile, formulaTdee(profile));
    const slots = buildSlots({ wake: '07:00', sleep: '23:00', blocks: [] }, 3);

    const lovedShare: number[] = [];
    for (let day = 0; day < 21; day++) {
      const rng = rngFrom('day' + day);
      const memo = new Map<string, number>();
      const plan = planDay({
        slots, foods, targets,
        score: (id, s) => { const k = id + s.kind; if (!memo.has(k)) memo.set(k, sample(get(id, s.kind), rng)); return memo.get(k)!; },
      });
      const planMains = plan.map((p) => p.items[0].foodId);
      lovedShare.push(planMains.filter((id) => loves.has(id)).length / planMains.length);
      for (const p of plan) for (const it of p.items) {
        const r = loves.has(it.foodId) ? REWARD.ate : hates.has(it.foodId) ? REWARD.dislike : REWARD.ate * 0.3;
        beliefs.set(it.foodId + p.slot.kind, learn(get(it.foodId, p.slot.kind), r));
      }
    }
    const early = lovedShare.slice(0, 3).reduce((a, b) => a + b, 0) / 3;
    const late = lovedShare.slice(-7).reduce((a, b) => a + b, 0) / 7;
    expect(late).toBeGreaterThan(early);
    expect(late).toBeGreaterThanOrEqual(0.6);
  });
});

describe('parser', () => {
  it('extracts quantities', () => {
    expect(parseQuantity('2 eggs')).toMatchObject({ qty: 2, rest: 'eggs' });
    expect(parseQuantity('150g chicken breast')).toMatchObject({ grams: 150, rest: 'chicken breast' });
    expect(parseQuantity('half a bagel').qty).toBe(0.5);
    expect(parseQuantity('1 1/2 cups rice').qty).toBe(1.5);
  });

  it('matches catalog foods from free text', () => {
    const res = ruleParse('2 eggs, a banana and greek yogurt', INGREDIENTS);
    expect(res).toHaveLength(3);
    expect(res[0].matches[0].food.name.toLowerCase()).toContain('egg');
    expect(res[1].matches[0].food.name.toLowerCase()).toContain('banana');
    expect(res[2].matches[0].food.name.toLowerCase()).toContain('yogurt');
  });

  it('converts grams to portions', () => {
    const chicken = INGREDIENTS.find((f) => f.grams && f.name.toLowerCase().includes('chicken breast'))!;
    expect(toPortion(chicken, { qty: null, grams: chicken.grams! * 2 })).toBeCloseTo(2, 1);
  });
});

describe('describe-a-dish names', () => {
  it('turns a description into a short dish name', () => {
    expect(dishName('chicken stir fry: a chicken breast, a cup of rice')).toBe('Chicken stir fry');
    expect(dishName('2 chicken breasts, 1 cup rice, broccoli and soy sauce')).toBe('Chicken breasts, rice, broccoli and soy sauce');
    expect(dishName('2 eggs, 1 slice toast')).toBe('Eggs and toast');
    expect(dishName('apple and an onion omelette')).toBe('Apple and onion omelette');
    expect(dishName('a bowl of chili with cheese')).toBe('Chili with cheese');
  });
});
