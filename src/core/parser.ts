/**
 * Rule-based natural-language food log parser ("2 eggs and a slice of toast, coffee").
 * Used directly when no LLM is available, and to ground LLM output against the food DB.
 */
import type { Food } from '../shared/types';
import { snap } from './util';

const NUM_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  half: 0.5, couple: 2, few: 3, quarter: 0.25, dozen: 12,
};
const UNIT_G: Record<string, number> = { g: 1, gram: 1, grams: 1, gr: 1, kg: 1000, oz: 28.35, ounce: 28.35, ounces: 28.35, lb: 453.6, lbs: 453.6, ml: 1 };
const SERVING_UNITS = new Set([
  'serving', 'servings', 'cup', 'cups', 'slice', 'slices', 'piece', 'pieces', 'scoop', 'scoops', 'bowl', 'bowls',
  'plate', 'plates', 'tbsp', 'tablespoon', 'tablespoons', 'tsp', 'can', 'cans', 'bar', 'bars', 'glass', 'glasses',
  'handful', 'handfuls', 'portion', 'portions', 'pc', 'pcs', 'large', 'medium', 'small', 'of',
]);
const STOP = new Set(['and', 'with', 'some', 'the', 'my', 'had', 'ate', 'i', 'for', 'breakfast', 'lunch', 'dinner', 'snack', 'just', 'like', 'about', 'around']);

export function tokens(s: string): string[] {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean).map(stem);
}
function stem(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && (w.endsWith('oes') || w.endsWith('ches') || w.endsWith('shes'))) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

export function splitChunks(text: string): string[] {
  return text
    .split(/,|;|\n|\+|&|\band\b|\bwith\b|\bplus\b/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export interface Quantity { qty: number | null; grams: number | null; rest: string }

export function parseQuantity(chunk: string): Quantity {
  let s = ' ' + chunk.toLowerCase().trim() + ' ';
  let qty: number | null = null;
  let grams: number | null = null;
  const g = s.match(/(\d+(?:\.\d+)?)\s*(kg|g|grams?|gr|oz|ounces?|lbs?|ml)\b/);
  if (g) {
    grams = parseFloat(g[1]) * UNIT_G[g[2]];
    s = s.replace(g[0], ' ');
  }
  const frac = s.match(/(\d+)\s*\/\s*(\d+)/);
  const mixed = s.match(/(\d+)\s+(\d+)\s*\/\s*(\d+)/);
  const dec = s.match(/(\d+(?:\.\d+)?)/);
  if (mixed) { qty = +mixed[1] + +mixed[2] / +mixed[3]; s = s.replace(mixed[0], ' '); }
  else if (frac) { qty = +frac[1] / +frac[2]; s = s.replace(frac[0], ' '); }
  else if (dec && grams === null) { qty = parseFloat(dec[1]); s = s.replace(dec[0], ' '); }
  else {
    // "half a bagel" → 0.5, "a couple of eggs" → 2, "an apple" → 1. Articles only count when alone.
    const words = s.split(/\s+/).filter((w) => w in NUM_WORDS);
    const real = words.filter((w) => w !== 'a' && w !== 'an');
    if (words.length) qty = real.length ? real.reduce((acc, w) => acc * NUM_WORDS[w], 1) : 1;
    s = s.split(/\s+/).filter((w) => !(w in NUM_WORDS)).join(' ');
  }
  const rest = s.split(/\s+/).filter((w) => w && !SERVING_UNITS.has(w) && !STOP.has(w)).join(' ');
  return { qty, grams, rest };
}

/** Similarity between a query and a food (0..1), token overlap weighted toward the food name. */
export function matchScore(query: string, food: Pick<Food, 'name' | 'brand'>): number {
  const q = tokens(query).filter((t) => !STOP.has(t));
  if (!q.length) return 0;
  const name = tokens(food.name + ' ' + (food.brand ?? ''));
  const nameSet = new Set(name);
  let hit = 0;
  for (const t of q) {
    if (nameSet.has(t)) hit += 1;
    else if (name.some((n) => n.length >= 4 && (n.startsWith(t) || t.startsWith(n)))) hit += 0.6;
  }
  // Specificity is judged on the food's main words ("Egg" in "Egg, whole, cooked"), so a plain
  // "eggs" prefers the egg itself over "Deviled eggs".
  const head = tokens(food.name.split(/[,(]/)[0] + ' ' + (food.brand ?? '')).filter((t) => !STOP.has(t));
  const headSet = new Set(head);
  const headHits = q.filter((t) => headSet.has(t)).length;
  const recall = hit / q.length;          // how much of the query matched
  const precision = head.length ? Math.max(headHits / head.length, hit / name.length) : hit / name.length; // how specific the match is
  return +(0.7 * recall + 0.3 * Math.min(1, precision)).toFixed(3);
}

export function bestMatches<T extends Pick<Food, 'name' | 'brand'>>(query: string, foods: T[], preferIds?: Set<string>, n = 4): { food: T; score: number }[] {
  return foods
    .map((food) => {
      const base = matchScore(query, food);
      const boost = preferIds && 'id' in food && preferIds.has((food as unknown as Food).id) ? 0.08 : 0;
      return { food, score: base > 0 ? Math.min(1, base + boost) : 0 };
    })
    .filter((x) => x.score >= 0.35)
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

/** Convert a quantity to a portion multiplier of the food's serving. */
export function toPortion(food: Food, q: { qty: number | null; grams: number | null }): number {
  let portion = 1;
  if (q.grams && food.grams) portion = q.grams / food.grams;
  else if (q.qty) {
    // If the serving is "1 large egg" style (a single countable unit), qty counts servings.
    // If the serving is "2 slices (56 g)", "3 eggs" means 3/2 servings.
    const m = food.serving.match(/^(\d+(?:\.\d+)?)\s+([a-z]+)/i);
    const servingCount = m ? parseFloat(m[1]) : 1;
    const countable = m && !['cup', 'cups', 'tbsp', 'tsp', 'oz', 'g', 'ml', 'tablespoon', 'tablespoons'].includes(m[2].toLowerCase());
    portion = countable && servingCount > 1 ? q.qty / servingCount : q.qty;
  }
  const step = food.portion.step <= 0.25 ? 0.25 : 0.25;
  return snap(portion, step, 0.25, Math.max(food.portion.max * 2, 4));
}

export interface RuleParsed { text: string; matches: { food: Food; score: number }[]; qty: number | null; grams: number | null }

export function ruleParse(text: string, foods: Food[], preferIds?: Set<string>): RuleParsed[] {
  return splitChunks(text).slice(0, 12).map((chunk) => {
    const q = parseQuantity(chunk);
    // Plain "toast" is a slice of bread ("avocado toast" or "french toast" stay as they are).
    const rest = q.rest.replace(/^(?:(white|wheat|whole wheat|sourdough|rye|multigrain)\s+)?toast$/, (_m, b?: string) => `${b ?? ''} bread`.trim());
    const matches = rest ? bestMatches(rest, foods, preferIds) : [];
    return { text: chunk, matches, qty: q.qty, grams: q.grams };
  });
}
