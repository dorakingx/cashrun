import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateOrder } from '@/server/adapters';
import { providerFetch } from '@/server/queue';
import { USDC_MINT } from '@/domain/assets';

const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const good = { inputMint: JUP, outputMint: USDC_MINT, inAmount: '100000000', outAmount: '24000000', otherAmountThreshold: '23880000', swapMode: 'ExactIn', slippageBps: 50, transaction: null };

describe('Jupiter order validation (N06/N09 invalid responses)', () => {
  it('accepts a matching quote', () => expect(validateOrder({ inputMint: JUP, amount: '100000000' }, good).ok).toBe(true));
  const bad: [string, object][] = [
    ['inAmount differs', { ...good, inAmount: '1' }],
    ['other input mint', { ...good, inputMint: USDC_MINT }],
    ['output not USDC', { ...good, outputMint: JUP }],
    ['ExactOut mode', { ...good, swapMode: 'ExactOut' }],
    ['L above Q', { ...good, otherAmountThreshold: '25000000' }],
    ['non-integer amount', { ...good, outAmount: '24.5' }],
    ['transaction returned', { ...good, transaction: 'AAAA' }],
    ['missing minimum', { ...good, otherAmountThreshold: undefined }],
  ];
  for (const [name, body] of bad) it(`rejects: ${name}`, () => expect(validateOrder({ inputMint: JUP, amount: '100000000' }, body).ok).toBe(false));
});

describe('shared queue retry policy (N09)', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('retries a 429 once, then reports rate-limited', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 429, headers: { 'retry-after': '0' } }));
    vi.stubGlobal('fetch', f);
    const c = { requests: 0, retries: 0 };
    const r = await providerFetch('rpc', 'https://example.invalid', {}, { counter: c });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.failure.code).toBe('rate-limited');
    expect(f).toHaveBeenCalledTimes(2);
    expect(c).toEqual({ requests: 2, retries: 1 });
  });
  it('does not retry no-route', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: 'Failed to get quotes' }), { status: 400 }));
    vi.stubGlobal('fetch', f);
    const r = await providerFetch('jupiter', 'https://example.invalid', {});
    expect(!r.ok && r.failure.code).toBe('no-route');
    expect(f).toHaveBeenCalledTimes(1);
  }, 10000);
  it('retries a 503 once and succeeds', async () => {
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => (++n === 1 ? new Response('{}', { status: 503 }) : new Response('{"ok":1}', { status: 200 }))));
    const r = await providerFetch('rpc', 'https://example.invalid', {});
    expect(r.ok).toBe(true);
    expect(n).toBe(2);
  });
  it('stops waiting when cancelled', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    const ac = new AbortController(); ac.abort();
    const r = await providerFetch('rpc', 'https://example.invalid', {}, { signal: ac.signal });
    expect(!r.ok && r.failure.code).toBe('cancelled');
  });
});
