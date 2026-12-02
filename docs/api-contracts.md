# API contracts (Phase 2, before any live request)

Facts come from the official docs read on 2026-12-02 (see `docs/sources.md`). They are the
contract the adapters validate against; Phase 3 records whether real responses match.
Every adapter: fixed upstream host, server-side only, runtime schema (zod), no hidden SDK retries,
one shared queue per provider, `fetchedAt` = our clock, `sourceAsOf` only when the provider states it.

## 1. Solana RPC (balances and attributes — authoritative for decisions)

Host: `SOLANA_RPC_URL` (server env), default `https://api.mainnet-beta.solana.com`.
Commitment `confirmed`. Each response's `context.slot` is stored. Reads at different slots are
never called one atomic snapshot.

| Call | Purpose | Notes |
|---|---|---|
| `getBalance(owner)` | native SOL (asset kind `native-sol`) | shown, not a sale candidate in MVP |
| `getTokenAccountsByOwner(owner, {programId: Tokenkeg…}, jsonParsed)` | classic SPL accounts incl. wSOL and USDC | dedupe by account pubkey |
| `getTokenAccountsByOwner(owner, {programId: TokenzQd…}, jsonParsed)` | Token-2022 accounts | listed as **unsupported** in MVP |
| `getMultipleAccounts(mints, jsonParsed)` | mint decimals, owner program, supply, extensions | decimals must match the token account's |

Account state: `initialized` counts; `frozen` is excluded from available balance with a reason.
NFT-like (decimals 0 and supply 1) is unsupported. Only mints in the verified list
(`src/domain/assets.ts`) can become candidates; everything else is listed with a reason.

## 2. CoinGecko (reference prices; holdings list when the Analyst key is present)

Auth: `COINGECKO_API_KEY` (server env from Keychain) → `https://pro-api.coingecko.com/api/v3`,
header `x-cg-pro-api-key`. Without a key, development only: `https://api.coingecko.com/api/v3`
keyless (IP-limited), labelled "CoinGecko public (keyless)" in RunRecords.

| Endpoint | Use | Contract |
|---|---|---|
| `GET /simple/token_price/solana?contract_addresses=…&vs_currencies=usd&include_last_updated_at=true` | p_i and p_USDC (aggregated price) | per address `{usd: number, last_updated_at: unix s}`; missing address = no price; `sourceAsOf = last_updated_at` |
| `GET /onchain/simple/networks/solana/token_price/{addresses}` | fallback price for mints absent above | `attributes.token_prices[addr]` string; `sourceAsOf = null` ("fetch-time reference") |
| `GET /onchain/wallets/{address}/balances?networks=solana&per_page=100&page=n` | holdings discovery (Analyst+) | `balances[].address` = mint, `balance_raw` string, `price_usd` nullable; totals are request-scoped; `networks[].last_updated_at` meaning unstated → stored as `networkLastUpdatedAt`, never as a token price time |

Price rules: price must be a finite number > 0, else `price-missing`. USDC is priced like any
other mint (never assumed 1). A price is in "USD per 1 whole token" (decimal-adjusted).

Errors: 429 (`rate-limited`, retry once after a back-off within budget), 401/403/10002/10005
(`auth`/`plan-restricted`, no retry), 400/10014 (`bad-request`, no retry), 5xx/timeout (retry once).

## 3. Jupiter (quotes only)

`GET https://api.jup.ag/swap/v2/order?inputMint&outputMint=<USDC>&amount=<raw>` — **no `taker`**,
so `transaction` must be `null`. Optional header `x-api-key` from `JUPITER_API_KEY` if present.
`swapMode` is not sent (only `ExactIn` exists); the response `swapMode` must equal `ExactIn`.

Validation (any failure → `invalid-response` with the field named):
- `inputMint`, `outputMint`, `inAmount` equal the request exactly (string compare).
- `outAmount` (Q) and `otherAmountThreshold` (L) are non-negative integer strings, `L ≤ Q`.
- `slippageBps` integer; stored and shown (auto-set by Jupiter; distinct from the user's G).
- `priceImpact` is percentage points; stored as `priceImpactPct = priceImpact` with unit
  `percentage-points`; deprecated `priceImpactPct` field is ignored.
- Fee fields stored as reported: `feeBps`, `feeMint`, `platformFee.amount`, and lamport fields
  with their payer fields. Lamport fields describe SOL costs, never subtracted from Q or L.
- `transaction` must be `null`; anything else is rejected (we never accept a transaction).

Fee inclusion (T2) — resolved in §6 (confirmed net). Original rule: until Phase 3 evidence confirms that `outAmount` / `otherAmountThreshold` are
already net of `platformFee` (fee mint = output mint), the constant `FEE_NET_CONFIRMED=false`
makes the target condition `unknown` with reason `fee-inclusion-unconfirmed`. CashRun never
deducts the fee itself.

Errors: HTTP 400 with `error` text containing "route" → `no-route`; 429 → `rate-limited`
(honour `x-ratelimit-reset`); 5xx/timeout → retry once; schema mismatch → `invalid-response`.

## 4. Limits and budgets

| Provider | Spacing in the shared queue | Per comparison |
|---|---|---|
| Jupiter keyless / free key | 2000 ms / 1000 ms | ≤ 9 initial quotes (3 assets × 3 amounts) + ≤ 9 retries |
| CoinGecko Analyst / keyless | 150 ms / 2500 ms | 1–2 price calls, ≤ 3 wallet pages |
| Solana RPC public | 150 ms | 4 calls per snapshot |

Timeouts: connect+response 8 s per request. A request waiting in the queue is dropped when its
run is cancelled or superseded. The queue is in-process (one server instance); on a multi-instance
host the per-instance limit must be divided — recorded as a known limit.

## 5. Freshness (application policy, not provider TTLs)

| Data | Re-check after | Basis |
|---|---|---|
| Balances (RPC) | 30 s from fetch | app policy |
| Quote | 30 s from fetch (or `expireAt` if earlier) | no general expiry documented |
| Reference price | 120 s from fetch; also stale if `sourceAsOf` older than 10 min | app policy |

Stale data turns a "meets" row into `needs-refresh`. Replayed recordings keep their recorded
times and run on a recording clock; nothing is re-stamped.

## 6. Phase 3 live findings (2026-12-02 06:03–06:05 UTC, keyless; raw files in artifacts/raw, not committed)

Summaries: `artifacts/runs/2026-12-02-probe-live.json`, `artifacts/runs/2026-12-02-probe-live-2.json`.

| Question | Observation | Decision |
|---|---|---|
| Mint attributes | JUP 6, BONK 5, JTO 9, PYTH 6, WIF 6, RAY 6, W 6, wSOL 9, USDC 6 decimals; all owned by the classic Token program, no extensions (slot 476460815) | verified list = these mints; decimals re-checked at runtime |
| Is `outAmount` net of the platform fee? | BONK (metis): route USDC out 2144800 → `outAmount` 2142656 (−2144 = 10 bps = `feeBps`); JTO (metis): route USDC out 11476053 → 11464577 (−11476 ≈ 10 bps). wSOL: fee mint = input mint, route out = `outAmount`. | `outAmount` is already net of Jupiter's fee → `FEE_NET_CONFIRMED = true`; CashRun never deducts it again |
| Meaning of `otherAmountThreshold` without `taker` | No `slippageBps` sent → `slippageBps` 0 and L = Q (all 4 quotes). With `slippageBps=50`, metis: L 2135620 = floor(Q 2146352 × 0.995); JupiterZ (RFQ): `slippageBps` 0 and L = Q even when 50 requested | CashRun sends an explicit `slippageBps` (user setting, default 50 bps) and shows the **returned** value; RFQ quotes show 0 bps and L = Q |
| Expiry | `expireAt` null on all quotes | 30 s app policy stays |
| No route / bad mint | amount 1 BONK unit → 400 "Failed to get quotes"; invalid mint → 400 "…is not a valid token mint" | `no-route` / `bad-request` |
| Rate-limit headers | `x-ratelimit-remaining` 18 → 16 across calls | keyless spacing 2000 ms kept |
| CoinGecko keyless | `simple/token_price` keyless allows **1 address per request** (error 10012 for 9); on-chain price keyless → 401 | without the Analyst key: one aggregated-price request per mint, no on-chain fallback; with the key: batched |
| USDC price | 0.99959 USD, `last_updated_at` 1796191429 | confirms USDC must not be assumed to be 1 USD |
| SOL costs in quote-only | lamport fields 0 with `gasless` true/false; no taker → not determined for execution | shown as "not determined (quote-only)" |

## 7. Changes after the independent review (2026-12-02, before submission)

| Finding | Change |
|---|---|
| RFQ (JupiterZ) quotes return 0 bps slippage, so L = Q | L_eff = min(L, floor(Q × (10000 − requested bps) / 10000)); shown as "after your slippage" |
| Browser clock vs server time; NaN/future times counted fresh | server sends `serverTime`; live clock is aligned to it; unreadable or > 5 s future times are stale; numeric `expireAt` parsed as unix seconds |
| Live compare went stale (balances read long before quotes) | Compare re-reads balances and prices right before quoting; balance freshness 60 s **and** balance/quote read within 30 s of each other (was: balance 30 s from now) |
| First amount assumed a zero gap and almost always failed | amounts = q at G/2, q at G (`ceil(R·p_USDC/(p_i·(1−G)))`), q_max |
| Multiple accounts | sells capped at the largest single token account |
| "No match" shown from a partial picture | asset state: meets > pending > needs-refresh > not-enough-data > no-match (only when all checked rows fail) |
| Coverage claimed complete with > 100 mints | marked partial |
| Open proxy | quote input mint restricted to the verified list; per-client limit (40 live requests/min); body size checked before reading |
| Fee wording | "fee already taken — verified on metis routes" |
