# Build tasks (each ends with a check that is actually run)

| # | Task | Check |
|---|---|---|
| 1 | Scaffold Next.js 15.5 + TS + Vitest + Playwright + lint | `npm run lint && npm run typecheck && npm run build` |
| 2 | Live smoke: RPC (USDC mint, verified mints), CoinGecko price (keyless/keyed), Jupiter order for 2–3 assets; confirm L/fee meaning | `npm run smoke:live` output saved (summary only) in `artifacts/runs/` |
| 3 | Domain: amounts, limits, amount set, gaps, assessment, freshness | `npm run test` — N01–N10 green |
| 4 | Adapters + queue (spacing, 1 retry, timeouts, cancel) | unit tests with recorded/injected responses (N09) |
| 5 | API routes with server-side validation and modes | route tests; invalid input rejected |
| 6 | Sample recording (real market data + synthetic wallet) | `fixtures/sample/*.json` labelled; replay test |
| 7 | UI: form, summary, constraints, comparison, evidence, chart, refresh | Playwright main path in sample mode |
| 8 | Coverage + N11/N12 behaviour in UI | Playwright + unit |
| 9 | Accessibility and widths | axe scan 0 serious/critical; 320/390/768/1440 screenshots |
| 10 | V1/V3 value checks | `docs/v1-hand-check.md`, `docs/v3-coingecko.md` |
