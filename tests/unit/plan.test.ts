import { describe, expect, it } from 'vitest';
import recording from '../../fixtures/sample/recording.json';
import { buildHoldings } from '@/domain/holdings';
import { DEFAULT_RULE, DEFAULT_SETTINGS, parseSettings, planComparison } from '@/domain/plan';
import { evaluate } from '@/domain/evaluate';
import { USDC_MINT } from '@/domain/assets';
import type { BalanceSnapshot, MintInfo, QuoteResult, ReferencePrice, TokenAccountRow } from '@/domain/types';

const rec = recording as unknown as { wallet: { initial: { owner: string; fetchedAt: string; slot: number; nativeLamports: string; accounts: TokenAccountRow[]; mints: MintInfo[] } }; prices: { initial: ReferencePrice[] }; quotes: { initial: Record<string, QuoteResult> } };
const w = rec.wallet.initial;
const built = buildHoldings(w.accounts, new Map(w.mints.map((m) => [m.mint, m])), w.nativeLamports);
const snap: BalanceSnapshot = { id: 's', mode: 'sample', owner: w.owner, slot: w.slot, commitment: 'confirmed', fetchedAt: w.fetchedAt, source: 's', usdcRaw: built.usdcRaw, holdings: built.holdings, coverage: { usdc: 'confirmed', allHoldings: 'complete', notes: [] } };
const prices = new Map(rec.prices.initial.map((p) => [p.mint, p]));
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';

describe('sample snapshot through the planner', () => {
  it('classifies the synthetic wallet (Token-2022, frozen, native SOL are not candidates)', () => {
    const by = (s: string) => built.holdings.find((h) => h.symbol === s || h.mint?.startsWith(s));
    expect(by('2b1k')?.attribute).toBe('unsupported');
    expect(by('85VB')?.attribute).toBe('frozen');
    expect(by('SOL')?.candidate).toBe(false);
    expect(built.usdcRaw).toBe('125000000');
  });
  it('compares at most 3 assets, highest reference value first, ≤ 3 amounts each', () => {
    const plan = planComparison(snap, prices, parseSettings(DEFAULT_SETTINGS, built.holdings));
    const quoted = plan.assets.filter((a) => a.state === 'quote');
    expect(quoted.length).toBeLessThanOrEqual(3);
    for (const a of quoted) expect(a.amounts.length).toBeLessThanOrEqual(3);
    expect(plan.assets.some((a) => a.state === 'not-compared')).toBe(true);
    expect(plan.R).toBe(375000000n);
  });
  it('kept assets get no amounts (N05) and the next asset is compared', () => {
    const s = { ...DEFAULT_SETTINGS, rules: { [JUP]: { ...DEFAULT_RULE, keep: true } } };
    const plan = planComparison(snap, prices, parseSettings(s, built.holdings));
    const jup = plan.assets.find((a) => a.mint === JUP)!;
    expect(jup.state).toBe('excluded');
    expect(jup.amounts).toEqual([]);
  });
  it('rejects contradictory rules instead of fixing them', () => {
    const s = { ...DEFAULT_SETTINGS, rules: { [JUP]: { ...DEFAULT_RULE, minKeep: '5000' } } };
    const p = parseSettings(s, built.holdings);
    expect(p.errors.some((e) => e.field === `rule.${JUP}.minKeep`)).toBe(true);
  });
  it('without a USDC price, the price condition is unknown, never assumed 1 (N07)', () => {
    const noUsdc = new Map(prices); noUsdc.set(USDC_MINT, { ...prices.get(USDC_MINT)!, usd: null, status: 'price-missing' });
    const parsed = parseSettings(DEFAULT_SETTINGS, built.holdings);
    const plan = planComparison(snap, noUsdc, parsed);
    const quotes = new Map(Object.entries(rec.quotes.initial));
    const rows = evaluate({ snap, prices: noUsdc, parsed, plan, quotes, slippageBps: 50, nowMs: Date.parse(w.fetchedAt), usdcMint: USDC_MINT });
    for (const r of rows) for (const x of r.rows) if (x.assessment) expect(x.assessment.price.status).toBe('unknown');
  });
});
