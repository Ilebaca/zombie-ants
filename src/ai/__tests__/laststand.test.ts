/**
 * EVERYTHING HOME WHEN HOME IS ABOUT TO FALL.
 *
 * The report was a board the player had already won: a stack sitting next to the enemy
 * nest with more soldiers than the nest held, and the enemy answering by walking one
 * neighbouring tile's soldiers in — "instead sending all units to the base, which is
 * basic logical move."
 */
import { describe, expect, it, vi } from "vitest";
import { defaultContext, recomputeConnectivity } from "../../engine";
import type { GameState } from "../../engine";
import { blankGame, put } from "../../engine/__tests__/helpers";
import { aiTurn } from "../search";
import { homeGuardGain, lastStandChance, nestUnderThreat, shouldLastStand } from "../laststand";

/**
 * The enemy nest with a losing garrison, a player stack beside it, and two of the AI's
 * own tiles further back with soldiers to spare.
 */
function besieged(): GameState {
  const state = blankGame();
  put(state, 1, 1, { owner: "ai", struct: "nest", soldiers: 4 });
  put(state, 2, 1, { owner: "you", struct: "stable", soldiers: 40 });
  // The besieging stack has to be able to ACT, and a tile cut off from its own nest
  // cannot (`canActFrom`) — so the player has a colony behind it, as in a real match.
  put(state, 3, 1, { owner: "you", struct: "nest", soldiers: 6 });
  put(state, 1, 2, { owner: "ai", struct: "stable", soldiers: 12 });
  put(state, 1, 3, { owner: "ai", struct: "stable", soldiers: 9 });
  recomputeConnectivity(state);
  state.current = "ai";
  return state;
}

describe("reading the position", () => {
  it("sees the nest about to fall", () => {
    expect(nestUnderThreat(besieged(), "ai")).toBe(true);
  });

  it("does not cry wolf over a stack the nest can hold", () => {
    const state = besieged();
    put(state, 2, 1, { soldiers: 3 });
    expect(nestUnderThreat(state, "ai"), "a weaker attacker is not a siege").toBe(false);
  });

  it("does not cry wolf over an enemy that is not next to it", () => {
    const state = besieged();
    put(state, 2, 1, { owner: null, struct: null, soldiers: 0 });
    put(state, 3, 1, { owner: "you", struct: "nest", soldiers: 60 });
    recomputeConnectivity(state);
    expect(nestUnderThreat(state, "ai")).toBe(false);
  });

  it("counts what a rally would actually bring", () => {
    // Each tile keeps its floor behind: 12 and 9 with one staying on each.
    expect(homeGuardGain(besieged(), "ai")).toBe(19);
  });

  it("knows when there is nobody left to call", () => {
    const state = besieged();
    put(state, 1, 2, { soldiers: 1 });
    put(state, 1, 3, { soldiers: 1 });
    expect(homeGuardGain(state, "ai")).toBe(0);
    expect(shouldLastStand(state, "ai", "hard", 0), "a rally that moves nobody").toBe(false);
  });
});

describe("how often it is seen", () => {
  it("is a tenth in chapter one and certain from chapter ten", () => {
    expect(lastStandChance({ version: 1, chapter: 1, skill: 0 })).toBeCloseTo(0.1);
    expect(lastStandChance({ version: 1, chapter: 10, skill: 1 })).toBe(1);
    expect(lastStandChance({ version: 1, chapter: 37, skill: 1 })).toBe(1);
  });

  it("climbs a tenth a chapter in between", () => {
    let last = 0;
    for (let chapter = 1; chapter <= 10; chapter++) {
      const p = lastStandChance({ version: 1, chapter, skill: 0 });
      expect(p, `chapter ${chapter} does not climb`).toBeGreaterThan(last);
      expect(p).toBeCloseTo(chapter / 10);
      last = p;
    }
  });

  it("rolls against that chance", () => {
    const state = besieged();
    const one = { version: 1 as const, chapter: 1, skill: 0 };
    expect(shouldLastStand(state, "ai", one, 0.05), "a tenth is never taken").toBe(true);
    expect(shouldLastStand(state, "ai", one, 0.5), "chapter one always sees it").toBe(false);
    const ten = { version: 1 as const, chapter: 10, skill: 1 };
    expect(shouldLastStand(state, "ai", ten, 0.99), "chapter ten can miss it").toBe(true);
  });
});

describe("the turn it plays", () => {
  it("calls every spare soldier onto the nest", () => {
    const roll = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      const state = besieged();
      const moves: import("../../engine").Move[] = [];
      const events = aiTurn(state, "ai", { version: 1, chapter: 10, skill: 1 },
        defaultContext(), moves);
      expect(events.some((e) => e.type === "rally"), "it walked one tile in again").toBe(true);
      expect(moves[0]).toEqual({ do: "rally", to: { c: 1, r: 1 } });
      // 4 on the nest, plus everything above each tile's floor.
      expect(state.grid[1]?.[1]?.soldiers).toBe(23);
    } finally {
      roll.mockRestore();
    }
  });

  it("plays its own game when the roll goes the other way", () => {
    const roll = vi.spyOn(Math, "random").mockReturnValue(0.95);
    try {
      const state = besieged();
      const moves: import("../../engine").Move[] = [];
      aiTurn(state, "ai", { version: 1, chapter: 1, skill: 0 }, defaultContext(), moves);
      expect(moves[0]?.do, "the chance is not a chance").not.toBe("rally");
    } finally {
      roll.mockRestore();
    }
  });
});
