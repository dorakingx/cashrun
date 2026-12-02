// Application re-check policy (docs/api-contracts.md §5). Not provider TTLs.
export const FRESH_LIMIT_S = { balance: 30, quote: 30, price: 120, priceSource: 600 } as const;
export type Freshness = 'fresh' | 'stale' | 'fresh-fetch-time-only';

export function freshness(kind: 'balance' | 'quote' | 'price', fetchedAtMs: number, nowMs: number, sourceAsOfMs?: number | null, expireAtMs?: number | null): Freshness {
  const age = (nowMs - fetchedAtMs) / 1000;
  if (age > FRESH_LIMIT_S[kind]) return 'stale';
  if (kind === 'quote' && expireAtMs != null && nowMs > expireAtMs) return 'stale';
  if (kind === 'price') {
    if (sourceAsOfMs == null) return 'fresh-fetch-time-only';
    if ((nowMs - sourceAsOfMs) / 1000 > FRESH_LIMIT_S.priceSource) return 'stale';
  }
  return 'fresh';
}
export const isFresh = (f: Freshness) => f !== 'stale';
