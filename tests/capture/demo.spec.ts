// Records the demo from the production build at 1920x1080 (recording context only adds: zoom,
// a top-right mode label and a cursor dot — none of this is in the product code).
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import scenes from '../../docs/demo-scenes.json';

const S = Object.fromEntries(scenes.scenes.map((s) => [s.id, s]));
type Mark = { id: string; start: number; end: number; actions: { at: number; what: string }[] };

test('record demo', async ({ browser }) => {
  test.setTimeout(400_000);
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, colorScheme: 'light', recordVideo: { dir: 'artifacts/video/raw', size: { width: 1920, height: 1080 } } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  const now = () => (Date.now() - t0) / 1000;
  const marks: Mark[] = [];
  let cur: Mark | null = null;
  const pause = (ms: number) => page.waitForTimeout(ms);
  const decorate = async (label: string) => {
    await page.evaluate((label) => {
      document.getElementById('rec-label')?.remove(); document.getElementById('rec-dot')?.remove();
      document.documentElement.style.zoom = '1.25';
      const b = document.createElement('div'); b.id = 'rec-label'; b.textContent = label;
      Object.assign(b.style, { position: 'fixed', top: '8px', right: '12px', zIndex: '9999', background: '#17201b', color: '#fff', font: '600 14px -apple-system, sans-serif', padding: '4px 10px', borderRadius: '6px', zoom: '0.8' });
      document.body.appendChild(b);
      const d = document.createElement('div'); d.id = 'rec-dot';
      Object.assign(d.style, { position: 'fixed', width: '22px', height: '22px', borderRadius: '50%', background: 'rgba(28,93,153,0.35)', border: '2px solid #1c5d99', pointerEvents: 'none', zIndex: '9999', left: '-50px', top: '-50px', transform: 'translate(-50%,-50%)' });
      document.body.appendChild(d);
      document.addEventListener('mousemove', (e) => { const z = 1.25; d.style.left = `${e.clientX / z}px`; d.style.top = `${e.clientY / z}px`; });
    }, label);
  };
  const begin = (id: string) => { if (cur) cur.end = now(); cur = { id, start: now(), end: 0, actions: [] }; marks.push(cur); };
  const act = (what: string) => cur!.actions.push({ at: now(), what });
  const fill = async (id: string) => { const left = S[id]!.min_seconds - (now() - cur!.start); if (left > 0) await pause(left * 1000); };
  const card = async (html: string, label: string) => {
    await page.setContent(`<!doctype html><html><body style="margin:0;background:#f4f5f2;color:#17201b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;display:flex;align-items:center;justify-content:center;height:100vh"><div style="max-width:1300px;padding:48px">${html}</div></body></html>`);
    await decorate(label);
  };
  const click = async (p: Page, loc: ReturnType<Page['getByRole']>, what: string) => { await loc.scrollIntoViewIfNeeded(); await loc.hover(); await pause(500); await loc.click(); act(what); };

  // s1 problem
  begin('s1-problem');
  await card(`<div style="font-size:64px;font-weight:800">CashRun</div><div style="font-size:40px;margin-top:24px;line-height:1.3">Paid in several Solana tokens.<br>The bill is in <b>USDC</b>.</div><div style="font-size:30px;margin-top:32px;color:#4f5b54">Which token, how much to sell — while keeping what you want to keep?</div>`, 'Explanation');
  await fill('s1-problem');

  // s2 open sample
  begin('s2-open');
  await page.goto('/'); await decorate('App recording · Recorded snapshot · synthetic wallet');
  await pause(2500);
  await click(page, page.getByRole('button', { name: 'Open sample' }), 'Open sample');
  await expect(page.getByTestId('still-needed')).toHaveText('375.00 USDC to go');
  await page.getByTestId('still-needed').hover(); act('point at USDC to go');
  await fill('s2-open');

  // s3 rules + compare
  begin('s3-compare');
  await page.getByLabel('Your rules').hover(); await pause(6000);
  await click(page, page.getByRole('button', { name: 'Compare options' }), 'Compare options');
  await expect(page.getByTestId('asset-JUP')).toContainText('Quote meets your conditions');
  await page.getByTestId('asset-JUP').hover();
  await fill('s3-compare');

  // s4 reasons + select
  begin('s4-reasons');
  await page.getByTestId('asset-JUP').locator('.track-wrap').hover(); act('point at JUP dots'); await pause(5000);
  await page.getByTestId('asset-wSOL').hover(); await pause(3500);
  await page.getByTestId('asset-JTO').scrollIntoViewIfNeeded(); await page.getByTestId('asset-JTO').hover(); await pause(2500);
  await page.getByTestId('asset-JUP').scrollIntoViewIfNeeded();
  await click(page, page.getByTestId('asset-JUP').getByRole('button', { name: /JUP: meets/ }).first(), 'tap first green JUP dot');
  await expect(page.getByTestId('trade')).toContainText('Quote meets your conditions');
  await page.getByTestId('trade').locator('.trade').hover(); await pause(5000);
  await page.getByTestId('trade').locator('.checks').hover();
  await fill('s4-reasons');

  // s5 rule change
  begin('s5-change');
  await click(page, page.getByRole('button', { name: 'Edit rules' }), 'Edit rules');
  const gap = page.getByLabel('Max price gap vs CoinGecko (%)');
  await gap.hover(); await gap.fill('0.5'); act('gap 2 → 0.5');
  await click(page, page.getByRole('button', { name: 'Done' }), 'Done');
  await click(page, page.getByRole('button', { name: 'Compare options' }), 'Compare options');
  await expect(page.getByTestId('asset-JUP')).toContainText('No match among the checked amounts');
  await page.getByTestId('asset-JUP').hover(); await pause(5000);
  await page.getByRole('button', { name: 'Edit rules' }).click(); await gap.fill('2'); await page.getByRole('button', { name: 'Done' }).click(); act('gap back to 2');
  await click(page, page.getByRole('checkbox', { name: 'Keep all JUP (do not sell)' }), 'Keep all JUP');
  await click(page, page.getByRole('button', { name: 'Compare options' }), 'Compare options');
  await page.getByTestId('asset-BONK').scrollIntoViewIfNeeded(); await page.getByTestId('asset-BONK').hover();
  await fill('s5-change');

  // s6 unknown + stale
  begin('s6-unknown');
  await page.getByRole('button', { name: 'Start over' }).scrollIntoViewIfNeeded();
  await click(page, page.getByRole('button', { name: 'Start over' }), 'Start over');
  await page.getByRole('button', { name: 'Sample with a missing price (injected)' }).click(); act('open injected sample');
  await decorate('App recording · Recorded snapshot · injected missing price');
  await page.getByRole('checkbox', { name: 'Keep all wSOL (do not sell)' }).click();
  await page.getByRole('button', { name: 'Compare options' }).click();
  await expect(page.getByTestId('asset-JUP')).toContainText('Not enough data to assess');
  await page.getByTestId('asset-JUP').scrollIntoViewIfNeeded(); await page.getByTestId('asset-JUP').hover(); await pause(6000);
  await click(page, page.getByRole('button', { name: /Let 60 s pass/ }), 'advance recording clock 60 s');
  await page.getByTestId('asset-JTO').scrollIntoViewIfNeeded(); await page.getByTestId('asset-JTO').hover();
  await fill('s6-unknown');

  // s7 refresh
  begin('s7-refresh');
  await page.getByRole('button', { name: 'Start over' }).click();
  await page.getByRole('button', { name: 'Open sample' }).click();
  await decorate('App recording · Recorded snapshot · synthetic wallet');
  await page.getByRole('button', { name: 'Compare options' }).click();
  await page.getByTestId('asset-JUP').getByRole('button', { name: /JUP: meets/ }).nth(1).click();
  await click(page, page.getByRole('button', { name: 'Refresh this quote' }), 'Refresh this quote');
  await expect(page.getByTestId('refresh-diff')).toContainText('Invalidated');
  await page.getByTestId('refresh-diff').scrollIntoViewIfNeeded(); await page.getByTestId('refresh-diff').hover();
  await fill('s7-refresh');

  // s8 data map
  begin('s8-data');
  await card(`<div style="font-size:44px;font-weight:800;margin-bottom:28px">What each data source decides</div>
  <table style="font-size:28px;border-collapse:collapse;line-height:1.4">
  <tr><td style="padding:10px 24px 10px 0;font-weight:700">CoinGecko API</td><td>reference prices (incl. USDC) → price gap on the minimum output, amounts checked, which tokens are compared</td></tr>
  <tr><td style="padding:10px 24px 10px 0;font-weight:700">Solana RPC</td><td>canonical USDC by mint, balances, token attributes, slots</td></tr>
  <tr><td style="padding:10px 24px 10px 0;font-weight:700">Jupiter</td><td>quotes only — expected (Q) and minimum (L); never a transaction</td></tr></table>
  <div style="font-size:22px;margin-top:28px;color:#4f5b54">Price data by CoinGecko</div>`, 'Explanation');
  await fill('s8-data');

  // s9 close
  begin('s9-close');
  await card(`<div style="font-size:60px;font-weight:800">CashRun</div><div style="font-size:34px;margin-top:20px">Compare token sales to reach a USDC target — with reasons and limits.</div><div style="font-size:26px;margin-top:24px;color:#4f5b54">Read-only · no wallet connection · no signing · Long Tail, Trading &amp; Financial Markets</div>`, 'Explanation');
  await fill('s9-close');
  cur!.end = now();

  const video = page.video();
  await ctx.close();
  await video!.saveAs('artifacts/video/cashrun.raw.webm');
  fs.writeFileSync('artifacts/video/timeline.json', JSON.stringify({ recordedAt: new Date(t0).toISOString(), viewport: '1920x1080', deviceScaleFactor: 1, zoom: 1.25, narration: 'none (pending decision on AI voice)', scenes: marks.map((m) => ({ ...m, planned_min_seconds: S[m.id]!.min_seconds, mode: S[m.id]!.mode, data: S[m.id]!.data })) }, null, 1));
});
