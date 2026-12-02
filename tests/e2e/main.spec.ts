import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function openSample(page: Page, which: 'Open sample' | 'Sample with a missing price (injected)' = 'Open sample') {
  await page.goto('/');
  await page.getByRole('button', { name: which }).click();
  await expect(page.getByTestId('mode-label')).toBeVisible();
}
const asset = (page: Page, sym: string) => page.getByTestId(`asset-${sym}`);
const meetsDot = (page: Page, sym: string) => asset(page, sym).getByRole('button', { name: new RegExp(`${sym}: meets`) });
async function editGap(page: Page, v: string) {
  await page.getByRole('button', { name: 'Edit rules' }).click();
  await page.getByLabel('Max price gap vs CoinGecko (%)').fill(v);
  await page.getByRole('button', { name: 'Done' }).click();
}

test('main path on the recorded snapshot', async ({ page }) => {
  await openSample(page);
  await expect(page.getByTestId('mode-label')).toHaveText('Recorded snapshot · synthetic wallet');
  await expect(page.getByTestId('available')).toHaveText('125.00 USDC');
  await expect(page.getByTestId('still-needed')).toHaveText('375.00 USDC to go');
  await page.getByRole('button', { name: 'Compare options' }).click();
  await expect(asset(page, 'JUP')).toContainText('Quote meets your conditions');
  await expect(asset(page, 'wSOL')).toContainText('No match among the checked amounts');
  await expect(asset(page, 'BONK')).toContainText('Not compared in this run');
  await meetsDot(page, 'JUP').first().click();
  const trade = page.getByTestId('trade');
  await expect(trade).toContainText('Quote meets your conditions');
  await expect(trade.getByRole('img', { name: /receive at least .* USDC/ })).toBeVisible();
  await expect(trade).toContainText('not a trade or a guarantee');
  await expect(page.getByRole('button', { name: /swap|execute|pay now|sign/i })).toHaveCount(0);
  // folded details still hold the exact numbers
  await trade.getByText('Numbers & sources').click();
  await expect(trade).toContainText('Minimum (L)');
});

test('tighter gap limit: JUP no longer qualifies', async ({ page }) => {
  await openSample(page);
  await editGap(page, '0.5');
  await page.getByRole('button', { name: 'Compare options' }).click();
  await expect(asset(page, 'JUP')).toContainText('No match among the checked amounts');
  await expect(asset(page, 'JUP')).toContainText('Price gap is above your limit');
});

test('keeping an asset excludes it and brings the next one in', async ({ page }) => {
  await openSample(page);
  await page.getByRole('checkbox', { name: 'Keep all JUP (do not sell)' }).check();
  await expect(asset(page, 'JUP')).toContainText('Excluded by your settings');
  await page.getByRole('button', { name: 'Compare options' }).click();
  await expect(asset(page, 'BONK')).not.toContainText('Not compared in this run');
  await expect(asset(page, 'BONK')).toContainText('No match among the checked amounts');
});

test('missing price is "not enough data", never a pass and never 0', async ({ page }) => {
  await openSample(page, 'Sample with a missing price (injected)');
  await expect(page.getByTestId('mode-label')).toContainText('injected missing price');
  await page.getByRole('checkbox', { name: 'Keep all wSOL (do not sell)' }).check();
  await page.getByRole('button', { name: 'Compare options' }).click();
  await expect(asset(page, 'JUP')).toContainText('Not enough data to assess');
  await expect(asset(page, 'JUP')).toContainText('Reference price missing');
  await expect(meetsDot(page, 'JUP')).toHaveCount(0);
});

test('refresh invalidates an amount above the new limit', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Compare options' }).click();
  await meetsDot(page, 'JUP').nth(1).click();
  await page.getByRole('button', { name: 'Refresh this quote' }).click();
  const diff = page.getByTestId('refresh-diff');
  await expect(diff).toContainText('now above your limit');
  await expect(diff).toContainText('Invalidated');
  await expect(page.getByTestId('still-needed')).toHaveText('360.00 USDC to go');
});

test('stale data on the recording clock need a refresh', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Compare options' }).click();
  await expect(asset(page, 'JUP')).toContainText('Quote meets your conditions');
  await page.getByRole('button', { name: /Let 60 s pass/ }).click();
  await expect(asset(page, 'JUP')).not.toContainText('Quote meets your conditions');
  await expect(asset(page, 'JUP')).toContainText(/Needs a fresh quote|Balance read is old/);
});

test('invalid address is explained and kept', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Your public Solana address').fill('0xabc');
  await page.getByRole('button', { name: 'Read this address' }).click();
  await expect(page.locator('#addr-err')).toContainText('base58');
  await expect(page.getByLabel('Your public Solana address')).toHaveValue('0xabc');
});

test('server rejects bad input', async ({ request }) => {
  expect((await request.post('/api/quote', { data: { mode: 'live', runId: 'x', inputMint: 'not-a-mint', amounts: ['1'], slippageBps: 50 } })).status()).toBe(400);
  expect((await request.post('/api/quote', { data: { mode: 'live', runId: 'x', inputMint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', amounts: ['1', '2', '3', '4'], slippageBps: 50 } })).status()).toBe(400);
  expect((await request.post('/api/quote', { data: { mode: 'live', runId: 'x', inputMint: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', amounts: ['1'], slippageBps: 50 } })).status()).toBe(400);
  expect((await request.post('/api/holdings', { data: { mode: 'live', address: 'https://evil.example' } })).status()).toBe(400);
});

test('accessibility scan: no serious or critical violations', async ({ page }) => {
  const scan = async () => (await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0]).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze())
    .violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.target}`);
  await page.goto('/');
  expect(await scan()).toEqual([]);
  await page.getByRole('button', { name: 'Open sample' }).click();
  await page.getByRole('button', { name: 'Compare options' }).click();
  await meetsDot(page, 'JUP').first().click();
  await page.getByRole('button', { name: 'Edit rules' }).click();
  expect(await scan()).toEqual([]);
});

test('simplicity: result screen shows few words and numbers before opening details', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Compare options' }).click();
  await meetsDot(page, 'JUP').first().click();
  const counts = await page.evaluate(() => {
    const visible = (el: Element) => { const r = (el as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0 && !el.closest('details:not([open])') && !el.closest('.sr'); };
    let text = '';
    const walker = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) { const n = walker.currentNode; if (n.parentElement && visible(n.parentElement)) text += ` ${n.textContent}`; }
    const words = text.split(/\s+/).filter((w) => /[A-Za-z]/.test(w)).length;
    const numbers = (text.match(/\d[\d,.]*/g) ?? []).length;
    return { words, numbers };
  });
  test.info().annotations.push({ type: 'counts', description: JSON.stringify(counts) });
  console.log('simplicity counts', JSON.stringify(counts));
  expect(counts.words).toBeLessThan(260);
});

for (const width of [320, 390, 768, 1440]) {
  test(`no horizontal page scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openSample(page);
    await page.getByRole('button', { name: 'Compare options' }).click();
    await meetsDot(page, 'JUP').first().click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
