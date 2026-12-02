# Evaluation plan (frozen 2026-12-02, before the first evaluation run)

Machine-readable cases: `fixtures/eval/cases.json`. Expected values were computed by hand
(below), not by the code under test. If a case is later found wrong, the original stays and a
dated note explains the change and its version.

## A. Numeric and state cases (N01–N12)

| ID | Case | Pass condition | Hand calculation / expectation |
|---|---|---|---|
| N01 | same symbol, other mint / other network | only canonical USDC counts toward C | C = 125.000000 USDC; the 1,000 "USDC" with another mint and the `eth` row are ignored |
| N02 | raw > 2^53, parsing, rounding | exact values; q never above q_max | floor(9007199254740993 × 0.5) = 4503599627370496; B−H with H = 1 → 9007199254740992; floor(10 × 0.333333) = 3; q0 = ceil(375×1/100×10^9) = 3750000000; ceil(1/3×10^6) = 333334; 375×0.9998/100×10^6 = 3749250; midpoint ceil((3750000+5000000)/2) = 4375000; exponent, comma, negative, NaN, empty, > 64 chars and too many decimals rejected |
| N03 | Token-2022 transfer fee / scaled UI amount, frozen, NFT-like, unverified mint | never treated as normal SPL | unsupported / unsupported / frozen (excluded from balance) / unsupported / unsupported; only verified classic SPL is supported |
| N04 | T = C, T < C, C unread | quoting skipped only on confirmed C | R = 0 → target held, 0 quotes; C unread → `usdc-unknown`, never "held" |
| N05 | keep, keep amount, share, amount cap | violations never pass; kept assets not quoted | H > B → input error; f ∉ [0,1] → input error; keep → q_max 0, excluded, 0 requests; min(800000, 500000, 300000) = 300000, q = 300001 → holding fail |
| N06 | Q ≥ R but L < R; L missing; L > Q | expected output alone never passes | L = 374 < R = 375 → target fail, g_min = 1 − 374/400 = 0.065; L missing → insufficient data; L > Q → invalid response |
| N07 | gap on minimum vs expected; missing USDC price | defined rule, no invented prices | L = 376: g_min = 0.06 > 0.055 → fail (g_exp = 0.05); L = 378: g_min = 0.055 ≤ 0.055 → meets; p_USDC null or p_i = 0 → price unknown; L = 410 vs 400 → g_min = −0.025 kept negative; G = 100% rejected |
| N08 | fee inclusion | no double deduction, unknown never 0 | fee inclusion unconfirmed → target unknown; with platformFee reported, L is used as given; SOL lamport costs partly unknown → never "all-in" |
| N09 | no route, timeout, 429, 5xx, auth, price null | distinct reasons, right retry policy | no-route ✗retry, rate-limited ✓, timeout ✓, upstream-error ✓, auth ✗, price-missing ✗ |
| N10 | stale data, late responses, refresh | old passes cannot survive | quote 31 s → stale; balance 29 s → fresh; price 121 s → stale; price source 11 min old → stale; refresh C 125 → 200 gives R = 300; B 10 → 6 with f = 0.5 gives q_max = 3 < q = 4 → invalidated |
| N11 | pagination, duplicates, SOL vs wSOL | correct sums and coverage | duplicate account counted once (1000); two accounts 1000 + 500 = 1500 (note: 2 accounts); native 2 SOL and wSOL 1 kept apart; native not a candidate; page 2 missing → all-holdings coverage partial, no "best of all holdings" |
| N12 | independent options | never summed or called optimal | no combined total on screen; any ordering states its axis |

Commands: `npm run test` (Vitest, all N cases) — must be 100% green before a build is called done.

## B. Value tests

| ID | Question | Method | Recorded as |
|---|---|---|---|
| V1 Correctness | Do CashRun's decisions match a hand table on the same data? | Take one recorded snapshot (`fixtures/sample`), compute R, q_max, g_min, decision per row by hand in `docs/v1-hand-check.md`, compare with the app's output | match / mismatch per row |
| V2 Work | Is CashRun faster or clearer than Jupiter UI + spreadsheet? | 4 tasks: (1) one asset, (2) three assets + keep rules, (3) a missing price, (4) re-quote after time passes. Count steps and time for both. | **Developer self-test only** unless a real participant takes part; human understanding check = `not-run` without participants |
| V3 CoinGecko contribution | Does CoinGecko data change decisions or explanations? | Same recorded snapshot, run the domain with prices removed (Jupiter-only) vs with prices; count rows whose state, amount set or reason changes | counts + examples, including "no difference" |

Live comparisons note the market time of each run; runs at different times are never presented
as the same economic conditions. Losses and ties are kept.

## C. Engineering checks

`npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`, `npm run e2e`
(Playwright on the production build in `sample` mode: main path, constraint change, refresh,
missing price, widths 320/390/768/1440, axe scan). Live smoke: `npm run smoke:live`
(small real reads; skipped and reported as not-run when the network or keys are unavailable).
