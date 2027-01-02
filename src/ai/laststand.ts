/**
 * THE LAST STAND: EVERYTHING HOME.
 *
 * Asked for directly, from a board where it was about to lose its nest: "he always sends
 * units to his base from one tile next to the base instead of sending all units to the
 * base, which is basic logical move. That needs to be corrected. But make it a percentage
 * chance based decision. From chapter 10 enemy AI should have 100% chance to do that move
 * because it's the only move to make at that point no matter if you can defend or not. On
 * chapter 1 it should be 10% increasing gradually per each chapter."
 *
 * WHY THE SEARCH DOES NOT FIND IT ON ITS OWN. A rally empties every tile in the colony
 * down to its floor (engine/actions.ts), so to a position-counting evaluation it reads as
 * giving up the whole map to stack one square — and the tile it saves is worth no more
 * than any other tile on the board, because "the nest" is a terrain label and not a score.
 * The one thing it really buys sits past the search's horizon: the match does not end.
 * That is a rule, not a weight, which is why it is written as a rule here instead of as
 * another term in `evaluate`.
 *
 * AND IT IS NOT ALWAYS TAKEN, because an enemy that always plays the one right answer is
 * an enemy with no early chapters. The chance is the difficulty: a tenth of the time in
 * chapter one, certain by chapter ten.
 */
import {
  allTiles, isConnected, KEEP_NORMAL, neighbours, nestTile, otherPlayer,
} from "../engine";
import type { GameState, Player } from "../engine";
import type { AiLevel } from "./search";

/** 10% in chapter one, +10 a chapter, certain from chapter ten. */
export function lastStandChance(level: AiLevel): number {
  // A match that is not on the road has no chapter: the named levels stand in for one,
  // and the two that exist to be hard are simply certain.
  if (typeof level === "string") {
    return level === "easy" ? 0.1 : level === "normal" ? 0.5 : 1;
  }
  const chapter = Math.max(1, Math.round(level.chapter));
  return Math.max(0.1, Math.min(1, chapter / 10));
}

/**
 * How many soldiers a rally onto the nest would actually bring.
 *
 * Zero means there is nothing to send — every other tile is already down to its floor —
 * and a rally that moves nobody is not a move at all (`rally` returns no events).
 */
export function homeGuardGain(state: GameState, me: Player): number {
  const nest = nestTile(state, me);
  if (!nest || nest.owner !== me || !isConnected(state, nest)) return 0;
  let spare = 0;
  for (const t of allTiles(state)) {
    if (t === nest || t.owner !== me || !isConnected(state, t)) continue;
    spare += Math.max(0, t.soldiers - KEEP_NORMAL);
  }
  return spare;
}

/**
 * Is the nest about to fall?
 *
 * The strongest single stack the other side could throw at it from where it already
 * stands, against what is standing on it. One tile, because one action moves one tile's
 * soldiers — the question is whether the attack that is available RIGHT NOW wins, which
 * is exactly the moment the player in the report had reached.
 */
export function nestUnderThreat(state: GameState, me: Player): boolean {
  const nest = nestTile(state, me);
  if (!nest || nest.owner !== me) return false;
  const foe = otherPlayer(me);
  let worst = 0;
  for (const n of neighbours(state, nest)) {
    if (n.owner !== foe || !isConnected(state, n)) continue;
    worst = Math.max(worst, n.soldiers - KEEP_NORMAL);
  }
  return worst > 0 && worst >= nest.soldiers;
}

/**
 * Play it, or take the chance that this enemy is not good enough to see it.
 *
 * `roll` is the caller's random number (0..1), passed in rather than drawn here so that
 * the decision is a function of its inputs and can be tested at both ends of it.
 */
export function shouldLastStand(
  state: GameState, me: Player, level: AiLevel, roll: number,
): boolean {
  if (state.over) return false;
  if (!nestUnderThreat(state, me)) return false;
  if (homeGuardGain(state, me) <= 0) return false;
  return roll < lastStandChance(level);
}
