import type { Macros } from '../shared/types';

export const ZERO: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0 };

export function addM(a: Macros, b: Macros, k = 1): Macros {
  return { kcal: a.kcal + k * b.kcal, protein: a.protein + k * b.protein, carbs: a.carbs + k * b.carbs, fat: a.fat + k * b.fat };
}
export function scaleM(a: Macros, k: number): Macros {
  return { kcal: a.kcal * k, protein: a.protein * k, carbs: a.carbs * k, fat: a.fat * k };
}
export function sumM(list: Macros[]): Macros {
  return list.reduce((acc, m) => addM(acc, m), { ...ZERO });
}
export function roundM(a: Macros): Macros {
  return { kcal: Math.round(a.kcal), protein: Math.round(a.protein), carbs: Math.round(a.carbs), fat: Math.round(a.fat) };
}
export function clampM(a: Macros, min = 0): Macros {
  return { kcal: Math.max(min, a.kcal), protein: Math.max(min, a.protein), carbs: Math.max(min, a.carbs), fat: Math.max(min, a.fat) };
}

export function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}
export function fromMin(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
export function isHHMM(s: unknown): s is string {
  return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}
export function isDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
}
export function addDays(date: string, n: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function weekday(date: string): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  return new Date(date + 'T00:00:00Z').getUTCDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

/** Deterministic PRNG (mulberry32) seeded from a string. */
export function rngFrom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gaussian(rng: () => number): number {
  const u = Math.max(rng(), 1e-12);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
export function snap(x: number, step: number, min: number, max: number): number {
  const s = Math.round(x / step) * step;
  return Math.min(max, Math.max(min, +s.toFixed(2)));
}
