/** An opponent learns as the player does, and has a style of its own (ai/policy.ts). */
import { describe, expect, it } from "vitest";
import {
  NEUTRAL_MODS, STYLES, clearBoard, createGame, defaultContext, distance, hiveCells, recomputeConnectivity, snapshot, tile,
} from "../../engine";
import type { GameState } from "../../engine";
import { blankGame, put } from "../../engine/__tests__/helpers";
import { applyAction } from "../moves";
import { evaluate } from "../evaluate";
import { LEARNS, SEASONED } from "../policy";
import { PROFILES, chooseMove, profileFor } from "../search";
import { danger, hunt, siege, strikes, whereToDig } from "../siege";

const ctx = { ...defaultContext(), mods: { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } } };
const at = (chapter: number) => profileFor({ version: 1, chapter, skill: 0 });

describe("the road", () => {
  it("starts at the Normal player and nothing cleverer", () => {
    const { lookout, digs, ...first } = at(1);
    expect([lookout, digs]).toEqual([false, false]);
    expect(first).toEqual(PROFILES.normal);
  });

  it("only ever gets better, a little at a time", () => {
    const cleverness = (chapter: number): number[] => {
      const p = at(chapter);
      return [p.weights.army, p.weights.nestThreat, Number(p.lookout), p.march?.turns ?? 0, p.depth, p.nodeBudget];
    };
    for (let chapter = 2; chapter <= 50; chapter++) {
      const was = cleverness(chapter - 1), is = cleverness(chapter);
      is.forEach((v, i) => expect(v, `chapter ${chapter}`).toBeGreaterThanOrEqual(was[i]!));
      expect(is[0]! - was[0]!, `a jump at chapter ${chapter}`).toBeLessThan(0.1);
    }
    expect(at(50).weights).toEqual(SEASONED);
  });

  it("learns one thing at a time, and nothing new in the first area", () => {
    const learnt = Object.values(LEARNS);
    expect(new Set(learnt).size).toBe(learnt.length);
    expect(Math.min(...learnt)).toBeGreaterThan(5);
  });

  it("leaves the shared Normal player as it was", () => {
    const before = structuredClone(PROFILES.normal);
    for (const style of STYLES) profileFor({ version: 1, chapter: 50, skill: 1, style });
    expect(PROFILES.normal).toEqual(before);
  });

  it("gives every style a different player", () => {
    const seen = STYLES.map((style) => JSON.stringify(profileFor({ version: 1, chapter: 30, skill: 0, style })));
    expect(new Set([...seen, JSON.stringify(at(30))]).size).toBe(STYLES.length + 1);
  });
});

/** The board that was sent in: an army a send away, over open ground, and a nest of 25. */
const openBase = (): GameState => {
  const s = blankGame("small");
  put(s, 8, 0, { owner: "ai", struct: "nest", soldiers: 25 });
  put(s, 7, 0, { owner: "ai", struct: "stable", soldiers: 30 });
  put(s, 6, 0, { owner: "ai", struct: "stable", soldiers: 60 });
  put(s, 5, 0, { owner: "ai", struct: "stable", soldiers: 60 });
  put(s, 0, 8, { owner: "you", struct: "nest", soldiers: 20 });
  for (let r = 5; r < 8; r++) put(s, 0, r, { owner: "you", struct: "stable", soldiers: 2 });
  for (let c = 1; c < 8; c++) put(s, c, 5, { owner: "you", struct: "stable", soldiers: 2 });
  put(s, 8, 5, { owner: "you", struct: "stable", soldiers: 110 });
  recomputeConnectivity(s);
  s.current = "ai";
  return s;
};

describe("an army coming for the nest", () => {
  it("is seen a turn before it arrives, and answered", () => {
    const s = openBase();
    expect(danger(s, "you", ctx)).toBe(2);
    const { move } = chooseMove(s, "ai", { version: 1, chapter: LEARNS.lookout, skill: 0 }, ctx);
    applyAction(s, move!.action, ctx);
    expect(danger(s, "you", ctx), "it can still walk in").toBeGreaterThan(2);
  });

  it("is not a danger once it is cut off", () => {
    const s = openBase();
    put(s, 4, 5, { owner: null, struct: null, soldiers: 0 });
    recomputeConnectivity(s);
    expect(danger(s, "you", ctx)).toBe(Infinity);
  });
});

describe("the Hive", () => {
  const near = (soldiers: number): GameState => {
    const s = createGame({ map: "small", species: { you: "fire", ai: "fire" }, seed: 3, first: "ai" });
    clearBoard(s, true);
    put(s, 8, 0, { owner: "ai", struct: "nest", soldiers: 10 });
    put(s, 0, 8, { owner: "you", struct: "nest", soldiers: 10 });
    for (let r = 1; r < 3; r++) put(s, 8, r, { owner: "ai", struct: "stable", soldiers: 2 });
    for (let c = 4; c < 8; c++) put(s, c, 2, { owner: "ai", struct: "stable", soldiers: c === 4 ? soldiers : 2 });
    recomputeConnectivity(s);
    return s;
  };

  it("is gone for by an army that can beat her and a guard on the way", () => {
    expect(hunt(near(60), "ai", ctx, 2)).toMatchObject({ kind: "move", from: { c: 4, r: 2 }, to: { c: 4, r: 3 } });
    expect(hunt(near(12), "ai", ctx, 2)).toBeNull();
  });

  it("is only a hunter's idea", () => {
    expect(STYLES.filter((style) => profileFor({ version: 1, chapter: 30, skill: 0, style }).hunts)).toEqual(["hunter"]);
  });

  it("is left before the surge ends and she swallows what is standing on her", () => {
    const s = near(2), queen = hiveCells(s).find((t) => t.terrain === "hiveQ")!;
    for (const t of hiveCells(s)) { t.owner = "ai"; t.struct = "stable"; t.soldiers = 1; }
    queen.soldiers = 60;
    s.hive = { ...s.hive, phase: "buff", owner: "ai", buffLeft: 4 };
    recomputeConnectivity(s);
    const settled = evaluate(s, "ai", ctx.mods, SEASONED);
    s.hive.buffLeft = 2;
    const leaving = settled - evaluate(s, "ai", ctx.mods, SEASONED);
    expect(leaving).toBeGreaterThan(60);
  });
});

describe("digging", () => {
  const board = (soldiers: number, theirs = 10): GameState => {
    const s = blankGame("small", { you: "fire", ai: "ghost" });
    put(s, 8, 0, { owner: "ai", struct: "nest", soldiers });
    put(s, 0, 8, { owner: "you", struct: "nest", soldiers: theirs });
    recomputeConnectivity(s);
    s.current = "ai";
    return s;
  };

  it("comes up beside a nest the whole colony could then take", () => {
    expect(distance(whereToDig(board(90), "ai", ctx)!, { c: 0, r: 8 })).toBe(1);
  });

  it("takes a free seam when it could not, and the quietest ground when there is none", () => {
    const s = board(20, 40);
    expect(distance(whereToDig(s, "ai", ctx)!, { c: 0, r: 8 })).toBeGreaterThan(10);
    put(s, 4, 7, { terrain: "resource" });
    expect(whereToDig(s, "ai", ctx)).toEqual({ c: 4, r: 7 });
  });

  /** A trail out of their nest along the bottom, and a rich colony at the far end of it. */
  const stretched = (): GameState => {
    const s = board(20, 40);
    for (const c of [1, 2, 3, 4]) put(s, c, 8, { owner: "you", struct: "vein", soldiers: 0 });
    for (const c of [5, 6]) put(s, c, 8, { owner: "you", struct: "stable", soldiers: 12 });
    recomputeConnectivity(s);
    return s;
  };

  it("comes up behind them, beside the trail their far colony hangs on", () => {
    const s = stretched(), before = snapshot(s);
    put(s, 8, 3, { terrain: "resource" });                // a free seam is worth less than that
    const [best] = strikes(s, "ai", ctx), at = whereToDig(s, "ai", ctx)!;
    expect(at).toEqual(best!.at);
    expect(best!.cut).toEqual({ c: at.c, r: 8 });
    expect([2, 3, 4], "beside their nest they would only take it back").toContain(at.c);
    expect(snapshot(s).tiles.filter((t) => t.owner), "working it out changed the board").toEqual(before.tiles.filter((t) => t.owner));
  });

  it("counts everything past the cut, and not what hangs on a gallery of its own", () => {
    const s = stretched(), worth = (): number => strikes(s, "ai", ctx).find((d) => d.at.c === 2 && d.at.r === 7)!.worth;
    const whole = worth();
    tile(s, 5, 8).tunnel = true;
    recomputeConnectivity(s);
    expect(worth()).toBeLessThan(whole / 3);
  });

  it("does not come up beside an army that would walk over it", () => {
    const s = stretched();
    put(s, 2, 6, { owner: "you", struct: "stable", soldiers: 30, tunnel: true });
    recomputeConnectivity(s);
    expect(distance(whereToDig(s, "ai", ctx)!, { c: 2, r: 6 })).toBeGreaterThan(1);
    expect(distance(strikes(s, "ai", ctx)[0]!.at, { c: 2, r: 6 })).toBeGreaterThan(1);
  });
});

describe("marching on a nest", () => {
  const army = (soldiers: number, theirs = 5): GameState => {
    const s = blankGame("small");
    put(s, 0, 8, { owner: "ai", struct: "nest", soldiers: 30 });
    put(s, 1, 8, { owner: "ai", struct: "stable", soldiers });
    put(s, 5, 8, { owner: "you", struct: "nest", soldiers: theirs });
    recomputeConnectivity(s);
    s.current = "ai";
    return s;
  };
  const plan = { turns: 3, caution: 1 };

  it("walks an army up when nothing they have could stop it, then strikes", () => {
    const s = army(100), before = snapshot(s);
    const first = siege(s, "ai", ctx, plan);
    expect(first).toMatchObject({ kind: "travel", to: { c: 4, r: 8 } });
    expect(snapshot(s), "planning moved something").toEqual(before);
    put(s, 4, 8, { owner: "ai", struct: "stable", soldiers: 90 });
    for (const c of [2, 3]) put(s, c, 8, { owner: "ai", struct: "vein", soldiers: 0 });
    recomputeConnectivity(s);
    expect(siege(s, "ai", ctx, plan)).toMatchObject({ kind: "move", to: { c: 5, r: 8 } });
  });

  it("stays at home when they could hold it, or it is further than it can plan", () => {
    expect(siege(army(100, 200), "ai", ctx, plan)).toBeNull();
    expect(siege(army(100), "ai", ctx, { ...plan, turns: 1 })).toBeNull();
  });

  it("does not leave its own nest to an army that would get there first", () => {
    const s = army(100);
    put(s, 0, 7, { owner: "you", struct: "stable", soldiers: 60, tunnel: true });
    recomputeConnectivity(s);
    expect(siege(s, "ai", ctx, plan)).toEqual({ kind: "rally", to: { c: 0, r: 8 } });
  });
});
