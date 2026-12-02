// Three-layer assessment of one quoted amount, and the overall state of an asset (SPEC §5).
import { D, type Dec, rawToDecimal } from './amounts';
import { USDC_DECIMALS } from './assets';

export type CondStatus = 'pass' | 'fail' | 'unknown';
export type Cond = { status: CondStatus; reason: string };
export type Overall = 'excluded' | 'needs-refresh' | 'insufficient-data' | 'does-not-meet' | 'meets-quote-conditions';

/** FEE_NET_CONFIRMED: Jupiter outAmount/otherAmountThreshold are net of its platform fee (docs/api-contracts.md §6). */
export const FEE_NET_CONFIRMED = true;

export function validateGapLimit(G: Dec): boolean {
  return G.isFinite() && G.gte(0) && G.lt(1);
}

/** g = 1 − (out × p_USDC) / (q × p_i). Null when any input is unusable. Negative values are kept. */
export function gap(outRaw: bigint, qRaw: bigint, inDecimals: number, pI: Dec | null, pUsdc: Dec | null): Dec | null {
  if (!pI || !pUsdc || !pI.isFinite() || !pUsdc.isFinite() || pI.lte(0) || pUsdc.lte(0) || qRaw <= 0n) return null;
  const outUsd = rawToDecimal(outRaw, USDC_DECIMALS).mul(pUsdc);
  const inUsd = rawToDecimal(qRaw, inDecimals).mul(pI);
  return new D(1).minus(outUsd.div(inUsd));
}

export type QuoteFacts = { Q: bigint | null; L: bigint | null; valid: boolean; invalidReason?: string };

export type AssessInput = {
  R: bigint | null;
  q: bigint;
  qMax: bigint;
  inDecimals: number;
  supported: boolean;
  quote: QuoteFacts;
  pI: Dec | null;
  pUsdc: Dec | null;
  G: Dec;
  feeNetConfirmed?: boolean;
  fresh: { quote: boolean; price: boolean; balance: boolean };
};

export type Assessment = {
  holding: Cond;
  target: Cond;
  price: Cond;
  limits: string[];
  gExpected: Dec | null;
  gMinimum: Dec | null;
  overall: Overall;
  stale: string[];
};

export function assessAmount(i: AssessInput): Assessment {
  const feeNet = i.feeNetConfirmed ?? FEE_NET_CONFIRMED;
  const holding: Cond = !i.supported
    ? { status: 'fail', reason: 'Asset attributes are not supported' }
    : i.q <= 0n
      ? { status: 'fail', reason: 'Sell amount is zero' }
      : i.q > i.qMax
        ? { status: 'fail', reason: 'Sell amount is above your holding limits' }
        : { status: 'pass', reason: 'Within balance, amount to keep and maximum share/amount' };

  let target: Cond;
  let price: Cond;
  let gExpected: Dec | null = null;
  let gMinimum: Dec | null = null;
  const Q = i.quote.Q;
  const L = i.quote.L;
  if (!i.quote.valid) {
    target = { status: 'unknown', reason: `Quote rejected: ${i.quote.invalidReason ?? 'invalid response'}` };
    price = { status: 'unknown', reason: 'No valid quote' };
  } else {
    if (i.R === null) target = { status: 'unknown', reason: 'USDC balance not confirmed, so the amount still needed is unknown' };
    else if (L === null) target = { status: 'unknown', reason: 'Quote has no minimum output' };
    else if (!feeNet) target = { status: 'unknown', reason: 'Fee inclusion in the minimum output is not confirmed' };
    else target = L >= i.R
      ? { status: 'pass', reason: 'Minimum output covers the USDC still needed' }
      : { status: 'fail', reason: 'Minimum output is below the USDC still needed' };

    if (Q !== null) gExpected = gap(Q, i.q, i.inDecimals, i.pI, i.pUsdc);
    if (L !== null) gMinimum = gap(L, i.q, i.inDecimals, i.pI, i.pUsdc);
    if (L === null) price = { status: 'unknown', reason: 'Quote has no minimum output' };
    else if (gMinimum === null) price = { status: 'unknown', reason: !i.pUsdc || i.pUsdc.lte(0) ? 'USDC reference price missing' : 'Token reference price missing' };
    else price = gMinimum.lte(i.G)
      ? { status: 'pass', reason: 'Gap vs reference price (on minimum output) is within your limit' }
      : { status: 'fail', reason: 'Gap vs reference price (on minimum output) is above your limit' };
  }

  const stale: string[] = [];
  if (!i.fresh.quote) stale.push('quote');
  if (!i.fresh.price) stale.push('reference price');
  if (!i.fresh.balance) stale.push('balance');

  const conds = [holding, target, price];
  let overall: Overall;
  if (holding.status === 'fail') overall = 'does-not-meet'; // breaks the current rules regardless of quote age
  else if (stale.length) overall = 'needs-refresh';
  else if (!i.quote.valid) overall = 'insufficient-data';
  else if (conds.some((c) => c.status === 'fail')) overall = 'does-not-meet';
  else if (conds.some((c) => c.status === 'unknown')) overall = 'insufficient-data';
  else overall = 'meets-quote-conditions';

  return {
    holding, target, price, gExpected, gMinimum, overall, stale,
    limits: [
      'Quote only: not executed, no wallet checked for execution (funds, accounts, fees)',
      'Network, priority and rent costs in SOL are not determined for execution',
      'Minimum output is the quote\'s condition, not a guaranteed result',
    ],
  };
}

/** Asset-level state. "No match" only when every checked amount was assessed and failed;
 * otherwise stale or unknown rows decide, so a partial picture is never shown as a confirmed no. */
export function assetOverall(states: Overall[], pending = 0): Overall | 'pending' {
  if (states.includes('meets-quote-conditions')) return 'meets-quote-conditions';
  if (pending > 0) return 'pending';
  if (!states.length) return 'insufficient-data';
  if (states.includes('needs-refresh')) return 'needs-refresh';
  if (states.every((s) => s === 'does-not-meet')) return 'does-not-meet';
  return 'insufficient-data';
}

/** RFQ quotes may return 0 bps slippage (L = Q) even when the user asked for more. The user's
 * tolerance still applies: L_eff = min(L, floor(Q × (10000 − requested) / 10000)). */
export function applySlippageFloor(Q: bigint, L: bigint, requestedBps: number, returnedBps: number): { L: bigint; adjusted: boolean } {
  if (returnedBps >= requestedBps) return { L, adjusted: false };
  const floor = (Q * BigInt(10000 - requestedBps)) / 10000n;
  return floor < L ? { L: floor, adjusted: true } : { L, adjusted: false };
}

export const OVERALL_LABEL: Record<Overall, string> = {
  'meets-quote-conditions': 'Quote meets your conditions',
  'does-not-meet': 'No match among the checked amounts',
  'insufficient-data': 'Not enough data to assess',
  'needs-refresh': 'Needs a fresh quote',
  excluded: 'Excluded by your settings',
};

/** Numbers from a quote → facts for assessment. L > Q or a non-integer value makes the quote invalid. */
export function quoteFacts(Qs: string | null, Ls: string | null): QuoteFacts {
  const isInt = (s: string | null) => s !== null && /^\d{1,40}$/.test(s);
  if (!isInt(Qs)) return { Q: null, L: null, valid: false, invalidReason: 'expected output missing or not an integer' };
  const Q = BigInt(Qs!);
  if (Ls === null) return { Q, L: null, valid: true };
  if (!isInt(Ls)) return { Q, L: null, valid: false, invalidReason: 'minimum output is not an integer' };
  const L = BigInt(Ls);
  if (L > Q) return { Q, L, valid: false, invalidReason: 'minimum output above expected output' };
  return { Q, L, valid: true };
}
