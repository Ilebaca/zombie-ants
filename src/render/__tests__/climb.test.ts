// @vitest-environment jsdom
/** Infinite's picture (render/climb.ts): rows that count upwards, and a turn seen in order. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INFINITE, NEUTRAL_MODS, climb, climbTile, idle, startClimb, useClimbAbility } from "../../engine";
import type { ClimbEvent, ClimbState } from "../../engine";
import { ClimbView, brief } from "../climb";
import { makeRecorder } from "./recorder";
import type { Recorder } from "./recorder";

let state: ClimbState, view: ClimbView, seen: ClimbEvent[], rec: Recorder;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance", "Date"] });
  rec = makeRecorder();
  HTMLCanvasElement.prototype.getContext = (() => rec.ctx) as unknown as HTMLCanvasElement["getContext"];
  state = startClimb("fire", NEUTRAL_MODS, 3);
  for (const row of state.rows.values()) for (const t of row) Object.assign(t, { kind: "open", troops: 0, gain: 0 });
  seen = [];
  view = new ClimbView(document.createElement("canvas"), state, {
    species: "fire", grounds: [], onBeat: (e) => seen.push(e),
  });
  view.resize(390, 844, 80);
  view.frame();
});
afterEach(() => { vi.useRealTimers(); });
const pass = (ms: number): void => { for (let t = 0; t < ms; t += 20) { vi.advanceTimersByTime(20); view.frame(); } };

describe("where things are", () => {
  it("fills the width with seven tiles, the lava along the foot of it", () => {
    const left = view.hit(2, 500), right = view.hit(387, 500);
    expect([left?.c, right?.c]).toEqual([0, INFINITE.width - 1]);
    expect(view.hit(200, 760)!.r).toBe(state.lava);
    expect(view.hit(200, 200)!.r).toBeGreaterThanOrEqual(state.r + 5);
  });

  it("keeps enough rows in sight on a short screen by making the tiles smaller", () => {
    view.resize(390, 500, 80);
    view.frame();
    expect(view.hit(200, 4)!.r - state.lava).toBeGreaterThanOrEqual(10);
  });

  it("climbs with the lava, so the bottom row is always the next one to go", () => {
    pass(view.play(idle(state)) + 40);
    expect(view.hit(200, 760)!.r).toBe(state.lava);
  });
});

describe("a turn, played back", () => {
  it("shows each thing when it happens and not before", () => {
    Object.assign(climbTile(state, { c: 3, r: 1 })!, { kind: "nest", troops: 10, gain: 20 });
    view.play([]);
    pass(40);
    const events = climb(state, { c: 3, r: 1 })!, ms = view.play(events);
    view.frame();
    expect(view.showing.troops, "the fight was over before it was seen").toBe(INFINITE.start);
    expect(view.tileShown({ c: 3, r: 1 })!.kind).toBe("nest");
    expect(view.busy).toBe(true);
    pass(ms + 40);
    expect(view.busy).toBe(false);
    expect(view.showing).toEqual({ troops: state.troops, at: "3,1" });
    expect(view.tileShown({ c: 3, r: 1 })!.kind).toBe("mine");
    expect(seen).toEqual(events);
  });

  it("takes an ability's toll as it lands", () => {
    Object.assign(climbTile(state, { c: 0, r: 2 })!, { kind: "ants", troops: 20 });
    view.play([]);
    pass(40);
    state.cooldown = 0;
    const ms = view.cast("fire", useClimbAbility(state)!);
    pass(60);
    expect(view.tileShown({ c: 0, r: 2 })!.troops).toBe(20);
    pass(ms + 40);
    expect(view.tileShown({ c: 0, r: 2 })!.troops).toBe(10);
  });
});

it("stops the lava dead while it is frozen, and breaks the ice a little more each turn", () => {
  /** The outline of the lava, which is nothing but where its line goes. */
  const edge = (): string => {
    rec.calls.length = 0;
    view.frame();
    return JSON.stringify(rec.of("lineTo").slice(0, 25).map((c) => c.args));
  };
  let was = edge();
  pass(400);
  expect(edge(), "the lava was not moving to begin with").not.toBe(was);

  state.cool = 3;
  view.play([]);
  pass(600);
  was = edge();
  pass(900);
  expect(edge()).toBe(was);
  expect(view.cracked).toBe(0);

  const lines: number[] = [rec.of("stroke").length];
  for (const broken of [0.5, 1]) {
    pass(view.play(idle(state)) + 700);
    expect(view.cracked).toBe(broken);
    edge();
    lines.push(rec.of("stroke").length);
  }
  expect(lines[1]).toBeGreaterThan(lines[0]!);
  expect(lines[2]).toBeGreaterThan(lines[1]!);

  pass(view.play(idle(state)) + 700);
  expect(view.cracked).toBe(0);
  was = edge();
  pass(400);
  expect(edge(), "it never started again").not.toBe(was);
});

it("draws where they have been as a trail and not as ground they hold", () => {
  pass(view.play(climb(state, { c: 3, r: 3 })!) + 40);
  rec.calls.length = 0;
  view.frame();
  const ts = 390 / 7, bars = rec.of("fillRect").filter((c) => Math.abs((c.args[2] as number) - ts * 0.2) < 0.01);
  expect(bars, "a hub on each of three tiles, and five arms between them").toHaveLength(8);
});

it("draws an enemy's ground as a colony's, and a guard as a shield on open ground", () => {
  const green = "rgb(79,174,70)", drawn = (kind: "ants" | "guard"): boolean => {
    Object.assign(climbTile(state, { c: 1, r: 2 })!, { kind, troops: 6 });
    view.play([]);
    view.frame();
    rec.calls.length = 0;
    view.frame();
    expect(rec.texts()).toContain("6");
    return rec.fills().includes(green);
  };
  expect(drawn("ants")).toBe(true);
  expect(drawn("guard")).toBe(false);
});

it("paints both bad surprises red, and nothing on them orange", () => {
  Object.assign(climbTile(state, { c: 1, r: 2 })!, { kind: "quake" });
  view.play([]);
  view.frame();
  rec.calls.length = 0;
  view.frame();
  const inks = rec.of("stroke").map((c) => c.stroke?.toLowerCase());
  expect(inks.filter((ink) => ink === "#ff4a3d")).toHaveLength(3);
});

it("writes a number in red when attacking it now would be the end of them", () => {
  Object.assign(climbTile(state, { c: 3, r: 2 })!, { kind: "ants", troops: 21 });
  const ink = (): string | undefined => {
    view.play([]);
    view.frame();
    rec.calls.length = 0;
    view.frame();
    return rec.of("fillText").find((c) => c.args[0] === "21")?.fill;
  };
  expect(ink()).toBe("#fff");
  state.troops = 15;
  expect(ink()).toBe("#ff8579");
});

it("writes a number that will not fit on a tile as every other screen does", () => {
  expect([brief(9999), brief(12_400), brief(999_999), brief(1_000_000), brief(3.4e10), brief(1e17)])
    .toEqual(["9999", "12K", "999K", "1M", "34B", "100TT"]);
});
