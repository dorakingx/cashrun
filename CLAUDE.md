# CashRun — working notes for agents

Read `SPEC.md`, `docs/status.md`, `docs/api-contracts.md`, `docs/evaluation.md` first.

## Commands
- `npm run dev` — dev server (keys from Keychain via `scripts/dev-with-keychain.sh`, optional)
- `npm run lint` · `npm run typecheck` · `npm run test` · `npm run build` · `npm run e2e`
- `npm run smoke:live` — small real reads (RPC, CoinGecko, Jupiter); writes a RunRecord summary

## FROZEN until results (22 Dec 2026)
- The entry is submitted. Do not push to `main` (every push redeploys https://cashrun.vercel.app) and do
  not change Vercel, the repo visibility or the YouTube video. Daily read-only check: `scripts/healthcheck.sh`.
  Improvements go to a branch only, after the owner asks.

## Rules
- Decisions are computed only in `src/domain` (pure, deterministic). Raw amounts are BigInt;
  prices/ratios use decimal.js. Never convert raw amounts through JS Number.
- `fixtures/eval/cases.json` is frozen: never edit expectations to make a test pass.
- No keys in code, fixtures, logs, URLs or the client bundle. No wallet history committed.
- No swap execution, signing, `taker`, or Execute/Swap/Pay buttons.
- Label data as Live / Recorded snapshot / Synthetic everywhere it is shown.
