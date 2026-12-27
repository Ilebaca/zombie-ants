/** What the tips are worked out by (ai/coach.ts). */
import { afterEach, describe, expect, it } from "vitest";
import { allTiles, applyMove, createGame, defaultContext, endTurn, recomputeConnectivity, snapshot, tile } from "../../engine";
import type { GameState, Move, SpeciesId } from "../../engine";
import { blankGame, put } from "../../engine/__tests__/helpers";
import { COACH, coachTurn } from "../coach";

const context = defaultContext(), usual = COACH.timeBudgetMs;
afterEach(() => { COACH.timeBudgetMs = usual; });
const ask = (state: GameState): Move[] => {
  const moves: Move[] = [];
  coachTurn(structuredClone(state), "you", context, moves);
  return moves;
};
/** Two nests facing each other down a corridor. */
function corridor(mine: number, theirs: number, species: SpeciesId = "fire"): GameState {
  const state = blankGame("small", { you: species, ai: "fire" });
  for (const t of allTiles(state)) t.terrain = "blocked";
  state.cooldown = { you: 9, ai: 9 };
  put(state, 0, 0, { owner: "you", struct: "nest", soldiers: 20, terrain: "ground" });
  put(state, 1, 0, { owner: "you", struct: "stable", soldiers: mine, terrain: "ground" });
  put(state, 2, 0, { owner: "ai", struct: "nest", soldiers: theirs, terrain: "ground" });
  recomputeConnectivity(state);
  return state;
}

describe("the coach", () => {
  it("ends the match when it can be ended", () => {
    expect(ask(corridor(60, 5))).toEqual([{ do: "move", from: { c: 1, r: 0 }, to: { c: 2, r: 0 } }]);
  });

  it("sees to the nest first when it is about to fall", () => {
    const state = corridor(30, 60);
    tile(state, 0, 0).soldiers = 2;
    put(state, 0, 1, { owner: "ai", struct: "stable", soldiers: 25, terrain: "ground" });
    put(state, 1, 1, { owner: "ai", struct: "stable", soldiers: 3, terrain: "ground" });
    put(state, 2, 1, { owner: "ai", struct: "stable", soldiers: 3, terrain: "ground" });
    recomputeConnectivity(state);
    const [move] = ask(state), after = structuredClone(state);
    applyMove(after, "you", move!, context.mods);
    endTurn(after, context.mods);
    applyMove(after, "ai", { do: "move", from: { c: 0, r: 1 }, to: { c: 0, r: 0 } }, context.mods);
    expect(after.winner, JSON.stringify(move)).toBeNull();
    // ...which it would have, left alone.
    endTurn(state, context.mods);
    applyMove(state, "ai", { do: "move", from: { c: 0, r: 1 }, to: { c: 0, r: 0 } }, context.mods);
    expect(state.winner).toBe("ai");
  });

  it("only ever suggests what can be played, for every ant, even with no time to think", () => {
    for (const timeBudgetMs of [usual, 0]) for (const species of ["fire", "carpenter", "ghost", "bullet"] as const) {
      COACH.timeBudgetMs = Math.min(timeBudgetMs, 200);
      const state = createGame({ map: "small", seed: 5, first: "you", mods: context.mods, species: { you: species, ai: "army" } });
      state.cooldown.you = 0;
      const before = snapshot(state);
      const moves = ask(state), copy = structuredClone(state);
      expect(snapshot(state)).toEqual(before);
      expect(moves.length).toBeGreaterThan(0);
      for (const m of moves) expect(applyMove(copy, "you", m, context.mods, { mods: context.mods }).ok, JSON.stringify(m)).toBe(true);
    }
  });
});
