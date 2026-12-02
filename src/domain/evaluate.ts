// Combine plan + quotes + clock into per-asset rows. Pure; used by the UI and by value checks.
import { assessAmount, assetOverall, quoteFacts, type Assessment, type Overall } from './assess';
import { freshness, isFresh } from './freshness';
import { usablePrice, type ParsedSettings, type Plan, type PlannedAsset } from './plan';
import type { BalanceSnapshot, QuoteResult, ReferencePrice } from './types';

export const qKey = (mint: string, amount: bigint | string, slippageBps: number) => `${mint}|${amount.toString()}|${slippageBps}`;

export type AmountRow = { amount: bigint; key: string; result?: QuoteResult; assessment?: Assessment };
export type AssetState = Overall | 'pending' | 'not-compared' | 'no-amount' | 'input-error';
export type AssetRow = PlannedAsset & { rows: AmountRow[]; display: AssetState; pending: number; failed: number };

export function evaluate(o: {
  snap: BalanceSnapshot; prices: Map<string, ReferencePrice>; parsed: ParsedSettings; plan: Plan;
  quotes: Map<string, QuoteResult>; slippageBps: number; nowMs: number; usdcMint: string;
}): AssetRow[] {
  const balFresh = isFresh(freshness('balance', Date.parse(o.snap.fetchedAt), o.nowMs));
  const pu = o.prices.get(o.usdcMint);
  const puFresh = pu ? isFresh(freshness('price', Date.parse(pu.fetchedAt), o.nowMs, pu.sourceAsOf ? Date.parse(pu.sourceAsOf) : null)) : true;
  return o.plan.assets.map((a) => {
    if (a.state !== 'quote') {
      const display: AssetState = a.state === 'excluded' ? 'excluded' : a.state;
      return { ...a, rows: [], display, pending: 0, failed: 0 };
    }
    const pi = o.prices.get(a.mint);
    const piFresh = pi ? isFresh(freshness('price', Date.parse(pi.fetchedAt), o.nowMs, pi.sourceAsOf ? Date.parse(pi.sourceAsOf) : null)) : true;
    let pending = 0; let failed = 0;
    const rows: AmountRow[] = a.amounts.map((amount) => {
      const key = qKey(a.mint, amount, o.slippageBps);
      const result = o.quotes.get(key);
      if (!result) { pending++; return { amount, key }; }
      if (!result.ok) { failed++; return { amount, key, result }; }
      const q = result.quote;
      const qFresh = isFresh(freshness('quote', Date.parse(q.fetchedAt), o.nowMs, null, q.expireAt ? Date.parse(q.expireAt) : null));
      const assessment = assessAmount({
        R: o.plan.R, q: amount, qMax: a.qMax ?? 0n, inDecimals: a.decimals, supported: true,
        quote: quoteFacts(q.outRaw, q.minOutRaw), pI: usablePrice(pi), pUsdc: o.plan.pUsdc, G: o.parsed.G!,
        fresh: { quote: qFresh, price: piFresh && puFresh, balance: balFresh },
      });
      return { amount, key, result, assessment };
    });
    const states: Overall[] = rows.flatMap((r) => (r.assessment ? [r.assessment.overall] : r.result && !r.result.ok ? ['insufficient-data' as Overall] : []));
    const display: AssetState = states.length === 0 ? 'pending' : assetOverall(states);
    return { ...a, rows, display, pending, failed };
  });
}
