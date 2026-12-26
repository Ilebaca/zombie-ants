/**
 * TWO CHAIRS, ONE MATCH.
 *
 * Both players see themselves as "you" in the bottom-left corner, so a match between two
 * people is two boards: the first seat's, which the server keeps, and the second seat's,
 * the same board turned half way round with the sides swapped (`GameState.host`).
 *
 * These four functions are the whole of the translation. Everything on the wire is in the
 * FIRST seat's terms, and only the second seat's phone ever turns anything.
 */
import { allTiles, otherPlayer } from "./board";
import { MAPS, type MapId } from "./config";
import { START_SHAPES } from "./state";
import type { MatchSetup, Move } from "./protocol";
import type { Coord, GameState, Player } from "./types";

/** The square the other chair calls this one. Turning twice is where you started. */
export const turnCoord = (at: Coord, map: MapId): Coord => {
  const last = MAPS[map].size - 1;
  return { c: last - at.c, r: last - at.r };
};

export function turnMove(move: Move, map: MapId): Move {
  switch (move.do) {
    case "end": return move;
    case "rally": return { do: "rally", to: turnCoord(move.to, map) };
    case "ability": return move.at ? { do: "ability", at: turnCoord(move.at, map) } : { do: "ability" };
    default: return { do: move.do, from: turnCoord(move.from, map), to: turnCoord(move.to, map) };
  }
}

const swap = <T>(pair: Record<Player, T>): Record<Player, T> => ({ you: pair.ai, ai: pair.you });

/** The opening as the other chair sees it. */
export function turnSetup(setup: MatchSetup): MatchSetup {
  const shape = setup.shape ?? START_SHAPES.wedge;
  return {
    ...setup,
    species: swap(setup.species),
    shape: setup.aiShape ?? shape,
    aiShape: shape,
    ...(setup.mods ? { mods: swap(setup.mods) } : {}),
    first: otherPlayer(setup.first ?? "you"),
    host: otherPlayer(setup.host ?? "you"),
  };
}

/**
 * A short fingerprint of everything the rules read, the same from either chair.
 *
 * The server sends its own with every move. A phone whose board gives a different one has
 * drifted, and rebuilds from the move list instead of playing on alone.
 */
export function boardKey(state: GameState): string {
  const { host } = state;
  const guest = otherPlayer(host);
  const side = (p: Player | null): string => (p === null ? "-" : p === host ? "1" : "2");
  const last = state.size - 1;
  const at = (c: number, r: number): string => (host === "ai" ? `${last - c},${last - r}` : `${c},${r}`);
  const pair = (v: Record<Player, number>): string => `${v[host]},${v[guest]}`;
  return digest([
    state.turn, side(state.current), state.over, side(state.winner), state.rng,
    pair(state.cooldown), pair(state.shield), pair(state.cloak), pair(state.boon),
    state.hive.phase, state.hive.level, side(state.hive.owner), state.hive.buffLeft,
    state.hive.coolLeft, state.hive.banked, state.hive.awokeTurn,
    ...allTiles(state).map((t) => [side(t.owner), t.struct ?? "-", t.terrain, t.soldiers,
      t.guard, t.tunnel ? 1 : 0, t.prodAcc].join(",")),
    ...state.effects.map((e) => `${e.kind}${at(e.c, e.r)}${side(e.owner)}${e.left}${e.struck ? "!" : ""}`),
  ].join("|"));
}

/** cyrb53: 53 well-mixed bits, which is plenty for "are these two boards the same". */
export function digest(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    a = Math.imul(a ^ ch, 2654435761);
    b = Math.imul(b ^ ch, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
