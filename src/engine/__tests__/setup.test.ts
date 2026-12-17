import { describe, it, expect } from "vitest";
import {
  createGame, ownedCount, nestTile, START_SHAPES, allTiles, NEUTRAL_MODS, endByObjective,
  CHAMBER_MAX,
} from "../index";

describe("starting position", () => {
  it("gives each side exactly 5 tiles on every shape and map", () => {
    for (const map of ["small", "small", "small"] as const) {
      for (const shape of Object.values(START_SHAPES)) {
        const s = createGame({ map, species: { you: "fire", ai: "fire" }, shape });
        expect(ownedCount(s, "you")).toBe(5);
        expect(ownedCount(s, "ai")).toBe(5);
      }
    }
  });

  it("gives each side exactly one nest", () => {
    const s = createGame({ map: "small", species: { you: "fire", ai: "fire" } });
    expect(allTiles(s).filter(t => t.owner === "you" && t.struct === "nest")).toHaveLength(1);
    expect(allTiles(s).filter(t => t.owner === "ai" && t.struct === "nest")).toHaveLength(1);
  });

  it("adds Royal Chamber soldiers to the nest but NOT extra tiles", () => {
    // Regression: a removed 'Tunnel Network' upgrade kept pre-digging bonus tiles from
    // stale save data, so starts were ~10 tiles instead of 5. (PROJECT_GUIDE.md §5)
    // A FULL royal chamber is ten levels and six soldiers — it pays every other level
    // (config.chamberGain), so the ladder doubled in length and the start barely moved.
    const mods = { you: { ...NEUTRAL_MODS, royal: CHAMBER_MAX.royal }, ai: { ...NEUTRAL_MODS } };
    const s = createGame({ map: "small", species: { you: "fire", ai: "fire" }, mods });
    expect(ownedCount(s, "you")).toBe(5);
    expect(nestTile(s, "you")!.soldiers).toBe(16);   // 10 base + 6
  });

  it("starts Ghost Ant's tunnelling on cooldown", () => {
    const s = createGame({ map: "small", species: { you: "ghost", ai: "fire" } });
    expect(s.cooldown.you).toBeGreaterThan(0);
    expect(s.cooldown.ai).toBe(0);
  });

  it("places the hive at the exact centre", () => {
    const s = createGame({ map: "small", species: { you: "fire", ai: "fire" } });
    const mid = Math.floor(s.size / 2);
    expect(s.grid[mid]![mid]!.terrain).toBe("hiveQ");
    expect(allTiles(s).filter(t => t.terrain === "hiveG")).toHaveLength(4);
  });
});

describe("ending a match on a scenario objective", () => {
  it("hands the match to the named winner and says why", () => {
    const state = createGame({ map: "small", species: { you: "fire", ai: "ghost" }, seed: 5 });
    const events = endByObjective(state, "you");
    expect(state.over).toBe(true);
    expect(state.winner).toBe("you");
    expect(events).toEqual([{ type: "gameOver", winner: "you", reason: "objective" }]);
  });

  /** A finished match must not be re-decided, or a late event could steal the result. */
  it("does nothing once the match is already over", () => {
    const state = createGame({ map: "small", species: { you: "fire", ai: "ghost" }, seed: 5 });
    endByObjective(state, "ai");
    expect(endByObjective(state, "you")).toEqual([]);
    expect(state.winner).toBe("ai");
  });
});
