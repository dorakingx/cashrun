// External adapters: Solana RPC, CoinGecko, Jupiter. Fixed hosts, runtime schemas, normalisation.
import { z } from 'zod';
import { SPL_TOKEN_PROGRAM, TOKEN_2022_PROGRAM, USDC_MINT } from '@/domain/assets';
import { classifyFailure } from '@/domain/errors';
import type { MintInfo, QuoteResult, QuoteSnapshot, ReferencePrice, TokenAccountRow } from '@/domain/types';
import { providerFetch, type Counter } from './queue';

const now = () => new Date().toISOString();

// ---------- Solana RPC ----------
const RPC_URL = () => process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
export const rpcSourceLabel = () => (process.env.SOLANA_RPC_URL ? 'Solana RPC (configured provider)' : 'Solana public RPC (api.mainnet-beta.solana.com)');

const RpcEnvelope = z.object({ result: z.object({ context: z.object({ slot: z.number() }), value: z.unknown() }).optional(), error: z.unknown().optional() });
const ParsedTokenAccount = z.object({
  pubkey: z.string(),
  account: z.object({
    owner: z.string(),
    data: z.object({ parsed: z.object({ info: z.object({ mint: z.string(), state: z.string(), tokenAmount: z.object({ amount: z.string().regex(/^\d+$/), decimals: z.number().int().min(0).max(18) }) }) }) }),
  }),
});
const ParsedMint = z.object({
  owner: z.string(),
  data: z.object({ parsed: z.object({ type: z.literal('mint'), info: z.object({ decimals: z.number().int(), supply: z.string(), extensions: z.array(z.object({ extension: z.string() })).optional() }) }) }),
}).nullable();

type RpcOk<T> = { ok: true; slot: number; value: T } | { ok: false; message: string };
async function rpc<T>(method: string, params: unknown[], schema: z.ZodType<T>, counter: Counter, signal?: AbortSignal): Promise<RpcOk<T>> {
  const r = await providerFetch('rpc', RPC_URL(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }, { signal, counter });
  if (!r.ok) return { ok: false, message: r.failure.message };
  const env = RpcEnvelope.safeParse(r.data);
  if (!env.success || !env.data.result) return { ok: false, message: `rpc ${method}: ${env.success ? 'error response' : 'schema mismatch'}` };
  const v = schema.safeParse(env.data.result.value);
  if (!v.success) return { ok: false, message: `rpc ${method}: schema mismatch` };
  return { ok: true, slot: env.data.result.context.slot, value: v.data };
}

export async function readWallet(owner: string, counter: Counter, signal?: AbortSignal) {
  const lamports = await rpc('getBalance', [owner, { commitment: 'confirmed' }], z.number().int().nonnegative(), counter, signal);
  const spl = await rpc('getTokenAccountsByOwner', [owner, { programId: SPL_TOKEN_PROGRAM }, { encoding: 'jsonParsed', commitment: 'confirmed' }], z.array(ParsedTokenAccount), counter, signal);
  const t22 = await rpc('getTokenAccountsByOwner', [owner, { programId: TOKEN_2022_PROGRAM }, { encoding: 'jsonParsed', commitment: 'confirmed' }], z.array(ParsedTokenAccount), counter, signal);
  const accounts: TokenAccountRow[] = [];
  for (const [res, program] of [[spl, 'spl-token'], [t22, 'token-2022']] as const) {
    if (!res.ok) continue;
    for (const a of res.value) {
      const info = a.account.data.parsed.info;
      accounts.push({ pubkey: a.pubkey, mint: info.mint, program, raw: info.tokenAmount.amount, decimals: info.tokenAmount.decimals, state: info.state });
    }
  }
  const allMints = [...new Set(accounts.map((a) => a.mint))];
  const mintList = allMints.slice(0, 100);
  const mints = new Map<string, MintInfo>();
  let mintSlot: number | null = null;
  if (mintList.length) {
    const m = await rpc('getMultipleAccounts', [mintList, { encoding: 'jsonParsed', commitment: 'confirmed' }], z.array(ParsedMint), counter, signal);
    if (m.ok) {
      mintSlot = m.slot;
      m.value.forEach((v, i) => {
        if (!v) return;
        const program = v.owner === SPL_TOKEN_PROGRAM ? 'spl-token' : v.owner === TOKEN_2022_PROGRAM ? 'token-2022' : 'other';
        mints.set(mintList[i]!, { mint: mintList[i]!, program, decimals: v.data.parsed.info.decimals, supply: v.data.parsed.info.supply, extensions: (v.data.parsed.info.extensions ?? []).map((e) => e.extension) });
      });
    }
  }
  return {
    nativeLamports: lamports.ok ? String(lamports.value) : null,
    accounts,
    mints,
    splOk: spl.ok,
    t22Ok: t22.ok,
    mintsOk: (mintList.length === 0 || mintSlot !== null) && allMints.length <= 100,
    slots: [lamports, spl, t22].map((x) => (x.ok ? x.slot : null)).filter((x): x is number => x !== null).concat(mintSlot ?? []),
    errors: [lamports, spl, t22].filter((x): x is { ok: false; message: string } => !x.ok).map((x) => x.message),
  };
}

// ---------- CoinGecko ----------
const cgKeyed = () => !!process.env.COINGECKO_API_KEY;
const cgBase = () => (cgKeyed() ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3');
const cgHeaders = (): Record<string, string> => (cgKeyed() ? { 'x-cg-pro-api-key': process.env.COINGECKO_API_KEY! } : {});
export const cgSourceLabel = () => (cgKeyed() ? 'CoinGecko API (Analyst key)' : 'CoinGecko public API (keyless, 1 address per request)');

const SimplePrice = z.record(z.string(), z.object({ usd: z.number().nullable().optional(), last_updated_at: z.number().int().optional() }));
const OnchainPrice = z.object({ data: z.object({ attributes: z.object({ token_prices: z.record(z.string(), z.string().nullable()) }) }) });

function priceRow(mint: string, usd: unknown, sourceAsOfS: number | null, source: string, at: string, meaning: string | null): ReferencePrice {
  const ok = typeof usd === 'number' ? Number.isFinite(usd) && usd > 0 : typeof usd === 'string' && /^\d+(\.\d+)?(e-?\d+)?$/i.test(usd) && Number(usd) > 0;
  return {
    mint, usd: ok ? String(usd) : null, unit: 'usd-per-whole-token',
    sourceAsOf: sourceAsOfS ? new Date(sourceAsOfS * 1000).toISOString() : null,
    sourceAsOfMeaning: sourceAsOfS ? meaning : null,
    fetchedAt: at, source, status: ok ? 'ok' : 'price-missing',
  };
}

export async function readPrices(mints: string[], counter: Counter, signal?: AbortSignal): Promise<ReferencePrice[]> {
  const out = new Map<string, ReferencePrice>();
  const batches = cgKeyed() ? [mints] : mints.map((m) => [m]);
  for (const batch of batches) {
    const at = now();
    const url = `${cgBase()}/simple/token_price/solana?contract_addresses=${batch.join(',')}&vs_currencies=usd&include_last_updated_at=true`;
    const r = await providerFetch('coingecko', url, { headers: cgHeaders() }, { signal, counter });
    if (!r.ok) {
      for (const m of batch) out.set(m, { mint: m, usd: null, unit: 'usd-per-whole-token', sourceAsOf: null, sourceAsOfMeaning: null, fetchedAt: at, source: cgSourceLabel(), status: 'error', error: r.failure.code });
      continue;
    }
    const p = SimplePrice.safeParse(r.data);
    for (const m of batch) {
      const row = p.success ? (p.data[m] ?? p.data[m.toLowerCase()]) : undefined;
      out.set(m, row ? priceRow(m, row.usd, row.last_updated_at ?? null, `${cgSourceLabel()} · aggregated price`, at, 'CoinGecko last_updated_at for this price')
        : { mint: m, usd: null, unit: 'usd-per-whole-token', sourceAsOf: null, sourceAsOfMeaning: null, fetchedAt: at, source: cgSourceLabel(), status: p.success ? 'price-missing' : 'error', error: p.success ? undefined : 'schema mismatch' });
    }
  }
  // on-chain fallback (needs a key) for mints without an aggregated price
  const missing = mints.filter((m) => out.get(m)?.status !== 'ok');
  if (cgKeyed() && missing.length) {
    const at = now();
    const r = await providerFetch('coingecko', `${cgBase()}/onchain/simple/networks/solana/token_price/${missing.join(',')}`, { headers: cgHeaders() }, { signal, counter });
    if (r.ok) {
      const p = OnchainPrice.safeParse(r.data);
      if (p.success) for (const m of missing) {
        const v = p.data.data.attributes.token_prices[m];
        if (v) out.set(m, priceRow(m, v, null, `${cgSourceLabel()} · on-chain price (GeckoTerminal)`, at, null));
      }
    }
  }
  return mints.map((m) => out.get(m)!);
}

// Wallet holdings list (Analyst+). Used as a coverage cross-check; RPC values decide.
const WalletBalances = z.object({
  data: z.object({ attributes: z.object({
    total_holdings: z.number().int().optional(),
    balances: z.array(z.object({ address: z.string(), balance_raw: z.string(), decimals: z.number().int(), symbol: z.string().nullable().optional(), price_usd: z.union([z.string(), z.number()]).nullable().optional() })),
    networks: z.array(z.object({ network: z.string(), holdings: z.number().int().optional(), last_updated_at: z.string().nullable().optional() })).optional(),
  }) }),
});
export async function readWalletList(owner: string, counter: Counter, signal?: AbortSignal) {
  if (!cgKeyed()) return { status: 'not-run' as const, reason: 'No CoinGecko key: wallet list cross-check skipped' };
  const rows: { mint: string; raw: string }[] = [];
  let pages = 0; let complete = false; let networkLastUpdatedAt: string | null = null;
  for (let page = 1; page <= 3; page++) {
    const r = await providerFetch('coingecko', `${cgBase()}/onchain/wallets/${owner}/balances?networks=solana&per_page=100&page=${page}`, { headers: cgHeaders() }, { signal, counter });
    if (!r.ok) return { status: 'partial' as const, rows, pages, reason: r.failure.message, networkLastUpdatedAt };
    const p = WalletBalances.safeParse(r.data);
    if (!p.success) return { status: 'partial' as const, rows, pages, reason: 'schema mismatch', networkLastUpdatedAt };
    pages++;
    networkLastUpdatedAt = p.data.data.attributes.networks?.find((n) => n.network === 'solana')?.last_updated_at ?? networkLastUpdatedAt;
    for (const b of p.data.data.attributes.balances) rows.push({ mint: b.address, raw: b.balance_raw });
    if (p.data.data.attributes.balances.length < 100) { complete = true; break; }
  }
  return { status: complete ? ('complete' as const) : ('partial' as const), rows, pages, networkLastUpdatedAt, reason: complete ? null : 'more than 300 holdings; list truncated' };
}

// ---------- Jupiter ----------
const JupOrder = z.object({
  inputMint: z.string(), outputMint: z.string(), inAmount: z.string(), outAmount: z.string(),
  otherAmountThreshold: z.string(), swapMode: z.string(), slippageBps: z.number().int(),
  priceImpact: z.number().nullable().optional(),
  routePlan: z.array(z.object({ swapInfo: z.object({ label: z.string().optional() }).passthrough() }).passthrough()).optional(),
  feeBps: z.number().nullable().optional(), feeMint: z.string().nullable().optional(),
  platformFee: z.object({ amount: z.string().optional(), feeBps: z.number().optional(), feeMint: z.string().optional() }).nullable().optional(),
  signatureFeeLamports: z.number().nullable().optional(), prioritizationFeeLamports: z.number().nullable().optional(), rentFeeLamports: z.number().nullable().optional(),
  router: z.string().nullable().optional(), requestId: z.string().nullable().optional(), expireAt: z.string().nullable().optional(),
  transaction: z.string().nullable().optional(),
}).passthrough();

export const jupSourceLabel = () => (process.env.JUPITER_API_KEY ? 'Jupiter Swap API v2 /order (API key, quote only)' : 'Jupiter Swap API v2 /order (keyless, quote only)');

export function validateOrder(req: { inputMint: string; amount: string }, body: unknown): { ok: true; o: z.infer<typeof JupOrder> } | { ok: false; reason: string } {
  const p = JupOrder.safeParse(body);
  if (!p.success) return { ok: false, reason: `schema mismatch (${p.error.issues[0]?.path.join('.') ?? '?'})` };
  const o = p.data;
  if (o.inputMint !== req.inputMint) return { ok: false, reason: 'inputMint differs from the request' };
  if (o.outputMint !== USDC_MINT) return { ok: false, reason: 'outputMint is not canonical USDC' };
  if (o.inAmount !== req.amount) return { ok: false, reason: 'inAmount differs from the request' };
  if (o.swapMode !== 'ExactIn') return { ok: false, reason: `swapMode ${o.swapMode}` };
  if (!/^\d{1,40}$/.test(o.outAmount) || !/^\d{1,40}$/.test(o.otherAmountThreshold)) return { ok: false, reason: 'amounts are not integers' };
  if (BigInt(o.otherAmountThreshold) > BigInt(o.outAmount)) return { ok: false, reason: 'minimum output above expected output' };
  if (o.transaction != null) return { ok: false, reason: 'a transaction was returned for a quote-only request' };
  return { ok: true, o };
}

export async function quoteOne(inputMint: string, amount: string, slippageBps: number, appRequestId: string, counter: Counter, signal?: AbortSignal): Promise<QuoteResult> {
  const url = `https://api.jup.ag/swap/v2/order?inputMint=${inputMint}&outputMint=${USDC_MINT}&amount=${amount}&slippageBps=${slippageBps}`;
  const headers: Record<string, string> = process.env.JUPITER_API_KEY ? { 'x-api-key': process.env.JUPITER_API_KEY } : {};
  const r = await providerFetch('jupiter', url, { headers }, { signal, counter });
  const at = now();
  if (!r.ok) return { ok: false, amount, code: r.failure.code === 'price-missing' || r.failure.code === 'plan-restricted' ? 'bad-request' : r.failure.code, message: r.failure.message, retryable: r.failure.retry, at };
  const v = validateOrder({ inputMint, amount }, r.data);
  if (!v.ok) return { ok: false, amount, code: 'invalid-response', message: v.reason, retryable: false, at };
  const o = v.o;
  const quote: QuoteSnapshot = {
    appRequestId, providerRequestId: o.requestId ?? null, inputMint, outputMint: USDC_MINT, inRaw: o.inAmount,
    outRaw: o.outAmount, minOutRaw: o.otherAmountThreshold, slippageBpsRequested: slippageBps, slippageBpsReturned: o.slippageBps,
    router: o.router ?? null, routeLabels: (o.routePlan ?? []).map((s) => String(s.swapInfo.label ?? '?')),
    priceImpact: typeof o.priceImpact === 'number' ? { value: o.priceImpact, unit: 'percentage-points' } : null,
    fee: { feeBps: o.feeBps ?? null, feeMint: o.feeMint ?? null, platformFeeRaw: o.platformFee?.amount ?? null, netOfFee: 'confirmed' },
    solCosts: { signatureLamports: o.signatureFeeLamports ?? null, prioritizationLamports: o.prioritizationFeeLamports ?? null, rentLamports: o.rentFeeLamports ?? null, note: 'Quote only (no taker): SOL costs are not determined for execution' },
    fetchedAt: at, expireAt: o.expireAt ?? null, source: jupSourceLabel(),
  };
  return { ok: true, amount, quote };
}

export { classifyFailure };
