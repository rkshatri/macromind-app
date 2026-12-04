/**
 * Forgiving food search: typos ("chiken"), plurals, short forms ("pb", "oj"), other names
 * ("garbanzo", "courgette"), and partial words while typing ("chick" → chicken).
 */
import type { Food } from '../shared/types';
import { tokens } from './parser';

/** Query word → other ways to say it (each may be several words). */
const SYNONYMS: Record<string, string[]> = {
  pb: ['peanut butter'], pbj: ['peanut butter jelly'], oj: ['orange juice'], bbq: ['barbecue', 'bbq'], barbecue: ['bbq'],
  garbanzo: ['chickpea'], chickpea: ['garbanzo'], courgette: ['zucchini'], aubergine: ['eggplant'], eggplant: ['aubergine'],
  capsicum: ['bell pepper'], prawn: ['shrimp'], shrimp: ['prawn'], mince: ['ground'], minced: ['ground'], yoghurt: ['yogurt'],
  jelly: ['jam'], jam: ['jelly'], soda: ['cola'], coke: ['cola'], pop: ['cola'], hamburger: ['burger', 'cheeseburger'], burger: ['hamburger', 'cheeseburger'],
  cheeseburger: ['cheese burger'], sub: ['hoagie', 'sandwich'], hoagie: ['sub'], hero: ['sub'], porridge: ['oatmeal', 'oat'],
  oatmeal: ['oat'], oat: ['oatmeal'], spaghetti: ['pasta'], noodle: ['pasta', 'ramen', 'udon', 'soba', 'lo mein'], veggie: ['vegetable'], vegetable: ['veggie'],
  boba: ['bubble tea'], mac: ['macaroni'], macaroni: ['mac'], fries: ['french fry'], chip: ['crisp'], crisp: ['chip'], coriander: ['cilantro'],
  scallion: ['green onion'], cookie: ['biscuit'], pancake: ['hotcake'], omelette: ['omelet'], omelet: ['omelette'], doughnut: ['donut'], donut: ['doughnut'],
  tuna: ['ahi'], ahi: ['tuna'], steak: ['sirloin', 'flank'], beef: ['steak', 'sirloin'], chicken: ['poultry'], protein: ['whey'], shake: ['smoothie'],
  smoothie: ['shake'], yogurt: ['skyr'], curry: ['masala', 'korma', 'dal'], stirfry: ['stir fry'], sammie: ['sandwich'], sandwich: ['sub', 'panini', 'wrap'],
  bfast: ['breakfast'], brekkie: ['breakfast'], veg: ['vegetarian', 'vegetable'], vegan: ['tofu', 'tempeh'], pizza: ['flatbread'],
};

/** Optimal string alignment distance (Damerau-Levenshtein with adjacent swaps), capped. */
export function editDistance(a: string, b: string, cap = 3): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > cap) return cap + 1;
  }
  return d[a.length][b.length];
}

const SKIP = new Set(['and', 'with', 'the', 'a', 'an', 'of', 'in', 'on', 'n']);

/** How well one query word matches a food's words: 1 exact, 0.75 typo, 0.7 typing a prefix, 0 none. */
function wordHit(t: string, words: string[]): number {
  let best = 0;
  for (const w of words) {
    if (w === t) return 1;
    if (t.length >= 2 && w.startsWith(t)) best = Math.max(best, t.length >= 4 ? 0.85 : 0.7);
    else if (t.length >= 4 && t.startsWith(w) && w.length >= 4) best = Math.max(best, 0.7);
    else if (t.length >= 4 && w.length >= 4) {
      const dist = editDistance(t, w, 2);
      if (dist <= (t.length >= 7 ? 2 : 1)) best = Math.max(best, 0.75);
    } else if (t.length === 3 && w.length <= 4 && w[0] === t[0] && editDistance(t, w, 1) <= 1) best = Math.max(best, 0.6); // "egs" → egg
  }
  return best;
}

function alternativeHit(t: string, words: string[]): number {
  let best = wordHit(t, words);
  for (const alt of SYNONYMS[t] ?? []) {
    const parts = tokens(alt);
    const s = parts.reduce((a, p) => a + wordHit(p, words), 0) / parts.length;
    best = Math.max(best, s * 0.95);
  }
  return best;
}

export type Searchable = Pick<Food, 'name' | 'brand'> & { cuisine?: string | null; mealTypes?: string[] };

/** 0..1: how well a food matches a search. Name words count fully; cuisine and meal type a little. */
export function searchScore(query: string, food: Searchable): number {
  const q = tokens(query.replace(/&/g, ' and ')).filter((t) => !SKIP.has(t));
  if (!q.length) return 0;
  const name = tokens(food.name + ' ' + (food.brand ?? ''));
  const extra = tokens(`${food.cuisine ?? ''} ${(food.mealTypes ?? []).join(' ')}`);
  let hit = 0;
  const used = new Set<string>();
  for (const t of q) {
    const h = alternativeHit(t, name);
    const e = alternativeHit(t, extra) * 0.6;
    hit += Math.max(h, e);
    if (h > 0) for (const w of name) if (wordHit(t, [w]) > 0) used.add(w);
  }
  const recall = hit / q.length;
  const precision = used.size / Math.max(1, name.filter((w) => !SKIP.has(w)).length);
  const starts = food.name.toLowerCase().startsWith(query.trim().toLowerCase()) ? 0.08 : 0;
  return Math.min(1, +(0.72 * recall + 0.2 * Math.min(1, precision) + starts).toFixed(3));
}

export function rankFoods<T extends Searchable>(query: string, foods: T[], limit = 25, boost?: (f: T) => number): T[] {
  return foods
    .map((f) => ({ f, s: searchScore(query, f) }))
    .filter((x) => x.s >= 0.4)
    .map((x) => ({ ...x, s: x.s + (boost?.(x.f) ?? 0) }))
    .sort((a, b) => b.s - a.s || a.f.name.length - b.f.name.length)
    .slice(0, limit)
    .map((x) => x.f);
}
