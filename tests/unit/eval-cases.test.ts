// Runs the frozen cases in fixtures/eval/cases.json (Phase 2). Expectations were computed by hand.
import { describe, expect, it } from 'vitest';
import cases from '../../fixtures/eval/cases.json';
import { D, parseHumanAmount } from '@/domain/amounts';
import { canonicalUsdc, classifyAttributes, buildHoldings } from '@/domain/holdings';
import { amountSet, firstAmount, qMax, stillNeeded } from '@/domain/limits';
import { assessAmount, quoteFacts, validateGapLimit } from '@/domain/assess';
import { freshness } from '@/domain/freshness';
import { classifyFailure } from '@/domain/errors';
import { refreshCheck } from '@/domain/refresh';
import type { MintInfo, TokenAccountRow } from '@/domain/types';

const usd = (s: string) => BigInt(new D(s).mul(1e6).toFixed(0));
const rule = (c: { H: string; f: string; A: string | null; keep?: boolean }) => ({ keep: !!c.keep, minKeepRaw: BigInt(c.H), maxShare: new D(c.f), maxAmountRaw: c.A === null ? null : BigInt(c.A) });

describe('N01 identity', () => {
  it('counts canonical USDC only', () => {
    expect(canonicalUsdc(cases.N01_identity.holdings).toString()).toBe(cases.N01_identity.expect.C);
  });
});

describe('N02 precision and parsing', () => {
  for (const c of cases.N02_parse) {
    it(`parse ${JSON.stringify(c.input).slice(0, 30)}`, () => {
      const r = parseHumanAmount(c.input, c.decimals);
      if ('error' in c && c.error) expect(r).toEqual({ ok: false, error: c.error });
      else expect(r.ok && r.raw.toString()).toBe(c.expect);
    });
  }
  for (const c of cases.N02_qmax) {
    it(`q_max ${c.B}`, () => {
      const r = qMax(BigInt(c.B), rule(c));
      expect(r.ok && r.qMax.toString()).toBe(c.expect);
    });
  }
  for (const c of cases.N02_q0) {
    it(`q0 R=${c.R} pI=${c.pI}`, () => {
      expect(firstAmount(usd(c.R), new D(c.pUsdc), new D(c.pI), c.decimals)?.toString()).toBe(c.expect);
    });
  }
  for (const c of cases.N02_amountSet) {
    it(`amount set q0=${c.q0} qMax=${c.qMax}`, () => {
      const set = amountSet(c.q0 === null ? null : BigInt(c.q0), BigInt(c.qMax)).map(String);
      expect(set).toEqual(c.expect);
      for (const q of set) expect(BigInt(q) <= BigInt(c.qMax)).toBe(true);
    });
  }
});

describe('N03 attributes', () => {
  for (const c of cases.N03_attributes) {
    it(`${c.program} ${c.extensions.join(',')} ${c.state} verified=${c.verifiedMint}`, () => {
      expect(classifyAttributes({ program: c.program as 'spl-token', extensions: c.extensions, state: c.state, decimals: c.decimals, supply: c.supply, verifiedMint: c.verifiedMint }).status).toBe(c.expect);
    });
  }
});

describe('N04 target', () => {
  for (const c of cases.N04_target) {
    it(`T=${c.T} C=${c.C}`, () => {
      const r = stillNeeded(usd(c.T), c.C === null ? null : BigInt(c.C));
      expect(r.R === null ? null : r.R.toString()).toBe(c.expect.R);
      expect(r.status).toBe(c.expect.status);
    });
  }
});

describe('N05 holding rules', () => {
  for (const c of cases.N05_holding) {
    it(JSON.stringify(c).slice(0, 60), () => {
      const r = qMax(BigInt(c.B), rule(c));
      if ('error' in c && c.error) { expect(r).toEqual({ ok: false, error: c.error }); return; }
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      if (c.expect && 'qMax' in c.expect) {
        expect(r.qMax.toString()).toBe(c.expect.qMax);
        expect(amountSet(null, r.qMax)).toEqual([]); // kept → nothing to quote
      }
      if (c.expect && 'holding' in c.expect && 'q' in c) {
        const a = assessAmount({ R: 1n, q: BigInt(c.q!), qMax: r.qMax, inDecimals: 6, supported: true, quote: quoteFacts('10', '10'), pI: new D(1), pUsdc: new D(1), G: new D('0.5'), fresh: { quote: true, price: true, balance: true } });
        expect(a.holding.status).toBe(c.expect.holding);
        expect(a.overall).not.toBe('meets-quote-conditions');
      }
    });
  }
});

type AssessCase = { Q: string; L: string | null; G: string; pUsdc?: string | null; pI?: string; feeNetConfirmed?: boolean; expect: Record<string, string | boolean | undefined> };
function runAssess(c: AssessCase) {
  const b = cases.assessBase;
  const pUsdc = c.pUsdc === undefined ? new D(b.pUsdc) : c.pUsdc === null ? null : new D(c.pUsdc);
  const pI = new D(c.pI ?? b.pI);
  const q = BigInt(b.q);
  return assessAmount({ R: BigInt(b.R), q, qMax: q, inDecimals: b.assetDecimals, supported: true, quote: quoteFacts(c.Q, c.L), pI, pUsdc, G: new D(c.G), feeNetConfirmed: c.feeNetConfirmed ?? b.feeNetConfirmed, fresh: { quote: true, price: true, balance: true } });
}
for (const [name, list] of [['N06 minimum output', cases.N06_minimum], ['N07 price gap', cases.N07_gap], ['N08 fees', cases.N08_fees]] as const) {
  describe(name, () => {
    for (const c of list as AssessCase[]) {
      it(JSON.stringify(c).slice(0, 80), () => {
        if (c.expect.error === 'gap-limit-out-of-range') { expect(validateGapLimit(new D(c.G))).toBe(false); return; }
        const a = runAssess(c);
        if (c.expect.target) expect(a.target.status).toBe(c.expect.target);
        if (c.expect.price) expect(a.price.status).toBe(c.expect.price);
        if (c.expect.overall) expect(a.overall).toBe(c.expect.overall);
        if (c.expect.gMinimum) expect(a.gMinimum?.toString()).toBe(new D(String(c.expect.gMinimum)).toString());
        if (c.expect.gExpected) expect(a.gExpected?.toString()).toBe(new D(String(c.expect.gExpected)).toString());
        if (c.expect.reason === 'invalid-response') expect(a.target.reason).toMatch(/rejected/);
        if (c.expect.reason === 'minimum-output-missing') expect(a.target.reason).toMatch(/no minimum output/);
        if (c.expect.reason === 'fee-inclusion-unconfirmed') expect(a.target.reason).toMatch(/Fee inclusion/);
        if (c.expect.L_used) expect(quoteFacts(c.Q, c.L).L?.toString()).toBe(c.expect.L_used);
        if ('allIn' in c.expect) expect(a.limits.join(' ')).toMatch(/not determined/);
      });
    }
  });
}

describe('N09 failures', () => {
  for (const c of cases.N09_errors) {
    it(`${c.provider} ${c.status ?? 'timeout'}`, () => {
      if ('priceNull' in c && c.priceNull) {
        // price null → price condition unknown, never 0
        const a = runAssess({ Q: '380000000', L: '378000000', G: '0.055', pI: '0' } as AssessCase);
        expect(a.price.status).toBe('unknown');
        return;
      }
      const r = classifyFailure(c.provider as 'jupiter', { status: c.status, body: 'body' in c ? c.body : undefined, timeout: 'timeout' in c ? c.timeout : undefined });
      expect(r.code).toBe(c.expect.code);
      expect(r.retry).toBe(c.expect.retry);
    });
  }
});

describe('N10 freshness and refresh', () => {
  const now = Date.parse('2026-12-02T06:00:00Z');
  for (const c of cases.N10_freshness) {
    it(`${c.kind} age ${c.ageSeconds}s source ${'sourceAgeSeconds' in c ? c.sourceAgeSeconds : '-'}`, () => {
      const src = 'sourceAgeSeconds' in c ? (c.sourceAgeSeconds === null ? null : now - c.sourceAgeSeconds! * 1000) : now;
      expect(freshness(c.kind as 'quote', now - c.ageSeconds * 1000, now, src)).toBe(c.expect);
    });
  }
  it('stale data turn a passing quote into needs-refresh', () => {
    const b = cases.assessBase;
    const a = assessAmount({ R: BigInt(b.R), q: BigInt(b.q), qMax: BigInt(b.q), inDecimals: 6, supported: true, quote: quoteFacts('380000000', '378000000'), pI: new D(100), pUsdc: new D(1), G: new D('0.055'), fresh: { quote: false, price: true, balance: true } });
    expect(a.overall).toBe('needs-refresh');
  });
  it('refresh recomputes R and q_max and invalidates an amount above the new limit', () => {
    const { old, new: nw, expect: e } = cases.N10_refresh;
    const r = refreshCheck({ targetRaw: usd(nw.T), usdcRaw: BigInt(nw.C), B: BigInt(nw.B), rule: rule({ H: nw.H, f: nw.f, A: null }), q: BigInt(old.q) });
    expect(r.R?.toString()).toBe(e.R_new);
    expect(r.qMax?.toString()).toBe(e.qMax_new);
    expect(r.state).toBe(e.state);
    expect(r.reason).toBe(e.reason);
  });
});

describe('N11 coverage and accounts', () => {
  const c = cases.N11_coverage;
  it('dedupes accounts, sums distinct ones, keeps SOL and wSOL apart', () => {
    const rows: TokenAccountRow[] = c.accounts.map((a) => ({ ...a, program: 'spl-token', decimals: 6, state: 'initialized' }));
    rows.push({ pubkey: 'AccW', mint: 'So11111111111111111111111111111111111111112', program: 'spl-token', raw: c.wsolRaw, decimals: 9, state: 'initialized' });
    const mints = new Map<string, MintInfo>();
    const { holdings, duplicates } = buildHoldings(rows, mints, c.nativeLamports);
    const by = (m: string | null) => holdings.find((h) => h.mint === m)!;
    expect(duplicates).toBe(1);
    expect(by('MintA').raw).toBe(c.expect.MintA);
    expect(by('MintB').raw).toBe(c.expect.MintB);
    expect(by('MintB').accounts).toBe(c.expect.MintB_accounts);
    expect(by(null).raw).toBe(c.expect.native);
    expect(by(null).candidate).toBe(c.expect.nativeCandidate);
    expect(by('So11111111111111111111111111111111111111112').raw).toBe(c.expect.wsol);
  });
});
