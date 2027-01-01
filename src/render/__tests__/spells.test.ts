// @vitest-environment jsdom
/** What an ability looks like: that all eight draw, and that what they did is seen when they are over. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blankGame, put } from "../../engine/__tests__/helpers";
import type { AbilityKind, EngineEvent, GameState } from "../../engine";
import { boardCopy } from "../../engine";
import { actGapOf, watchMs } from "../animate";
import { Impact } from "../impact";
import { Layout } from "../layout";
import { BoardRenderer } from "../renderer";
import { SPELLS, SpellLayer } from "../spells";
import { makeRecorder } from "./recorder";

let now = 0;
beforeEach(() => { now += 100_000; vi.spyOn(performance, "now").mockImplementation(() => now); });
afterEach(() => { vi.restoreAllMocks(); });

const layout = (): Layout => Object.assign(new Layout(9), { width: 390, height: 560, ts: 39, ox: 19, oy: 104 });
const near = { c: 1, r: 7 }, far = { c: 5, r: 3 };
const board = (): GameState => {
  const g = blankGame();
  put(g, 0, 8, { owner: "you", struct: "nest", soldiers: 10 });
  put(g, 1, 8, { owner: "you", soldiers: 6 });
  return g;
};
const cast = (kind: AbilityKind): EngineEvent => ({ type: "abilityCast", owner: "you", kind, name: "" });
const effect = (kind: "fire" | "venom" | "leaf") => (at: typeof near): EngineEvent =>
  ({ type: "effectApplied", at, kind, owner: "you", turns: 2 });
/** What each of them leaves on a tile it reaches. */
const LEFT: Record<AbilityKind, (at: typeof near) => EngineEvent> = {
  fire: effect("fire"), venom: effect("venom"), leaf: effect("leaf"),
  swarm: (at) => ({ type: "devoured", at, into: { c: 1, r: 8 }, owner: "you", count: 3 }),
  fortify: (at) => ({ type: "fortified", at, owner: "you", gained: 4 }),
  flee: (from) => ({ type: "fled", from, to: { c: 4, r: 2 }, owner: "ai", count: 3 } as EngineEvent),
  tunnel: (at) => ({ type: "tunnelDug", at, owner: "you" }),
  bud: (at) => ({ type: "budded", at, owner: "you", count: 5 }),
};
const KINDS = Object.keys(LEFT) as AbilityKind[];

describe.each(KINDS)("%s", (kind) => {
  it("changes nothing until it is over, and then everything at once", () => {
    const g = board(), rec = makeRecorder(), host = document.createElement("div"), canvas = document.createElement("canvas");
    canvas.getContext = (() => rec.ctx) as unknown as HTMLCanvasElement["getContext"];
    for (const side of ["clientWidth", "clientHeight"]) Object.defineProperty(host, side, { value: 400 });
    host.appendChild(canvas);
    const onLanded = vi.fn(), r = new BoardRenderer(canvas, g, { species: { ...g.species }, onLanded });
    const frame = (): void => { (r as unknown as { frame(): void }).frame(); };
    r.resize();
    const before = boardCopy(g);
    put(g, near.c, near.r, { owner: "ai", soldiers: 3 });
    g.shield.you = 3;
    r.consume([cast(kind), LEFT[kind](near), LEFT[kind](far)], before);
    expect(r.casting).toBe(SPELLS[kind].ms);
    now += SPELLS[kind].ms - 1;
    frame();
    expect([r.shown, onLanded.mock.calls.length]).toEqual([before, 0]);
    expect([r.shown.grid[near.r]?.[near.c]?.owner, r.shown.shield.you]).toEqual([null, 0]);
    now += 1;
    frame();
    expect(r.shown).toBe(g);
    expect([r.casting, onLanded.mock.calls.length]).toEqual([0, 1]);
  });

  it("draws the whole way through, leaves the brush as it found it, and stops", () => {
    const spells = new SpellLayer(false), l = layout();
    spells.cast([cast(kind), LEFT[kind](near), LEFT[kind](far)], board());
    let drawn = 0;
    for (let t = 0; t < SPELLS[kind].ms; t += 50) {
      const rec = makeRecorder();
      spells.draw(rec.ctx, l);
      expect(rec.of("save").length).toBe(rec.of("restore").length);
      const bad = rec.calls.filter((c) => c.args.some((a) => typeof a === "number" && !Number.isFinite(a)));
      expect(bad, `at ${t}`).toEqual([]);
      if (rec.has("fill") || rec.has("stroke")) drawn++;
      now += 50;
    }
    expect(drawn, "most of it was an empty screen").toBeGreaterThan(SPELLS[kind].ms / 50 * 0.7);
    now += 100;
    const rec = makeRecorder();
    spells.draw(rec.ctx, l);
    expect(rec.calls).toEqual([]);
  });

  it("shows nothing and holds nothing back for somebody who asked for less motion", () => {
    const spells = new SpellLayer(true), rec = makeRecorder();
    expect(spells.cast([cast(kind), LEFT[kind](near)], board())).toBeNull();
    spells.draw(rec.ctx, layout());
    expect(rec.calls).toEqual([]);
  });
});

it("does what it did as soon as anything else happens, or is told to", () => {
  const g = board(), r = new BoardRenderer(document.createElement("canvas"), g, { species: { ...g.species } });
  const before = boardCopy(g);
  for (const next of [() => r.land(), () => r.consume([{ type: "production" } as unknown as EngineEvent]), () => { r.finalBlow("ai"); }, () => { r.floodWin("you"); }]) {
    r.consume([cast("venom"), LEFT.venom(near)], before);
    expect(r.shown).toBe(before);
    next();
    expect([r.shown === g, r.casting]).toEqual([true, 0]);
  }
  r.consume([LEFT.fire(near)], before);
  expect(r.casting, "it waited for something that is not an ability").toBe(0);
});

it("copies a board so that nothing after it is on it", () => {
  const g = board(), copy = boardCopy(g), was = JSON.stringify(copy);
  Object.assign(g.grid[8]![1]!, { owner: "ai", soldiers: 99 });
  g.effects.push({ c: 1, r: 1, kind: "fire", owner: "you", left: 1 });
  g.cooldown.you = 7; g.hive.level = 5; g.turn = 40;
  expect(JSON.stringify(copy)).toBe(was);
});

describe("the turn waits for it", () => {
  const move = { type: "move" } as EngineEvent, vein = { type: "veinLaid" } as EngineEvent;
  it("holds the march back until the ability has been seen", () => {
    expect(actGapOf([cast("fire"), move])).toBeGreaterThan(SPELLS.fire.ms + 400);
    expect(actGapOf([vein, move])).toBe(0);
    expect(actGapOf([cast("fire")])).toBe(0);
  });
  it("gives a cast alone longer than a move alone, and nothing no time", () => {
    expect(watchMs([])).toBe(0);
    expect(watchMs([cast("fire")])).toBe(SPELLS.fire.ms + watchMs([move]));
    expect(watchMs([cast("fire"), move])).toBeGreaterThan(watchMs([cast("fire")]));
  });
});

it("shakes when it is told to, not before", () => {
  const impact = new Impact(false), l = layout();
  impact.shake(0.2, 500, 300);
  now += 200;
  expect(impact.frame(l), "it shook before the blow").toBeNull();
  let shook = false;
  for (let t = 0; t < 20; t++) { now += 20; if (impact.frame(l)) shook = true; }
  expect(shook, "it never shook").toBe(true);
});
