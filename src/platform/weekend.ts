/**
 * WILD WEEKEND: from Friday to Sunday night, a match with one rule turned up.
 *
 * The shape is the one the big weekly events share: a rule that changes how the game is
 * played, a window that closes, and a ladder of wins that pays at every rung. The rule and
 * its dates come from the calendar alone, so every phone has the same weekend without asking
 * anybody. Losing costs what it always costs and no rung is ever taken back.
 */
import type { WeekendRule } from "../engine";
import { dayIndex } from "./quests";
import type { QuestReward } from "./quests";

export interface WeekendDef {
  rule: WeekendRule;
  name: string;
  /** What is different, in one line. It is on the event's screen and on the board. */
  says: string;
  icon: string;
}

/** One a week, in this order, for ever. */
export const WEEKENDS: readonly WeekendDef[] = [
  { rule: "boom", name: "Baby Boom", says: "Every tile grows twice as many troops.", icon: "brood" },
  { rule: "storm", name: "Pheromone Storm", says: "Abilities come back twice as fast.", icon: "spark" },
  { rule: "host", name: "Great Armies", says: "Both colonies start with five times the troops.", icon: "swords" },
  { rule: "feast", name: "Queen's Feast", says: "The Hive's growth surge lasts three times as long.", icon: "crown" },
  { rule: "gems", name: "Gem Rush", says: "Gem tiles grow three times as many troops.", icon: "pheromone" },
];

/** What each win of the weekend pays. The last also adds a crown to the profile. */
export const WEEKEND_STEPS: readonly QuestReward[] = [
  { mycel: 80 },
  { pheromone: 40 },
  { troopPct: 5 },
  { mycel: 150 },
  { larva: 3 },
];

/** Friday, Saturday and Sunday. */
const DAYS = 3;
/** Day 0 was a Thursday, so weeks here are counted from the Friday after it. */
const FIRST_FRIDAY = 1;

export interface Weekend extends WeekendDef {
  /** Which one it is, counting from the first. */
  week: number;
  /** Whether it is on. If not, this is the next one. */
  live: boolean;
  /** Milliseconds until it ends, or until it starts. */
  left: number;
}

/** The weekend that is on, or the next one. By the player's own calendar, like the day. */
export function weekendAt(now: number = Date.now()): Weekend {
  const since = dayIndex(now) - FIRST_FRIDAY, into = ((since % 7) + 7) % 7;
  const live = into < DAYS;
  const week = Math.floor(since / 7) + (live ? 0 : 1);
  const d = new Date(now);
  const turns = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (live ? DAYS : 7) - into).getTime();
  const def = WEEKENDS[week % WEEKENDS.length] as WeekendDef;
  return { ...def, week, live, left: turns - now };
}

/** What the save keeps: the weekend last played, its wins, and which of them have paid. */
export interface WeekendState { week: number; wins: number; claimed: number[] }

export const NO_WEEKEND: WeekendState = { week: 0, wins: 0, claimed: [] };

/** The rungs reached and not yet taken. */
export const weekendOwed = (held: WeekendState): number[] =>
  WEEKEND_STEPS.map((_, step) => step).filter((step) => step < held.wins && !held.claimed.includes(step));

/** Anything a save might hold, as something the event can stand on. */
export function weekendOf(value: unknown): WeekendState {
  const v = (value ?? {}) as Partial<Record<keyof WeekendState, unknown>>;
  const whole = (n: unknown, max: number): number =>
    (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(max, Math.floor(n))) : 0);
  const wins = whole(v.wins, WEEKEND_STEPS.length);
  const claimed = Array.isArray(v.claimed) ? v.claimed : [];
  return { week: whole(v.week, 1e6), wins, claimed: WEEKEND_STEPS.map((_, i) => i).filter((i) => i < wins && claimed.includes(i)) };
}
