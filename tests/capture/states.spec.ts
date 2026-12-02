// Screenshots of every main state at 390 and 1440 px (light + dark at 1440) for the UI quality loop.
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
const ITER = process.env.UI_ITER ?? '0';
const dir = `artifacts/ui/iter-${ITER}`;
fs.mkdirSync(dir, { recursive: true });

async function sample(page: Page, which = 'Try the sample') {
  await page.getByRole('button', { name: which }).click();
  await expect(page.getByTestId('mode-label')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Your tokens|Old quotes/ })).toBeVisible();
}

for (const [w, h] of [[1440, 1000], [390, 844]] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`states ${w} ${scheme}`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      const shot = (name: string, full = w === 390) => page.screenshot({ path: `${dir}/${w}-${scheme}-${name}.jpg`, type: 'jpeg', quality: 72, fullPage: full });
      await page.goto('/?demo=1');
      await shot('01-start');
      // 02-loading: a separate page whose quote responses are held briefly, so the loading state can be seen
      const lp = await ctx.newPage();
      await lp.route('**/api/quote', async (r) => { await new Promise((x) => setTimeout(x, 2500)); await r.continue().catch(() => undefined); });
      await lp.goto('/?demo=1');
      await lp.getByRole('button', { name: 'Try the sample' }).click();
      await lp.waitForTimeout(700);
      await lp.screenshot({ path: `${dir}/${w}-${scheme}-02-loading.jpg`, type: 'jpeg', quality: 72 });
      await lp.close();
      await sample(page);
      await shot('03-result');
      await page.getByTestId('asset-JUP').getByRole('button', { name: /JUP: Covers it/ }).nth(1).click();
      await page.waitForTimeout(400);
      await shot('04-selected', false);
      if (w === 390) await page.getByRole('button', { name: 'Close', exact: true }).first().click();
      await page.getByRole('button', { name: /^Rules:/ }).click();
      await page.getByRole('dialog').getByText('BONK', { exact: true }).click();
      await shot('05-rules', false);
      await page.getByRole('dialog').getByText('BONK', { exact: true }).click();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /let 60 seconds pass/ }).click();
      await shot('06-stale');
      await page.getByRole('button', { name: 'New check' }).click();
      await page.getByRole('button', { name: 'Sample · no price' }).click();
      await expect(page.getByTestId('mode-label')).toContainText('No price');
      await page.getByRole('button', { name: /^Rules:/ }).click();
      await page.getByRole('dialog').getByText('wSOL', { exact: true }).click();
      await page.getByRole('button', { name: 'Apply' }).click();
      await expect(page.getByTestId('asset-JUP')).toContainText("Can't tell");
      await shot('07-unknown');
      await page.getByRole('button', { name: 'New check' }).click();
      await sample(page);
      await page.getByTestId('asset-JUP').getByRole('button', { name: /JUP: Covers it/ }).nth(1).click();
      if (w === 390) await page.waitForTimeout(400);
      if (w === 390) await page.waitForTimeout(300);
      await page.getByRole('button', { name: 'Refresh this quote' }).click();
      await expect(page.getByTestId('refresh-diff')).toBeVisible();
      await expect(page.getByRole('heading', { name: /Your tokens|Old quotes/ })).toBeVisible();
      await page.waitForTimeout(400);
      await shot('08-refresh', false);
      await ctx.close();
    });
  }
}
