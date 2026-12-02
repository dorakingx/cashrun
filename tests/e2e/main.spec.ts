import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function openSample(page: Page, which: 'Open sample' | 'Sample with a missing price (injected)' = 'Open sample') {
  await page.goto('/');
  await page.getByRole('button', { name: which }).click();
  await expect(page.getByTestId('mode-label')).toBeVisible();
}
const asset = (page: Page, sym: string) => page.getByTestId(`asset-${sym}`);

test('main path on the recorded snapshot', async ({ page }) => {
  await openSample(page);
  await expect(page.getByTestId('mode-label')).toContainText('Recorded snapshot · synthetic wallet');
  await expect(page.getByTestId('available')).toHaveText('125 USDC');
  await expect(page.getByTestId('still-needed')).toHaveText('375 USDC');
  await page.getByRole('button', { name: 'Compare options' }).click();
  await expect(asset(page, 'JUP')).toContainText('Quote meets your conditions');
  await expect(asset(page, 'JUP')).toContainText('Minimum output is below the USDC still needed'); // first amount fails on L
  await expect(asset(page, 'wSOL')).toContainText('No match among the checked amounts');
  await expect(asset(page, 'BONK')).toContainText('Not compared in this run');
  await asset(page, 'JUP').getByRole('button', { name: /Select 1,776/ }).click();
  const ev = page.getByRole('complementary');
  await expect(ev).toContainText('Sell 1,776.909183 JUP');
  await expect(ev).toContainText('425.74553 USDC (+50.74553 vs R)');
  await expect(ev).toContainText('0.72% / 0.22% (limit 2.00%)');
  await expect(ev.getByRole('img', { name: 'USDC after this option' })).toBeVisible();
  // never offers execution
  await expect(page.getByRole('button', { name: /swap|execute|pay now|sign/i })).toHaveCount(0);
});

test('changing the gap limit re-assesses the same quotes', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Compare options' }).click();
  await expect(asset(page, 'JUP')).toContainText('Quote meets your conditions');
  await page.getByLabel(/Max gap vs reference price/).fill('0.5');
  await expect(asset(page, 'JUP')).toContainText('No match among the checked amounts');
  await expect(asset(page, 'JUP')).toContainText('Gap vs reference price (on minimum output) is above your limit');
});

test('keeping an asset excludes it and brings the next one in', async ({ page }) => {
  await openSample(page);
  await page.getByRole('checkbox', { name: 'Keep all JUP (do not sell)' }).check();
  await expect(asset(page, 'JUP')).toContainText('Excluded by your settings');
  await page.getByRole('button', { name: 'Compare options' }).click();
  await expect(asset(page, 'BONK')).toContainText('BONK');
  await expect(asset(page, 'BONK')).not.toContainText('Not compared in this run');
});

test('missing price is reported as not enough data, never as 0', async ({ page }) => {
  await openSample(page, 'Sample with a missing price (injected)');
  await expect(page.getByTestId('mode-label')).toContainText('injected missing price');
  await page.getByRole('checkbox', { name: 'Keep all wSOL (do not sell)' }).check();
  await page.getByRole('button', { name: 'Compare options' }).click();
  await expect(asset(page, 'BONK')).toContainText('No usable reference price');
  await expect(asset(page, 'BONK')).toContainText(/Not enough data|No match among/);
  await expect(asset(page, 'BONK')).toContainText('unknown');
});

test('refresh invalidates an amount above the new limit and shows what changed', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Compare options' }).click();
  await asset(page, 'JUP').getByRole('button', { name: /Select 1,776/ }).click();
  await page.getByRole('button', { name: 'Refresh this quote' }).click();
  const diff = page.getByTestId('refresh-diff');
  await expect(diff).toContainText('now above your holding limits');
  await expect(diff).toContainText('140 USDC');
  await expect(diff).toContainText('Invalidated');
});

test('stale data on the recording clock needs a refresh', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Compare options' }).click();
  await expect(asset(page, 'JUP')).toContainText('Quote meets your conditions');
  await page.getByRole('button', { name: 'Let 60 s pass on the recording clock' }).click();
  await expect(asset(page, 'JUP')).toContainText('Needs a fresh quote');
});

test('invalid address is explained and kept', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Wallet address').fill('0xabc');
  await page.getByRole('button', { name: 'Read this address' }).click();
  await expect(page.locator('#addr-err')).toContainText('base58');
  await expect(page.getByLabel('Wallet address')).toHaveValue('0xabc');
});

test('server rejects bad input', async ({ request }) => {
  const r = await request.post('/api/quote', { data: { mode: 'live', runId: 'x', inputMint: 'not-a-mint', amounts: ['1'], slippageBps: 50 } });
  expect(r.status()).toBe(400);
  const r2 = await request.post('/api/quote', { data: { mode: 'live', runId: 'x', inputMint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', amounts: ['1', '2', '3', '4'], slippageBps: 50 } });
  expect(r2.status()).toBe(400);
  const r3 = await request.post('/api/holdings', { data: { mode: 'live', address: 'https://evil.example' } });
  expect(r3.status()).toBe(400);
});

test('accessibility scan: no serious or critical violations', async ({ page }) => {
  await page.goto('/');
  let res = await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0]).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  await page.getByRole('button', { name: 'Open sample' }).click();
  await page.getByRole('button', { name: 'Compare options' }).click();
  await asset(page, 'JUP').getByRole('button', { name: /Select 1,776/ }).click();
  res = await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0]).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
});

for (const width of [320, 390, 768, 1440]) {
  test(`no horizontal page scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openSample(page);
    await page.getByRole('button', { name: 'Compare options' }).click();
    await asset(page, 'JUP').getByRole('button', { name: /Select 1,776/ }).click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `artifacts/screens/w${width}-${test.info().project.name}.png`, fullPage: true });
  });
}
