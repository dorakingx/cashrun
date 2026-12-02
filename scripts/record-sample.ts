// Record real market data (CoinGecko prices, Jupiter quotes, on-chain mint attributes) for a
// SYNTHETIC wallet, so the app has a keyless, labelled "Recorded snapshot" mode.
// The wallet below is made up; no real wallet history is stored.
import fs from 'node:fs';
import { quoteOne, readPrices } from '../src/server/adapters';
import { buildHoldings } from '../src/domain/holdings';
import { DEFAULT_RULE, DEFAULT_SETTINGS, parseSettings, planComparison, type Settings } from '../src/domain/plan';
import { SPL_TOKEN_PROGRAM, TOKEN_2022_PROGRAM, USDC_MINT } from '../src/domain/assets';
import type { MintInfo, Phase, QuoteResult, ReferencePrice, TokenAccountRow, BalanceSnapshot } from '../src/domain/types';

const OWNER = 'Samp1eWa11et111111111111111111111111111111';
const M = {
  JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  JTO: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', WSOL: 'So11111111111111111111111111111111111111112',
  W: '85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ', PYUSD: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo',
};
const acct = (pubkey: string, mint: string, raw: string, decimals: number, state = 'initialized', program: 'spl-token' | 'token-2022' = 'spl-token'): TokenAccountRow => ({ pubkey, mint, program, raw, decimals, state });
const WALLETS: Record<Phase, { nativeLamports: string; accounts: TokenAccountRow[] }> = {
  initial: { nativeLamports: '800000000', accounts: [
    acct('SampAcctUsdc1111111111111111111111111111111', USDC_MINT, '125000000', 6),
    acct('SampAcctJup11111111111111111111111111111111', M.JUP, '4000000000', 6),
    acct('SampAcctBonk1111111111111111111111111111111', M.BONK, '3000000000000', 5),
    acct('SampAcctJto11111111111111111111111111111111', M.JTO, '300000000000', 9),
    acct('SampAcctWso11111111111111111111111111111111', M.WSOL, '1500000000', 9),
    acct('SampAcctW111111111111111111111111111111111', M.W, '1000000000', 6, 'frozen'),
    acct('SampAcctPyusd111111111111111111111111111111', M.PYUSD, '50000000', 6, 'initialized', 'token-2022'),
  ] },
  // "Refresh" state: the synthetic owner received 15 USDC and moved 1,000 JUP elsewhere.
  refresh: { nativeLamports: '800000000', accounts: [] },
};
WALLETS.refresh.accounts = WALLETS.initial.accounts.map((a) => a.mint === USDC_MINT ? { ...a, raw: '140000000' } : a.mint === M.JUP ? { ...a, raw: '3000000000' } : a);

async function rpcMints(mints: string[]) {
  const url = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [mints, { encoding: 'jsonParsed', commitment: 'confirmed' }] }) });
  const j = await r.json();
  const out: MintInfo[] = mints.map((m, i) => {
    const v = j.result.value[i];
    const info = v.data.parsed.info;
    return { mint: m, program: v.owner === SPL_TOKEN_PROGRAM ? 'spl-token' : v.owner === TOKEN_2022_PROGRAM ? 'token-2022' : 'other', decimals: info.decimals, supply: info.supply, extensions: (info.extensions ?? []).map((e: { extension: string }) => e.extension) };
  });
  return { slot: j.result.context.slot as number, mints: out };
}

const SCENARIOS: Settings[] = [
  DEFAULT_SETTINGS,
  { ...DEFAULT_SETTINGS, rules: { [M.BONK]: { ...DEFAULT_RULE, maxSharePct: '80' } } },
  { ...DEFAULT_SETTINGS, rules: { [M.WSOL]: { ...DEFAULT_RULE, keep: true } } },
  { ...DEFAULT_SETTINGS, rules: { [M.BONK]: { ...DEFAULT_RULE, maxSharePct: '80' }, [M.WSOL]: { ...DEFAULT_RULE, keep: true } } },
  { ...DEFAULT_SETTINGS, rules: { [M.JUP]: { ...DEFAULT_RULE, keep: true } } },
  { ...DEFAULT_SETTINGS, rules: { [M.JUP]: { ...DEFAULT_RULE, maxSharePct: '45' } } },
  { ...DEFAULT_SETTINGS, gapPct: '0.5' },
];

async function main() {
  const counter = { requests: 0, retries: 0 };
  const rec: Record<string, unknown> = { recordedAt: new Date().toISOString(), label: 'Recorded snapshot: real CoinGecko prices, Jupiter quotes and on-chain mint attributes; SYNTHETIC wallet balances', wallet: {}, prices: {}, quotes: {} };
  for (const phase of ['initial', 'refresh'] as Phase[]) {
    if (phase === 'refresh') await new Promise((r) => setTimeout(r, 30_000));
    const w = WALLETS[phase];
    const candMints = [...new Set(w.accounts.map((a) => a.mint))].filter((m) => m !== M.W && m !== M.PYUSD);
    // prices first, then mint attributes, then quotes, so the balance read is closest to the quotes
    const prices: ReferencePrice[] = await readPrices(candMints, counter);
    const { slot, mints } = await rpcMints([...new Set(w.accounts.map((a) => a.mint))]);
    const fetchedAt = new Date().toISOString();
    (rec.wallet as Record<string, unknown>)[phase] = { owner: OWNER, fetchedAt, slot, nativeLamports: w.nativeLamports, accounts: w.accounts, mints };
    const built = buildHoldings(w.accounts, new Map(mints.map((m) => [m.mint, m])), w.nativeLamports);
    const snap: BalanceSnapshot = { id: phase, mode: 'sample', owner: OWNER, slot, commitment: 'confirmed', fetchedAt, source: 'synthetic', usdcRaw: built.usdcRaw, holdings: built.holdings, coverage: { usdc: 'confirmed', allHoldings: 'complete', notes: [] } };
    (rec.prices as Record<string, unknown>)[phase] = prices;
    const pm = new Map(prices.map((p) => [p.mint, p]));
    const pmMissing = new Map(prices.map((p) => [p.mint, p.mint === M.JUP ? { ...p, usd: null, status: 'price-missing' as const } : p]));
    const wanted = new Map<string, { mint: string; amount: string }>();
    for (const priceMap of [pm, pmMissing]) for (const s of SCENARIOS) {
      const plan = planComparison(snap, priceMap, parseSettings(s, built.holdings));
      for (const a of plan.assets) for (const q of a.amounts) wanted.set(`${a.mint}|${q}|${s.slippageBps}`, { mint: a.mint, amount: q.toString() });
    }
    const quotes: Record<string, QuoteResult> = {};
    for (const [key, w2] of wanted) {
      quotes[key] = await quoteOne(w2.mint, w2.amount, DEFAULT_SETTINGS.slippageBps, `rec-${phase}-${Object.keys(quotes).length}`, counter);
      process.stderr.write(`${phase} ${key} ${quotes[key]!.ok ? 'ok' : (quotes[key] as { code: string }).code}\n`);
    }
    (rec.quotes as Record<string, unknown>)[phase] = quotes;
  }
  fs.writeFileSync('fixtures/sample/recording.json', JSON.stringify(rec, null, 1));
  console.log(JSON.stringify({ recordedAt: rec.recordedAt, requests: counter.requests, retries: counter.retries, quotes: Object.fromEntries(Object.entries(rec.quotes as Record<string, object>).map(([k, v]) => [k, Object.keys(v).length])) }));
}
main().catch((e) => { console.error(e); process.exit(1); });
