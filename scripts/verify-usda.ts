/**
 * Verify (and optionally correct) the food catalog against USDA FoodData Central (SR Legacy CSV).
 *
 *   npx tsx scripts/verify-usda.ts <extracted-sr-legacy-dir> [--apply] [--report docs/nutrient-report.md]
 *
 * Get the data (public domain, ~6 MB): https://fdc.nal.usda.gov/download-datasets
 *   FoodData_Central_sr_legacy_food_csv_2018-04.zip → unzip → pass the folder containing food.csv.
 * The GitHub Actions workflow "Verify nutrients" does this for you.
 *
 * For each catalog food with a `usda` hint: find the USDA food (exact description, else best fuzzy match),
 * scale per-100 g values to the serving's grams, and compare kcal/protein/carbs/fat/fiber.
 * --apply: for confident matches, overwrite values with USDA's, fill extra nutrients, set quality=usda_verified.
 * Mixed dishes (quality=recipe_estimate) are reported as unverifiable, by design.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Food } from '../src/shared/types';

// USDA nutrient numbers (stable across FDC releases).
const NBR: Record<string, string> = {
  '208': 'kcal', '203': 'protein', '205': 'carbs', '204': 'fat', '291': 'fiber',
  '269': 'sugar_g', '307': 'sodium_mg', '606': 'satfat_g', '306': 'potassium_mg', '301': 'calcium_mg', '303': 'iron_mg',
};

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function table(file: string): Record<string, string>[] {
  const [head, ...rows] = parseCsv(fs.readFileSync(file, 'utf8'));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

export interface UsdaFood { fdcId: string; description: string; per100: Record<string, number> }

export function loadUsda(dir: string): UsdaFood[] {
  const nutrients = new Map(table(path.join(dir, 'nutrient.csv')).map((n) => [n.id, NBR[n.nutrient_nbr ?? n.number ?? '']]));
  const foods = new Map(table(path.join(dir, 'food.csv')).map((f) => [f.fdc_id, { fdcId: f.fdc_id, description: f.description, per100: {} as Record<string, number> }]));
  for (const fn of table(path.join(dir, 'food_nutrient.csv'))) {
    const key = nutrients.get(fn.nutrient_id);
    const food = foods.get(fn.fdc_id);
    if (key && food && fn.amount !== '') food.per100[key] = Number(fn.amount);
  }
  return [...foods.values()];
}

const tok = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 1));
export function similarity(a: string, b: string): number {
  const A = tok(a), B = tok(b);
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / Math.max(1, A.size + B.size - inter);
}

export function bestMatch(hint: string, usda: UsdaFood[]): { food: UsdaFood; score: number } | null {
  const exact = usda.find((u) => u.description.toLowerCase() === hint.toLowerCase());
  if (exact) return { food: exact, score: 1 };
  let best: { food: UsdaFood; score: number } | null = null;
  for (const u of usda) { const s = similarity(hint, u.description); if (!best || s > best.score) best = { food: u, score: s }; }
  return best;
}

export type Status = 'match' | 'corrected' | 'differs' | 'weak_match' | 'no_grams' | 'recipe_estimate';
export interface Row { id: string; name: string; status: Status; usda?: string; score?: number; diffs: string[] }

export function verify(catalog: Food[], usda: UsdaFood[], apply: boolean): { rows: Row[]; catalog: Food[] } {
  const rows: Row[] = [];
  const out = catalog.map((f) => ({ ...f }));
  for (const f of out) {
    if (f.quality === 'recipe_estimate' || !f.usda) { rows.push({ id: f.id, name: f.name, status: 'recipe_estimate', diffs: [] }); continue; }
    if (!f.grams) { rows.push({ id: f.id, name: f.name, status: 'no_grams', diffs: [] }); continue; }
    const m = bestMatch(f.usda, usda);
    if (!m || m.score < 0.6) { rows.push({ id: f.id, name: f.name, status: 'weak_match', usda: m?.food.description, score: m?.score, diffs: [] }); continue; }
    const k = f.grams / 100;
    const u = (key: string) => (m.food.per100[key] ?? NaN) * k;
    const diffs: string[] = [];
    const cmp = (label: string, mine: number, theirs: number, tolAbs: number) => {
      if (!Number.isFinite(theirs)) return;
      if (Math.abs(mine - theirs) > Math.max(tolAbs, Math.abs(theirs) * 0.1)) diffs.push(`${label} ${mine} → ${+theirs.toFixed(1)}`);
    };
    cmp('kcal', f.kcal, u('kcal'), 10);
    cmp('protein', f.protein, u('protein'), 1.5);
    cmp('carbs', f.carbs, u('carbs'), 2);
    cmp('fat', f.fat, u('fat'), 1.5);
    const confident = m.score >= 0.85;
    let status: Status = diffs.length ? 'differs' : 'match';
    if (apply && confident) {
      if (Number.isFinite(u('kcal'))) f.kcal = Math.round(u('kcal'));
      for (const key of ['protein', 'carbs', 'fat', 'fiber'] as const) if (Number.isFinite(u(key))) f[key] = Math.round(u(key) * 10) / 10;
      f.nutrients = { ...(f.nutrients ?? {}) };
      for (const key of ['sugar_g', 'sodium_mg', 'satfat_g', 'potassium_mg', 'calcium_mg', 'iron_mg'] as const) {
        if (Number.isFinite(u(key))) f.nutrients[key] = Math.round(u(key) * 10) / 10;
      }
      f.quality = 'usda_verified';
      f.usda = m.food.description;
      if (diffs.length) status = 'corrected';
    }
    rows.push({ id: f.id, name: f.name, status, usda: m.food.description, score: +m.score.toFixed(2), diffs });
  }
  return { rows, catalog: out };
}

export function report(rows: Row[]): string {
  const count = (s: Status) => rows.filter((r) => r.status === s).length;
  const lines = [
    '# Nutrient verification report', '',
    `Source: USDA FoodData Central, SR Legacy. Generated ${new Date().toISOString().slice(0, 10)}.`, '',
    '| Status | Foods | Meaning |', '|---|---|---|',
    `| match | ${count('match')} | Within 10% of USDA (or small absolute tolerance) |`,
    `| corrected | ${count('corrected')} | Differed; replaced with USDA values (--apply) |`,
    `| differs | ${count('differs')} | Differs from USDA; review (run with --apply to correct confident matches) |`,
    `| weak_match | ${count('weak_match')} | No confident USDA match for the hint; fix the \`usda\` field |`,
    `| no_grams | ${count('no_grams')} | Serving has no gram weight, so it can't be compared |`,
    `| recipe_estimate | ${count('recipe_estimate')} | Mixed dish: summed from typical ingredients, not directly verifiable |`,
    '', '## Needs attention', '', '| Food | Status | USDA match (score) | Differences |', '|---|---|---|---|',
  ];
  for (const r of rows.filter((x) => x.status !== 'match' && x.status !== 'recipe_estimate')) {
    lines.push(`| ${r.name} | ${r.status} | ${r.usda ?? '—'}${r.score != null ? ` (${r.score})` : ''} | ${r.diffs.join('; ') || '—'} |`);
  }
  return lines.join('\n') + '\n';
}

// CLI
if (process.argv[1]?.endsWith('verify-usda.ts')) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: npx tsx scripts/verify-usda.ts <sr-legacy-csv-dir> [--apply] [--report file]'); process.exit(2); }
  const apply = process.argv.includes('--apply');
  const ri = process.argv.indexOf('--report');
  const reportFile = ri > 0 ? process.argv[ri + 1] : 'docs/nutrient-report.md';
  const catalogPath = 'data/foods.json';
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as Food[];
  const { rows, catalog: updated } = verify(catalog, loadUsda(dir), apply);
  fs.writeFileSync(reportFile, report(rows));
  if (apply) fs.writeFileSync(catalogPath, JSON.stringify(updated, null, 2) + '\n');
  const by = rows.reduce<Record<string, number>>((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {});
  console.log(JSON.stringify(by), `→ ${reportFile}${apply ? ' (catalog updated)' : ''}`);
}
