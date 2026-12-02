# Official rules — Long Tail, Trading & Financial Markets track

Checked: 2026-12-02 ~14:40 JST (05:40 UTC), by fetching each page below (HTTP 200).
Quotes are short excerpts; the official pages decide. Re-check before submission.

## Sources

| # | Page | Checked | Notes |
|---|---|---|---|
| S1 | https://superteam.fun/earn/hackathon/long-tail | 2026-12-02 | landing page; FAQ answers not rendered in fetch |
| S2 | https://superteam.fun/earn/listing/long-tail-trading-and-financial-markets-with-coingecko-data/ | 2026-12-02 | track listing, full text read |
| S3 | https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data | 2026-12-02 | used to cross-check shared rules |
| S4 | https://tally.so/r/4arjxO | 2026-12-02 | API access form, page 1 of 4 only |
| S5 | https://faint-thicket-5vqq.here.now/index.html | 2026-12-02 | Builder Kit; demos render via JS |
| S7 | https://support.coingecko.com/hc/en-us/articles/51759637961881-Excluded-Countries-List | 2026-12-02 | Japan not listed |
| S8 | https://brand.coingecko.com/resources/attribution-guide | 2026-12-02 | attribution text/logo rules |
| S6 | Organiser email "Your Coingecko API key for the Long Tail hackathon", received 2026-12-02 04:59 UTC | 2026-12-02 | snippet only read; key not copied anywhere |

## Facts

| Item | Official text / fact | Source | Diff vs 2026-12-02 handover |
|---|---|---|---|
| Build window | "Build window 1–15 Dec"; Tally: "1–15 December 2026" | S1, S4, S5 | same |
| Submission deadline | "by 15 December 2026, 23:59 UTC" → **2026-12-16 08:59 JST** | S4 (also S1/S5 "before 15 Dec, 23:59 UTC") | same; S2 itself says only "before the deadline" |
| Free API claim deadline | "by 12 Dec, 23:59 UTC" → 2026-12-13 08:59 JST | S2, S3 | same; **already satisfied**: key email received (S6) |
| Free access ends | "Access ends on 31 Dec 2026" | S2, S4, S5 | same |
| Access level | Analyst plan, "500k calls, 500RPM", REST + WebSocket, no webhooks | S2, S4 | new detail (call budget) |
| Results | 22 Dec 2026 | S1, S2 | — |
| Prizes (this track) | 1st $3,000 / 2nd $2,000 / 3rd $1,250 USDC + 1-yr Lite plan; 4th–5th 1-yr Analyst plan (not cash) | S2 | — |
| CoinGecko | API data must be a core part; mere mention "not considered" | S2 | same |
| Solana | "Solana onchain data, or a user connects a Solana wallet, signs…" — onchain data alone qualifies; mainnet or devnet | S2 | confirms read-only design fits |
| Deliverables | live app/demo link; public GitHub repo; demo video "up to 3 minutes", viewable by link (YouTube, Loom or X); README | S2 | same |
| README | setup steps + `.env.example` (no real keys), "How Coingecko API is used", "How Solana is used", "two to four screenshots or GIFs" | S2 | same |
| Existing projects | only with a new, clearly separate feature built from 1 Dec, described in README | S2 | same (CashRun is new: first commit 2026-12-02) |
| Tracks | "One project, one track." | S2 | same |
| Eligibility | "Open to individuals and teams worldwide"; Superteam Earn terms + CoinGecko regional eligibility. Excluded-countries list (support.coingecko.com, checked 2026-12-02): Japan is **not** listed | S2, S7 | new |
| Disqualifiers | leaked keys or fabricated results; slides/mock-ups without a working build; Builder Kit recipe "with a new skin" | S2, S5 | same |
| Attribution | CoinGecko data attributed wherever shown, near the data. Guide text options incl. "Price data by CoinGecko" linking https://www.coingecko.com, and for on-chain data "On-chain data provided by GeckoTerminal"; no implied endorsement | S2, S5, S8 | new: exact wording |
| Key terms | key for own project only; no sharing, reselling, multiple keys or rate-limit workarounds | S2 | same |
| Judging | Usefulness · Coingecko data at work · Execution ("a judge can run it from the README") · Solana integration · Design and demo; track lens: "are the numbers right, and is the risk handled?" | S2 | same; **no weights stated** |

## Deadlines (original → JST)

| Deadline | Original | JST | Remaining at 2026-12-02 14:45 JST |
|---|---|---|---|
| Project submission | 15 December 2026, 23:59 UTC | 2026-12-16 08:59 | 13 d 18 h |
| Free API claim | 12 Dec, 23:59 UTC | 2026-12-13 08:59 | done (key issued) |
| Free API access end | 31 Dec 2026 (no time zone stated) | — | demo must degrade to recorded snapshots after this |

## Not stated on any page (do not assume either way)

- Judging weights or points.
- Team size limits.
- AI usage rules, AI-generated voice/narration, disclosure requirements.
- Video language, resolution, format beyond the three platforms, minimum length.
- IP / licence terms for submissions.
- When the repository must become public and whether it must stay public.
- Whether submissions can be edited after submitting.
- Whether the same project may also enter other hackathons.
- The landing-page FAQ answers (not rendered).

These are recorded as open items in `docs/status.md`; none is resolved by guessing. No question
is sent to the organisers without the human's approval.
