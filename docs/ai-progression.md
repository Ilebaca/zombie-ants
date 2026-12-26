# Campaign AI and loadout power

Regular matchmaking scales the opponent's equipment with the player's and its judgement with
the chapter. Chapter 50 is the upper bound; chapters outside 1–50 are clamped. Tutorials retain their script.
Existing matches keep their saved equipment.

## It learns as the player does

Asked for directly: *"AI opponent needs to gradually be better, should mimic player
progression rather than always being great at the game. It would crash new players and
they would leave."* `ai/policy.ts` is all of it.

- **Chapter 1 is the Normal player**, exactly. An earlier version interpolated the whole
  search from nothing and threw its best move away on purpose; it was "too dumb on
  chapter 1", and neither is coming back.
- **The values of ground, troops and the nest** move from Normal's to the measured best
  ones by chapter 20.
- **Chapter 6: it looks out for its nest** (`answers`, search.ts): an army that could
  break in within two turns is taken, cut off, blocked or outnumbered while there is
  time. It used to notice one only next door. Against somebody who only rushes the nest
  that took it from 39% to 55%.
- **Chapter 9: it plans an attack** two turns ahead, three from chapter 15 (`siege.ts`),
  and only one that everything they could bring home would not stop.
- **Chapters 22 and 32: it thinks further ahead**, three moves and then four.

Measured with `tools/styles.ts` (same colony and equipment on both sides): chapter 20
beats chapter 1 about 55 to 60% of the time, chapter 25 beats 18 about 64%.

**Four styles** (`PlayStyle`), drawn from the match's seed: a raider that goes for the
nest, a keeper that guards its own, a hunter that wants the Hive and a grower that wants
ground. A leaning, not a strength: each scored 45 to 50% against no style at all. The
player is never told; it is there to make opponents feel like different people.

Named Easy/Normal/Hard/Impossible policies remain compatibility and benchmark controls,
and the tutorial plays Easy.

From chapter to chapter it also learns that the Hive's ground swallows whoever is still on
it when the surge ends, and walks off in time. A hunter sets out for her two turns away.

## Equipment like the player's own

Asked for directly: *"Enemy AI should have close to my power level. They should be having
traits similar to mine but also random… upgrades for species and for anthill just like me."*
`campaignOpponent` (platform/campaign-ai.ts) builds each one around the player it meets:

- **It starts from what the player has**: research, each room and each trait within one step
  either way, and the traits' kinds mostly at random. Rarities stop at what a chapter is
  likely to have found, or the player's own best if that is rarer.
- **Then a little more of this and less of that** until it has EARNED what was drawn for it:
  60 to 90% of the power the player's upgrades are worth in chapter 1, 90 to 110% by 50.
- **The totals are never forced level.** The colonies start at different power (Army 961,
  Leafcutter 1,056) and win equally often, so an Army Ant brought up to the player's total was
  given more than the player had: a simulated chapter 10 player won 4 of 25 against those.
  Matched on what is earned, it scores what it does against its own upgrades (27% and 27% in
  chapter 10, 45% and 49% in chapter 4; the simulation's Fire Ant is a poor one).
- A player with nothing meets somebody with nothing.
- It is drawn from who the opponent IS (`App.computer`), so the power shown while searching is
  the power played with, and the next opponent has other things.
- It owns nothing a player could not, and is rated on exactly what it plays with.

There used to be a chapter schedule, cut back until it fitted under a ceiling of 65% of what
the player had earned. A player on 1,264 met a Carpenter with nothing at all.

Who is fielded is random (`fieldOdds`, platform/matchmaking.ts). Chapters 1-5 use the three
starting colonies evenly. From 6 the rare and exceptional ones join, about a third of the
time together, and by 16 all seven are even. Never the same colony twice running. Cosmetics
and wallet balances do not determine strength.

## Universal loadout power, version 2

`engine/combatPower(species, mods)` is shared by player display and opponent
configuration. `ProfileStore.powerFor` obtains the same active modifiers used
in combat: selected species research, combat chambers and both equipped trait
benches. Unequipped inventory and closed slots do not count.

The score is the rounded sum of five weighted components:

| Component | Basis |
| --- | --- |
| Attack | 300 × species attack × research multiplier × capped attack traits |
| Defence | 250 × (species defence × research multiplier × capped defence traits + nest defence contribution + gland contribution) |
| Economy | 300 × reference income / 12 |
| Ability | 100 × ability-kind estimate × research recovery × 6 / expected cooldown |
| Opening | 50 × starting troops including Royal Chamber / 22 |

The reference economy is one nest, four ordinary producers and two resource
producers; cultivation and brood affect it. Nest defence
uses the engine's actual rounded bonus, scaled by 30; gland contributes 0.01 per
level. Ability-kind estimates range from 1.05 to 1.12 and the cooldown estimate
includes capped trait luck and the level-based recovery chance.

This is a transparent **equipment estimate**, not player skill, a hidden rating,
or a win-probability prediction. Position, map, ability timing, tactical choices
and species matchups still matter. Species price/rarity, colony size, XP,
currencies, stored units, Granary, avatars and skins contribute no points.
Incrementing an active legal upgrade never lowers the score. Component values
remain available to developers for explaining and tuning the total.

Changing weights requires incrementing POWER_VERSION and documenting the new
reference. Never use a historical score instead of the saved combat modifiers.

## Match persistence

`MatchSetup.aiControl` stores version, chapter and skill alongside actual
equipment. The `skill` figure is now descriptive only — it records what the match
was opened with and no longer decides how the opponent plays (see above). Worker and inline fallback receive the same control. Suspension and
resume retain the entire setup, so later upgrades or a new chapter cannot change
an interrupted opponent. Old records without aiControl use their saved named
difficulty. Replays consume recorded legal moves, not new AI decisions.

## Verification and tuning

The automated suite covers progression and trait legality across all 50 chapters
and all species, score monotonicity and exclusions, legal reproducible turns,
worker fallback and saved-match preservation.

Note that the balance tool's reference-player skill sweep below describes the
PLAYER side of each pairing; the opponent's own policy is Normal throughout.

Run `npx tsx tools/chapter-balance.ts 1` to audit chapters 1–5; repeat with
6, 11, …, 46 for all chapters. Each chapter has two seeded species pairings,
played with player sides swapped: 200 campaign games total. Reference-player
skill rises from 0.12 to 0.92 and gear follows the baseline schedule. Separate
equal-equipment skill comparisons and equal-skill gear comparisons add 20 games.
Every action is replayed and the final snapshots must agree.

By default the harness uses the shipped wall-clock and node limits, as a real worker
does. Thinking time and the deepest completed search can vary with hardware and runner
load; paired sides reduce first-move bias but do not remove timing variance. Add
`--nodes` to disable the clock for repeatable full-node diagnostics; this upper-bound
mode can take substantially longer and is not a phone-performance measurement.
`npx tsx tools/skill-balance.ts 0` through `9` add ten equal-equipment, paired-side
skill comparisons through 160 rounds, recording force-delivery diagnostics: 230 games
in the complete audit.
An unfinished game at 80 rounds is reported as a draw (half a point), never
adjudicated as a fabricated win. Small per-chapter samples are diagnostic, not
statistical proof of an exact difficulty ordering or human win rate.

Human ability cannot be inferred from chapter alone. Live balance should monitor
win rate by chapter and loadout-power band, repeat attempts, match duration and
abandonment before changing the curve. Avoid tuning one isolated chapter from
four simulated games, and retain the opening policy in match records when tuning.

## Release validation

The release audit uses the shipped worker budgets and legal engine moves. Its
extended equal-equipment skill comparison produced 7 wins, 3 cutoff draws and
0 losses for the chapter-50 policy against chapter 1 across five species with
sides swapped. This isolates a substantial tactical difference without research,
chambers or traits. A cutoff draw is not treated as a victory.

The full automated suite passes 1,863 tests across 120 files. Browser checks at
320 px and 390 px cover matching power displays, live upgrade and trait refresh, automatic
difficulty, worker replies, chapter-one neutral equipment, chapter-50 loadout
adjustment and preserved controls/modifiers after resuming against a changed
profile. Sample worker replies ranged from 2–12 ms for chapter 1 to about 210 ms
for chapter 50; these are desktop samples, not mobile-device latency guarantees.

The [recorded release audit](ai-balance-report.json) retains all 50 chapter summaries.
Of 200 campaign games, 44 ended in reference-player wins, 16 in opponent wins and
140 were unfinished at the 80-round cutoff. The reference policy is a synthetic
player whose skill rises from 0.12 to 0.92; these are not human win rates.
Late chapter bands remained competitive in this model, with reference-player
points around 54–55% including half-points for draws. The short per-chapter
sample and high cutoff count limit pacing conclusions; human telemetry is still
needed to calibrate actual completion times and win rates. No exact human
difficulty claim follows from these results.

## Shared tile output (power version 2)

Ordinary producing tiles add 1 troop per turn for every colony. Nests add 2 and
resource producers add 3 before shared upgrades and the Hive bonus. Species have
no production attribute. Power's reference-income term is now
`300 * (12 + 2 * cultivation + brood) / 12` for every species. The old release
audit is historical and does not describe this corrected balance.

New match records store rules version 2. Archived records retain their recorded
arithmetic. Resuming a pre-v2 fight reconstructs its position and records a rule
transition at the resume boundary; all subsequent production uses shared output.
This preserves the board, moves and replay without keeping old rates in live play.
