// Screenshots of every main screen in light and dark, with a realistic half-eaten day.
//   node scripts/ui-shots.cjs [outDir] [baseUrl]
const { chromium } = require('playwright');
const OUT = process.argv[2] || 'test-results/shots';
const BASE = process.argv[3] || 'http://127.0.0.1:8787';
require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme });
    const p = await ctx.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(BASE + '/');
    await p.screenshot({ path: `${OUT}/landing-${scheme}.png`, fullPage: true });
    await p.evaluate(async () => {
      const j = (m, u, b) => fetch('/api' + u, { method: m, headers: { 'content-type': 'application/json' }, body: b && JSON.stringify(b) }).then((r) => r.json());
      await j('POST', '/session');
      await j('POST', '/consent', { version: '2026-12-03' });
      await j('PUT', '/profile', { allergies: [], health: { pregnant: false, kidney: false, diabetes: false, eatingDisorder: false }, sex: 'male', birthYear: 1995, heightCm: 180, weightKg: 82, activity: 'moderate', goal: 'lose', rate: 0.005, diet: [], units: 'metric', mealsPerDay: 4 });
      await j('PUT', '/schedule', { default: { wake: '07:00', sleep: '23:00', blocks: [{ start: '09:00', end: '17:00', kind: 'work' }] }, weekdays: {} });
      const s = await j('GET', '/foods/starter'); await j('PUT', '/my-foods', { keep: s.foods.slice(0, 24).map((f) => f.id) });
      const d = new Date(); const date = d.toISOString().slice(0, 10);
      const plan = await j('GET', `/plan?date=${date}&today=${date}`);
      if (plan.meals[0]) await j('POST', `/meals/${plan.meals[0].id}/eat`, {});
      if (plan.meals[1]) await j('POST', `/meals/${plan.meals[1].id}/eat`, { estimated: true });
      await j('PUT', '/weight', { date, kg: 82 });
    });
    for (const page of ['today', 'foods', 'progress', 'settings']) {
      await p.goto(BASE + '/' + page); await p.waitForTimeout(1300);
      await p.screenshot({ path: `${OUT}/${page}-${scheme}.png`, fullPage: page !== 'today' });
      if (page === 'today') await p.screenshot({ path: `${OUT}/today-full-${scheme}.png`, fullPage: true });
    }
    if (errs.length) console.log(scheme, 'errors:', errs);
    await ctx.close();
  }
  await b.close();
  console.log('ok');
})();
