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
 * TEN LEVELS, AND THE GRANARY STARTS UNDUG — asked for directly: "make em all have 10
 * levels and adjust the ratio", after five: "granary should also have 5 levels, starting
 * from 0."
 *
 * Every room in the nest holds ten squares now, so the granary holds ten, and the ENDS of
 * the ladder did not move: a new store is worth a twentieth of a win and the last one
 * four fifths of one, exactly where five levels left them. Ten steps cover that span
 * instead of four, so each one is smaller — the ladder got longer, not richer, which is
 * the whole of "adjust the ratio".
 *
 * TWO NUMBERS PER LEVEL, because one of them cannot carry the ladder on its own. The rate
 * is priced in hours-per-win, and what bounds it is not the tuning but the CLOCK: nobody
 * can forage more than twenty-four hours in a day, so a level worth one win per 24h is
 * already level with playing and there is nowhere above it to go. That leaves the whole
 * rate ladder squeezed into a span of about two, which after rounding is what a player
 * actually reported — one level reading "0.6 an hour" and the level bought two chapters
 * later reading "0.6" as well. So the rate steps gently, 100 hours a win down to 30, and
 * the STORE does the work.
 *
 * THE LID HAS ALL THE ROOM THE RATE DOES NOT, and ten levels needed more of it than five
 * did: a level has to hold a quarter more than the one below it (economy.test.ts), and
 * nine such steps is a store seven and a half times the first. Twenty-four hours is the
 * ceiling — real time, not tuning — so the ladder had to start LOWER rather than end
 * higher: three hours at level one, a full day at level ten. A level-one store is a small
 * thing to come back to, which is right for the first room a player digs.
 *
 * LEVELS ARE UNLOCKED BY THE ROAD, not just bought. Chapter is the game's own measure of
 * how far a player has come, so gating on it means the passive rate can never run ahead
 * of the colony that is meant to be earning it — mycelium alone could be saved up on day
 * one. The FIRST level is chapter 1, so the only thing between a new player and a granary
 * is its price, and the LAST is the road's last chapter.
 *
 * WAITING STILL NEVER BEATS PLAYING. At the extreme — collecting every single time the
 * store fills — the top level pays 0.8 of a win a day against the 1.4 an even record at
 * two and a half matches a day pays. Under playing at every level, and it is the top
 * level that comes closest, which is the right end for it to be close at.
 */
export const GRANARY_LEVELS: readonly GranaryLevel[] = [
  { level:  1, hours: 100, lid:  3, chapter:  1, cost:   300 },
  { level:  2, hours:  85, lid:  4, chapter:  5, cost:   600 },
  { level:  3, hours:  73, lid:  5, chapter: 10, cost:  1000 },
  { level:  4, hours:  63, lid:  6, chapter: 15, cost:  1600 },
  { level:  5, hours:  55, lid:  8, chapter: 20, cost:  2400 },
  { level:  6, hours:  48, lid: 10, chapter: 26, cost:  3400 },
  { level:  7, hours:  42, lid: 12, chapter: 32, cost:  4800 },
  { level:  8, hours:  37, lid: 15, chapter: 38, cost:  6600 },
  { level:  9, hours:  33, lid: 19, chapter: 44, cost:  9000 },
  { level: 10, hours:  30, lid: 24, chapter: 50, cost: 12000 },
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
 * A FULL STORE, AS A SHARE OF ONE WIN. Internal: it is what `economy.test.ts` measures a
 * level against, and what the lid ladder is tuned on. It needs no colony at all — both
 * halves of it are the level's own numbers — so a store worth a tenth of a win is worth a
 * tenth of a win on the first chapter and the fiftieth.
 */
export const granaryShare = (level: number): number => {
  const def = granaryLevel(level);
  return def.lid > 0 ? def.lid / def.hours : 0;
};

/**
 * WHAT THE ANTHILL PRINTS: the share of a win this room forages EVERY HOUR.
 *
 * Asked for directly: "granary is not of a win per store. Should be small flat percentage
 * of what it generates per hour." The store was the wrong half to show. A lid is a thing
 * that happens to a player who stays away — it says how much is waiting, not how fast the
 * room works — and a figure that only means something if you put the phone down for a day
 * is not the figure to put on the upgrade button.
 *
 * Per hour it is a small flat percentage, which is what a rate should look like: a
 * hundredth of a win an hour at level one, a twenty-fifth at level ten. It is still a
 * PERCENTAGE rather than a troop count — "granary should be percentage based. Therefore it
 * meaningfully impacts at every stage of the game" — so it reads the same on day one and
 * at thirty million, which is exactly what the model has always done underneath.
 *
 * One decimal, because the whole ladder lives between one and four and whole percent would
 * print three levels running as "2%".
 */
export const granaryHourPct = (level: number): number =>
  Math.round(1000 / granaryLevel(level).hours) / 10;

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
