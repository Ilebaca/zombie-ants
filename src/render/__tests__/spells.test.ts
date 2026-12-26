/** What an ability looks like: when it reaches each tile, what waits for it, and that all eight draw. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blankGame, put } from "../../engine/__tests__/helpers";
import type { AbilityKind, EngineEvent, GameState } from "../../engine";
import { actGapOf, animate, watchMs } from "../animate";
import { FxLayer } from "../fx";
import { Impact } from "../impact";
import { Layout } from "../layout";
import { RevealTracker } from "../reveal";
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
  it("changes nothing on a tile until it gets there, and is over when it says", () => {
    const spells = new SpellLayer(false);
    spells.cast([cast(kind), LEFT[kind](near), LEFT[kind](far)], board());
    for (const at of [near, far]) {
      expect(spells.holding(at), "it was there before it arrived").toBe(true);
      expect(spells.after(at)).toBeGreaterThan(0);
      expect(spells.after(at), "it lands after it has finished").toBeLessThan(SPELLS[kind].ms);
    }
    expect(spells.holding({ c: 8, r: 0 }), "it held a tile it never touches").toBe(false);
    const wait = spells.after(near);
    now += wait - 1;
    expect(spells.holding(near)).toBe(true);
    now += 2;
    expect(spells.holding(near), "it never let go").toBe(false);
    expect(spells.after(near)).toBe(0);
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
    spells.cast([cast(kind), LEFT[kind](near)], board());
    expect(spells.holding(near)).toBe(false);
    spells.draw(rec.ctx, layout());
    expect(rec.calls).toEqual([]);
  });
});

it("braces the whole colony, the ground behind the border as well", () => {
  const spells = new SpellLayer(false), g = board();
  put(g, 5, 0, { owner: "ai", soldiers: 6 });
  spells.cast([cast("fortify"), LEFT.fortify(near)], g);
  expect(spells.holding({ c: 1, r: 8 }), "a tile was marked before the ability reached it").toBe(true);
  expect(spells.holding({ c: 5, r: 0 })).toBe(false);
  now += 600;
  expect(spells.holding({ c: 1, r: 8 })).toBe(false);
});

it("spreads from home: further ground catches later", () => {
  const spells = new SpellLayer(false);
  spells.cast([cast("fire"), LEFT.fire(near), LEFT.fire(far)], board());
  expect(spells.after(far)).toBeGreaterThan(spells.after(near));
});

it("counts the troops it takes until it has taken them", () => {
  const spells = new SpellLayer(false);
  const lost: EngineEvent = { type: "effectDamage", at: near, kind: "fire", lost: 12, wiped: false, owner: "ai" };
  spells.cast([cast("fire"), LEFT.fire(near), lost, LEFT.fire(far)], board());
  expect(spells.owed(near)).toBe(12);
  expect(spells.owed(far)).toBe(0);
  now += spells.after(near) + 1;
  expect(spells.owed(near), "it was still being counted after it burned").toBe(0);
});

it("hurts and destroys when it gets there, trails cut by it included", () => {
  const spells = new SpellLayer(false), fx = new FxLayer(), l = layout();
  const events: EngineEvent[] = [cast("fire"), LEFT.fire(near), LEFT.fire(far),
    { type: "effectDamage", at: near, kind: "fire", lost: 5, wiped: true, owner: "ai" },
    { type: "effectDamage", at: far, kind: "fire", lost: 5, wiped: false, owner: "ai" },
    { type: "veinPruned", at: { c: 2, r: 7 }, owner: "ai" }];
  spells.cast(events, board());
  const crumble = vi.spyOn(fx, "crumble"), clash = vi.spyOn(fx, "clash");
  animate(events, { reveal: new RevealTracker(), fx, spells });
  expect(crumble.mock.calls[0]?.[3]).toBeCloseTo(spells.after(near));
  expect(clash.mock.calls[0]?.[1]).toBeCloseTo(spells.after(far));
  expect(crumble.mock.calls[1]?.[3], "the trail fell before it was cut").toBeGreaterThan(spells.after(near));
  // Until then it is still there to be seen.
  const rec = makeRecorder();
  fx.draw(rec.ctx, l);
  expect(rec.of("fill").length).toBe(2);
  expect(rec.of("stroke").length).toBe(0);
});

it("is nothing at all without a cast", () => {
  const spells = new SpellLayer(false);
  spells.cast([LEFT.fire(near)], board());
  expect(spells.holding(near)).toBe(false);
});

describe("the turn waits for it", () => {
  const move = { type: "move" } as EngineEvent, vein = { type: "veinLaid" } as EngineEvent;
  it("holds the march back until the ability has been seen", () => {
    expect(actGapOf([cast("fire"), move])).toBeGreaterThan(1000);
    expect(actGapOf([vein, move])).toBe(0);
    expect(actGapOf([cast("fire")])).toBe(0);
  });
  it("gives a cast alone longer than a move alone, and nothing no time", () => {
    expect(watchMs([])).toBe(0);
    expect(watchMs([cast("fire")])).toBeGreaterThan(watchMs([move]));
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
