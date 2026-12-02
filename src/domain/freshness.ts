// Application re-check policy (docs/api-contracts.md §5). Not provider TTLs.
// Fail safe: unreadable or future timestamps (beyond a small tolerance) count as stale.
export const FRESH_LIMIT_S = { balance: 60, quote: 30, price: 120, priceSource: 600, pairing: 30 } as const;
const FUTURE_TOLERANCE_S = 5;
export type Freshness = 'fresh' | 'stale' | 'fresh-fetch-time-only';

/** Parse an ISO time or a unix-seconds number/string into ms; null when unreadable. */
export function parseTime(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v < 1e12 ? v * 1000 : v;
  if (typeof v === 'string' && /^\d{9,13}$/.test(v)) { const n = Number(v); return n < 1e12 ? n * 1000 : n; }
  if (typeof v === 'string') { const t = Date.parse(v); return Number.isNaN(t) ? null : t; }
  return null;
}

export function freshness(kind: 'balance' | 'quote' | 'price', fetchedAtMs: number, nowMs: number, sourceAsOfMs?: number | null, expireAt?: unknown): Freshness {
  if (!Number.isFinite(fetchedAtMs) || !Number.isFinite(nowMs)) return 'stale';
  const age = (nowMs - fetchedAtMs) / 1000;
  if (age < -FUTURE_TOLERANCE_S || age > FRESH_LIMIT_S[kind]) return 'stale';
  if (kind === 'quote' && expireAt != null) {
    const exp = parseTime(expireAt);
    if (exp === null || nowMs > exp) return 'stale';
  }
  if (kind === 'price') {
    if (sourceAsOfMs == null) return 'fresh-fetch-time-only';
    if (!Number.isFinite(sourceAsOfMs) || (nowMs - sourceAsOfMs) / 1000 > FRESH_LIMIT_S.priceSource) return 'stale';
  }
  return 'fresh';
}
export const isFresh = (f: Freshness) => f !== 'stale';

/** A quote is only judged against a balance read close to it in time. */
export function paired(balanceMs: number, quoteMs: number): boolean {
  return Number.isFinite(balanceMs) && Number.isFinite(quoteMs) && Math.abs(quoteMs - balanceMs) / 1000 <= FRESH_LIMIT_S.pairing;
}
