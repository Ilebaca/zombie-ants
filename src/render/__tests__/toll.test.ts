// @vitest-environment jsdom
/** Troops lost on a tile that held: red, and counted down rather than snapped. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blankGame, put } from "../../engine/__tests__/helpers";
import { defaultContext, moveOrAttack, recomputeConnectivity, tile } from "../../engine";
import type { EngineEvent, GameState, Tile } from "../../engine";
import { animate } from "../animate";
import { FxLayer } from "../fx";
import { RevealTracker } from "../reveal";
import { COOL_MS, FALL_MS, Toll } from "../toll";
import { BoardRenderer } from "../renderer";
import { makeRecorder } from "./recorder";

let now = 0;
beforeEach(() => { now += 100_000; vi.spyOn(performance, "now").mockImplementation(() => now); });
afterEach(() => { vi.restoreAllMocks(); });

const at = { c: 4, r: 1 };
const board = (soldiers = 40): { g: GameState; t: Tile; toll: Toll } => {
  const g = blankGame(), toll = new Toll(false);
  put(g, 0, 8, { owner: "you", struct: "nest", soldiers: 10 });
  const t = put(g, at.c, at.r, { owner: "ai", struct: "stable", soldiers });
  toll.remember(g);
  return { g, t, toll };
};
const play = (events: EngineEvent[], toll: Toll, g: GameState): void => {
  animate(events, { reveal: new RevealTracker(), fx: new FxLayer(), toll });
  toll.settle(g);
};
const burnt = (lost: number, wiped = false): EngineEvent => ({ type: "effectDamage", at, kind: "venom", lost, wiped, owner: "ai" });

describe("a tile that lost troops and held", () => {
  it("counts down in red, cools off, and is itself again", () => {
    const { g, t, toll } = board();
    t.soldiers = 28;
    play([burnt(12)], toll, g);
    expect(toll.shown(t)).toEqual({ count: 40, hurt: 1 });
    const seen: number[] = [];
    for (let i = 0; i <= 10; i++) { seen.push(toll.shown(t)!.count); now += FALL_MS / 10; }
    expect(seen).toEqual([...seen].sort((a, b) => b - a));
    expect(new Set(seen).size, "it snapped").toBeGreaterThan(5);
    expect(seen.at(-1)).toBe(28);
    const cooling = toll.shown(t)!;
    expect(cooling.count).toBe(28);
    expect(cooling.hurt).toBeGreaterThan(0);
    expect(cooling.hurt).toBeLessThan(1);
    now += COOL_MS;
    expect(toll.shown(t)).toBeNull();
  });

  it("stays as it was until the blow lands", () => {
    const { g, t, toll } = board();
    t.soldiers = 30;
    toll.hit(at, { after: 400, lost: 10 });
    toll.settle(g);
    now += 399;
    expect(toll.shown(t)).toEqual({ count: 40, hurt: 0 });
    now += FALL_MS / 2;
    expect(toll.shown(t)!.count).toBeLessThan(40);
    expect(toll.shown(t)!.hurt).toBe(1);
  });

  it("takes two blows one after the other", () => {
    const { g, t, toll } = board();
    t.soldiers = 15;
    toll.hit(at, { after: 2000, left: 15 });
    toll.hit(at, { after: 0, lost: 10 });
    toll.settle(g);
    now += FALL_MS;
    expect(toll.shown(t)!.count).toBe(30);
    now += 2000;
    expect(toll.shown(t)!.count).toBe(15);
  });

  it("is still seen to lose them when it grew in the same breath", () => {
    const { g, t, toll } = board();
    t.soldiers = 41;                                     // four lost, five grown
    play([burnt(4)], toll, g);
    expect(toll.shown(t)).toEqual({ count: 45, hurt: 1 });
  });

  it("counts what joins it while the number is falling", () => {
    const { g, t, toll } = board();
    t.soldiers = 28;
    play([burnt(12)], toll, g);
    now += FALL_MS;
    t.soldiers += 9;
    expect(toll.shown(t)!.count).toBe(37);
  });

  it("goes red without counting for somebody who asked for less motion", () => {
    const { g, t } = board(), toll = new Toll(true);
    toll.remember(g);
    t.soldiers = 28;
    play([burnt(12)], toll, g);
    expect(toll.shown(t)).toEqual({ count: 28, hurt: 1 });
  });
});

describe("what costs a tile troops", () => {
  it("is an attack it beat off", () => {
    const { g, t, toll } = board();
    const src = put(g, 4, 2, { owner: "you", struct: "nest", soldiers: 25 });
    recomputeConnectivity(g);
    toll.remember(g);
    g.current = "you";
    const events = moveOrAttack(g, src, t, defaultContext());
    expect(t.owner).toBe("ai");
    expect(t.soldiers).toBeLessThan(40);
    play(events, toll, g);
    expect(toll.shown(src), "troops sent away were counted as lost").toBeNull();
    expect(toll.shown(tile(g, 4, 1)), "it fell before they arrived").toEqual({ count: 40, hurt: 0 });
    let red = false;
    for (let i = 0; i < 60 && !red; i++) { now += 20; red = toll.shown(t)?.hurt === 1; }
    expect(red).toBe(true);
    now += FALL_MS;
    expect(toll.shown(t)!.count).toBe(t.soldiers);
  });

  it("is the Army Ant's bite, and the Hive coming back", () => {
    for (const e of [
      { type: "devoured", at, into: { c: 4, r: 2 }, owner: "you", count: 6 },
      { type: "hiveRespawn", level: 1, stormed: [{ at, owner: "ai", taken: false }] },
    ] as EngineEvent[]) {
      const { g, t, toll } = board();
      t.soldiers = 34;
      play([e], toll, g);
      expect(toll.shown(t), e.type).toEqual({ count: 40, hurt: 1 });
    }
  });

  it("is not losing the tile, which has its own way of showing", () => {
    const { g, t, toll } = board();
    t.owner = "you"; t.soldiers = 3;
    play([{ type: "devoured", at, into: { c: 4, r: 2 }, owner: "you", count: 40 }], toll, g);
    expect(toll.shown(t)).toBeNull();
  });
});

it("reaches the board: the old number first, in red, then the new one", () => {
  const { g, t } = board(), rec = makeRecorder(), host = document.createElement("div"), canvas = document.createElement("canvas");
  canvas.getContext = (() => rec.ctx) as unknown as HTMLCanvasElement["getContext"];
  for (const side of ["clientWidth", "clientHeight"]) Object.defineProperty(host, side, { value: 400 });
  host.appendChild(canvas);
  const r = new BoardRenderer(canvas, g, { species: { ...g.species } });
  const frame = (): void => { rec.calls.length = 0; (r as unknown as { frame(): void }).frame(); };
  const written = (text: string): string[] => rec.calls.filter((c) => c.fn === "fillText" && c.args[0] === text).map((c) => String(c.fill));
  r.resize();
  frame();
  expect(written("40")).toHaveLength(1);
  t.soldiers = 28;
  r.consume([burnt(12)]);
  frame();
  expect(written("40").some((fill) => fill.startsWith("rgba(255,74,61"))).toBe(true);
  expect(written("28")).toEqual([]);
  now += FALL_MS + COOL_MS + 1;
  frame();
  expect(written("28")).toHaveLength(1);
  expect(written("40")).toEqual([]);
});
