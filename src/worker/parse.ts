import type { DishEstimate, DishPart, Food, ParsedItem } from '../shared/types';
import { itemMacros } from '../core/planner';
import { bestMatches, parseQuantity, ruleParse, toPortion } from '../core/parser';
import type { Env } from './env';
import { randomId } from './auth';
import { CATALOG, saveFood, userCustomFoods } from './foods';
import { myFoodStatuses } from './userdata';
import { getFoods } from './foods';

interface AiItem { name: string; quantity?: number; unit?: string; grams?: number; kcal?: number; protein?: number; carbs?: number; fat?: number }

const MODEL = '@cf/meta/llama-3.1-8b-instruct';

/**
 * Optional LLM pass (Cloudflare Workers AI free tier): splits messy text into items and estimates
 * macros for foods we don't know. Everything it returns is grounded against our DB first; its
 * estimates are only used when nothing matches. Returns null if AI is unavailable.
 */
async function aiExtract(env: Env, text: string, dish = false): Promise<AiItem[] | null> {
  if (!env.AI) return null;
  try {
    const res = (await env.AI.run(MODEL as Parameters<Ai['run']>[0], {
      messages: [
        { role: 'system', content: 'You extract foods from a meal description. Reply with ONLY a JSON array, no prose. Each element: {"name": short generic food name, "quantity": number, "unit": string (e.g. "serving","slice","cup","g"), "grams": estimated total grams, "kcal": total kcal, "protein": g, "carbs": g, "fat": g}. Use USDA-typical values.' },
        ...(dish ? [{ role: 'system', content: 'The text describes ONE home-cooked plate for one person. List its ingredients with typical home-cooking amounts for a single plate (include cooking oil if it would be used).' }] : []),
        { role: 'user', content: text.slice(0, 500) },
      ],
      max_tokens: 600,
      temperature: 0,
    } as never)) as { response?: string };
    const raw = res.response ?? '';
    const json = raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1);
    const arr = JSON.parse(json) as AiItem[];
    return Array.isArray(arr) ? arr.filter((x) => x && typeof x.name === 'string').slice(0, 12) : null;
  } catch {
    return null;
  }
}

export async function parseLog(env: Env, userId: string, text: string): Promise<ParsedItem[]> {
  const [statuses, custom] = await Promise.all([myFoodStatuses(env, userId), userCustomFoods(env, userId)]);
  const kept = new Set([...statuses].filter(([, s]) => s === 'keep').map(([id]) => id));
  const extra = await getFoods(env, [...kept].filter((id) => !CATALOG.some((c) => c.id === id)));
  const foods: Food[] = [...custom, ...extra.values(), ...CATALOG].filter((f) => statuses.get(f.id) !== 'ban');
  const prefer = new Set([...kept, ...custom.map((f) => f.id)]);

  const ai = await aiExtract(env, text);
  if (ai && ai.length) {
    const out: ParsedItem[] = [];
    for (const item of ai) {
      const matches = bestMatches(item.name, foods, prefer, 4);
      const top = matches[0];
      if (top && top.score >= 0.55) {
        const portion = toPortion(top.food, { qty: item.grams ? null : item.quantity ?? 1, grams: item.grams ?? null });
        out.push({ text: item.name, food: top.food, portion, confidence: top.score, alternatives: matches.slice(1).map((m) => m.food) });
      } else if (item.kcal && item.kcal > 0) {
        // Unknown food: save the AI estimate as the user's own food so it's reusable and editable.
        const food: Food = {
          id: 'ai_' + randomId(8), name: capitalize(item.name).slice(0, 80), brand: null, category: 'other',
          serving: item.grams ? `${Math.round(item.grams)} g (estimated)` : `${item.quantity ?? 1} ${item.unit ?? 'serving'} (estimated)`,
          grams: item.grams ?? null, kcal: Math.round(item.kcal), protein: r1(item.protein), carbs: r1(item.carbs), fat: r1(item.fat), fiber: null,
          mealTypes: ['breakfast', 'lunch', 'dinner', 'snack'], role: 'snack', prep: 0, diet: [],
          portion: { min: 0.5, max: 3, step: 0.5 }, source: 'ai', quality: 'ai_estimate', allergens: null,
        };
        await saveFood(env, food, userId);
        out.push({ text: item.name, food, portion: 1, confidence: 0.5, alternatives: matches.map((m) => m.food) });
      } else {
        out.push({ text: item.name, food: null, portion: 1, confidence: 0, alternatives: matches.map((m) => m.food) });
      }
    }
    return out;
  }

  return ruleParse(text, foods, prefer).map((p) => {
    const top = p.matches[0];
    if (!top) return { text: p.text, food: null, portion: 1, confidence: 0, alternatives: [] };
    const q = parseQuantity(p.text);
    return { text: p.text, food: top.food, portion: toPortion(top.food, q), confidence: top.score, alternatives: p.matches.slice(1).map((m) => m.food) };
  });
}

/**
 * "Describe your dish": estimate one plate of a home-cooked meal. The AI only splits the dish into
 * ingredients and amounts; numbers come from our catalog wherever an ingredient
 * matches, and the AI's own estimate is used only for parts we can't match. Nothing is saved here.
 */
export async function estimateDish(env: Env, text: string): Promise<DishEstimate> {
  const ingredients = CATALOG.filter((f) => f.role !== 'meal');
  // Basic, label-checked foods win ties against mixed snacks ("egg" over "deviled eggs", "white rice" over "coconut rice").
  const basic = new Set(ingredients.filter((f) => f.quality === 'usda_verified').map((f) => f.id));
  const match = (q: string) => bestMatches(q, ingredients, basic, 1)[0];
  const meals = CATALOG.filter((f) => f.role === 'meal');
  const sim = bestMatches(text, meals, undefined, 1)[0];
  const parts: DishPart[] = [];
  const ai = await aiExtract(env, text, true);
  const push = (t: string, food: Food, portion: number) => {
    const p = Math.max(0.1, Math.round(portion * 4) / 4);
    parts.push({ text: t, foodId: food.id, name: food.name, portion: p, ...itemMacros(food, p) });
  };
  if (ai?.length) {
    for (const item of ai) {
      const top = match(item.name);
      if (top && top.score >= 0.55) push(item.name, top.food, toPortion(top.food, { qty: item.grams ? null : item.quantity ?? 1, grams: item.grams ?? null }));
      else if (item.kcal && item.kcal > 0) parts.push({ text: item.name, foodId: null, name: capitalize(item.name), portion: 1, kcal: Math.round(item.kcal), protein: r1(item.protein), carbs: r1(item.carbs), fat: r1(item.fat) });
    }
  }
  // No AI, or nothing usable from it: read the description ourselves.
  if (!parts.length) {
    for (const p of ruleParse(text, ingredients, basic)) {
      const top = p.matches[0];
      if (top && top.score >= 0.55) push(p.text, top.food, toPortion(top.food, { qty: p.qty, grams: p.grams }));
    }
  }
  const totals = parts.reduce((a, p) => ({ kcal: a.kcal + p.kcal, protein: a.protein + p.protein, carbs: a.carbs + p.carbs, fat: a.fat + p.fat }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
  return {
    name: dishName(text),
    parts,
    totals: { kcal: Math.round(totals.kcal), protein: r1(totals.protein), carbs: r1(totals.carbs), fat: r1(totals.fat) },
    grounded: parts.length > 0 && parts.every((p) => p.foodId),
    similar: sim && sim.score >= 0.6 ? sim.food : null,
  };
}

/** "chicken stir fry: 1 chicken breast, a cup of rice" → "Chicken stir fry"; "2 eggs, 1 slice toast" → "Eggs and toast". */
export function dishName(text: string): string {
  const t = text.trim().replace(/\s+/g, ' ');
  const head = t.split(/[:\-–—]\s/)[0];
  if (head !== t && head.length >= 3) return capitalize(head).slice(0, 80);
  const unit = '(?:cups?|c|g|grams?|kg|oz|ounces?|lbs?|tbsp|tablespoons?|tsp|teaspoons?|slices?|pieces?|cans?|scoops?|handfuls?|splash|bit|bowls?|plates?|servings?)';
  const parts = t
    .split(/,|\band\b|\+|&/i)
    .map((p) => p.trim()
      .replace(new RegExp(`^(?:a|an|one|two|three|half(?: a)?|some|\\d+(?:[./]\\d+)?)\\b\\s*(?:${unit}\\b)?\\s*(?:of\\s+)?`, 'i'), '')
      .replace(new RegExp(`^${unit}\\b\\s+(?:of\\s+)?`, 'i'), '')
      .trim())
    .filter(Boolean);
  if (!parts.length) return capitalize(t).slice(0, 80);
  const named = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).slice(0, 3).join(', ')} and ${parts[parts.length - 1]}`;
  return capitalize(named).slice(0, 80);
}

const r1 = (x?: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 10) / 10 : 0);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
