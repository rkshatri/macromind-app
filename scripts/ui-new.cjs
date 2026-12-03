// Browser checks for: recipe builder, barcode entry (manual digits), portion quick-picks, admin dashboard.
//   node scripts/ui-new.cjs [baseUrl]   (ADMIN_TOKEN env or the .dev.vars default)
require('fs').mkdirSync('test-results/ui', { recursive: true });
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage(); p.setDefaultTimeout(5000); const errs = []; let fails = 0;
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  const step = async (name, fn) => { try { await fn(); console.log('✓', name); } catch (e) { fails++; console.log('✗', name, e.message.split('\n')[0]); await p.screenshot({ path: 'test-results/ui/fail-' + name.replace(/\W+/g, '_') + '.png' }); } };
  await p.goto(BASE + '/');
  // Fast onboarding through the API, in the page's own cookie jar.
  await p.evaluate(async () => {
    const j = (m, u, b) => fetch('/api' + u, { method: m, headers: { 'content-type': 'application/json' }, body: b && JSON.stringify(b) }).then(r => r.json());
    await j('POST', '/session'); const me = await j('GET', '/me');
    await j('POST', '/consent', { version: '2026-12-03' });
    await j('PUT', '/profile', { allergies: [], health: { pregnant: false, kidney: false, diabetes: false, eatingDisorder: false }, sex: 'male', birthYear: 1995, heightCm: 180, weightKg: 80, activity: 'moderate', goal: 'maintain', rate: 0, diet: [], units: 'metric', mealsPerDay: 3 });
    await j('PUT', '/schedule', { default: { wake: '07:00', sleep: '23:00', blocks: [] }, weekdays: {} });
    const s = await j('GET', '/foods/starter'); await j('PUT', '/my-foods', { keep: s.foods.slice(0, 15).map(f => f.id) });
    return me;
  });
  await p.goto(BASE + '/foods'); await p.waitForTimeout(800);
  await step('recipe builder: paste ingredients, save', async () => {
    await p.getByRole('button', { name: /^\+?\s*add$/i }).first().click();
    await p.getByRole('tab', { name: 'Recipe' }).click();
    await p.getByLabel(/recipe name/i).fill('Chicken rice pot');
    await p.getByText('Paste a list instead').click();
    await p.getByPlaceholder(/chicken thighs/i).fill('4 chicken breast, 3 cups rice, 1 tbsp olive oil');
    await p.getByRole('button', { name: /add these ingredients/i }).click();
    await p.getByText('Per serving').waitFor();
    await p.screenshot({ path: 'test-results/ui/new-recipe.png' });
    await p.getByRole('button', { name: /save and keep/i }).click(); await p.waitForTimeout(1000);
    await p.getByText('Chicken rice pot').first().waitFor();
  });
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await step('food detail shows quality chip + nutrients', async () => {
    await p.getByText('Chicken rice pot').first().click(); await p.waitForTimeout(400);
    await p.getByText(/sodium/i).first().waitFor();
    await p.screenshot({ path: 'test-results/ui/new-food-detail.png' });
  });
  await step('barcode tab: manual digits lookup', async () => {
    await p.getByRole('button', { name: /^\+?\s*add$/i }).first().click();
    await p.getByRole('tab', { name: 'Barcode' }).click(); await p.waitForTimeout(300);
    const input = p.locator('input[inputmode=numeric]').first();
    await input.fill('0000000000000'); await input.press('Enter'); await p.waitForTimeout(4000);
    await p.screenshot({ path: 'test-results/ui/new-barcode.png' });
    await p.getByText(/not in the database|found|keep in my foods/i).first().waitFor();
  });
  await p.goto(BASE + '/today'); await p.waitForTimeout(1500);
  await step('quick log with "not sure" quick picks', async () => {
    await p.getByPlaceholder(/what did you eat/i).fill('chicken rice pot'); await p.keyboard.press('Enter'); await p.waitForTimeout(1200);
    await p.getByRole('group', { name: /quick portion picks/i }).first().getByRole('button', { name: /large/i }).click();
    await p.screenshot({ path: 'test-results/ui/new-picks.png' });
    await p.getByRole('button', { name: /^(log|confirm|add)/i }).last().click(); await p.waitForTimeout(1200);
    await p.getByText('≈').first().waitFor();
  });
  await p.goto(BASE + '/admin'); await p.waitForTimeout(500);
  await step('admin dashboard loads with token', async () => {
    await p.getByLabel(/admin token/i).fill(process.env.ADMIN_TOKEN || 'dev-admin-token-0123456789');
    await p.getByRole('button', { name: /open|sign|continue|load|go/i }).first().click(); await p.waitForTimeout(1500);
    await p.getByText(/funnel/i).first().waitFor();
    await p.screenshot({ path: 'test-results/ui/new-admin.png', fullPage: true });
  });
  const real = errs.filter(e => !/404|Failed to load resource/.test(e));
  console.log(real.length ? '✗ console errors: ' + real.join(' | ') : '✓ no console errors');
  await b.close(); process.exit(fails || real.length ? 1 : 0);
})();
