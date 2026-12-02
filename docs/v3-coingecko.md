# V3 — What CoinGecko data changes (Jupiter-only vs with CoinGecko)

Same synthetic wallet and settings as V1 (T = 500, C = 125, R = 375 USDC, max share 50 %, G = 2 %,
slippage 0.5 %). Both columns use quotes from the same recording (06:46 UTC), so the market moment is the same.
"Jupiter-only" = the same domain code with no reference prices (amounts fall back to ½·q_max and q_max; the
price-gap condition cannot be evaluated; ordering falls back to symbol).

| Question | With CoinGecko | Jupiter-only | Difference |
|---|---|---|---|
| Which 3 tokens are compared (cap 3) | JUP, wSOL, JTO (reference value $964.62, $108.42, $69.02) | BONK, JTO, JUP (alphabetical) | the set changes; with prices the smallest holding by value (BONK, $64.50) is left out |
| JUP amounts checked | 1,570.03 / 1,586.05 / 2,000 (sized to R and the gap limit) | 1,000 / 2,000 | targeted amounts |
| Smallest checked JUP sale whose minimum covers R | **1,570.03 JUP** (L 376.30 after slippage) | **2,000 JUP** (1,000 JUP → L 239.68 < 375) | Jupiter-only sells **429.97 JUP more** (≈ $103.69, 21 % fewer JUP with CoinGecko) |
| Can any row be confirmed ("meets")? | yes — 3 JUP rows (gap on L 0.65 % ≤ 2 %) | **no** — price gap unknown → "Not enough data" | the gap check needs a reference price |
| USDC price | 0.999552 used | none (never assumed 1) | small but explicit |
| JTO, wSOL, BONK | no match (minimum far below R) | no match / not enough data | **no practical difference** |

Summary: CoinGecko data change (1) which tokens are compared, (2) which amounts are checked — here the
smallest qualifying JUP sale is 21 % smaller — and (3) whether any row can be confirmed at all. For tokens
that cannot reach the target they change nothing. One synthetic example with finite checks; not a general
measurement.

## V2 — work comparison

Not run with real participants. Developer self-count on the sample: CashRun needs 3 actions (open, compare,
tap a dot) to see 5 checked amounts with reasons; the manual route needs one Jupiter quote per amount, a price
lookup per token and a spreadsheet for R, limits and gaps. A developer estimate, not a user study.
Human understanding check: **not-run**.
