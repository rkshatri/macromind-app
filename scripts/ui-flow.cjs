// Real-tap browser flow: landing → onboarding wizard → ate → swap → quick log → feedback.
//   node scripts/ui-flow.cjs [baseUrl]   (needs Playwright; screenshots on failure go to test-results/ui)
require('fs').mkdirSync('test-results/ui', { recursive: true });
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(4000); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type()==='error' && errs.push(m.text()));
  const step = async (name, fn) => { try { await fn(); console.log('✓', name); } catch (e) { console.log('✗', name, e.message.split('\n')[0]); await p.screenshot({ path: 'test-results/ui/fail-' + name.replace(/\W+/g,'_') + '.png' }); } };
  await p.goto('' + (process.argv[2] || 'http://127.0.0.1:8787') + '/');
  await step('landing CTA', () => p.getByRole('link', { name: /plan my day/i }).first().click());
  await p.waitForTimeout(500);
  await step('consent step', async () => {
    const boxes = p.getByRole('checkbox');
    for (let i = 0; i < await boxes.count(); i++) await boxes.nth(i).check();
    await p.getByRole('button', { name: /continue|next/i }).click();
    await p.waitForTimeout(600);
  });
  // Wizard: click through with defaults, picking things as needed
  await step('goal step', async () => {
    await p.getByRole('button', { name: /lose/i }).first().click().catch(()=>p.getByRole('radio', { name: /lose/i }).first().click());
    const inputs = p.locator('input[type=number], input[inputmode]');
    console.log('   inputs on step 1:', await inputs.count());
    await p.getByRole('button', { name: /continue|next/i }).click();
  });
  await p.waitForTimeout(400);
  await step('schedule step', () => p.getByRole('button', { name: /continue|next/i }).click());
  await p.waitForTimeout(800);
  await step('meals step: pick ~4 per section', async () => {
    await p.waitForTimeout(800);
    const secs = p.locator('section.meal-section');
    console.log('   sections:', await secs.count(), '· cards:', await p.locator('.meal-pick:not(.meal-pick-add)').count());
    await p.screenshot({ path: 'test-results/ui/taps-meals.png', fullPage: true });
    for (let s = 0; s < await secs.count(); s++) {
      for (let i = 0; i < (s === 1 ? 6 : 4); i++) await secs.nth(s).locator('[aria-pressed="false"]').first().click();
    }
    await p.getByRole('button', { name: /continue|next/i }).click();
  });
  await p.waitForTimeout(800);
  await p.screenshot({ path: 'test-results/ui/taps-targets.png' });
  await step('build my day', () => p.getByRole('button', { name: /build my day/i }).click());
  await p.waitForURL(/today/, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(1500);
  await step('ate first meal', async () => { await p.getByRole('button', { name: /ate it/i }).first().click(); await p.waitForTimeout(800); });
  await step('undo visible', () => p.getByRole('button', { name: /undo/i }).first().waitFor({ timeout: 3000 }));
  await step('swap opens sheet + pick', async () => {
    await p.getByRole('button', { name: /swap/i }).first().click(); await p.waitForTimeout(1200);
    await p.screenshot({ path: 'test-results/ui/taps-swap.png' });
    const dlg = p.getByRole('dialog'); await dlg.waitFor({ timeout: 3000 });
    await dlg.getByRole('button').filter({ hasText: /kcal/i }).first().click(); await p.waitForTimeout(800);
  });
  await step('quick log', async () => {
    await p.getByPlaceholder(/what did you eat/i).fill('2 eggs and a banana');
    await p.keyboard.press('Enter'); await p.waitForTimeout(1200);
    await p.screenshot({ path: 'test-results/ui/taps-quicklog.png' });
    await p.getByRole('button', { name: /^(log|confirm|add)/i }).last().click(); await p.waitForTimeout(1000);
  });
  await p.screenshot({ path: 'test-results/ui/taps-after.png', fullPage: true });
  await step('pin a meal (meal prep)', async () => {
    const menus = p.getByRole('button', { name: /more|options|menu/i });
    for (let i = 0; i < await menus.count(); i++) {
      await menus.nth(i).click();
      const item = p.getByRole('menuitem', { name: /repeat this every day/i });
      if (await item.count()) { await item.first().click(); break; }
      await p.keyboard.press('Escape');
    }
    await p.getByText(/meal prep/i).first().waitFor({ timeout: 3000 });
  });
  await step('feedback sheet', async () => {
    await p.getByRole('button', { name: /feedback/i }).first().click(); await p.waitForTimeout(400);
    await p.getByRole('dialog').locator('textarea').fill('UI test feedback');
    await p.getByRole('dialog').getByRole('button', { name: /send/i }).click(); await p.waitForTimeout(600);
  });
  console.log(errs.length ? 'ERRORS: ' + errs.join(' | ') : 'no console errors');
  await b.close();
})();
