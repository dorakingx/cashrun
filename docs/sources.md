# API facts from official docs (checked 2026-12-02 JST)

Input for Phase 2 `docs/api-contracts.md`. These are documentation facts, **not** evidence that a
request succeeds with our key. No live request to CoinGecko or Jupiter has been made yet.

## CoinGecko

**Wallet token balances** — https://docs.coingecko.com/reference/wallet-token-balances
- `GET https://pro-api.coingecko.com/api/v3/onchain/wallets/{address}/balances`, header `x-cg-pro-api-key`.
- Plans: Analyst, Lite, Pro, Enterprise (our hackathon key is Analyst).
- `networks` is required (`solana`); Solana cannot be mixed with EVM networks in one call.
- Optional: `sort`, `token_type` (`native` | `non_native`), `value_usd_min`, `reserve_in_usd_min`,
  `page`, `per_page` (1–100, default 50).
- Per balance: `network`, `address` (mint), `token_type` (`native` | `spl` | …), `decimals`,
  `balance_raw` (always present), `balance` (nullable), `price_usd` (nullable), `value_usd`,
  `h24_price_change_percentage`, `total_reserve_in_usd`, `coingecko_coin_id`.
- Totals are "scoped to the request, not to the wallet's whole portfolio."
- Only per-network `last_updated_at` exists (meaning not described); no per-token timestamp.
- Not stated: token program (classic vs Token-2022), extensions, account state (frozen),
  cache/update frequency, credit cost → Solana RPC must verify attributes.

**On-chain token price** — https://docs.coingecko.com/reference/onchain-simple-price
- `GET /onchain/simple/networks/{network}/token_price/{addresses}`, up to 100 addresses (Analyst+).
- USD prices from GeckoTerminal best-liquidity pool; unknown addresses ignored; optional
  `last_trade_timestamp` (unit not stated). Cache frequency not stated.

**Aggregated token price** — https://docs.coingecko.com/reference/simple-token-price
- `GET /simple/token_price/{platform_id}?contract_addresses=…&vs_currencies=usd&include_last_updated_at=true`;
  "global average price aggregated across all active exchanges"; `last_updated_at` in UNIX seconds.
  Solana platform id and plan not stated on the page (to confirm in Phase 2).

**Errors / limits** — https://docs.coingecko.com/reference/common-errors-rate-limit
- Paid plan limits "depend on your plan" (listing: Analyst 500 RPM, 500k calls). 4xx/5xx count
  toward the limit. 429 documented; no Retry-After header documented. Codes 10002, 10005, 10010/10011, 10014.

## Jupiter

**Order** — https://developers.jup.ag/docs/api-reference/swap/order
- `GET https://api.jup.ag/swap/v2/order`, header `x-api-key` (optional; keyless allowed).
- Required: `inputMint`, `outputMint`, `amount` (smallest unit). Without `taker`: quote only, `transaction: null`.
- `swapMode`: only `ExactIn`. `slippageBps` 0–10000, automatic when omitted.
- Response: `inAmount`, `outAmount`, `otherAmountThreshold` ("Minimum output amount after slippage"),
  `slippageBps`, `priceImpact` (percentage points), `priceImpactPct` (deprecated decimal ratio),
  `routePlan[]`, `feeBps`, `feeMint`, `platformFee{amount,feeBps,feeMint}`, `signatureFeeLamports`,
  `prioritizationFeeLamports`, `rentFeeLamports` (+ payer fields), `router`, `gasless`,
  `requestId`, `expireAt` (RFQ only), `errorCode`, `errorMessage`.
- Not stated: whether `outAmount` is net of the platform fee (FAQ: fee "is deducted from the
  quote"); quote validity for non-RFQ routes.
- Fees (FAQ): 0 bps pegged/Jupiter tokens, 2 bps SOL→stablecoin, 5 bps LST→stablecoin, 10 bps others, 50 bps tokens < 24 h old.

**Rate limits** — https://developers.jup.ag/docs/portal/rate-limits
- Keyless 0.5 req/s (30/min); Free key 1 req/s; Developer 10; Launch 50; Pro 150. 60 s sliding
  window, per organisation. Headers `x-ratelimit-remaining/-current/-reset` on 200 and 429. No extra cooldown after 429.

## Canonical USDC

- Circle, https://developers.circle.com/stablecoins/usdc-contract-addresses — Solana mainnet:
  `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`.
- On-chain read 2026-12-02 (public mainnet RPC `getAccountInfo`, finalized, slot 476455879):
  type `mint`, `decimals` 6, owner `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` (classic SPL Token),
  initialized, mint and freeze authorities set.
