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
 * the same colony size, and tapers with `standardWin()` (colony.ts) for free.
 *
 * THE STORE HOLDS A TENTH OF THE COLONY, whatever the level, asked for directly: "limit on
 * passive unit production is too low. Should be 10% of total units count." That is days of
 * foraging, not hours, so a level buys SPEED and nothing else. There is still a limit: a
 * colony left alone for a month grows by a tenth and stops.
 *
 * LEVELS ARE UNLOCKED BY THE ROAD, not just bought. Chapter is the game's own measure of
 * how far a player has come, so gating on it means the passive rate can never run ahead of
 * the colony that is meant to be earning it — mycelium alone could be saved up on day one.
 *
 * Pure arithmetic — no storage, no clock of its own. `ProfileStore` owns the timestamp and
 * is the only thing that pays out.
 */
import { standardWin } from "./colony";

export interface GranaryLevel {
  /** 1-based. LEVEL 0 is the undug granary, and it is not in the table below. */
  level: number;
  /** Hours of foraging worth one win at the same colony size. Lower is faster. */
  hours: number;
  /** The road chapter that opens it. */
  chapter: number;
  /** Mycelium to dig it. */
  cost: number;
}

/**
 * TEN LEVELS, AND THE GRANARY STARTS UNDUG — asked for directly: "make em all have 10
 * levels and adjust the ratio", after "granary should also have 5 levels, starting from 0."
 * The rate steps from 100 hours a win down to 30.
 *
 * LEVELS ARE UNLOCKED BY THE ROAD, not just bought, so the passive rate can never run ahead
 * of the colony that is meant to be earning it. The first is chapter 1 and the last is the
 * road's last chapter.
 *
 * WAITING STILL NEVER BEATS PLAYING, and it is the rate that sees to it: the top level
 * forages 0.8 of a win in a whole day against the 1.4 an even record at two and a half
 * matches a day pays.
 */
export const GRANARY_LEVELS: readonly GranaryLevel[] = [
  { level:  1, hours: 100, chapter:  1, cost:   300 },
  { level:  2, hours:  85, chapter:  5, cost:   600 },
  { level:  3, hours:  73, chapter: 10, cost:  1000 },
  { level:  4, hours:  63, chapter: 15, cost:  1600 },
  { level:  5, hours:  55, chapter: 20, cost:  2400 },
  { level:  6, hours:  48, chapter: 26, cost:  3400 },
  { level:  7, hours:  42, chapter: 32, cost:  4800 },
  { level:  8, hours:  37, chapter: 38, cost:  6600 },
  { level:  9, hours:  33, chapter: 44, cost:  9000 },
  { level: 10, hours:  30, chapter: 50, cost: 12000 },
];

/** The undug granary. Not in the table: nothing can be bought AT it, only out of it. */
const GRANARY_ZERO: GranaryLevel =
  { level: 0, hours: Number.POSITIVE_INFINITY, chapter: 0, cost: 0 };

export const GRANARY_MAX = GRANARY_LEVELS.length;

/** The share of the colony a full store holds. */
export const GRANARY_STORE = 0.1;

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
  return standardWin(colony) / granaryLevel(level).hours;
}

/**
 * WHAT THE ANTHILL PRINTS: the share of a win this room forages EVERY HOUR.
 *
 * Asked for directly: "granary is not of a win per store. Should be small flat percentage
 * of what it generates per hour." The store is the wrong half to show. Its limit is a thing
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

/** Troops the store holds when it is full. An undug granary holds none. */
export const granaryFull = (colony: number, level: number): number =>
  granaryLevel(level).level > 0 ? Math.floor(Math.max(0, colony) * GRANARY_STORE) : 0;

/** Troops carried back over this much time, and never more than the store holds. */
export const granaryStored = (colony: number, level: number, elapsedMs: number): number =>
  Math.min(granaryFull(colony, level),
    Math.floor(granaryRate(colony, level) * (Math.max(0, elapsedMs) / HOUR_MS)));

/** How long until the store is full, in ms. Zero once it is, or while there is no store. */
export function granaryFillsIn(colony: number, level: number, elapsedMs: number): number {
  const full = granaryFull(colony, level);
  if (full <= 0) return 0;
  return Math.max(0, (full / granaryRate(colony, level)) * HOUR_MS - Math.max(0, elapsedMs));
}
