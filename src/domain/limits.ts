// Target, holding limits and the finite amount set (SPEC §4, §8 of the brief).
import { D, type Dec, ceilToBigInt, floorToBigInt, rawToDecimal } from './amounts';
import { USDC_DECIMALS } from './assets';

export type TargetStatus = 'target-held' | 'needs-usdc' | 'usdc-unknown';

/** R = max(0, T − C). C unknown → R unknown (never 0). */
export function stillNeeded(targetRaw: bigint, usdcRaw: bigint | null): { R: bigint | null; status: TargetStatus } {
  if (usdcRaw === null) return { R: null, status: 'usdc-unknown' };
  const R = targetRaw > usdcRaw ? targetRaw - usdcRaw : 0n;
  return { R, status: R === 0n ? 'target-held' : 'needs-usdc' };
}

export type HoldingRule = {
  keep: boolean; // keep entirely
  minKeepRaw: bigint; // H
  maxShare: Dec; // f, 0..1
  maxAmountRaw: bigint | null; // A
};

export type LimitError = 'keep-exceeds-balance' | 'share-out-of-range' | 'negative-amount';

/** q_max = max(0, min(B − H, floor(B × f), A)). Contradictions are reported, never silently fixed. */
export function qMax(B: bigint, rule: HoldingRule): { ok: true; qMax: bigint } | { ok: false; error: LimitError } {
  if (B < 0n || rule.minKeepRaw < 0n || (rule.maxAmountRaw !== null && rule.maxAmountRaw < 0n)) return { ok: false, error: 'negative-amount' };
  if (rule.maxShare.lt(0) || rule.maxShare.gt(1)) return { ok: false, error: 'share-out-of-range' };
  if (rule.minKeepRaw > B) return { ok: false, error: 'keep-exceeds-balance' };
  if (rule.keep) return { ok: true, qMax: 0n };
  let q = B - rule.minKeepRaw;
  const byShare = floorToBigInt(new D(B.toString()).mul(rule.maxShare));
  if (byShare < q) q = byShare;
  if (rule.maxAmountRaw !== null && rule.maxAmountRaw < q) q = rule.maxAmountRaw;
  return { ok: true, qMax: q < 0n ? 0n : q };
}

/** q0 = ceil(R × p_USDC / p_i × 10^d); R given in USDC raw units. Null when a price is unusable. */
export function firstAmount(Rraw: bigint, pUsdc: Dec | null, pI: Dec | null, decimals: number): bigint | null {
  if (!pUsdc || !pI || !pUsdc.isFinite() || !pI.isFinite() || pUsdc.lte(0) || pI.lte(0)) return null;
  const R = rawToDecimal(Rraw, USDC_DECIMALS);
  return ceilToBigInt(R.mul(pUsdc).div(pI).mul(new D(10).pow(decimals)));
}

/** The finite set of sell amounts checked for one asset (≤ 3). Not a search for the best amount. */
export function amountSet(q0: bigint | null, qMaxRaw: bigint): bigint[] {
  if (qMaxRaw <= 0n) return [];
  let list: bigint[];
  if (q0 === null) list = [qMaxRaw / 2n, qMaxRaw];
  else if (q0 <= 0n) list = [qMaxRaw];
  else if (q0 > qMaxRaw) list = [qMaxRaw];
  else list = [q0, (q0 + qMaxRaw + 1n) / 2n, qMaxRaw];
  const out: bigint[] = [];
  for (const q of list) if (q > 0n && q <= qMaxRaw && !out.includes(q)) out.push(q);
  return out;
}

/** q_G = ceil(R × p_USDC / (p_i × (1 − G)) × 10^d): the amount for which "gap on L ≤ G" already
 * implies L ≥ R. Used as the first checked amount (review finding 5: q0 assumed a zero gap). */
export function amountForGap(Rraw: bigint, pUsdc: Dec | null, pI: Dec | null, G: Dec, decimals: number): bigint | null {
  if (!pUsdc || !pI || !pUsdc.isFinite() || !pI.isFinite() || pUsdc.lte(0) || pI.lte(0) || G.lt(0) || G.gte(1)) return null;
  const R = rawToDecimal(Rraw, USDC_DECIMALS);
  return ceilToBigInt(R.mul(pUsdc).div(pI.mul(new D(1).minus(G))).mul(new D(10).pow(decimals)));
}

/** Checked amounts with prices: q at half the gap limit, q at the gap limit, and q_max (≤ 3, ≤ q_max). */
export function amountSetForGap(qHalf: bigint | null, qG: bigint | null, qMaxRaw: bigint): bigint[] {
  if (qMaxRaw <= 0n) return [];
  if (qHalf === null || qG === null) return amountSet(null, qMaxRaw);
  const out: bigint[] = [];
  for (const q of [qHalf, qG, qMaxRaw]) if (q > 0n && q <= qMaxRaw && !out.includes(q)) out.push(q);
  return out.length ? out : [qMaxRaw];
}
