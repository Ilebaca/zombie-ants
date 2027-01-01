/**
 * WHAT RANKED PAYS, over what every match pays already: something on every step of the ladder, a
 * chest for a week's work, and a mask at the end of the season that is never sold.
 *
 * EVERY STEP PAYS ONCE A SEASON. What is kept is the highest step reached in it (`Ranked.best`), and
 * only a step above that is new, so a division lost and won back is the same achievement and pays
 * nothing the second time. What has been won and not taken yet waits in `Ranked.owed`, and waits
 * there past the end of the season too.
 *
 * The chests are the Shop's own (chests.ts). Over a season it comes to something like a seventh
 * more mycelium than the same player earns anyway at two matches a day, and a quarter at five.
 */
import type { ChestId } from "./chests";
import { rankFaceId } from "./rank-face";
import { DIVINE, inSeason, leagueOf, rungOf } from "./ranked";
import type { Ranked } from "./ranked";
import { weekOf } from "./standings";

export type RankPrize = { kind: "chest"; chest: ChestId } | { kind: "pheromone" | "larva"; amount: number };

/** A chest for each league, from Silver up, and in Divine for every thousand points of it. */
const CHEST: readonly (ChestId | null)[] = [null, "worker", "worker", "soldier", "soldier", "royal", "royal", "demon", "angel"];
/** Crystals for the second division of each, and larva for the third. */
const CRYSTALS = [20, 30, 40, 50, 60, 70, 80, 90], LARVA = [1, 1, 2, 2, 3, 3, 4, 4];

/** The first step there is pays nothing for being stood on, so its place is the week's. */
export const WEEKLY = 0;
export const WEEK_WINS = 10;

/** What a step of the ladder pays (`rungOf`), or the week's chest. */
export function rankPrize(rung: number): RankPrize | null {
  if (rung === WEEKLY) return { kind: "chest", chest: "worker" };
  // Every step there is in Divine is another of its chests.
  if (rung >= DIVINE * 3) return { kind: "chest", chest: CHEST[DIVINE] as ChestId };
  const league = Math.floor(rung / 3), division = rung % 3, chest = CHEST[league];
  if (division === 0) return chest ? { kind: "chest", chest } : null;
  const amount = (division === 1 ? CRYSTALS : LARVA)[league];
  return amount ? { kind: division === 1 ? "pheromone" : "larva", amount } : null;
}

/** Ranked matches won this week, as far as the chest counts them. */
export const weekWins = (r: Ranked, now: number = Date.now()): number =>
  r.week.at === weekOf(now) ? Math.min(WEEK_WINS, r.week.wins) : 0;

/** What a finished match won them, over what it did to their points. */
export function withPrizes(r: Ranked, won: boolean, now: number = Date.now()): Ranked {
  const at = weekOf(now), wins = (r.week.at === at ? r.week.wins : 0) + Number(won);
  const rung = rungOf(r.points), owed = [...r.owed];
  for (let step = r.best + 1; step <= rung; step++) owed.push(step);
  if (won && wins === WEEK_WINS) owed.push(WEEKLY);
  return { ...r, best: Math.max(r.best, rung), owed, week: { at, wins } };
}

/* ---------------------------------------------------------------------- THE MASK */

/** The mask a player is owed if the season they last played in is over, and null if it is not. */
export function seasonFace(r: Ranked, now: number = Date.now()): string | null {
  if (!r.games || inSeason(r, now).season === r.season) return null;
  return rankFaceId(r.season, leagueOf(r.best).id);
}
