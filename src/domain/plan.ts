// From settings + snapshot + prices to the finite list of quote requests. Shared by the UI and the
// sample recorder so recorded amounts are exactly the amounts the app asks for.
import { D, type Dec, parseHumanAmount, percentToRatio, rawToDecimal, toDec } from './amounts';
import { MAX_CANDIDATE_ASSETS, USDC_DECIMALS, USDC_MINT } from './assets';
import { validateGapLimit } from './assess';
import { amountForGap, amountSetForGap, qMax, stillNeeded, type HoldingRule, type TargetStatus } from './limits';
import type { AssetHolding, BalanceSnapshot, ReferencePrice } from './types';

export type RuleInput = { keep: boolean; minKeep: string; maxSharePct: string; maxAmount: string };
export type Settings = { target: string; gapPct: string; slippageBps: number; rules: Record<string, RuleInput> };
export const DEFAULT_RULE: RuleInput = { keep: false, minKeep: '0', maxSharePct: '50', maxAmount: '' };
export const DEFAULT_SETTINGS: Settings = { target: '500', gapPct: '2', slippageBps: 50, rules: {} };

export type FieldError = { field: string; message: string };

const PARSE_MSG: Record<string, string> = {
  empty: 'Enter an amount.',
  'too-long': 'Too many characters.',
  'invalid-format': 'Use digits with an optional decimal point (no signs, commas or exponents).',
  'too-many-decimals': 'Too many decimal places for this token.',
};

export type ParsedSettings = { targetRaw: bigint | null; G: Dec | null; rules: Map<string, HoldingRule>; errors: FieldError[] };

export function parseSettings(s: Settings, holdings: AssetHolding[]): ParsedSettings {
  const errors: FieldError[] = [];
  const t = parseHumanAmount(s.target, USDC_DECIMALS);
  if (!t.ok) errors.push({ field: 'target', message: PARSE_MSG[t.error]! });
  else if (t.raw === 0n) errors.push({ field: 'target', message: 'Enter a target above 0.' });
  const g = percentToRatio(s.gapPct);
  if (!g || !validateGapLimit(g)) errors.push({ field: 'gapPct', message: 'Enter a percentage from 0 to below 100 (up to 4 decimals).' });
  if (!Number.isInteger(s.slippageBps) || s.slippageBps < 0 || s.slippageBps > 500) errors.push({ field: 'slippageBps', message: 'Slippage must be 0–500 bps.' });
  const rules = new Map<string, HoldingRule>();
  for (const h of holdings) {
    if (!h.candidate || !h.mint) continue;
    const r = s.rules[h.mint] ?? DEFAULT_RULE;
    const f = percentToRatio(r.maxSharePct);
    const k = parseHumanAmount(r.minKeep === '' ? '0' : r.minKeep, h.decimals);
    const a = r.maxAmount.trim() === '' ? null : parseHumanAmount(r.maxAmount, h.decimals);
    const base = `rule.${h.mint}`;
    if (!f || f.gt(1)) errors.push({ field: `${base}.maxSharePct`, message: `${h.symbol}: share must be 0–100%.` });
    if (!k.ok) errors.push({ field: `${base}.minKeep`, message: `${h.symbol}: ${PARSE_MSG[k.error]}` });
    if (a && !a.ok) errors.push({ field: `${base}.maxAmount`, message: `${h.symbol}: ${PARSE_MSG[a.error]}` });
    if (f && !f.gt(1) && k.ok && (!a || a.ok)) {
      const rule: HoldingRule = { keep: r.keep, minKeepRaw: k.raw, maxShare: f, maxAmountRaw: a && a.ok ? a.raw : null };
      if (k.raw > BigInt(h.raw)) errors.push({ field: `${base}.minKeep`, message: `${h.symbol}: amount to keep is more than the balance.` });
      else rules.set(h.mint, rule);
    }
  }
  return { targetRaw: t.ok && t.raw > 0n ? t.raw : null, G: g && validateGapLimit(g) ? g : null, rules, errors };
}

export type PlannedAsset = {
  mint: string; symbol: string; name: string; decimals: number; B: bigint;
  qMax: bigint | null; q0: bigint | null; amounts: bigint[]; note: string | null;
  state: 'quote' | 'excluded' | 'not-compared' | 'no-amount' | 'input-error';
  reason: string | null;
  refValueUsd: Dec | null;
  priceUsable: boolean;
};

export type Plan = { R: bigint | null; status: TargetStatus | 'input-error'; assets: PlannedAsset[]; pUsdc: Dec | null };

export const usablePrice = (p: ReferencePrice | undefined): Dec | null => {
  if (!p || p.status !== 'ok') return null;
  const d = toDec(p.usd);
  return d && d.gt(0) ? d : null;
};

export function planComparison(snap: BalanceSnapshot, prices: Map<string, ReferencePrice>, parsed: ParsedSettings): Plan {
  const pUsdc = usablePrice(prices.get(USDC_MINT));
  if (parsed.targetRaw === null) return { R: null, status: 'input-error', assets: [], pUsdc };
  const t = stillNeeded(parsed.targetRaw, snap.usdcRaw === null ? null : BigInt(snap.usdcRaw));
  const cands = snap.holdings.filter((h) => h.candidate && h.mint);
  const withValue = cands.map((h) => {
    const p = usablePrice(prices.get(h.mint!));
    return { h, p, v: p ? rawToDecimal(BigInt(h.raw), h.decimals).mul(p) : null };
  });
  withValue.sort((a, b) => (b.v ? 1 : 0) - (a.v ? 1 : 0) || (b.v && a.v ? b.v.cmp(a.v) : 0) || a.h.symbol.localeCompare(b.h.symbol));
  let compared = 0;
  const assets: PlannedAsset[] = withValue.map(({ h, p, v }) => {
    const B = BigInt(h.raw);
    const base = { mint: h.mint!, symbol: h.symbol, name: h.name, decimals: h.decimals, B, refValueUsd: v, priceUsable: !!p && !!pUsdc, note: h.reason };
    const rule = parsed.rules.get(h.mint!);
    if (!rule) return { ...base, qMax: null, q0: null, amounts: [], state: 'input-error', reason: 'Fix this asset\'s rule first' };
    const lim0 = qMax(B, rule);
    if (!lim0.ok) return { ...base, qMax: null, q0: null, amounts: [], state: 'input-error', reason: lim0.error };
    const largest = BigInt(h.largestAccountRaw);
    const lim = { ok: true as const, qMax: lim0.qMax > largest ? largest : lim0.qMax };
    if (rule.keep) return { ...base, qMax: 0n, q0: null, amounts: [], state: 'excluded', reason: 'You chose to keep this asset' };
    if (t.R === null || t.R === 0n) return { ...base, qMax: lim.qMax, q0: null, amounts: [], state: 'no-amount', reason: t.R === null ? 'USDC balance not confirmed' : 'Target already held' };
    if (compared >= MAX_CANDIDATE_ASSETS) return { ...base, qMax: lim.qMax, q0: null, amounts: [], state: 'not-compared', reason: `Only ${MAX_CANDIDATE_ASSETS} assets are compared per run (highest reference value first). Keep another asset to compare this one.` };
    const G = parsed.G;
    const q0 = G ? amountForGap(t.R, pUsdc, p, G, h.decimals) : null;
    const qHalf = G ? amountForGap(t.R, pUsdc, p, G.div(2), h.decimals) : null;
    const amounts = amountSetForGap(qHalf, q0, lim.qMax);
    if (!amounts.length) return { ...base, qMax: lim.qMax, q0, amounts, state: 'no-amount', reason: 'Your limits leave nothing to sell' };
    compared++;
    return { ...base, qMax: lim.qMax, q0, amounts, state: 'quote', reason: q0 === null ? 'No usable reference price: checking half and all of your limit; price condition will be unknown' : q0 > lim.qMax ? 'Your sell limit is below the amount likely needed' : null };
  });
  return { R: t.R, status: t.status, assets, pUsdc };
}

export const fmtUsd = (d: Dec | null, dp = 2) => (d ? `$${d.toDecimalPlaces(dp).toFixed(dp).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}` : '—');
export { D };
