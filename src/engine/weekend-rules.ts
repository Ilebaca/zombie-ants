/**
 * WILD WEEKEND: one rule of the game turned up, for both colonies alike.
 *
 * A rule here is a figure somewhere else in the engine multiplied, never a new mechanic: what
 * a player knows stays true, and everything that reads a board (the computer, the HUD, a
 * replay) reads the right answer without being told there is a weekend on. It is part of the
 * match's setup, so a match is played, resumed and watched back under the rule it began with.
 */
import type { WeekendRule } from "./types";

interface Turned {
  /** Everything a colony grows. */
  growth: number;
  /** What a gem seam grows. */
  seams: number;
  /** The troops both colonies start with. */
  start: number;
  /** How fast an ability comes back. */
  recharge: number;
  /** How long the Hive's surge runs. */
  surge: number;
}

const AS_USUAL: Turned = { growth: 1, seams: 1, start: 1, recharge: 1, surge: 1 };

export const WEEKEND_RULES: Record<WeekendRule, Partial<Turned>> = {
  boom: { growth: 2 },
  host: { start: 5 },
  storm: { recharge: 2 },
  gems: { seams: 3 },
  feast: { surge: 3 },
};

export const turned = (rule: WeekendRule | undefined): Turned =>
  (rule ? { ...AS_USUAL, ...WEEKEND_RULES[rule] } : AS_USUAL);
