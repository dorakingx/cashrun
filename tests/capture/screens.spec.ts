// README images from the production build (sample mode), 1440 × 1000 light.
import { test, expect, type Page } from '@playwright/test';
const shot = (page: Page, name: string) => page.screenshot({ path: `docs/images/${name}.png` });
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
async function rules(page: Page, fn: () => Promise<void>) {
  await page.getByRole('button', { name: /^Rules:/ }).click(); await fn();
  await page.getByRole('dialog').getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('heading', { name: /covers it|No token covers it|Old quotes|confirm/ })).toBeVisible();
}
test('README images', async ({ page }) => {
  await page.goto('/?demo=1');
  await page.getByRole('button', { name: 'Try the sample' }).click();
  await expect(page.getByTestId('asset-JUP')).toContainText('Covers it');
  await shot(page, '1-compare');
  await rules(page, () => page.getByRole('dialog').getByRole('button', { name: '0.5%' }).first().click());
  await expect(page.getByRole('heading', { name: 'No token covers it' })).toBeVisible();
  await shot(page, '2-condition-change');
  await page.getByRole('button', { name: 'Start over' }).click();
  await page.getByRole('button', { name: 'Sample · no price' }).click();
  await rules(page, () => page.getByRole('dialog').getByText('wSOL', { exact: true }).click());
  await expect(page.getByTestId('asset-JUP')).toContainText("Can't tell");
  await shot(page, '3-missing-price');
  await page.getByRole('button', { name: 'Start over' }).click();
  await page.getByRole('button', { name: 'Try the sample' }).click();
  await page.getByTestId('asset-JUP').getByRole('button', { name: /JUP: Covers it/ }).nth(1).click();
  await page.getByRole('button', { name: 'Refresh this quote' }).click();
  await expect(page.getByTestId('refresh-diff')).toBeVisible();
  await expect(page.getByRole('heading', { name: /covers it|No token covers it|confirm/ })).toBeVisible();
  await shot(page, '4-refresh');
});
