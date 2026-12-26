/** The weekend turns one figure up for both sides, and travels with the match. */
import { describe, expect, it } from "vitest";
import {
  NEUTRAL_MODS, PROD, START_SOLDIERS, WEEKEND_RULES, abilityOf, activateAbility, allTiles, armyOf, captureQueen,
  createGame, incomeOf, openingBoard, replayMatch, snapshot,
} from "../index";
import type { GameState, MatchSetup, WeekendRule } from "../index";

const mods = { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } };
const setup = (rule?: WeekendRule): MatchSetup => ({
  map: "small", species: { you: "ghost", ai: "carpenter" }, seed: 9, first: "ai", ...(rule ? { rule } : {}),
});
const board = (rule?: WeekendRule): GameState => openingBoard(setup(rule));

describe("a weekend rule", () => {
  it("doubles what everything grows, for both", () => {
    for (const p of ["you", "ai"] as const) {
      expect(incomeOf(board("boom"), p, mods.you)).toBe(2 * incomeOf(board(), p, mods.you));
    }
  });

  it("trebles gem seams and leaves other ground alone", () => {
    const usual = board(), rich = board("gems");
    for (const s of [usual, rich]) {
      const t = allTiles(s).find((tile) => tile.owner === "you" && tile.struct === "stable")!;
      t.terrain = "resource";
    }
    expect(incomeOf(rich, "you", mods.you) - incomeOf(usual, "you", mods.you)).toBe(2 * PROD.resourceStable);
  });

  it("starts both with five times the troops", () => {
    const five = START_SOLDIERS.nest + 4 * START_SOLDIERS.stable;
    for (const p of ["you", "ai"] as const) expect(armyOf(board("host"), p)).toBe(5 * five);
  });

  it("brings abilities back in half the time, the first one too", () => {
    const usual = board(), quick = board("storm");
    expect(quick.cooldown.you).toBe(Math.ceil(usual.cooldown.you / 2));
    activateAbility(quick, "ai", mods.ai);
    expect(quick.cooldown.ai).toBe(Math.ceil(abilityOf(quick, "ai").cooldown / 2));
  });

  it("makes the surge last three times as long", () => {
    const usual = board(), long = board("feast");
    captureQueen(usual, "you"); captureQueen(long, "you");
    expect(long.hive.buffLeft).toBe(3 * usual.hive.buffLeft);
  });

  it("is the same match when it is played back", () => {
    for (const rule of Object.keys(WEEKEND_RULES) as WeekendRule[]) {
      const played = replayMatch({ setup: setup(rule), moves: [{ do: "ability" }, { do: "end" }, { do: "end" }] });
      expect(played.refused).toBeNull();
      expect(played.state.rule).toBe(rule);
      const plain = replayMatch({ setup: setup(), moves: [{ do: "ability" }, { do: "end" }, { do: "end" }] });
      if (rule !== "gems" && rule !== "feast") expect(snapshot(played.state)).not.toEqual(snapshot(plain.state));
    }
    expect(createGame({ map: "small", species: { you: "fire", ai: "fire" } }).rule).toBeUndefined();
  });
});
