# CashRun — status

Code: `cashrun` · Updated: 2026-12-02 14:50 JST · Phase: **1 Brief & official rules — awaiting review**

## Where things are

| Track | State |
|---|---|
| Production | Phase 1 docs written (SPEC.md, docs/rules.md, docs/sources.md, this file). No app code. |
| Quality checks | none yet (nothing to test) |
| GitHub sync | **not done** — local repository only; no GitHub repo exists for `cashrun` (checked `dorakingx/cashrun`: absent) |
| Publishing / deploy | not done, not approved |
| Submission | not done, not approved |
| Dashboard | App Studio hub, project `cashrun` |

## Environment found (2026-12-02)

- No existing CashRun project under the Developer/App root or the App Studio registry; new
  local repository created at `Developer/App/cashrun` (branch `main`).
- CoinGecko: organiser email with the hackathon Analyst key arrived 2026-12-02 04:59 UTC.
  The key is **not** in the macOS Keychain yet (no item `COINGECKO_API_KEY`). The key was not
  opened or copied by the agent.
- Jupiter: no key in Keychain → keyless (0.5 req/s) unless the human creates a free key.
- Solana RPC: no provider key in Keychain; public mainnet RPC answered a read (`getAccountInfo`).
- Gemini: a `GEMINI_API_KEY` Keychain item exists (only relevant in Phase 5; value not read).
- Toolchain: Node v20.18.0, npm 10.8.2.

## Open items

| ID | Item | Why it matters | Options | Recommendation | Waiting for |
|---|---|---|---|---|---|
| D1 | Create GitHub repo | rules need a public repo at submission; commits are local only now | A: private `dorakingx/cashrun` now, push each phase · B: local only until Build | A | human |
| D2 | Jupiter key tier | 9 quotes take ≥ 18 s keyless vs ≥ 9 s with a free key; quotes age while waiting | A: free key (human creates it, stores in Keychain) · B: keyless only | A | human |
| H1 | Store CoinGecko key in Keychain | needed for any live CoinGecko request in Phase 3 | service `COINGECKO_API_KEY`, account = macOS user | — | human action |
| U1 | AI voice / AI use rules | not stated; Phase 5 narration | ask organisers (needs approval) or record own voice | decide in Phase 5 | later |
| U2 | Excluded-countries list | eligibility | read the linked CoinGecko list | check in Phase 2 | agent |
| U3 | Repo public timing, edits after submit, other hackathons, IP | not stated | — | keep listed; re-check before submission | later |
| T1 | Price source for p_i / p_USDC | wallet `price_usd` has no timestamp; on-chain price has `last_trade_timestamp`; aggregated price has `last_updated_at` | choose in Phase 2 with a live comparison in Phase 3 | Phase 2 design |
| T2 | Is `outAmount` net of the platform fee? | decides whether L can be trusted (N08) | confirm with docs + real responses in Phase 3 | Phase 3 first step |
| T3 | Quote validity for non-RFQ routes | freshness rule | internal 30 s rule until evidence says otherwise | Phase 2 |
| T4 | Token attributes (Token-2022, frozen) | wallet API does not return them | verify via Solana RPC per candidate | Phase 2 |
| T5 | Stack | Next.js-style TS + React with server routes is the default proposal | confirm in Phase 2 | Phase 2 |

## Schedule (plan, JST)

12/2–3 Phase 1–2 · 12/4–7 Build · 12/8–10 QA · 12/11–13 demo & docs · 12/14 submittable ·
12/15 buffer · official deadline 2026-12-16 08:59 JST.

## Not done in Phase 1

App code, API contracts file, live API calls to CoinGecko/Jupiter, user tests, video, repo
creation, push, deploy, submission, questions to organisers.

## Change log

- 2026-12-02 Phase 1: environment checked, official pages re-read (no conflict with the
  handover; new details: Analyst 500k calls/500 RPM, attribution wording, excluded-countries
  list), API docs summarised, canonical USDC mint verified on-chain, SPEC drafted.
