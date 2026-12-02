import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function sample(page: Page, which: 'Try the sample' | 'Sample · no price' = 'Try the sample') {
  await page.goto(which === 'Try the sample' ? '/' : '/?demo=1');
  await page.getByRole('button', { name: which }).click();
  await expect(page.getByTestId('mode-label')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Your tokens|Old quotes/ })).toBeVisible();
}
const token = (page: Page, sym: string) => page.getByTestId(`asset-${sym}`);
async function rules(page: Page, fn: () => Promise<void>) {
  await page.getByRole('button', { name: /^Rules:/ }).click();
  await fn();
  await page.getByRole('dialog').getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('heading', { name: /Your tokens|Old quotes/ })).toBeVisible();
}

test('main path: one answer, picture first, numbers folded', async ({ page }) => {
  await sample(page);
  await expect(page.getByTestId('mode-label')).toContainText('Recorded');
  await expect(page.getByTestId('still-needed')).toContainText('375 USDC to go');
  await expect(page.getByTestId('available')).toHaveText('125');
  await expect(token(page, 'JUP')).toContainText('Covers it');
  await expect(token(page, 'wSOL')).toContainText('Too small');
  await expect(token(page, 'BONK')).toContainText('Not checked');
  if ((page.viewportSize()?.width ?? 1440) <= 900) await page.getByRole('button', { name: /Open the selected sale/ }).click();
  const trade = page.getByTestId('trade'); // first working option is pre-selected (desktop) / opens as a sheet (phone)
  await expect(trade).toContainText('You sell');
  await expect(trade).toContainText('Covers it');
  await expect(trade).toContainText('Quote only');
  await expect(page.getByRole('button', { name: /swap$|execute|pay now|sign/i })).toHaveCount(0);
  await trade.getByText('Details', { exact: true }).click();
  await expect(trade).toContainText('Minimum (L)');
});

test('tighter price gap: no way to reach it', async ({ page }) => {
  await sample(page);
  await rules(page, () => page.getByRole('dialog').getByRole('button', { name: '0.5%' }).first().click());
  await expect(page.locator('.empty:visible, .peek.nw:visible').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Loosen rules/ }).first()).toBeVisible();
  await expect(token(page, 'JUP')).toContainText('Price too low');
});

test('keeping a token excludes it and brings the next one in', async ({ page }) => {
  await sample(page);
  await rules(page, () => page.getByRole('dialog').getByText('JUP', { exact: true }).click());
  await expect(token(page, 'JUP')).toContainText('Kept');
  await expect(token(page, 'BONK')).not.toContainText('Not checked');
});

test("missing price is \"can't tell\", never a pass", async ({ page }) => {
  await sample(page, 'Sample · no price');
  await rules(page, () => page.getByRole('dialog').getByText('wSOL', { exact: true }).click());
  await expect(token(page, 'JUP')).toContainText("Can't tell");
  await expect(token(page, 'JUP').getByRole('button', { name: /Covers it/ })).toHaveCount(0);
  // never shown as impossible: the heading says it cannot be confirmed
  await expect(page.getByTestId('verdict')).toContainText("Can't tell");
  await expect(page.getByText('No token covers it')).toHaveCount(0); // unknown is never shown as impossible
  await expect(page.locator('.goal-add.ok')).toHaveCount(0); // an unconfirmed sale is never drawn as a pass
});

test('refresh invalidates an amount above the new limit', async ({ page }) => {
  await sample(page);
  await token(page, 'JUP').getByRole('button', { name: /JUP: Covers it/ }).nth(1).click();
  await page.getByRole('button', { name: 'Refresh this quote' }).click();
  await expect(page.getByTestId('verdict')).toContainText('Over max');
  await expect(token(page, 'JUP')).toContainText('Over max');
  await expect(page.getByTestId('still-needed')).toContainText('360 USDC to go');
});

test('stale quotes lose their pass', async ({ page }) => {
  await page.goto('/?demo=1');
  await page.getByRole('button', { name: 'Try the sample' }).click();
  await expect(token(page, 'JUP')).toContainText('Covers it');
  await page.getByRole('button', { name: /let 60 seconds pass/ }).click();
  await expect(page.getByText('Old quotes', { exact: true })).toBeVisible();
  await expect(token(page, 'JUP')).toContainText('Old quote');
  await expect(token(page, 'JUP').locator('.mk.ok')).toHaveCount(0); // no current pass mark on old data
  await expect(token(page, 'JUP').locator('.tk-status.ok')).toHaveCount(0);
});

test('invalid address is explained and kept', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Solana address').fill('0xabc');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.locator('#addr-err')).toContainText('base58');
  await expect(page.getByLabel('Solana address')).toHaveValue('0xabc');
});

test('server rejects bad input', async ({ request }) => {
  expect((await request.post('/api/quote', { data: { mode: 'live', runId: 'x', inputMint: 'not-a-mint', amounts: ['1'], slippageBps: 50 } })).status()).toBe(400);
  expect((await request.post('/api/quote', { data: { mode: 'live', runId: 'x', inputMint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', amounts: ['1', '2', '3', '4'], slippageBps: 50 } })).status()).toBe(400);
  expect((await request.post('/api/quote', { data: { mode: 'live', runId: 'x', inputMint: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', amounts: ['1'], slippageBps: 50 } })).status()).toBe(400);
  expect((await request.post('/api/holdings', { data: { mode: 'live', address: 'https://evil.example' } })).status()).toBe(400);
});

test('accessibility: no serious or critical violations', async ({ page }) => {
  const scan = async () => (await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0]).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze())
    .violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.target}`);
  await page.goto('/');
  expect(await scan()).toEqual([]);
  await page.getByRole('button', { name: 'Try the sample' }).click();
  await expect(token(page, 'JUP')).toContainText('Covers it');
  expect(await scan()).toEqual([]);
  await page.getByRole('button', { name: /^Rules:/ }).click();
  expect(await scan()).toEqual([]);
});

test('simplicity: words and numbers visible on the result screen', async ({ page }) => {
  await sample(page);
  const counts = await page.evaluate(() => {
    const visible = (el: Element) => { const r = (el as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(el as HTMLElement); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !el.closest('details:not([open])') && !el.closest('.sr') && !el.closest('dialog:not([open])'); };
    let text = '';
    const w = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const n = w.currentNode; if (n.parentElement && visible(n.parentElement)) text += ` ${n.textContent}`; }
    return { words: text.split(/\s+/).filter((x) => /[A-Za-z]/.test(x)).length, numbers: (text.match(/\d[\d,.]*/g) ?? []).length };
  });
  console.log('simplicity counts', JSON.stringify(counts));
  expect(counts.words).toBeLessThan(90);
});

for (const width of [320, 390, 768, 1440]) {
  test(`no horizontal page scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await sample(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test('no checked amount is ever drawn on the wrong side of the needed line', async ({ page }) => {
  await sample(page);
  const bad = await page.evaluate(() => {
    let n = 0;
    document.querySelectorAll('.pbar').forEach((bar) => {
      const need = bar.querySelector('.pbar-need');
      if (!need) return;
      const nx = need.getBoundingClientRect().left;
      bar.querySelectorAll<HTMLElement>('.mk').forEach((mk) => {
        const r = mk.getBoundingClientRect(); const cx = r.left + r.width / 2;
        if (mk.dataset.covers === '1' ? cx < nx - 1 : cx > nx + 1) n++;
      });
    });
    return n;
  });
  expect(bad).toBe(0);
  // the needed line itself is visible in every checked row
  const lines = await page.locator('.pbar .pbar-need').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return r.width >= 1 && r.height >= 10; }));
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.every(Boolean)).toBe(true);
});

test('a missing price never shows a rules pass chip', async ({ page }) => {
  await sample(page, 'Sample · no price');
  await rules(page, () => page.getByRole('dialog').getByText('wSOL', { exact: true }).click());
  await expect(page.locator('.tri li.ok')).toHaveCount(0);
});

