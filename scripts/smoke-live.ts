// Live smoke: one real public wallet through holdings → prices → plan → quotes → assessment.
// Prints counts and statuses only (no balances, no address), so nothing about the wallet is stored.
// The wallet is the fee payer of a recent JUP-related transaction at run time (public on-chain data);
// nothing about it is written anywhere.
import { holdingsService, pricesService, quoteService } from '../src/server/service';
import { DEFAULT_SETTINGS, parseSettings, planComparison } from '../src/domain/plan';
import { evaluate } from '../src/domain/evaluate';
import { USDC_MINT } from '../src/domain/assets';

async function rpc(method: string, params: unknown[]) {
  const r = await fetch(process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  return (await r.json()).result;
}
async function main() {
  const t0 = Date.now();
  const sigs = await rpc('getSignaturesForAddress', ['JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', { limit: 10 }]);
  let owner = '';
  for (const s of sigs ?? []) {
    if (s.err) continue;
    const tx = await rpc('getTransaction', [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]);
    const payer = tx?.transaction?.message?.accountKeys?.[0]?.pubkey;
    if (payer) { owner = payer; break; }
  }
  if (!owner) throw new Error('could not pick a public wallet');
  const h = await holdingsService({ mode: 'live', phase: 'initial', address: owner });
  const cands = h.snapshot.holdings.filter((x) => x.candidate).map((x) => x.mint!);
  const p = await pricesService({ mode: 'live', phase: 'initial', mints: cands.length ? cands.slice(0, 7) : [USDC_MINT] });
  const prices = new Map(p.prices.map((x) => [x.mint, x]));
  // a target 50 USDC above what is held, so a sale is needed
  const usdcHeld = h.snapshot.usdcRaw ? BigInt(h.snapshot.usdcRaw) : 0n;
  const target = ((usdcHeld + 50_000_000n) / 1_000_000n + 1n).toString();
  const settings = { ...DEFAULT_SETTINGS, target };
  const parsed = parseSettings(settings, h.snapshot.holdings);
  const plan = planComparison(h.snapshot, prices, parsed);
  const quotes = new Map();
  let quoteRequests = 0;
  for (const a of plan.assets.filter((x) => x.state === 'quote')) {
    const r = await quoteService({ mode: 'live', phase: 'initial', runId: 'smoke', inputMint: a.mint, amounts: a.amounts.map(String), slippageBps: 50 });
    quoteRequests += r.meta.requests;
    r.results.forEach((x) => quotes.set(`${a.mint}|${x.amount}|50`, x));
  }
  const rows = evaluate({ snap: h.snapshot, prices, parsed, plan, quotes, slippageBps: 50, nowMs: Date.now(), usdcMint: USDC_MINT });
  console.log(JSON.stringify({
    at: new Date().toISOString(), durationMs: Date.now() - t0,
    holdings: { count: h.snapshot.holdings.length, candidates: cands.length, coverage: h.snapshot.coverage.allHoldings, usdc: h.snapshot.coverage.usdc, rpcRequests: h.meta.requests, notes: h.snapshot.coverage.notes.map((n) => n.replace(/\d{6,}/g, '#')) },
    prices: { requested: p.prices.length, ok: p.prices.filter((x) => x.status === 'ok').length, withSourceTime: p.prices.filter((x) => x.sourceAsOf).length, requests: p.meta.requests, source: p.meta.source },
    plan: plan.assets.map((a) => ({ symbol: a.symbol, state: a.state, amounts: a.amounts.length })),
    quotes: { requests: quoteRequests, results: [...quotes.values()].map((x) => (x.ok ? `ok:${x.quote.router}:slip${x.quote.slippageBpsReturned}` : `fail:${x.code}`)) },
    states: rows.map((r) => ({ symbol: r.symbol, display: r.display })),
  }, null, 1));
}
main().catch((e) => { console.error('smoke failed:', e?.message); process.exit(1); });
