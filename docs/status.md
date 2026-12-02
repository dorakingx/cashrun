# CashRun — status

Code: `cashrun` · Updated: 2026-12-02 (UI v4.2) JST · Phase: **Phases 2–5 running automatically (owner: "全て自動で実行して")**

## Where things are

| Track | State |
|---|---|
| Production | App built (Next.js 15.5): domain, adapters, shared queue, API routes, recorded sample, picture-first UI. UI quality loop running. |
| Quality checks | vitest 97/97, Playwright 32/32 (desktop + Pixel 7, axe, widths, honesty checks), V1 5/5, independent review fixed |
| GitHub sync | **public** `dorakingx/cashrun` (owner approved 2026-12-02, D4 A), pushed and verified. Note: commit 9b93c16 briefly contained ~34 MB of intermediate video (no secrets); untracked in b44114d, still in history |
| Publishing / deploy | https://cashrun.vercel.app (Vercel Hobby, owner approved D5 A, 2026-12-02); pushes to `main` redeploy production |
| Submission | submitted by the owner on Superteam Earn, 2026-12-02 (form filled by Claude; text in docs/submission-form.md) |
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
| D1 (decided A) | Create GitHub repo | rules need a public repo at submission; commits are local only now | A: private `dorakingx/cashrun` now, push each phase · B: local only until Build | A | human |
| D2 (decided: keyless until a key exists) | Jupiter key tier | 9 quotes take ≥ 18 s keyless vs ≥ 9 s with a free key; quotes age while waiting | A: free key (human creates it, stores in Keychain) · B: keyless only | A | human |
| H1 (done) | Store CoinGecko key in Keychain | needed for any live CoinGecko request in Phase 3 | service `COINGECKO_API_KEY`, account = macOS user | — | human action |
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

## Pending owner decisions before anything public

| ID | Decision |
|---|---|
| P1 (done) | Repo made public 2026-12-02, history as is (D4 A) |
| P2 (done) | Deployed to https://cashrun.vercel.app; key set by the owner as a sensitive Vercel env var; Analyst access ends 31 Dec 2026 |
| P3 (done) | Narration: Gemini TTS AI voice (owner decision D6, 2026-12-02; default for future demo videos); disclosed |
| P4 (done) | Video public on YouTube: https://youtu.be/D2NpHgKo63o (English caption track, AI narration disclosed; checks: no issues) |
| P5 (done) | Submitted on Superteam Earn 2026-12-02 by the owner |

## Change log

- 2026-12-02 Phase 1: environment checked, official pages re-read (no conflict with the
  handover; new details: Analyst 500k calls/500 RPM, attribution wording, excluded-countries
  list), API docs summarised, canonical USDC mint verified on-chain, SPEC drafted.
- 2026-12-02 Phases 2–3: design frozen (926f202), live probes, app built, sample recorded (Analyst key), tests.
- 2026-12-02 Phase 4: independent review (12 findings) fixed; V1/V3 done; UI redesigned picture-first after owner request; skill updated (key dialog, UI/UX rules, UI quality loop).
- 2026-12-02 UI loop iterations 11–13 (v4.0→v4.2): goal ring, honest fit preview, dots never cross the needed line, Recorded snapshot label always shown; AI-critic lower-of-two mean 2.78 → 3.22 (stop rule ≥4.5 not met; plateau rule added to the skill).
