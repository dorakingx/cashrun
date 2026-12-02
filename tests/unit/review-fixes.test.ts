// Regression tests for the independent review findings (2026-12-02).
import { describe, expect, it } from 'vitest';
import { D } from '@/domain/amounts';
import { applySlippageFloor, assetOverall } from '@/domain/assess';
import { freshness, paired, parseTime } from '@/domain/freshness';
import { amountForGap, amountSetForGap } from '@/domain/limits';
import { buildHoldings } from '@/domain/holdings';

describe('F1 RFQ quotes still respect the requested slippage', () => {
  it('caps L at floor(Q × (1 − requested)) when the quote returned less slippage', () => {
    // refresh-phase example from the review: Q = 360.673662, requested 50 bps, returned 0
    expect(applySlippageFloor(360673662n, 360673662n, 50, 0)).toEqual({ L: 358870293n, adjusted: true });
  });
  it('leaves L alone when the quote already applied the requested slippage', () => {
    expect(applySlippageFloor(2146352n, 2135620n, 50, 50)).toEqual({ L: 2135620n, adjusted: false });
  });
});

describe('F3/F6 freshness fails safe', () => {
  const now = Date.parse('2026-12-02T06:00:00Z');
  it('future timestamps beyond 5 s are stale', () => expect(freshness('quote', now + 300_000, now)).toBe('stale'));
  it('unreadable timestamps are stale', () => expect(freshness('quote', NaN, now)).toBe('stale'));
  it('unix-seconds expiry is honoured', () => {
    expect(parseTime('1796191429')).toBe(1796191429000);
    expect(freshness('quote', now - 1000, now, null, String((now - 500) / 1000))).toBe('stale');
  });
  it('unparseable expiry is stale', () => expect(freshness('quote', now - 1000, now, null, 'soon')).toBe('stale'));
  it('balance and quote must be read within 30 s of each other', () => {
    expect(paired(now, now + 29_000)).toBe(true);
    expect(paired(now, now + 31_000)).toBe(false);
  });
});

describe('F5 first amount accounts for the gap limit', () => {
  it('q_G = ceil(R·p_USDC / (p_i·(1−G)) × 10^d)', () => {
    // R 375, p_USDC 1, p_i 100, G 2 %, d 6 → 375/98 = 3.826530612… → 3826531
    expect(amountForGap(375_000_000n, new D(1), new D(100), new D('0.02'), 6)).toBe(3826531n);
  });
  it('checked set is q_G/2-gap, q_G, q_max (≤ q_max, unique)', () => {
    expect(amountSetForGap(3790000n, 3826531n, 5000000n)).toEqual([3790000n, 3826531n, 5000000n]);
    expect(amountSetForGap(6000000n, 6100000n, 5000000n)).toEqual([5000000n]);
    expect(amountSetForGap(null, null, 5000001n)).toEqual([2500000n, 5000001n]);
  });
});

describe('F7 sales are capped at the largest single account', () => {
  it('records the largest account', () => {
    const { holdings } = buildHoldings([
      { pubkey: 'A', mint: 'M', program: 'spl-token', raw: '1000', decimals: 6, state: 'initialized' },
      { pubkey: 'B', mint: 'M', program: 'spl-token', raw: '500', decimals: 6, state: 'initialized' },
    ], new Map(), null);
    expect(holdings[0]!.largestAccountRaw).toBe('1000');
    expect(holdings[0]!.raw).toBe('1500');
  });
});

describe('F8 asset state never claims "no match" from a partial picture', () => {
  it('meets if any checked amount meets', () => expect(assetOverall(['does-not-meet', 'meets-quote-conditions'])).toBe('meets-quote-conditions'));
  it('pending rows keep it pending', () => expect(assetOverall(['does-not-meet'], 1)).toBe('pending'));
  it('stale beats no-match', () => expect(assetOverall(['does-not-meet', 'needs-refresh'])).toBe('needs-refresh'));
  it('unknown beats no-match', () => expect(assetOverall(['does-not-meet', 'insufficient-data'])).toBe('insufficient-data'));
  it('all fail → no match', () => expect(assetOverall(['does-not-meet', 'does-not-meet'])).toBe('does-not-meet'));
});
