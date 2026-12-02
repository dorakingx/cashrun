# Submission — Long Tail · Trading & Financial Markets (SUBMITTED by the owner, 2026-12-02)

Status: draft. Nothing has been submitted or uploaded. The repo is public and the demo is deployed (owner approved 2026-12-02). Every other external step (uploading the video, submitting on Superteam Earn) waits for the owner's explicit OK.
Deadline: 15 December 2026, 23:59 UTC = 2026-12-16 08:59 JST.

| Field | Draft |
|---|---|
| Project name | CashRun |
| One-liner | Compare token sales that would bring your total USDC to a target — with the reason each option qualifies, fails, or can't be judged. Read-only. |
| Live app / demo | https://cashrun.vercel.app (deployed 2026-12-02, owner approved; CoinGecko Analyst key as a server-side secret) |
| GitHub (public) | https://github.com/dorakingx/cashrun — public since 2026-12-02 (owner approved) |
| Demo video (≤ 3 min) | https://youtu.be/D2NpHgKo63o — 2:49, public on YouTube (owner approved), English caption track, AI narration (Gemini TTS) disclosed |
| Track | Trading & Financial Markets (one project, one track) |

## Description (draft)

People paid in several Solana tokens often need USDC for a bill. Today they try amounts by hand in a swap UI,
check a price site and keep a spreadsheet. CashRun takes the total USDC target and your rules (keep this token,
sell at most half, accept at most a 2 % gap to the reference price) and shows each single-token option as a
picture: green dots where a quote meets your conditions, red where it falls short, a dashed "?" where data is
missing, and a clock when a quote is old.

**How CoinGecko is used:** reference prices (including USDC, never assumed to be $1) decide the price-gap check
on the minimum output, size the amounts checked, and choose which tokens are compared; the wallet endpoint
cross-checks holdings coverage. Without CoinGecko no option can be confirmed and, in our sample, the smallest
qualifying sale is 21 % larger (docs/v3-coingecko.md).

**How Solana is used:** canonical USDC by mint, balances and token attributes via Solana RPC (Token-2022, frozen,
NFT-like and unverified tokens are excluded with reasons); quotes from Jupiter without a wallet, so no
transaction is ever built.

**Verification:** frozen evaluation cases (N01–N12), 97 unit tests, 32 end-to-end checks incl. accessibility and honesty guards,
an independent recomputation (5/5 match) and an independent adversarial review whose findings were fixed.
Sample mode uses a synthetic wallet with real recorded market data and is labelled as such.

Built during the hackathon (first commit 2 Dec 2026). Not financial advice.

## Exact text entered in the Superteam Earn form (2026-12-02)

| Form field | Entered |
|---|---|
| Link to Your Submission * | https://cashrun.vercel.app |
| Tweet Link | (empty) |
| Public GitHub repository * | https://github.com/dorakingx/cashrun |
| Demo video, up to 3 minutes * | https://youtu.be/D2NpHgKo63o |
| Project name and one-line pitch * | CashRun — compare single-token sales on Solana that would bring your total USDC to a target, with the reason each option qualifies, falls short, or can't be judged. Read-only: no wallet connection, no signing. |
| What role does Coingecko API play in your project? * | CoinGecko prices decide every verdict. Reference prices for each token and for USDC (never assumed to be $1) set the price-gap check on the guaranteed minimum output, size the sale amounts that are quoted, and choose which tokens are compared. The wallet endpoint cross-checks holdings coverage. Prices carry their source time and go stale after 120 s; a missing price is shown as "can't tell", never as a pass. Without CoinGecko no option can be confirmed, and in our sample the smallest qualifying sale is 21% larger (docs/v3-coingecko.md). Attribution is shown wherever the data appears. |
| How does your project use Solana? * | Solana on-chain data drives the inputs: the canonical USDC is identified by its mint, and balances, token accounts and token attributes are read via Solana RPC (Token-2022, frozen, NFT-like and unverified tokens are excluded with reasons; the largest single account caps the sale). Jupiter quotes for SPL token → USDC are requested without a wallet, so no transaction is ever built or signed. Works on mainnet data for any public address; a recorded snapshot is included for the demo. |
| Team members' X handles * | @dorakingxyz |
| Any feedback on building with Coingecko API? | (empty) |
| Anything Else? | (empty) |
| Confirmation checkbox | ticked by the owner |


Verification: the listing's submission counter went from 13 to 14 right after the owner's Submit. Superteam Earn does not show hackathon entries on the profile, so this is not an independent confirmation of the entry itself.
