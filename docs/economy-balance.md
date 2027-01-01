# Economy balance — 12 November 2026

This tuning targets a free player who plays **three matches a day at a 50% win rate**.
Two matches a day is the lighter regular case; one and five matches are sensitivity checks.
These are projections of a declared routine, not measured retention or promised dates.

## Why the previous checks missed the problem

The old aggregate test omitted match mycelium, match XP and the daily gift, while paying
all three quests every day regardless of whether their goals were achievable. It also
counted the premium Demon Ant as a mycelium purchase and as a required free research sink.
Those errors hid how quickly ordinary players could finish the permanent upgrades.

The new model uses the actual ProfileStore reward, claim and purchase methods. Under the
routine below, old prices maxed the main species on day 9, every chamber on day 29 and
all seven earnable species' research on day 86. The road continued until day 290.

## New purchase prices

| Species | Previous mycelium | New mycelium |
| --- | ---: | ---: |
| Ghost Ant | 260 | 600 |
| Pharaoh Ant | 260 | 800 |
| Army Ant | 300 | 1,400 |
| Bullet Ant | 320 | 2,000 |

The three starters remain available immediately. Demon remains a premium purchase.
Species rarities are explicit catalogue data: changing a price must not recolour or
reorder a species.

| Purchase | Prices, in level order | Total |
| --- | --- | ---: |
| Chamber, mycelium | 100 / 240 / 500 / 950 / 1,600 | 3,390 for a five-level chamber |
| Species research, crystals | 90 / 140 / 210 / 300 / 420 / 570 / 750 / 960 / 1,200 / 1,500 | 6,140 per species |

Fungal Cultivation retains its three-level cap. All chambers together cost 14,400
mycelium, up from 3,745. Earnable species cost 4,800 combined, up from 1,140. Granary
prices and chapter gates stay at their existing total of 16,000.

The complete free permanent mycelium sink is therefore **35,200**. Research for all
seven earnable species costs **42,980 crystals**. A purchased Demon adds its own research
track; buying it never grants free levels.

## Honey and chests

Honey is bought (€0.99 for 10 up to €19.99 for 250) and spent on chests only. It is free in two
places: 5 for clearing all ten of a day's challenges, where 48 mycelium were, and 5 on each of eight cards along the
Colony Road, where 40 crystals were. Two make a Worker Chest, so a player who clears every day opens one every other day.

| Chest | Honey | Mycelium | Crystals | Larva | Traits | Worth, against the shop's own prices |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Worker | 10 | 50–90 | 20–40 | 1 | 1 | 1.1× |
| Soldier | 25 | 100–180 | 35–65 | 2–4 | 2 | 1.2× |
| Royal | 55 | 250–450 | 100–180 | 5–9 | 3, uncommon or better | 1.2× |
| Demon | 120 | 600–1,000 | 220–380 | 12–18 | 4, uncommon or better | 1.3× |
| Angel | 250 | 1,400–2,200 | 500–900 | 24–36 | 5, rare or better | 1.4× |

A trait is counted at the larva it takes to hatch one that good. The dearest chest is about 5% of
all the mycelium there is to spend, and none of them has troops in it.

## Offers

Four packs, beside the Colony Pass and the Demon Ant. What each saves is worked out in the code
against the cheapest way of buying the same things one by one, and rounded down.

| Pack | Price | What is in it | Less than its parts |
| --- | ---: | --- | ---: |
| Starter, sold once | €1.99 | 10 honey, 5 larva, 300 mycelium, 200 crystals | 50% |
| Hatch | €4.99 | 20 larva, 25 honey, 500 mycelium | 40% |
| Demon | €4.99 | Demon Ant, 25 honey, 500 crystals | 35% |
| Queen's | €9.99 | Colony Pass, 55 honey, 1,500 mycelium, 600 crystals | 40% |

A pack with the pass or the ant in it is not shown to somebody who has it already.

## Ranked

| League | Chest | Division II | Division III |
| --- | --- | ---: | ---: |
| Bronze | | 20 crystals | 1 larva |
| Silver | Worker | 30 | 1 |
| Gold | Worker | 40 | 2 |
| Emerald | Soldier | 50 | 2 |
| Sapphire | Soldier | 60 | 3 |
| Crimson | Royal | 70 | 3 |
| Eternal | Royal | 80 | 4 |
| Mycelium | Demon | 90 | 4 |
| Divine | Angel, and another every 1,000 points | | |

And a Worker Chest for ten ranked wins in a week. Over a season that is about 15% more mycelium than the
same player earns anyway at two matches a day (to Crimson), and about 23% at five (to Divine).
In Divine a win is 80 points and a defeat takes 64, so 1,000 points is about 125 matches for a player who wins
half of them, and about 45 for one who wins six in ten.

## Measured pacing

One reproducible seed, with balanced purchases and all daily claims remembered:

| Goal | Previous, 3 matches/day | New, 3 matches/day | New, 2 matches/day |
| --- | ---: | ---: | ---: |
| First upgrade | Day 1 | Day 1 | Day 1 |
| First earnable species | Day 4 | Day 8 | Day 11 |
| All four earnable species | Day 14 | Day 57 | Day 71 |
| Main species level 10 | Day 9 | Day 38 | Day 43 |
| All chambers maxed | Day 29 | Day 130 | Day 166 |
| All free species researched | Day 86 | Day 337 | Day 371 |
| Road completed | Day 290 | Day 296 | Day 388 |

At one match daily, the first species projects to day 14 and the main species to level
10 around day 49. At five matches, those become days 6 and 32. At three matches with
40% and 60% win rates, the main species projects to days 39 and 37; losses still earn
mycelium and XP. This avoids making a losing day a wasted day.

Early research steps remain affordable from daily income; the later steps require saving.
Players can keep progressing their main while reserving mycelium for the next species.

Twelve seeded regular-player runs all bought their first species on day 8. The main
species reached level 10 on days 37–38, chambers finished on days 129–131 and free
research on days 333–338. The close range reflects this fixed routine and income floor,
not a prediction that real players behave identically.

Neither a pass nor purchases are required for these projections.

## Simulation assumptions and limits

Run `npm run economy` for the seven scenarios plus a twelve-seed regular-player cohort.
An optional day count can be supplied, for example `npm run economy -- 365`.

- A shuffled twenty-match deck preserves the requested long-run win rate while permitting
  losing streaks. Three daily matches never get rounded into two daily wins.
- One session and granary collection per day; the gift is claimed each day.
- A match lasts 45 turns, captures 12 enemy tiles on a win or 6 on a loss, and casts two
  abilities. A Hive queen is taken in 35% of matches. These event counts are assumptions,
  not telemetry. The player uses an owned tunnel-capable species when a tunnel quest requires it.
  Tunnel quests are not assigned before Ghost is unlocked; untouched impossible legacy
  goals are replaced once without rerolling the rest of the day or discarding progress.
- Quest progress and claims use the real daily roll and goal checks. A three-match
  player cannot complete Play 5 Matches. Win quests depend on actual projected wins.
- Both match XP and quest XP feed the real level-reward claims. Road rewards are claimed
  at the peak reached, once per saved key; falling back never pays them again.
- The balanced spending plan reserves half of earned mycelium for the next species,
  spends the rest on affordable chambers and unlocked granary levels, and researches
  Fire first, then other owned species. Choosing to save everything or to buy more
  collection items changes the dates.
- Hatch rolls are earned but not spent by this core-upgrade plan. Fusion, larva trades,
  cash purchases and pass rewards are optional diversions.

The gift is a dependable income floor. Keeping it, match payouts, quest rewards and road
rewards unchanged avoids an additional reward nerf while prices are rebalanced.
Once permanent upgrades finish, wins still earn hatch rolls and both currencies retain
their existing collection sinks: larva at 250 mycelium and three-spare trait fusion.

## Compatibility and validation

Existing balances, owned species, purchased research, chambers and claimed reward keys
are preserved. Combat multipliers, cooldown chances, ten-level research caps, chamber
caps, win/loss troop maths and the 50-chapter road are unchanged. UI prices and debits
share the same functions; there is no second display-only price table.

Economy tests use broad pacing ranges across different seeds, protect first-day and
losing-player progress, include actual gifts and match XP, and retain passive-income
limits. These are regression targets. After real playtesting, compare purchase timing,
balances, quest completion and session frequency with these assumptions before retuning.
