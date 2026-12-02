# UI quality loop — iterations (scores from an independent AI reviewer; no real-user test yet)

Rubric: App Studio `references/ui-quality-loop.md` (Q1–Q9). Stop rule: every criterion ≥ 4 and mean ≥ 4.5 in
two consecutive independent critiques. Screenshots: `artifacts/ui/iter-N/` (real production build, sample mode).

| Iter | Version | Q1 | Q2 | Q3 | Q4 | Q5 | Q6 | Q7 | Q8 | Q9 | Mean | Main defects → changes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | v2 cards + sell tracks (9b93c16) | 2 | 2 | 2 | 2 | 3 | 2 | 3 | 2 | 2 | 2.2 | no single answer; text-heavy cards; detail far down on phones; unknown drawn solid → v3: answer row, swap card, proceeds bars, rules sheet, bottom sheet |
| 1 | v3 first pass | 3 | 2 | 3 | 2 | 3 | 2 | 3 | 2 | 2 | 2.4 | answer shown 3×; stale state reads "impossible"; badge dots collide; ~9 type sizes; no selection cue → v3.1 (below) |
| 2 | v3.1 one answer surface (2ac43a2) | 3 | 3 | 3 | 3 | 4 | 3 | 3 | 2 | 3 | 3.0 | bar markers labelled in tokens on a USDC axis; 3 refresh controls; goal shown 4 ways; mobile sheet/dialog overlaps; column jumps; stale reused can't-tell purple → v3.2 |
| 3 | v3.2 (b308f84) | 3 | 2 | 3 | 2 | 3 | 3 | 3 | 2 | 3 | 2.67 | panel can show a sale that the row no longer proposes (after refresh); sheet covers list on phones; tick label on marker; two Refresh buttons; stale icon = action icon; dark-mode glyph contrast. Note: score fell vs iter 2 — different reviewer, partly variance; defects listed were real → v3.3 |
| 4 | v3.3 (3246bb5) — critic A | 4 | 3 | 3 | 3 | 4 | 3 | 3 | 3 | 3 | 3.22 | stale state empties rows; tick hidden under markers; status twice per row; 7 type sizes; phone has no way forward when none work |
| 4 | v3.3 — critic B (2-critic rule) | 3 | 3 | 3 | 3 | 3 | 3 | 2 | 3 | 3 | 2.89 | same + low-contrast labels in stale state, left-aligned grabber, kept token sorted first → v3.4 (lower of the two per criterion: mean 2.89) |
| 5 | v3.4 (bb6140c) — critic B (fintech specialist) | 3 | 2 | 3 | 3 | 3 | 2 | 3 | 2 | 2 | 2.56 | refresh state: selection disappears and banner contradicts row; can't-tell row mixes ✕ and ?; peek overlaps footer/attribution; attribution and disclaimer duplicated |
| 5 | v3.4 — critic A | 4 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3.11 | five words for pass; reason contradictions after refresh; peek covers rows/credit; rules dialog applies live before Apply. Lower-of-two mean: 2.56 → v3.5 |
| 6 | v3.5 (f36d103) — critic A | 3 | 3 | 3 | 3 | 2 | 3 | 3 | 2 | 3 | 2.78 | 07 heading said "No token covers it" while JUP is unknown with ≥479 (honesty bug); 08 row "Almost" vs panel "Over max"; panel too dense; letter avatars collide |
| 6 | v3.5 — critic B | 3 | 3 | 3 | 3 | 4 | 3 | 3 | 3 | 3 | 3.11 | same contradictions; markers < 24 px; freshness row wraps. Lower-of-two mean: 2.78 → v3.6 |
| 7 | v3.6 (94bbe16) — critic B | 4 | 3 | 3 | 3 | 4 | 3 | 3 | 3 | 3 | 3.22 | chips green under non-pass verdicts; needed line hidden by markers; goal bar rescales; lock icon overloaded; mobile rules modal |
| 7 | v3.6 — critic A | 4 | 3 | 3 | 3 | 4 | 3 | 3 | 3 | 3 | 3.22 | mixed vocabulary (Can't tell/Can't confirm, Over max/Over your rules); lock icon for 4 meanings; fill ends at displaced marker; stale not applied on every surface. Lower-of-two mean: 3.22 (best so far) → v3.7 |
| 8 | v3.7 (b3dbefd) — critic A | 4 | 3 | 4 | 3 | 4 | 3 | 3 | 3 | 3 | 3.33 | marker labels collide; panel says Over max 4×; 'quote not refreshed' next to Refresh; stale and over-max share amber; false precision on main surface |
| 8 | v3.7 — critic B | 4 | 3 | 3 | 3 | 4 | 3 | 3 | 3 | 3 | 3.22 | stacked marker covers value label; row heights vary 73–94 px; 3–4 clocks per stale row; can't-tell summary bar reads as win. Lower-of-two mean: 3.22 → v3.8 |
| 9 | v3.8 (f242dc7) — critic A | 4 | 3 | 3 | 3 | 4 | 3 | 3 | 2 | 3 | 3.11 | stacked marker strikes through the selected label (regression from stacking); needed line only above the list; 3-line over-max button; ring label meaningless |
| 9 | v3.8 — critic B | 4 | 3 | 3 | 3 | 4 | 3 | 3 | 2 | 3 | 3.11 | same; grey ✕ marker matches no state; peek strip covers rows in full-page captures. Lower-of-two mean: 3.11 → v3.9 |
| 10 | v3.9 (4990c1c) — critic B | 4 | 3 | 3 | 3 | 4 | 3 | 3 | 3 | 3 | 3.22 | dots above bar collide with needed line; hollow red ring unexplained; phone header wraps; over-max panel lacks chips/freshness and a preview; top bar loses the pick in stale/over-max |
| 10 | v3.9 — critic A | 4 | 4 | 4 | 3 | 4 | 3 | 3 | 3 | 3 | 3.56 | nearby dot lifted off the track; over-max panel lacks preview and quote row; '≈322 short' should be '≤'; phone header wraps. Lower-of-two mean: 3.22 → v4.0 |
| 11 | v4.0 (90d0808) — critic A | 3 | 3 | 3 | 3 | 3 | 2 | 3 | 2 | 3 | 2.78 | needed line hidden under the selected marker; loading rows jump to result height; clock icon reused for Checking; '≤ short' wording; red dot on can't-tell track |
| 11 | v4.0 — critic B | 4 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3.11 | Fit-to-max preview ≥359 vs 360 needed with no flag; phone strip hides CoinGecko credit; summary bar and rows use different target scales; panel repeats ≈/fee/read-only; over-max shows 'Quote old' with fresh quote. Lower-of-two mean: 2.78 → v4.1 |
