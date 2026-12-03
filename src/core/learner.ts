/**
 * MacroMind's preference learner: a hierarchical Bayesian bandit with Thompson sampling.
 *
 * The "appeal" of food f in slot s for user u is modeled additively:
 *
 *   score(u,f,s) = G[f] + G[f,s] + U[u,f] + U[u,f,s]
 *
 * G = population terms (learned from every user's taps), U = personal offsets.
 * Each term is a Gaussian belief N(mean, 1/prec). New users inherit the population
 * (good cold start); personal offsets take over as they give feedback.
 * Planning draws one sample per term (Thompson sampling), which naturally balances
 * exploiting known favorites with occasionally trying something uncertain.
 *
 * Precision is capped per level. That acts as a forgetting factor, so tastes can drift and
 * recent behavior matters.
 */

import { gaussian } from './util';

export interface Belief { mean: number; prec: number; n: number }

export const PRIORS = {
  globalFood: { mean: 0, prec: 1, n: 0 },
  globalSlot: { mean: 0, prec: 4, n: 0 },
  userFood: { mean: 0, prec: 2, n: 0 },
  userSlot: { mean: 0, prec: 4, n: 0 },
} as const;

const CAP = { globalFood: 200, globalSlot: 200, userFood: 25, userSlot: 25 };

/** Reward for each kind of user signal. Positive = liked. */
export const REWARD = {
  ate: 1.0,
  ate_adjusted: 0.8,
  confirmed: 0.5,    // bulk "ate the rest as planned" at day's end: weaker, since it's a default

  quick_logged: 0.7, // ate it on their own, outside the plan: strong evidence of liking
  swap_in: 1.0,      // chose this from alternatives
  swap_out: -0.4,    // swapped away (may be context, not dislike)
  skip: -0.15,       // skipping a meal is mostly about the day, not the food
  dislike: -0.8,
  never: -2.0,
  added: 0.3,        // added to "my foods"
} as const;
export type Signal = keyof typeof REWARD;

export function update(b: Belief, r: number, cap: number): Belief {
  const prec = b.prec + 1;
  return { mean: (b.prec * b.mean + r) / prec, prec: Math.min(cap, prec), n: b.n + 1 };
}

export interface FoodSlotBeliefs {
  globalFood: Belief;
  globalSlot: Belief;
  userFood: Belief;
  userSlot: Belief;
}

export function priorBeliefs(): FoodSlotBeliefs {
  return { globalFood: { ...PRIORS.globalFood }, globalSlot: { ...PRIORS.globalSlot }, userFood: { ...PRIORS.userFood }, userSlot: { ...PRIORS.userSlot } };
}

/**
 * Backfitting update: each level learns the residual the levels above it don't explain.
 * Population terms always update (shared learning), personal terms capture deviation from it.
 */
export function learn(b: FoodSlotBeliefs, r: number): FoodSlotBeliefs {
  const globalFood = update(b.globalFood, r, CAP.globalFood);
  const globalSlot = update(b.globalSlot, r - globalFood.mean, CAP.globalSlot);
  const userFood = update(b.userFood, r - globalFood.mean - globalSlot.mean, CAP.userFood);
  const userSlot = update(b.userSlot, r - globalFood.mean - globalSlot.mean - userFood.mean, CAP.userSlot);
  return { globalFood, globalSlot, userFood, userSlot };
}

export function expected(b: FoodSlotBeliefs): number {
  return b.globalFood.mean + b.globalSlot.mean + b.userFood.mean + b.userSlot.mean;
}

/** One Thompson sample of the score. */
export function sample(b: FoodSlotBeliefs, rng: () => number): number {
  let s = 0;
  for (const t of [b.globalFood, b.globalSlot, b.userFood, b.userSlot]) s += t.mean + gaussian(rng) / Math.sqrt(t.prec);
  return s;
}

/** Exponential moving average of how much of a suggested portion the user actually eats. */
export function learnPortion(prev: number, suggested: number, actual: number): number {
  if (suggested <= 0) return prev;
  const ratio = Math.min(2, Math.max(0.5, actual / suggested));
  return +Math.min(2, Math.max(0.5, 0.7 * prev + 0.3 * prev * ratio)).toFixed(3);
}

/** EMA of when the user actually eats a given slot (minutes since midnight). */
export function learnTiming(prev: { minutes: number; n: number } | undefined, actual: number) {
  if (!prev) return { minutes: actual, n: 1 };
  return { minutes: Math.round(0.75 * prev.minutes + 0.25 * actual), n: prev.n + 1 };
}
