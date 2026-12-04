// Formatting, units and local date/time helpers. All dates are the user's local calendar dates.
import type { Allergen, DietTag, Food, FoodCategory, Macros } from '../../shared/types';

const pad = (n: number) => String(n).padStart(2, '0');

/** Local date as YYYY-MM-DD. */
export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local time as HH:MM (24h). */
export function nowHM(d = new Date()): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Parse YYYY-MM-DD as a local-midnight Date (never UTC). */
export function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function isValidDate(s: string | null | undefined): s is string {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parseDate(s).getTime());
}

export function addDays(s: string, n: number): string {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return localDate(d);
}

export function dayDiff(a: string, b: string): number {
  return Math.round((parseDate(a).getTime() - parseDate(b).getTime()) / 86_400_000);
}

/** "Today", "Tomorrow", "Yesterday" or "Wed, Dec 3". */
export function relativeDayLabel(date: string, today = localDate()): string {
  const diff = dayDiff(date, today);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return longDate(date);
}

export function longDate(date: string): string {
  return parseDate(date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function shortDate(date: string): string {
  return parseDate(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** "Mar 14", or "Mar 14, 2028" when it's not this year. */
export function fmtDate(date: string): string {
  const d = parseDate(date);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

/** 0.6 → "less than a week", 3.2 → "3 weeks", 30 → "7 months". */
export function weeksText(w: number): string {
  if (w < 1) return 'less than a week';
  if (w < 1.5) return '1 week';
  if (w < 20) return `${Math.round(w)} weeks`;
  const months = Math.round(w / 4.35);
  return months >= 24 ? `about ${Math.round(months / 12)} years` : `${months} months`;
}

/** Weight in the user's units: "74.5 kg" / "164 lb". */
export function fmtWeight(kg: number, units: 'metric' | 'imperial'): string {
  return units === 'imperial' ? `${Math.round(kgToLb(kg))} lb` : `${Math.round(kg * 10) / 10} kg`;
}

export function hmToMinutes(hm: string): number {
  const [h, m] = hm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToHM(mins: number): string {
  const m = ((Math.round(mins) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

const uses12h = (() => {
  try {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 ?? false;
  } catch {
    return false;
  }
})();

/** Display an "HH:MM" string in the user's preferred clock. */
export function formatTime(hm: string): string {
  if (!uses12h) return hm;
  const mins = hmToMinutes(hm);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(m)}${h < 12 ? 'am' : 'pm'}`;
}

// ---------- numbers ----------
const nf0 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export const fmt0 = (n: number) => nf0.format(Math.round(n));
export const fmt1 = (n: number) => nf1.format(n);
export const kcal = (n: number) => `${fmt0(n)} kcal`;
export const grams = (n: number) => `${fmt0(n)} g`;

/** Portion multiplier as a friendly string: 0.5 -> "½", 1.25 -> "1¼". */
export function portionLabel(p: number): string {
  const whole = Math.floor(p + 1e-9);
  const frac = Math.round((p - whole) * 100) / 100;
  const fracs: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾', '0.33': '⅓', '0.67': '⅔' };
  const f = fracs[String(frac)];
  if (frac === 0) return String(whole);
  if (f) return (whole ? String(whole) : '') + f;
  return fmt1(p);
}

/** "2 × 1 large egg (50 g)" or just the serving when portion is 1. */
export function portionServing(portion: number, serving: string): string {
  // Whole meals: "¾ plate", "1½ plates" rather than "1½ × 1 plate".
  const plate = serving.match(/^1 plate(.*)$/);
  if (plate) return `${portionLabel(portion)} ${portion > 1 ? 'plates' : 'plate'}${plate[1]}`;
  return portion === 1 ? serving : `${portionLabel(portion)} × ${serving}`;
}

export function addMacros(a: Macros, b: Macros): Macros {
  return { kcal: a.kcal + b.kcal, protein: a.protein + b.protein, carbs: a.carbs + b.carbs, fat: a.fat + b.fat };
}

export function scaleMacros(m: Macros, k: number): Macros {
  return { kcal: m.kcal * k, protein: m.protein * k, carbs: m.carbs * k, fat: m.fat * k };
}

export const ZERO: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0 };

// ---------- units ----------
export const KG_PER_LB = 0.45359237;
export const kgToLb = (kg: number) => kg / KG_PER_LB;
export const lbToKg = (lb: number) => lb * KG_PER_LB;
export const cmToIn = (cm: number) => cm / 2.54;
export const inToCm = (inch: number) => inch * 2.54;

export function cmToFtIn(cm: number): { ft: number; inch: number } {
  const total = Math.round(cmToIn(cm));
  return { ft: Math.floor(total / 12), inch: total % 12 };
}

export type Units = 'metric' | 'imperial';

export function weightLabel(kg: number, units: Units, digits = 1): string {
  const v = units === 'imperial' ? kgToLb(kg) : kg;
  return `${v.toFixed(digits)} ${units === 'imperial' ? 'lb' : 'kg'}`;
}

export function weightRateLabel(kgPerWeek: number, units: Units): string {
  const v = units === 'imperial' ? kgToLb(kgPerWeek) : kgPerWeek;
  const sign = v > 0.005 ? '+' : v < -0.005 ? '−' : '';
  return `${sign}${Math.abs(v).toFixed(2)} ${units === 'imperial' ? 'lb' : 'kg'}/wk`;
}

export function heightLabel(cm: number, units: Units): string {
  if (units === 'metric') return `${Math.round(cm)} cm`;
  const { ft, inch } = cmToFtIn(cm);
  return `${ft}′${inch}″`;
}

// ---------- foods ----------
export const CATEGORY_LABEL: Record<FoodCategory, string> = {
  protein: 'Protein',
  grain: 'Grains & bread',
  dairy: 'Dairy & eggs',
  fruit: 'Fruit',
  vegetable: 'Vegetables',
  snack: 'Snacks',
  meal: 'Ready meals',
  drink: 'Drinks',
  fat: 'Fats, nuts & seeds',
  legume: 'Beans & legumes',
  other: 'Other',
};

export const CATEGORY_ORDER: FoodCategory[] = [
  'protein', 'dairy', 'grain', 'legume', 'vegetable', 'fruit', 'fat', 'snack', 'meal', 'drink', 'other',
];

export const DIET_LABEL: Record<DietTag, string> = {
  vegetarian: 'Vegetarian',
  vegan: 'Vegan',
  pescatarian: 'Pescatarian',
  gluten_free: 'Gluten-free',
  dairy_free: 'Dairy-free',
};

export const DIET_ORDER: DietTag[] = ['vegetarian', 'vegan', 'pescatarian', 'gluten_free', 'dairy_free'];

/**
 * Does a food satisfy every diet the user picked? Food tags are treated as "this food is OK for":
 * a vegan food also counts as vegetarian, pescatarian and dairy-free, and a vegetarian food also
 * counts as pescatarian, in case the dataset doesn't repeat implied tags.
 */
export function fitsDiet(food: Pick<Food, 'diet'>, diet: DietTag[]): boolean {
  if (!diet.length) return true;
  const tags = new Set(food.diet || []);
  if (tags.has('vegan')) {
    tags.add('vegetarian');
    tags.add('pescatarian');
    tags.add('dairy_free');
  }
  if (tags.has('vegetarian')) tags.add('pescatarian');
  return diet.every((d) => tags.has(d));
}

export function groupByCategory<T extends { category: FoodCategory }>(foods: T[]): [FoodCategory, T[]][] {
  const map = new Map<FoodCategory, T[]>();
  for (const f of foods) {
    const k = CATEGORY_LABEL[f.category] ? f.category : 'other';
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(f);
  }
  return CATEGORY_ORDER.filter((c) => map.has(c)).map((c) => [c, map.get(c)!]);
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** Round to the nearest step without float noise. */
export function roundStep(n: number, step: number): number {
  return Math.round(Math.round(n / step) * step * 1000) / 1000;
}

export const ALLERGEN_LABEL: Record<Allergen, string> = {
  peanut: 'Peanuts',
  tree_nut: 'Tree nuts',
  dairy: 'Milk / dairy',
  egg: 'Eggs',
  soy: 'Soy',
  wheat: 'Wheat / gluten',
  fish: 'Fish',
  shellfish: 'Shellfish',
  sesame: 'Sesame',
};

/** Lowercase short name for "Contains: peanut, sesame" badges. */
export const ALLERGEN_SHORT: Record<Allergen, string> = {
  peanut: 'peanut',
  tree_nut: 'tree nuts',
  dairy: 'dairy',
  egg: 'egg',
  soy: 'soy',
  wheat: 'wheat',
  fish: 'fish',
  shellfish: 'shellfish',
  sesame: 'sesame',
};

/** Allergy check for one food: which of the user's allergens it contains, or 'unknown'. */
export function allergenConflict(food: Pick<Food, 'allergens'>, allergies: Allergen[] | undefined | null): Allergen[] | 'unknown' | null {
  if (!allergies || allergies.length === 0) return null;
  if (food.allergens == null) return 'unknown';
  const hit = food.allergens.filter((a) => allergies.includes(a));
  return hit.length ? hit : null;
}

export const QUALITY_LABEL: Record<import('../../shared/types').DataQuality, string> = {
  usda_verified: 'USDA verified',
  reference: 'Typical values',
  recipe_estimate: 'Estimate',
  label: 'From label',
  ai_estimate: 'AI estimate',
  user: 'Your entry',
};

export const QUALITY_HINT: Record<import('../../shared/types').DataQuality, string> = {
  usda_verified: 'Checked against USDA FoodData Central.',
  reference: 'Typical values for this food; not yet checked against USDA.',
  recipe_estimate: 'Mixed dish or packaged product: estimated from typical ingredients or a recipe. Can vary by brand or cook.',
  label: 'From the product’s nutrition label (Open Food Facts).',
  ai_estimate: 'Estimated by AI from a description. Treat as a rough guide.',
  user: 'Entered by you.',
};

/** Per-serving extra nutrients for display; nulls are skipped. */
export function nutrientRows(food: Pick<Food, 'nutrients' | 'fiber'>): { label: string; value: string }[] {
  const n = food.nutrients ?? {};
  const rows: [string, number | null | undefined, string][] = [
    ['Sodium', n.sodium_mg, 'mg'],
    ['Sugar', n.sugar_g, 'g'],
    ['Saturated fat', n.satfat_g, 'g'],
    ['Fiber', food.fiber, 'g'],
    ['Potassium', n.potassium_mg, 'mg'],
    ['Calcium', n.calcium_mg, 'mg'],
    ['Iron', n.iron_mg, 'mg'],
  ];
  return rows
    .filter(([, v]) => v != null && Number.isFinite(v))
    .map(([label, v, unit]) => ({ label, value: `${unit === 'mg' || (v as number) >= 10 ? fmt0(v as number) : fmt1(v as number)} ${unit}` }));
}
