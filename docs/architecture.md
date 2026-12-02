# Architecture (Phase 2)

## Stack and why

- **Next.js 15.5 (App Router) + React 19 + TypeScript**, one project with server route handlers.
  15.5 is a maintained line with a stable App Router; 16.x is newer but not needed for this scope,
  and keeping the known line lowers risk inside a 2-week build. Node 20.18 is installed locally.
- **decimal.js** for prices/ratios (arbitrary precision); **BigInt** for raw token amounts.
- **zod** for runtime validation of every external response and every API input.
- **Vitest** (unit/integration), **Playwright** + **@axe-core/playwright** (E2E, accessibility).
- No database, no login, no wallet adapter. Keys only in server env (`.env.local` written by
  `scripts/dev-with-keychain.sh` from the macOS Keychain at start; never committed).

## Layers

```
src/
  domain/        pure functions: amounts, decimals, limits (R, q_max), amount generation,
                 gaps, assessment (3 layers → overall state), freshness, assets list
  adapters/      solanaRpc.ts, coingecko.ts, jupiter.ts — fixed hosts, zod schemas,
                 normalisation into BalanceSnapshot / ReferenceSnapshot / QuoteSnapshot
  server/        queue.ts (shared per-provider queue, spacing, 1 retry, timeouts, cancel),
                 replay.ts (recorded/synthetic sources), runRecord.ts
  app/api/       holdings/route.ts, prices/route.ts, quote/route.ts (input validation, mode)
  app/           page.tsx + components (form, constraints, comparison, evidence, chart)
fixtures/
  eval/          frozen N01–N12 cases (Phase 2)
  sample/        recorded market data + synthetic wallet (Phase 3), labelled
```

## Data flow

1. **Holdings** `POST /api/holdings {mode, address}` → RPC: native SOL, classic and Token-2022
   token accounts, mint infos → `BalanceSnapshot[]` + `coverage` (`usdc`, per-asset, `allHoldings`).
   With the Analyst key, the CoinGecko wallet list is fetched as well and compared; differences are
   shown as coverage notes, RPC values decide.
2. **Prices** `POST /api/prices {mode, mints}` → CoinGecko aggregated price (+ on-chain fallback)
   → `ReferenceSnapshot[]` for each mint and for USDC.
3. **Client domain** computes T, C, R, q_max, and the amount set per asset (≤ 3 assets × 3 amounts).
4. **Quotes** `POST /api/quote {mode, inputMint, amounts[]}` per asset → server queue → Jupiter →
   `QuoteSnapshot[]` (or typed failures). The client shows results as they arrive.
5. **Assessment** (client, pure domain): three layers per quote → overall state per asset.
6. **Refresh this quote**: re-run 1, 2 (only stale/selected) and 4 for the selected amount; new
   snapshot set → re-assess; diff old vs new (C, B, price, Q, L, R, q_max) shown with reasons.

Every client run has a `runId`; responses carry it back; a response whose `runId` or input
version no longer matches is discarded. `AbortController` cancels in-flight fetches, and the server
drops queued jobs whose client disconnected.

## Modes (kept from data layer to screen, README and video)

| Mode | Source | Label |
|---|---|---|
| `live` | real RPC / CoinGecko / Jupiter calls | "Live data" |
| `sample` | recorded real market responses + a synthetic wallet | "Recorded snapshot · synthetic wallet" |
| `sample-missing-price` | same recording with one price removed on purpose | "Recorded snapshot · injected missing price" |

Recorded data keep their recorded `fetchedAt`; the UI runs a recording clock that starts at the
recording time, so freshness rules behave the same without re-stamping.

## Keys and privacy

`COINGECKO_API_KEY`, `JUPITER_API_KEY`, `SOLANA_RPC_URL` are read server-side only. They never
reach the client bundle, URLs, logs or fixtures. Addresses, mints, raw amounts, counts and string
lengths are validated server-side. Wallet results are not stored; no shared cache across users
(an in-memory cache keyed by full request for ≤ 10 s only de-duplicates identical bursts).
Token metadata is rendered as text; no remote token images.

## Known limits by design

- Single-token options only; rows are independent alternatives and are never summed.
- Finite amount check (≤ 3 per asset) — not a search for the minimum or best sale.
- Native SOL is shown but not a candidate (no verified reserve rule). Token-2022 is unsupported.
- In-process rate queue: correct for one server instance only.
