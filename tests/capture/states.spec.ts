// Screenshots of every main state at 390 and 1440 px, light and dark, for the UI quality loop.
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
const ITER = process.env.UI_ITER ?? '0';
const dir = `artifacts/ui/iter-${ITER}`;
fs.mkdirSync(dir, { recursive: true });

for (const [w, h] of [[1440, 1000], [390, 844]] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`states ${w} ${scheme}`, async ({ browser }) => {
      if (scheme === 'dark' && w === 390) test.skip();
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      const shot = (name: string, full = w === 390) => page.screenshot({ path: `${dir}/${w}-${scheme}-${name}.jpg`, type: 'jpeg', quality: 72, fullPage: full });
      await page.goto('/');
      await shot('01-start');
      await page.getByRole('button', { name: 'Open sample' }).click();
      await expect(page.getByTestId('mode-label')).toBeVisible();
      await shot('02-loaded');
      await page.getByRole('button', { name: 'Compare options' }).click();
      await expect(page.getByTestId('asset-JUP')).toContainText('Quote meets your conditions');
      await shot('03-result');
      await page.getByTestId('asset-JUP').getByRole('button', { name: /JUP: meets/ }).first().click();
      await page.waitForTimeout(400);
      await shot('04-selected');
      await page.getByRole('button', { name: /Edit rules/ }).click();
      await shot('05-rules');
      await page.getByRole('button', { name: /Done/ }).click();
      await page.getByRole('button', { name: /Let 60 s pass/ }).click();
      await shot('06-stale');
      await page.getByRole('button', { name: 'Start over' }).click();
      await page.getByRole('button', { name: 'Sample with a missing price (injected)' }).click();
      await page.getByRole('checkbox', { name: 'Keep all wSOL (do not sell)' }).check();
      await page.getByRole('button', { name: 'Compare options' }).click();
      await expect(page.getByTestId('asset-JUP')).toContainText('Not enough data');
      await shot('07-unknown');
      await page.getByRole('button', { name: 'Start over' }).click();
      await page.getByRole('button', { name: 'Open sample' }).click();
      await page.getByRole('button', { name: 'Compare options' }).click();
      await page.getByTestId('asset-JUP').getByRole('button', { name: /JUP: meets/ }).nth(1).click();
      await page.getByRole('button', { name: 'Refresh this quote' }).click();
      await expect(page.getByTestId('refresh-diff')).toBeVisible();
      await page.waitForTimeout(400);
      await shot('08-refresh');
      await ctx.close();
    });
  }
}
