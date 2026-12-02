// Phase 3 first step: small live reads to check that quantities, prices, min output, times and fees
// mean what docs/api-contracts.md says. Writes raw responses to artifacts/raw (gitignored) and a
// summary to stdout. No keys are printed. Quote-only (no taker).
import fs from 'node:fs';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const MINTS = {
  JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  JTO: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', PYTH: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3',
  WIF: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', RAY: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
  W: '85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ', WSOL: 'So11111111111111111111111111111111111111112', USDC };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const save = (n, d) => fs.writeFileSync(`artifacts/raw/${n}.json`, JSON.stringify(d, null, 2));
const out = { at: new Date().toISOString() };
const rpc = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
let r = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [Object.values(MINTS), { encoding: 'jsonParsed', commitment: 'confirmed' }] }) });
let j = await r.json(); save('rpc-mints', j);
out.rpc = { slot: j.result.context.slot, mints: Object.fromEntries(Object.keys(MINTS).map((k, i) => { const v = j.result.value[i]; return [k, v ? { owner: v.owner, decimals: v.data.parsed.info.decimals, ext: v.data.parsed.info.extensions?.map(e => e.extension) ?? [] } : null]; })) };
const cgKey = process.env.COINGECKO_API_KEY;
const cgBase = cgKey ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
const cgH = cgKey ? { 'x-cg-pro-api-key': cgKey } : {};
out.coingecko = { keyed: !!cgKey };
r = await fetch(`${cgBase}/simple/token_price/solana?contract_addresses=${Object.values(MINTS).join(',')}&vs_currencies=usd&include_last_updated_at=true`, { headers: cgH });
j = await r.json().catch(() => null); save('cg-simple', { status: r.status, body: j });
out.coingecko.simple = { status: r.status, keys: j ? Object.keys(j).length : 0, sample: j ? Object.fromEntries(Object.entries(MINTS).map(([k, m]) => [k, j[m] ?? j[m.toLowerCase()] ?? null])) : null };
await sleep(3000);
r = await fetch(`${cgBase}/onchain/simple/networks/solana/token_price/${Object.values(MINTS).join(',')}`, { headers: cgH });
j = await r.json().catch(() => null); save('cg-onchain', { status: r.status, body: j });
out.coingecko.onchain = { status: r.status, attrs: j?.data?.attributes ? Object.keys(j.data.attributes) : null, prices: j?.data?.attributes?.token_prices ?? null };
const jupH = process.env.JUPITER_API_KEY ? { 'x-api-key': process.env.JUPITER_API_KEY } : {};
out.jupiter = { keyed: !!process.env.JUPITER_API_KEY, quotes: [] };
for (const [sym, amount] of [['JUP', '100000000'], ['BONK', '100000000000'], ['JTO', '50000000000'], ['WSOL', '500000000']]) {
  await sleep(2200);
  const u = `https://api.jup.ag/swap/v2/order?inputMint=${MINTS[sym]}&outputMint=${USDC}&amount=${amount}`;
  const t0 = Date.now(); r = await fetch(u, { headers: jupH }); const ms = Date.now() - t0;
  j = await r.json().catch(() => null); save(`jup-${sym}`, { status: r.status, headers: Object.fromEntries([...r.headers].filter(([k]) => k.startsWith('x-ratelimit'))), body: j });
  const rp = j?.routePlan ?? [];
  const lastOut = rp.filter(s => s.swapInfo?.outputMint === USDC).reduce((a, s) => a + BigInt(s.swapInfo.outAmount), 0n);
  out.jupiter.quotes.push({ sym, status: r.status, ms, inAmount: j?.inAmount, outAmount: j?.outAmount, otherAmountThreshold: j?.otherAmountThreshold, slippageBps: j?.slippageBps, swapMode: j?.swapMode, mode: j?.mode, router: j?.router, feeBps: j?.feeBps, feeMint: j?.feeMint, platformFee: j?.platformFee, priceImpact: j?.priceImpact, priceImpactPct: j?.priceImpactPct, transaction: j?.transaction, expireAt: j?.expireAt, gasless: j?.gasless, sigFee: j?.signatureFeeLamports, prio: j?.prioritizationFeeLamports, rent: j?.rentFeeLamports, routeSteps: rp.length, routeUsdcOutSum: lastOut.toString(), routePercents: rp.map(s => s.percent ?? s.bps), error: j?.error, errorCode: j?.errorCode, topKeys: j ? Object.keys(j) : null });
}
console.log(JSON.stringify(out, null, 1));
