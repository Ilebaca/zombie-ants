/**
 * WHICH RULES THIS BUILD PLAYS BY, as a short string.
 *
 * Two phones and a server can only share a match if all three would do exactly the same
 * thing with the same move. Nobody has to remember to bump a number for that: a few turns
 * are played with every colony and the boards they end on are the answer. Change a balance
 * figure, an ability or the map, and this changes with it.
 */
import { applyMove, openingBoard } from "./protocol";
import { actionTargets, canActFrom } from "./actions";
import { allTiles } from "./board";
import * as config from "./config";
import { boardKey, digest } from "./seats";
import { SPECIES } from "./species";
import { NEUTRAL_MODS } from "./types";
import type { SpeciesId } from "./types";

let known: string | null = null;

export function rulesId(): string {
  if (known) return known;
  const ids = Object.keys(SPECIES) as SpeciesId[];
  const levels = { ...NEUTRAL_MODS, royal: 5, brood: 5, soldierCaste: 5, gland: 5, cultivate: 5, researchLevel: 5, atkPct: 5, defPct: 5 };
  const mods = { you: levels, ai: NEUTRAL_MODS };
  const boards = ids.map((species, i) => {
    const state = openingBoard({
      map: "small", seed: 77 + i, first: "you", mods,
      species: { you: species, ai: ids[(i + 1) % ids.length] ?? species },
    });
    for (let turn = 0; turn < 60 && !state.over; turn++) {
      applyMove(state, state.current, { do: "ability" }, mods);
      const src = allTiles(state).filter((t) => canActFrom(state, t)).sort((a, b) => b.soldiers - a.soldiers)[turn % 2];
      const to = src && actionTargets(state, src)[turn % 5];
      if (src && to) applyMove(state, state.current, { do: "travel", from: src, to }, mods);
      if (src && to) applyMove(state, state.current, { do: "move", from: src, to }, mods);
      applyMove(state, state.current, { do: "end" }, mods);
    }
    return boardKey(state);
  });
  // The figures as well as the play: a number the walk above never reached still counts.
  // By name, because two bundlers need not list a module's exports in the same order.
  const named = Object.entries(config).sort(([a], [b]) => (a < b ? -1 : 1));
  const figures = JSON.stringify([named, SPECIES], (_k, v: unknown) => (typeof v === "function" ? String(v(3)) : v));
  known = digest(boards.join() + figures);
  return known;
}
