/**
 * THE GRANARY: the colony grows while nobody is playing.
 *
 * The colony size is the number this game is played for and the number it will one day be
 * ranked on (colony.ts), and until now the only thing that moved it was finishing a match.
 * A colony that stops the moment you put the phone down is not a colony. Harvester ants
 * carry seed back around the clock and store it underground; the brood eats whether or not
 * the colony is at war, and that is what this is.
 *
 * THE RATE IS PRICED IN WINS, NEVER IN TROOPS. A flat "+40 an hour" is generous at forty
 * troops and invisible at five million, and any fixed figure has to be retuned every time
 * the win curve moves. So a level says how many HOURS of foraging add up to one victory at
 * the same colony size: level 1 is a win a day, and the last level is a win every twelve
 * hours. `winnings()` already tapers with the colony (colony.ts), so the granary tapers
 * with it for free and the sentence a player reads — "about one win a day" — stays true
 * from the first match to the last chapter.
 *
 * THE STORE HAS A LID, AND THE LID IS WHAT A LEVEL MOSTLY BUYS. Without one, a fortnight
 * away pays a fortnight's foraging and not playing becomes the fastest way up the ladder.
 * But the lid is also the only dial with any room in it: real time bounds the RATE at
 * twenty-four hours a day whatever the level says, so a rate ladder wide enough to feel
 * like a ladder has to end somewhere the granary out-earns playing. A LID ladder does not
 * — it pays the player who checks in once a day, which is who this is for, and it cannot
 * pay anybody more than the clock allows. So the rate steps gently and the store steps
 * hard: six hours at level one, a whole day at level seven.
 *
 * LEVELS ARE UNLOCKED BY THE ROAD, not just bought. Chapter is the game's own measure of
 * how far a player has come, so gating on it means the passive rate can never run ahead of
 * the colony that is meant to be earning it — mycelium alone could be saved up on day one.
 *
 * Pure arithmetic — no storage, no clock of its own. `ProfileStore` owns the timestamp and
 * is the only thing that pays out.
 */
import { winnings } from "./colony";

export interface GranaryLevel {
  /** 1-based. LEVEL 0 is the undug granary, and it is not in the table below. */
  level: number;
  /** Hours of foraging worth one win at the same colony size. Lower is faster. */
  hours: number;
  /** Hours the store holds before it stops filling. Higher is a bigger payout per visit. */
  lid: number;
  /** The road chapter that opens it. */
  chapter: number;
  /** Mycelium to dig it. */
  cost: number;
}

/**
 * FIVE LEVELS, AND THE GRANARY STARTS UNDUG — asked for directly: "granary should also
 * have 5 levels, starting from 0. Adjust levels."
 *
 * It had seven and the first was free, so a new colony was already foraging. The Anthill
 * is a column of upgrades that all start at nothing now, and the granary was the one room
 * in it that began half-built: five squares, none filled, is what the rest of the nest
 * says and what this says now. Level 0 forages nothing at all — there is no room yet —
 * and `granaryPill` is not drawn on home until there is.
 *
 * TWO NUMBERS PER LEVEL, because one of them cannot carry the ladder on its own. The rate
 * is priced in hours-per-win, and what bounds it is not the tuning but the CLOCK: nobody
 * can forage more than twenty-four hours in a day, so a level worth one win per 24h is
 * already level with playing and there is nowhere above it to go. That leaves the whole
 * rate ladder squeezed into a span of about two, which after rounding is what a player
 * actually reported — one level reading "0.6 an hour" and the level bought two chapters
 * later reading "0.6" as well.
 *
 * The LID has all the room the rate does not. A player who opens the app once a day
 * collects whatever the store held, so a store that grows from six hours to a full day is
 * a fourfold improvement in what they actually carry in, and it cannot pay anybody more
 * than the clock allows however diligent they are. Over five levels the rate comes down
 * 56 → 31 hours per win and the store goes 6h → 24h, which is the same span the seven
 * covered — the steps are simply bigger, and each one still clears the thresholds
 * `economy.test.ts` holds: a quarter more in the store and three percent more rate, or a
 * level is not worth the chapter it waits for.
 *
 * LEVELS ARE UNLOCKED BY THE ROAD, not just bought. Chapter is the game's own measure of
 * how far a player has come, so gating on it means the passive rate can never run ahead
 * of the colony that is meant to be earning it — mycelium alone could be saved up on day
 * one. The FIRST level is chapter 1, so the only thing between a new player and a granary
 * is its price.
 *
 * WAITING STILL NEVER BEATS PLAYING. At the extreme — collecting every single time the
 * store fills — the top level pays 0.77 of a win a day against the 1.4 an even record at
 * two and a half matches a day pays. Under playing at every level, and it is the top
 * level — which sits on the road's LAST chapter — that comes closest, which is the right
 * end for it to be close at.
 */
export const GRANARY_LEVELS: readonly GranaryLevel[] = [
  { level: 1, hours: 56, lid: 6,  chapter: 1,  cost: 300 },
  { level: 2, hours: 48, lid: 8,  chapter: 8,  cost: 900 },
  { level: 3, hours: 41, lid: 12, chapter: 18, cost: 1800 },
  { level: 4, hours: 36, lid: 17, chapter: 32, cost: 3200 },
  { level: 5, hours: 31, lid: 24, chapter: 50, cost: 5500 },
];

/** The undug granary. Not in the table: nothing can be bought AT it, only out of it. */
const GRANARY_ZERO: GranaryLevel =
  { level: 0, hours: Number.POSITIVE_INFINITY, lid: 0, chapter: 0, cost: 0 };

export const GRANARY_MAX = GRANARY_LEVELS.length;

/** The longest any level's store can hold — real time is the only thing above it. */
export const GRANARY_MAX_LID = 24;

const HOUR_MS = 3_600_000;

/** The definition of a level, clamped — a save can carry anything, including a 7. */
export function granaryLevel(level: number): GranaryLevel {
  const at = Math.min(GRANARY_MAX, Math.max(0, Math.round(level)));
  return at === 0 ? GRANARY_ZERO : (GRANARY_LEVELS[at - 1] as GranaryLevel);
}

/** The level after this one, or null at the top. */
export function granaryNext(level: number): GranaryLevel | null {
  const i = Math.round(level);
  return i >= GRANARY_MAX ? null : (GRANARY_LEVELS[i] as GranaryLevel);
}

/**
 * Troops an hour at this size and level. A fraction, early on, and ZERO at level 0:
 * `GRANARY_ZERO.hours` is infinite, so the undug granary forages nothing without a
 * branch here that every caller would have to remember.
 */
export function granaryRate(colony: number, level: number): number {
  return winnings(colony) / granaryLevel(level).hours;
}

/**
 * A FULL STORE, AS A SHARE OF ONE WIN — and this is the figure the Anthill shows.
 *
 * Asked for directly: "granary should be percentage based. Therefore it meaningfully
 * impacts at every stage of the game." The rate was always scaled by `winnings()`, so it
 * already kept pace with the colony — but what a player READ was "+15/h", and a flat
 * figure that quietly re-scales is a flat figure as far as anyone looking at it is
 * concerned. A percentage says the thing the model has always done.
 *
 * It needs no colony at all: both halves of it are the level's own numbers, so the
 * answer is the same on the first chapter and the fiftieth. That is the whole claim —
 * a store worth a tenth of a win is worth a tenth of a win for ever.
 */
export const granaryShare = (level: number): number => {
  const def = granaryLevel(level);
  return def.lid > 0 ? def.lid / def.hours : 0;
};

/** That share written for the player: a whole percent, which is all the precision it has. */
export const granarySharePct = (level: number): number =>
  Math.round(granaryShare(level) * 100);

/** Troops the store holds when it is full. */
export const granaryFull = (colony: number, level: number): number =>
  Math.floor(granaryRate(colony, level) * granaryLevel(level).lid);

/** Troops carried back over this much time, and never more than the store holds. */
export function granaryStored(colony: number, level: number, elapsedMs: number): number {
  const hours = Math.min(granaryLevel(level).lid, Math.max(0, elapsedMs) / HOUR_MS);
  return Math.floor(granaryRate(colony, level) * hours);
}

/** How long until the store is full, in ms. Zero once it is. */
export function granaryFillsIn(elapsedMs: number, level: number): number {
  return Math.max(0, granaryLevel(level).lid * HOUR_MS - Math.max(0, elapsedMs));
}
