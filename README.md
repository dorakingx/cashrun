# CashRun

**Need USDC but paid in several Solana tokens? CashRun compares single-token partial sales that would
bring your _total_ USDC to a target while keeping what you want to keep — with the reason each option
qualifies, fails, or cannot be judged.** Read-only: no wallet connection, no signing, no swaps.

**Live demo: https://cashrun.vercel.app** — press "Try the sample" for a recorded snapshot (synthetic wallet, real
recorded market data), or paste any public Solana address for live CoinGecko prices and Jupiter quotes.
**Demo video: https://youtu.be/D2NpHgKo63o** (2:49, English captions; narration is an AI voice, Gemini TTS).

![Result: 375 USDC to go. JUP meets your rules (green ✓ markers past the 375 needed line); wSOL and JTO are too small; the panel shows You sell 1,570 JUP → You get ≥ 376.30 USDC, 39% · max 50%, −0.66% vs CoinGecko](docs/images/1-compare.png)

Built for **Long Tail — Trading & Financial Markets** (CoinGecko API × Superteam, 1–15 Dec 2026).
New project: first commit 2 Dec 2026; everything here was built during the hackathon.

## Who and why

Developers and contributors who receive rewards in several Solana tokens and must pay something in USDC.
Today that means trying amounts by hand in Jupiter, checking a price site, and keeping a spreadsheet of
"how much do I still need, how much may I sell, is this quote reasonable". CashRun takes the target and
your holding rules once and lays out every single-token option with its numbers and reasons.

## Quick start

```bash
npm ci
npm run build
npm start            # http://localhost:3210 — open "Open sample" (works without any key)
```

Live data for any public address also works without keys, but slowly (CoinGecko keyless allows one token
per request; Jupiter keyless 0.5 req/s). With keys (optional):

```bash
cp .env.example .env.local   # fill in values, or store them in the macOS Keychain:
bash scripts/save-key.sh COINGECKO_API_KEY     # opens a hidden-input dialog; key goes to the Keychain
npm run dev                                    # loads Keychain keys at start, never prints them
```

Node ≥ 20.9 (tested on 20.18). Tests: `npm run lint`, `npm run typecheck`, `npm test` (97 unit tests incl.
the frozen cases N01–N12 and review regressions), `npm run e2e` (32 Playwright checks on desktop + Pixel 7:
main path, rule change, missing price, refresh, staleness, honesty guards (no pass colour without a price, no dot
on the wrong side of the needed line), axe accessibility scan, a word/number count of the
result screen, widths 320/390/768/1440). Live smoke: `npm run smoke:live` (prints counts only).

## How it works (main path)

1. **Read** a public address (or the sample): canonical USDC, token accounts and mint attributes via Solana RPC.
2. **Target**: you enter the **total** USDC you want to hold. `Still needed R = max(0, T − C)` in USDC units.
3. **Rules** per token: keep all, minimum to keep, maximum share, optional maximum amount →
   `q_max = min(B − H, floor(B × f), A)`.
4. **Compare options**: up to 3 tokens (highest reference value first) × up to 3 amounts each are quoted:
   the amount that would just cover R at half your gap limit, at your gap limit, and your sell limit.
5. **Decide** per amount, three layers: holding rules · quote conditions (**L ≥ R** and **gap on L ≤ G**) ·
   evidence and limits. States: *Quote meets your conditions*, *No match among the checked amounts*,
   *Not enough data to assess*, *Needs a fresh quote*, *Excluded by your settings*.
6. **Refresh this quote** re-reads USDC, the token balance and the reference price, recomputes R and
   q_max, and re-quotes the same amount only if it still fits — otherwise it says why it no longer applies.

On screen it is a picture, not a table (patterns from Wise, Uniswap, Monzo and Apple's HIG; see
docs/ui-iterations.md):
- a **goal ring** (held + the selected sale toward the target) with the verdict in words next to it
  ("JUP covers it" · "can't tell" · "over your max" · "quote old") and the big "USDC to go";
- one **row per token**: its verdict as icon + 1–2 words (Covers it · Too small · Over max · Can't tell · Old quote ·
  Kept · Not checked) and a track of "USDC you get at least" with a dot per checked amount and one shared "needed" line
  (a dot is never drawn on the wrong side of that line — tested);
- the selected sale: verdict first, **You sell → You get** (minimum ≥, spare margin), two check chips
  (share vs your max · gap vs CoinGecko) and a freshness ring with Refresh; on phones a slim strip that expands into a sheet;
- rules behind one button (max sell %, max price gap, slippage, tokens to keep);
- exact values, sources, times and limits one tap away under "Details".
The UI went through 15 rounds of an independent two-critic loop (docs/ui-iterations.md): AI-reviewed mean 2.2 → 3.3
out of 5 (lower of two critics per criterion), then frozen; not user-tested.

![Rule change: with a 0.5 % max price gap, none work — JUP's row turns red with "gap over 0.5%"](docs/images/2-condition-change.png)

## How the CoinGecko API is used

| Data | Endpoint | What it decides |
|---|---|---|
| Reference prices p_i and **p_USDC** (with `last_updated_at`) | `/simple/token_price/solana` | the **gap vs reference price** on the minimum output (`g = 1 − L·p_USDC / (q·p_i)`), the first amount to check (sized to R), and which 3 tokens are compared (by reference value) |
| On-chain price fallback (Analyst key) | `/onchain/simple/networks/solana/token_price/…` | price for tokens without an aggregated price; shown as "fetch-time reference" (no source time) |
| Wallet holdings list (Analyst key) | `/onchain/wallets/{address}/balances?networks=solana` | coverage cross-check against RPC (e.g. "34 tokens, complete; 1 not seen by RPC"); RPC values decide |

A missing or zero price is never filled in: the price condition becomes *unknown* and the row is
*Not enough data*. USDC is priced like any token (the recording has p_USDC = 0.99959), never assumed 1.
Measured effect on the sample (docs/v3-coingecko.md): without CoinGecko no option can be confirmed, the
compared set changes, and the smallest qualifying JUP sale among checked amounts is 2,000 instead of
1,570.03 JUP (21 % fewer JUP sold with CoinGecko). For tokens that cannot reach the target it changes nothing.

![Missing price (removed on purpose): JUP could cover the target but has no reference price, so it is "Can't tell" — never a pass](docs/images/3-missing-price.png)

Price data by [CoinGecko](https://www.coingecko.com).

## How Solana is used

- Assets are identified by **network + mint**; native SOL and wSOL are separate. Canonical USDC is mint
  `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (6 decimals, classic Token program — checked against Circle's
  list and on-chain). Other tokens named "USDC" never count.
- Balances via `getTokenAccountsByOwner` (classic + Token-2022) and `getBalance`; attributes via
  `getMultipleAccounts` (decimals, program, extensions, supply). Frozen accounts, Token-2022 (transfer fee,
  hooks, scaled amounts…), NFT-like and unverified mints are listed with a reason and never treated as sellable.
- Slots are recorded; reads at different slots are never called one atomic snapshot.
- Quotes: Jupiter `GET /swap/v2/order` **without a taker**, so no transaction is ever built. Responses are
  checked against the request (mints, amount, ExactIn, integer amounts, L ≤ Q, no transaction).

## What the numbers mean (and don't)

- **Q** = Jupiter `outAmount` (expected), **L** = `otherAmountThreshold` (minimum). Live checks showed both are
  already net of Jupiter's fee on metis routes (10 bps here), so CashRun never deducts it again. RFQ quotes
  return 0 bps slippage (L = Q); CashRun still applies the slippage you set: L = min(L, Q × (1 − slippage)).
- **Gap vs reference price** is against CoinGecko, not Jupiter slippage or price impact. Negative gaps are kept.
- **SOL costs** (network, priority, rent) are not determined in quote-only mode and are never included.
- Only up to 3 amounts per token are checked: "no match" is not proof that no sale works, and options are
  independent alternatives — never added together, never "the best sale".
- A passing row is a quote condition at a time, not an executed trade or a guarantee.

![Refresh after a balance change: the picked amount is now over the 50 % max; the list is re-checked against the new balances](docs/images/4-refresh.png)

## Data modes

| Mode | What it is |
|---|---|
| **Live data** | real Solana RPC, CoinGecko and Jupiter calls for the address you enter |
| **Recorded snapshot · synthetic wallet** | real CoinGecko prices (Analyst key), Jupiter quotes and on-chain mint attributes recorded on 2 Dec 2026 06:46–06:48 UTC for a **made-up wallet**; freshness runs on a recording clock you can advance |
| **Recorded snapshot · injected missing price** | the same recording with JUP's price removed on purpose |

## Verification

- Frozen evaluation cases N01–N12 (`fixtures/eval/cases.json`, committed before the first run): all pass.
- V1: 5/5 compared rows match an independent Python recomputation (`docs/v1-hand-check.md`).
- Independent adversarial review (a separate agent, code + spec only): 0 false passes on bad data found;
  5 major / 7 minor issues (RFQ slippage, clock, live staleness, amount placement, refresh panel …), all fixed
  with regression tests (`tests/unit/review-fixes.test.ts`, `docs/api-contracts.md` §7).
- V3: CoinGecko contribution measured on the sample (`docs/v3-coingecko.md`).
- V2 (time saved vs manual) and human understanding: **not run** with real participants.
- Live smoke (2 Dec 2026, Analyst key): 60 holdings read, 3/3 prices with source times, quotes OK, 2.4 s.

## Limits and status

Single-token options only; ≤ 3 tokens × ≤ 3 amounts per run; native SOL and Token-2022 not sale candidates;
in-process rate queue (one server instance); keyless Jupiter is 0.5 req/s. The free CoinGecko Analyst
access ends 31 Dec 2026; after that the key returns auth errors (shown as "Not enough data"), so unset
`COINGECKO_API_KEY` to use the keyless endpoint; the recorded sample keeps working. Not financial advice.

## Project layout

`src/domain` (pure decision code) · `src/server` (adapters, shared queue, services) · `src/app/api` (routes) ·
`src/components` (UI) · `fixtures` (frozen cases, recording) · `docs` (spec, rules, contracts, checks).
See [SPEC.md](SPEC.md) and [docs/](docs).

## Licence and attribution

MIT. Price data by CoinGecko; quotes by Jupiter; balances via Solana RPC.
