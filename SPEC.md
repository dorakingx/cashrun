# CashRun — Specification (Phase 1: Brief & official rules)

Status: draft for review · Written 2026-12-02 (JST) · Phase 1 only — nothing is implemented yet.

## 1. One sentence

CashRun lets a person who is paid in several Solana tokens see, for one public wallet, which
**single-token partial sale** would bring their **total USDC** to a target while keeping the
holdings they want to keep — with the reason each option qualifies, fails, or cannot be judged.

## 2. User and problem

- **User**: an individual developer or contributor who receives rewards in several Solana SPL
  tokens and must pay something in USDC (a bill, an invoice, a contributor payout).
- **Today**: they open Jupiter, try amounts by hand for each token, copy outputs into a
  spreadsheet, check against a price site, and redo it when the quote ages.
- **Value hypothesis (unverified)**: entering the target and holding rules once, and seeing all
  single-token options with reasons, reduces that manual quote-and-spreadsheet work.
  Demand, time saved, usage, willingness to pay and judging outcome are **not** verified.
  Phase 4 compares against the manual method and keeps results where CashRun is not better.

## 3. Main path (MVP)

1. Enter a public Solana address, or open the clearly labelled sample.
2. See what could be read (coverage) and the canonical USDC balance; set the **total** USDC
   target (the target includes USDC already held).
3. Set per-asset rules: keep entirely, minimum amount to keep, maximum share and/or amount to sell,
   and the maximum gap versus the reference price.
4. CashRun queries a finite set of sell amounts for up to 3 assets (5 only after measurement).
5. Each asset is shown as an independent single-token option: meets quote conditions /
   does not meet / not enough data / excluded / needs refresh — each with its reasons.
6. Select one option: amount sold, amount left, expected USDC (Q), quote minimum USDC (L),
   gap to target, gap vs reference price, times, and costs not yet confirmed.
7. **Refresh this quote** re-reads the USDC balance, the asset balance and attributes, the
   reference price freshness, and the quote; recomputes R, q_max and the price gaps; shows what
   changed and why.

Done point: the user can pick an option or postpone, and can explain why and what it does not
guarantee. CashRun never asks for a wallet connection, a signature or a transfer.

## 4. Numbers (normative definitions)

All token amounts are integers in the token's smallest unit (BigInt in code, decimal strings in
JSON). Prices and ratios use arbitrary-precision decimals. Display rounding is separate from the
values used for decisions and never rounds toward keeping less of an asset.

| Symbol | Meaning |
|---|---|
| T | total USDC the user wants to hold (input) |
| C | confirmed available canonical USDC on Solana mainnet |
| R | still needed: `R = max(0, T − C)` |
| B, H, f, A | asset balance, minimum to keep, maximum share to sell (0–1), optional maximum amount to sell |
| q_max | `max(0, min(B − H, floor(B × f), A))`; the A term is omitted when A is not set; 0 when the asset is kept |
| q | the sell amount quoted |
| Q | quote's expected USDC output (Jupiter `outAmount`) |
| L | quote's minimum USDC output (Jupiter `otherAmountThreshold`, "minimum output amount after slippage") |
| p_i, p_USDC | CoinGecko USD reference prices for the asset and for USDC |
| g_expected | `1 − (Q × p_USDC) / (q × p_i)` (shown for reference) |
| g_minimum | `1 − (L × p_USDC) / (q × p_i)` (used for the decision) |
| G | user's maximum gap vs reference price, **based on the minimum output**; entered in %, 0 ≤ G < 100% |

Rules:
- **Canonical USDC** = mint `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, 6 decimals,
  owner program `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` (Circle page + on-chain read,
  see `docs/sources.md`). Tokens named or ticketed "USDC" with another mint never count toward C.
- C that was not read is unknown, never 0. If R = 0 at observation time, CashRun says the target
  is held at that moment and skips quoting; this is not a payment or execution.
- Target condition: **L ≥ R**. Q ≥ R with L < R does **not** pass. Missing or ambiguous L, or a
  response whose mint, amount or swap mode differs from the request, is insufficient/invalid data.
- Price condition: **g_minimum ≤ G**. If p_i or p_USDC is null, ≤ 0, of unknown unit or for an
  unknown mint, the price condition is **unknown**. USDC is never assumed to be 1 USD. Negative
  gaps are kept as they are.
- The gap is versus CoinGecko reference data; it is not Jupiter slippage, price impact or a pure
  liquidity cost (fees, venue differences and timing are mixed in).
- Fees: what `outAmount` / `otherAmountThreshold` already include is confirmed from the docs and
  real responses before L is trusted; the same swap fee is never deducted twice. SOL-denominated
  costs (network fee, priority fee, rent, payer) are separate items; unknown is unknown, never 0.

## 5. Decision layers and overall state

Each candidate holds three layers, each condition `pass | fail | unknown` with a reason:

| Layer | Contents |
|---|---|
| Holding conditions | identity (network + mint), supported attributes, balance, keep amount, max share/amount |
| Quote conditions | request/response match, L ≥ R, g_minimum ≤ G |
| Evidence & execution limits | times, coverage, price units, fee inclusion, unverified execution conditions |

Overall state: `excluded` · `needs-refresh` · `insufficient-data` · `does-not-meet` ·
`meets-quote-conditions` (never "will execute"). Every asset shows the amounts actually checked;
a finite check is never presented as proof that nothing works or as the best possible sale.

## 6. Acceptance criteria (testable)

Phase 2 freezes these as fixtures and expected results before the first evaluation run.

- **AC1 identity**: a token with symbol USDC but another mint, or another network, is never added to C (N01).
- **AC2 precision**: raw amounts above 2^53 keep exact value; q never exceeds q_max by even 1 smallest unit (N02).
- **AC3 unsupported attributes**: Token-2022 scaled amount / transfer fee / hook tokens, frozen
  accounts, NFTs, LP shares and similar are not treated as normal SPL and cannot pass (N03).
- **AC4 target held**: T ≤ C (confirmed) skips quoting; C unread never yields "target reached" (N04).
- **AC5 holding rules**: kept assets get no quote request; amounts violating H, f or A never pass (N05).
- **AC6 minimum output**: with R = 375, Q = 380, L = 374 → target not met; L missing → insufficient data (N06).
- **AC7 price gap**: q = 4, p_i = 100, p_USDC = 1: L = 376 → g_minimum = 6% fails G = 5.5%;
  L = 378 → g_minimum = 5.5% passes G = 5.5%; p_USDC = null → unknown (N07, synthetic).
- **AC8 fees**: no double deduction; unknown SOL costs shown as unknown, never as "all-in" (N08).
- **AC9 failures**: no route, timeout, 429 and price null are distinct reasons with a recovery action (N09).
- **AC10 freshness**: stale quotes and late responses after an input change cannot show as passing;
  refresh recomputes R, q_max and gaps and invalidates an amount above the new q_max (N10).
- **AC11 coverage**: partial pagination, duplicate accounts and native SOL vs wSOL keep correct
  sums and never claim "all holdings" (N11).
- **AC12 independence**: options are independent single-token alternatives, never summed, never
  called globally optimal (N12).
- **AC13 main path**: from the first screen to "Refresh this quote" works on recorded snapshots
  without keys, and on live data with keys; the UI and README label which mode is shown.
- **AC14 honesty**: no Execute / Swap / Pay buttons; no fixture presented as a live success.
- **AC15 accessibility**: WCAG 2.2 AA target checks at 320 / 390 / 768 / 1440 px and 200% zoom.

## 7. Supported scope (first build)

- Solana mainnet, read-only. Assets identified by network + mint (native SOL by an explicit asset kind).
- First live path: classic SPL tokens whose amount basis and attributes are verified.
- Native SOL and wSOL are separate balances; native SOL may be excluded from candidates until a
  reserve rule is implemented and verified.
- Up to 3 assets × 3 amounts (≤ 9 quote requests per comparison); 5 assets only after measurement.

## 8. Out of scope

Automatic trading; building, signing or sending swaps; private keys; wallet connection; token
issuance; custom smart contracts; multi-asset sale plans or optimal sale order; claims of global
optimality; other chains; price or runway forecasts; tax or accounting; full DAO treasury
management. AI chat or agents, login, persistent DB, notifications and subscriptions are not
required for the core. Decisions are computed by deterministic code.

## 9. Constraints

- Deadline: 15 Dec 2026, 23:59 UTC = 2026-12-16 08:59 JST (see `docs/rules.md`).
- CoinGecko complimentary Analyst access ends 31 Dec 2026; the demo must state what happens after.
- Rate limits: CoinGecko Analyst 500 RPM / 500k calls (listing); Jupiter keyless 0.5 req/s,
  free key 1 req/s, per organisation (docs). One shared server-side queue.
- No secrets in code, URLs, fixtures, logs, client bundles or video. `.env.example` has names only.
- No wallet history persisted; public-address results are not turned into public fixtures.
- Proposed stack (decided in Phase 2): TypeScript + React with same-project server routes (e.g. Next.js).

## 10. Open questions carried to Phase 2

See `docs/status.md` § Open items. The main ones: which CoinGecko price endpoint provides p_i and
p_USDC with a usable timestamp; whether Jupiter `outAmount` is net of the platform fee; the quote
validity period for non-RFQ routes; the Solana RPC provider; Jupiter key tier.
