// Browser check: onboard via API, then load every screen on a phone viewport, screenshot, collect errors.
//   node scripts/ui-check.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // uses the preinstalled/global Playwright
import fs from 'node:fs';

const BASE = process.argv[2] ?? 'http://127.0.0.1:8787';
const OUT = process.argv[3] ?? 'test-results/ui';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const errors = [];
async function shoot(page, name) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
}
for (const scheme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(`[${scheme}] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[${scheme}] pageerror: ${e.message}`));

  await page.goto(BASE + '/');
  await shoot(page, `${scheme}-01-landing`);
  if (scheme === 'light') {
    await page.goto(BASE + '/start');
    await shoot(page, `${scheme}-02-onboarding`);
  }
  // Onboard through the API using the browser's own cookie.
  const r = await page.evaluate(async () => {
    const j = (m, u, b) => fetch(u, { method: m, credentials: 'include', headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }).then((r) => r.json());
    await j('POST', '/api/session');
    await j('POST', '/api/consent', { version: '2026-12-03' });
    await j('PUT', '/api/profile', { sex: 'male', birthYear: 1995, heightCm: 178, weightKg: 80, activity: 'moderate', goal: 'lose', rate: 0.005, diet: [], units: 'imperial', mealsPerDay: 4, allergies: ['peanut'], health: { pregnant: false, kidney: false, diabetes: false, eatingDisorder: false } });
    await j('PUT', '/api/schedule', { default: { wake: '07:00', sleep: '23:00', blocks: [{ start: '09:00', end: '17:00', kind: 'work' }, { start: '18:00', end: '19:00', kind: 'workout', intensity: 'hard' }] }, weekdays: {} });
    const s = await j('GET', '/api/foods/starter');
    await j('PUT', '/api/my-foods', { keep: s.foods.slice(0, 30).map((f) => f.id) });
    return j('GET', '/api/me');
  });
  if (!r.onboarded) errors.push('API onboarding failed');
  for (const [i, path] of ['/today', '/foods', '/progress', '/settings'].entries()) {
    await page.goto(BASE + path);
    await shoot(page, `${scheme}-${String(i + 3).padStart(2, '0')}-${path.slice(1)}`);
  }
  await ctx.close();
}
await browser.close();
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'No console errors');
