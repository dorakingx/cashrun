// Mode-aware services used by the API routes. Live calls go through the adapters; sample modes
// replay a recording through the same domain code. Recorded times are never re-stamped.
import { z } from 'zod';
import { buildHoldings } from '@/domain/holdings';
import { isAddress, USDC_MINT, VERIFIED_BY_MINT } from '@/domain/assets';
import type { BalanceSnapshot, MintInfo, Mode, Phase, QuoteResult, ReferencePrice, RunMeta, TokenAccountRow } from '@/domain/types';
import { cgSourceLabel, jupSourceLabel, quoteOne, readPrices, readWallet, readWalletList, rpcSourceLabel } from './adapters';
import type { Counter } from './queue';
import recording from '../../fixtures/sample/recording.json';

export const ModeSchema = z.enum(['live', 'sample', 'sample-missing-price']);
export const PhaseSchema = z.enum(['initial', 'refresh']);
const mintSchema = z.string().refine(isAddress, 'invalid mint');
const verifiedMint = z.string().refine((m) => VERIFIED_BY_MINT.has(m), 'mint is not in the verified token list');

export const HoldingsBody = z.object({ mode: ModeSchema, phase: PhaseSchema.default('initial'), address: z.string().max(64) }).strict();
export const PricesBody = z.object({ mode: ModeSchema, phase: PhaseSchema.default('initial'), mints: z.array(mintSchema).min(1).max(8) }).strict();
export const QuoteBody = z.object({
  mode: ModeSchema, phase: PhaseSchema.default('initial'), runId: z.string().max(64),
  inputMint: verifiedMint, amounts: z.array(z.string().regex(/^[1-9]\d{0,39}$/)).min(1).max(3),
  slippageBps: z.number().int().min(0).max(500),
}).strict();

type Rec = {
  recordedAt: string; label: string;
  wallet: Record<Phase, { owner: string; fetchedAt: string; slot: number | null; nativeLamports: string; accounts: TokenAccountRow[]; mints: MintInfo[] }>;
  prices: Record<Phase, ReferencePrice[]>;
  quotes: Record<Phase, Record<string, QuoteResult>>;
};
const REC = recording as unknown as Rec;
export const SAMPLE_OWNER = REC.wallet?.initial?.owner ?? '';
export const quoteKey = (mint: string, amount: string, slippageBps: number) => `${mint}|${amount}|${slippageBps}`;

const meta = (mode: Mode, source: string, c: Counter, t0: number): RunMeta => ({ mode, source, requests: c.requests, retries: c.retries, durationMs: Date.now() - t0, ...(mode !== 'live' ? { recordedAt: REC.recordedAt } : {}) });

export async function holdingsService(body: z.infer<typeof HoldingsBody>, signal?: AbortSignal): Promise<{ snapshot: BalanceSnapshot; meta: RunMeta }> {
  const t0 = Date.now(); const c: Counter = { requests: 0, retries: 0 };
  if (body.mode !== 'live') {
    const w = REC.wallet[body.phase];
    const built = buildHoldings(w.accounts, new Map(w.mints.map((m) => [m.mint, m])), w.nativeLamports);
    return {
      snapshot: {
        id: `sample-${body.phase}`, mode: body.mode, owner: w.owner, slot: w.slot, commitment: 'confirmed', fetchedAt: w.fetchedAt,
        source: 'Synthetic wallet (not a real address); mint attributes recorded from Solana mainnet', usdcRaw: built.usdcRaw, holdings: built.holdings,
        coverage: { usdc: 'confirmed', allHoldings: 'complete', notes: ['Synthetic example wallet: balances are made up for the demo', `Mint attributes read on-chain at slot ${w.slot}`] },
      },
      meta: meta(body.mode, 'recording', c, t0),
    };
  }
  if (!isAddress(body.address)) throw new InputError('address', 'Enter a Solana address (base58, 32–44 characters).');
  const fetchedAt = new Date().toISOString();
  const w = await readWallet(body.address, c, signal);
  const built = buildHoldings(w.accounts, w.mints, w.nativeLamports);
  const notes: string[] = [];
  if (w.slots.length) notes.push(`Read at slots ${Math.min(...w.slots)}–${Math.max(...w.slots)} (separate reads, not one atomic snapshot)`);
  if (built.duplicates) notes.push(`${built.duplicates} duplicate account rows ignored`);
  notes.push(...w.errors);
  const list = await readWalletList(body.address, c, signal);
  if (list.status === 'not-run') notes.push(list.reason);
  else {
    const rpcMints = new Set(w.accounts.filter((a) => a.raw !== '0').map((a) => a.mint));
    const cgOnly = list.rows.filter((r) => r.raw !== '0' && !rpcMints.has(r.mint)).length;
    notes.push(`CoinGecko wallet list: ${list.rows.length} tokens over ${list.pages} page(s) (${list.status})${cgOnly ? `; ${cgOnly} not seen by RPC` : ''}`);
    if (list.networkLastUpdatedAt) notes.push(`CoinGecko network last_updated_at ${list.networkLastUpdatedAt} (meaning not documented; not a price time)`);
  }
  const allOk = w.splOk && w.t22Ok && w.mintsOk;
  return {
    snapshot: {
      id: `live-${Date.now()}`, mode: 'live', owner: body.address, slot: w.slots.length ? Math.max(...w.slots) : null, commitment: 'confirmed', fetchedAt,
      source: rpcSourceLabel(), usdcRaw: w.splOk ? built.usdcRaw : null, holdings: built.holdings,
      coverage: { usdc: w.splOk ? 'confirmed' : 'unknown', allHoldings: allOk ? 'complete' : w.splOk ? 'partial' : 'unknown', notes },
    },
    meta: meta('live', `${rpcSourceLabel()} + ${cgSourceLabel()}`, c, t0),
  };
}

export async function pricesService(body: z.infer<typeof PricesBody>, signal?: AbortSignal): Promise<{ prices: ReferencePrice[]; meta: RunMeta }> {
  const t0 = Date.now(); const c: Counter = { requests: 0, retries: 0 };
  const mints = [...new Set([USDC_MINT, ...body.mints])];
  if (body.mode !== 'live') {
    const rec = REC.prices[body.phase];
    const prices = mints.map((m) => {
      const p = rec.find((x) => x.mint === m);
      if (!p) return { mint: m, usd: null, unit: 'usd-per-whole-token', sourceAsOf: null, sourceAsOfMeaning: null, fetchedAt: REC.recordedAt, source: 'recording', status: 'price-missing', error: 'not recorded' } as ReferencePrice;
      if (body.mode === 'sample-missing-price' && VERIFIED_BY_MINT.get(m)?.symbol === 'JUP') return { ...p, usd: null, status: 'price-missing', error: 'injected: price removed on purpose for the demo' } as ReferencePrice;
      return p;
    });
    return { prices, meta: meta(body.mode, 'recording', c, t0) };
  }
  return { prices: await readPrices(mints, c, signal), meta: meta('live', cgSourceLabel(), c, t0) };
}

export async function quoteService(body: z.infer<typeof QuoteBody>, signal?: AbortSignal): Promise<{ results: QuoteResult[]; meta: RunMeta }> {
  const t0 = Date.now(); const c: Counter = { requests: 0, retries: 0 };
  if (body.mode !== 'live') {
    const rec = REC.quotes[body.phase];
    const results = body.amounts.map((a): QuoteResult => rec[quoteKey(body.inputMint, a, body.slippageBps)]
      ?? { ok: false, amount: a, code: 'not-recorded', message: 'This amount/slippage is not in the recorded snapshot', retryable: false, at: REC.recordedAt });
    return { results, meta: meta(body.mode, 'recording', c, t0) };
  }
  const results: QuoteResult[] = [];
  for (const [i, a] of body.amounts.entries()) {
    results.push(await quoteOne(body.inputMint, a, body.slippageBps, `${body.runId}-${i}`, c, signal));
  }
  return { results, meta: meta('live', jupSourceLabel(), c, t0) };
}

export class InputError extends Error {
  constructor(public field: string, message: string) { super(message); }
}
