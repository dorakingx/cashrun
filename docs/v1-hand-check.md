# V1 — Correctness against an independent hand calculation

Run 2026-12-02 (JST) on `fixtures/sample/recording.json` (recorded 06:46–06:47 UTC with the CoinGecko
Analyst key; **synthetic wallet**). Independent implementation: `scripts/v1_hand_check.py` (Python `decimal`,
written separately from the TypeScript domain). App side: `scripts/app-decisions.ts`.
Command: `npx tsx scripts/app-decisions.ts | python3 -I scripts/v1_hand_check.py`

Settings: T = 500 USDC, max share 50 %, G = 2 %, slippage 50 bps. C = 125 USDC, R = 375 USDC,
p_USDC = 0.999552 (CoinGecko). Amounts: q at G/2, q at G, q_max. RFQ quotes that return 0 bps are held to
the requested 50 bps (L_eff = floor(Q × 0.995)).

| token | amount (raw) | hand: decision | hand: g_min | app: decision | app: g_min | match |
|---|---|---|---|---|---|---|
| JUP | 1570026547 | meets | 0.006543 | meets | 0.006543 | yes |
| JUP | 1586047226 | meets | 0.006542 | meets | 0.006542 | yes |
| JUP | 2000000000 | meets | 0.006544 | meets | 0.006544 | yes |
| JTO | 150000000000 | does-not-meet | 0.010396 | does-not-meet | 0.010396 | yes |
| wSOL | 750000000 | does-not-meet | 0.005820 | does-not-meet | 0.005820 | yes |
| BONK | 1500000000000 | does-not-meet | 0.005640 | not compared | — | expected difference |

Result: **5 / 5 compared rows match**. BONK is not compared by the app (cap of 3 tokens per run, highest
reference value first; BONK is 4th); the hand script does not apply that cap.

History: the first V1 run (06:11 recording, old amount rule) also matched 5/5; the amount rule and the RFQ
slippage rule were changed after the independent review (see docs/status.md).
