// Refresh this quote: recompute with the new snapshot set and say what changed (N10).
import { qMax, stillNeeded, type HoldingRule } from './limits';

export type RefreshInput = { targetRaw: bigint; usdcRaw: bigint | null; B: bigint; rule: HoldingRule; q: bigint };
export type RefreshOutcome = {
  R: bigint | null;
  qMax: bigint | null;
  state: 'requote' | 'invalidated' | 'target-held' | 'input-error';
  reason: string | null;
};

export function refreshCheck(n: RefreshInput): RefreshOutcome {
  const t = stillNeeded(n.targetRaw, n.usdcRaw);
  const lim = qMax(n.B, n.rule);
  if (!lim.ok) return { R: t.R, qMax: null, state: 'input-error', reason: lim.error };
  if (t.status === 'target-held') return { R: t.R, qMax: lim.qMax, state: 'target-held', reason: 'USDC now covers the target; no sale needed at this observation' };
  if (n.q > lim.qMax) return { R: t.R, qMax: lim.qMax, state: 'invalidated', reason: 'amount-above-new-limit' };
  return { R: t.R, qMax: lim.qMax, state: 'requote', reason: null };
}
