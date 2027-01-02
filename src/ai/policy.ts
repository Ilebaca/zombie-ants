/**
 * HOW WELL A CAMPAIGN OPPONENT PLAYS, AND WHAT IT LIKES.
 *
 * It gets better the way the player does: "AI opponent needs to gradually be better, should
 * mimic player progression rather than always being great at the game." Chapter one is the
 * Normal player and nothing cleverer. Up the road it learns, one thing at a time, what a
 * person learns: what ground and troops are really worth, to see an attack on its nest
 * coming, to plan one, and at last to think further ahead. What it never does is play badly
 * on purpose.
 *
 * Its style is a leaning, not a strength. Each is a different match to play against, and
 * they are measured to be about as good as each other (tools/styles.ts).
 */
import type { AdaptiveControl, PlayStyle } from "../engine";
import { FULL } from "./evaluate";
import type { EvalWeights } from "./evaluate";
import type { March } from "./siege";
import type { Profile } from "./search";

/** What the road teaches: the measured best of the values, against FULL's older ones. */
export const SEASONED: EvalWeights = {
  ...FULL,
  tile: 5, incomeFloor: 2, army: 2, stranded: 0.3,
  advance: 3, nestThreat: 8, nestPressure: 5,
};

/** The chapter each thing is learnt in. */
export const LEARNS = { lookout: 6, digs: 7, march: 9, farMarch: 15, ahead: 22, further: 32 } as const;
/** From here it values the board as well as it ever will. */
const SEASONED_BY = 20;

interface Leaning { weights: Partial<EvalWeights>; caution: number }
const LEANS: Record<PlayStyle, Leaning> = {
  raider: { weights: { advance: 2, nestPressure: 1.8 }, caution: 0.85 },
  keeper: { weights: { nestThreat: 1.6, hanging: 1.5 }, caution: 1.2 },
  hunter: { weights: { hive: 2, surge: 2 }, caution: 1 },
  grower: { weights: { resource: 1.8, tile: 1.5 }, caution: 1 },
};

export function campaignProfile(base: Profile, level: AdaptiveControl): Profile {
  const chapter = Math.max(1, level.chapter);
  const learnt = Math.min(1, (chapter - 1) / (SEASONED_BY - 1));
  const lean = level.style ? LEANS[level.style] : null;
  const weights = { ...base.weights };
  for (const name of Object.keys(weights) as Array<keyof EvalWeights>) {
    weights[name] = ((weights[name] ?? 0) * (1 - learnt) + (SEASONED[name] ?? 0) * learnt) * (lean?.weights[name] ?? 1);
  }
  const profile: Profile = { ...base, weights, lookout: chapter >= LEARNS.lookout, digs: chapter >= LEARNS.digs };
  if (chapter >= LEARNS.march) {
    const march: March = { turns: chapter >= LEARNS.farMarch ? 3 : 2, caution: lean?.caution ?? 1 };
    profile.march = march;
    if (level.style === "hunter") profile.hunts = 2;
  }
  if (chapter >= LEARNS.ahead) {
    profile.depth = chapter >= LEARNS.further ? 4 : 3;
    profile.nodeBudget = base.nodeBudget * 2;
    profile.timeBudgetMs = base.timeBudgetMs * 2;
  }
  return profile;
}
