// Combine plan + quotes + clock into per-asset rows. Pure; used by the UI and by value checks.
import { applySlippageFloor, assessAmount, assetOverall, quoteFacts, type Assessment, type Overall } from './assess';
import { freshness, isFresh, paired } from './freshness';
import { usablePrice, type ParsedSettings, type Plan, type PlannedAsset } from './plan';
import type { BalanceSnapshot, QuoteResult, ReferencePrice } from './types';

export const qKey = (mint: string, amount: bigint | string, slippageBps: number) => `${mint}|${amount.toString()}|${slippageBps}`;

export type AmountRow = { amount: bigint; key: string; result?: QuoteResult; assessment?: Assessment; Leff?: bigint; slippageApplied?: boolean };
export type AssetState = Overall | 'pending' | 'not-compared' | 'no-amount' | 'input-error';
export type AssetRow = PlannedAsset & { rows: AmountRow[]; display: AssetState; pending: number; failed: number; staleItems: string[] };

export function evaluate(o: {
  snap: BalanceSnapshot; prices: Map<string, ReferencePrice>; parsed: ParsedSettings; plan: Plan;
  quotes: Map<string, QuoteResult>; slippageBps: number; nowMs: number; usdcMint: string;
}): AssetRow[] {
  const balMs = Date.parse(o.snap.fetchedAt);
  const balFresh = isFresh(freshness('balance', balMs, o.nowMs));
  const pu = o.prices.get(o.usdcMint);
  const puFresh = pu ? isFresh(freshness('price', Date.parse(pu.fetchedAt), o.nowMs, pu.sourceAsOf ? Date.parse(pu.sourceAsOf) : null)) : true;
  return o.plan.assets.map((a) => {
    if (a.state !== 'quote') {
      const display: AssetState = a.state === 'excluded' ? 'excluded' : a.state;
      return { ...a, rows: [], display, pending: 0, failed: 0, staleItems: [] };
    }
    const pi = o.prices.get(a.mint);
    const piFresh = pi ? isFresh(freshness('price', Date.parse(pi.fetchedAt), o.nowMs, pi.sourceAsOf ? Date.parse(pi.sourceAsOf) : null)) : true;
    let pending = 0; let failed = 0;
    const stale = new Set<string>();
    const rows: AmountRow[] = a.amounts.map((amount) => {
      const r = assessOne(o, a, amount, { balMs, balFresh, piFresh, puFresh });
      if (!r.result) pending++;
      else if (!r.result.ok) failed++;
      r.assessment?.stale.forEach((x) => stale.add(x));
      return r;
    });
    const states: Overall[] = rows.flatMap((r) => (r.assessment ? [r.assessment.overall] : r.result && !r.result.ok ? ['insufficient-data' as Overall] : []));
    const display: AssetState = assetOverall(states, pending);
    return { ...a, rows, display, pending, failed, staleItems: [...stale] };
  });
}

type Ctx = { prices: Map<string, ReferencePrice>; parsed: ParsedSettings; plan: Plan; quotes: Map<string, QuoteResult>; slippageBps: number; nowMs: number; snap: BalanceSnapshot; usdcMint: string };

/** Assess one amount of one asset with the current context (also used for a selected amount that is
 * no longer in the plan, e.g. after a refresh). */
export function assessOne(o: Ctx, a: PlannedAsset, amount: bigint, f?: { balMs: number; balFresh: boolean; piFresh: boolean; puFresh: boolean }): AmountRow {
  const balMs = f?.balMs ?? Date.parse(o.snap.fetchedAt);
  const balFresh = f?.balFresh ?? isFresh(freshness('balance', balMs, o.nowMs));
  const pi = o.prices.get(a.mint);
  const pu = o.prices.get(o.usdcMint);
  const piFresh = f?.piFresh ?? (pi ? isFresh(freshness('price', Date.parse(pi.fetchedAt), o.nowMs, pi.sourceAsOf ? Date.parse(pi.sourceAsOf) : null)) : true);
  const puFresh = f?.puFresh ?? (pu ? isFresh(freshness('price', Date.parse(pu.fetchedAt), o.nowMs, pu.sourceAsOf ? Date.parse(pu.sourceAsOf) : null)) : true);
  const key = qKey(a.mint, amount, o.slippageBps);
  const result = o.quotes.get(key);
  if (!result) return { amount, key };
  if (!result.ok) return { amount, key, result };
  const q = result.quote;
  const qMs = Date.parse(q.fetchedAt);
  const qFresh = isFresh(freshness('quote', qMs, o.nowMs, null, q.expireAt));
  const balOk = balFresh && paired(balMs, qMs);
  const facts = quoteFacts(q.outRaw, q.minOutRaw);
  let Leff: bigint | undefined; let slippageApplied = false;
  if (facts.valid && facts.Q !== null && facts.L !== null) {
    const fl = applySlippageFloor(facts.Q, facts.L, q.slippageBpsRequested, q.slippageBpsReturned);
    facts.L = fl.L; Leff = fl.L; slippageApplied = fl.adjusted;
  }
  const assessment = assessAmount({
    R: o.plan.R, q: amount, qMax: a.qMax ?? 0n, inDecimals: a.decimals, supported: true,
    quote: facts, pI: usablePrice(pi), pUsdc: o.plan.pUsdc, G: o.parsed.G!,
    fresh: { quote: qFresh, price: piFresh && puFresh, balance: balOk },
  });
  return { amount, key, result, assessment, Leff, slippageApplied };
}
