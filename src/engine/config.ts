import type { MapLimits } from "./types";

/** Production per turn, by tile role. Resource output is boosted by Fungal Cultivation. */
export const PROD = { nest: 2, stable: 1, resourceStable: 3 } as const;

/**
 * Flat defence bonuses added to defence power. Veins and hive tiles get NOTHING.
 *
 * `guard` is the flat bonus every neutral defender gets; `guardGround`/`guardResource` are
 * added on top of it, so a wild garrison holding a resource defends at 5 and one on open
 * ground at 2.
 */
export const DEF = {
  nest: 6, stable: 1, resourceOwned: 2,
  guard: 1, guardGround: 1, guardResource: 4,
} as const;

export const START_SOLDIERS = { nest: 10, stable: 3 } as const;

/** Long-range Travel reach, in tiles. Same on every map. */
export const TRAVEL_RANGE = 4;

/** A tile can never be emptied: this many always stay behind, in a tunnel mouth like anywhere else. */
export const KEEP_NORMAL = 1;

/** Workers a gallery is dug by. They march from the colony and come up in the mouth, free to go on. */
export const DIGGERS = 5;

/** Hive defenders grow one step every N turns, from the first. */
export const HIVE_GROW_EVERY = 5;

/** Neutral garrison a level-1 queen and each of her guards open with, and their growth step. */
export const HIVE_QUEEN_BASE = 14;
export const HIVE_QUEEN_STEP = 2;
export const HIVE_GUARD_BASE = 7;
export const HIVE_GUARD_STEP = 1;

/**
 * What one hive level is worth, as a multiplier on the whole garrison.
 *
 * It has to MULTIPLY rather than add, and the growth clock has to keep running across a
 * respawn, or a queen who had been sitting a long time came back at level 2 with FEWER
 * soldiers than the level-1 queen the player had just beaten. Levelling up must always
 * make her harder.
 */
export const HIVE_LEVEL_GROWTH = 1.55;

/**
 * Turns between a surge ending and the queen coming back, one level stronger.
 *
 * The GDD describes the respawn but sets no gap for it, so this is a design decision:
 * without one, the colony that just rode a surge walks straight back onto a fresh queen,
 * and the Hive becomes a tap rather than a contest.
 */
export const HIVE_COOLDOWN = 4;

/**
 * THE BOARD. There is exactly one, and that is a design decision rather than a shortcut.
 *
 * There were three — 7×7, 9×9 and 13×13 — and choosing between them was the first thing
 * the game asked anybody to do, before they knew what a Hive was or what a longer match
 * costs them. Every screen that reports a match then had to name which board it was on,
 * the tutorial had to be arranged on all three, and the AI's ladder had to be measured on
 * each. What a player actually chooses between now is a FORMATION and a COLONY, which are
 * choices about how they play rather than about how long they will be sitting there.
 *
 * The type stays a union of one and the setup keeps its `map` field: a match record
 * carries it (engine/protocol.ts), so every stored match still says what it was played on,
 * and a second board is a line in this table rather than a shape change everywhere.
 */
export type MapId = "small";

export interface MapDef extends MapLimits {
  id: MapId;
  name: string;
  size: number;
}

export const MAPS: Record<MapId, MapDef> = {
  small: { id: "small", name: "Corridor (9×9)", size: 9, turnLimit: 45, buffTurns: 4 },
};

/** Legacy research-track cap, used only when replaying pre-unification matches. */
export const RESEARCH_MAX = 5;

/**
 * The most a stack of traits may ever add to attack or to defence, as a percentage.
 *
 * The tier table lives in the progression layer, which is where deciding what a mythic is
 * worth belongs — this is the engine refusing to let ANY table double a colony's punch.
 * It is deliberately well above what a full collection reaches, so it never binds during
 * a real game; it is here for a save somebody has hand-edited and for the day the tiers
 * are retuned by somebody who does not read this file.
 */
export const TRAIT_PCT_CAP = 40;

/** Anthill caps. Fungal Cultivation is deliberately shorter than the rest. */
export const CHAMBER_MAX =
  { royal: 10, brood: 10, soldierCaste: 10, gland: 10, cultivate: 10 } as const;

/**
 * WHAT A CHAMBER LEVEL IS ACTUALLY WORTH, now that there are ten of them.
 *
 * The rooms went from five levels to ten — "make em all have 10 levels and adjust the
 * ratio" — and the ratio is the whole of it: a nest with every room full has to come out
 * roughly where it came out before, or ten levels is not a longer ladder but a taller
 * game. The two percentage rooms simply halve their step (2.5% a level to the same 25%,
 * in catalogue.ts). The three that count WHOLE SOLDIERS cannot halve anything, so they
 * pay every other level instead: "it's ok that some level give 0 so we keep the balance."
 *
 * TWO RULES SHAPE THE LADDERS. The FIRST level pays, because a purchase that changes no
 * number looks broken, and the LAST level pays, because the level that fills the row of
 * squares is the one a player has saved longest for and it cannot be the one that buys
 * nothing. Between them the free levels fall as evenly as ten rungs allow.
 *
 * The caps drift up a little as the price of that — royal and brood +6 where they were
 * +5, cultivate +4 where it was +3 — which is a fifth more at the very top of a room
 * that now takes twice as many purchases to fill.
 */
export const chamberGain = {
  // 1 2 2 3 3 4 4 5 5 6 — a soldier at every other level, starting and ending on one.
  // An UNDUG room is nothing: the `+ 1` would otherwise pay a chamber nobody has bought.
  royal: (level: number): number => (level > 0 ? Math.ceil((level + 1) / 2) : 0),
  brood: (level: number): number => (level > 0 ? Math.ceil((level + 1) / 2) : 0),
  // 1 1 1 2 2 2 3 3 3 4 — a tile is worth more than a soldier, so it comes less often.
  cultivate: (level: number): number => Math.floor((Math.max(0, level) + 2) / 3),
} as const;

/**
 * Next chamber level: an affordable start followed by progressively longer goals.
 *
 * TEN RUNGS, AND THE CLIMB IS THE SAME HEIGHT. Five levels cost 3,390 to max a room; ten
 * cost 4,000, so the room is barely dearer than it was — it just takes ten decisions to
 * get there instead of five, which is the point of "make em all have 10 levels". Priced
 * any steeper and the model stopped maxing the nest inside the horizon at all
 * (economy.test.ts holds the day every room is full between 70 and 210).
 */
const CHAMBER_PRICES =
  [60, 100, 160, 230, 310, 400, 500, 620, 740, 880] as const;
export const chamberCost = (level: number): number =>
  CHAMBER_PRICES[Math.max(0, Math.min(CHAMBER_PRICES.length - 1, Math.floor(level)))] ?? 880;

/** Ten unified upgrades total 6,140 crystals; the capped combat benefits are unchanged. */
const RESEARCH_PRICES = [90, 140, 210, 300, 420, 570, 750, 960, 1200, 1500] as const;
export const researchCost = (level: number): number =>
  RESEARCH_PRICES[Math.max(0, Math.min(RESEARCH_PRICES.length - 1, Math.floor(level)))] ?? 1500;


/* ------------------------------------------------- WHAT THE ABILITIES DO

   THESE NUMBERS ARE ALSO SENTENCES. Every one of them appears in the copy a player reads
   on the colony's page (`engine/species.ts`), which used to carry its own hand-typed copy
   of each — and Venom Rain said "10 troops/turn" while the engine took 7, ported verbatim
   from the legacy build and wrong in both for as long as either existed.

   A number a player counts their attack out with cannot live in two places. They live here,
   because `config.ts` imports nothing: the rules read them, and the description strings are
   BUILT from them, so a balance change cannot leave the game lying about itself. It is the
   same rule the manual already follows (PROJECT_GUIDE.md: "The numbers are read from
   engine/config.ts, never typed out"), applied to the one screen that had escaped it. */

/** Troops a venomed tile loses per turn — flat, not a share. */
export const VENOM_BITE = 4;
/** Share of a burning garrison lost to a wildfire. A garrison of five or fewer is wiped. */
export const FIRE_BITE = 0.30;
/** Share of each bordering garrison the Army Ant devours. */
export const SWARM_BITE = 0.15;
/** Turns a fresh venom cloud and a leaf wall last, before research. */
export const VENOM_TURNS = 3;
export const LEAF_TURNS = 4;
/** ONE BURN, AND RESEARCH DOES NOT LENGTHEN IT: "fire ability one turn only". */
export const FIRE_TURNS = 1;
/** Troops a tile needs before it can bud, and the share that leaves for the new one. */
export const BUD_MIN = 20;
export const BUD_SHARE = 0.30;
/** Fortify: what a frontline tile gains, and what the whole colony defends at. */
export const FORTIFY_GAIN = 0.12;
export const FORTIFY_DEF = 1.35;
export const FORTIFY_TURNS = 3;
/** What a tile a garden is tended on grows on top of its own, and what a gallery mouth does. */
export const GARDEN_GROWTH = 1;
export const GALLERY_GROWTH = 2;
/** Defence multiplier a withered leaf wall leaves behind. */
export const ARMOUR_DEF = 1.2;
/**
 * How far the Demon Ant's terror reaches, in tiles — which enemy garrisons panic, and how
 * far each of them runs before it stops.
 *
 * TWO, and it was three. At three a cast shoved every enemy garrison within three tiles of
 * anything this colony owned, up to three tiles each: on a 9x9 board with two colonies in
 * contact that is most of the front line rearranged in one tap, and the board a player was
 * reading a moment ago is gone. Two is the tiles NEIGHBOURING the colony being pushed a
 * step clear of it, which is what the ability is for.
 */
export const FLEE_REACH = 2;

/** A multiplier as the percentage a player reads: 1.7 -> "70". */
export const asPct = (mult: number): number => Math.round((mult - 1) * 100);
/** A share as the percentage a player reads: 0.25 -> "25". */
export const sharePct = (share: number): number => Math.round(share * 100);
