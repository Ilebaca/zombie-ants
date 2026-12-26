import { describe, expect, it, vi } from "vitest";
import { blankGame, put } from "../../engine/__tests__/helpers";
import { addEffect, hiveCells, recomputeConnectivity, tile, travel } from "../../engine";
import type { Coord, EngineEvent, GameState, Tile } from "../../engine";
import { Layout } from "../layout";
import { REVEAL_MS_PER_TILE, RevealTracker, edgeFor, frontEase } from "../reveal";
import { CRUMBLE_MS, FxLayer } from "../fx";
import { actGapOf, animate, sourceOf } from "../animate";
import { basicLook } from "../art";
import {
  drawFillets, drawLeafWalls, drawSelection, drawSurge, drawTile, drawTileEffects, drawTrails, type Scene,
} from "../board";
import { COL, MAP, hexA, ownerCol } from "../palette";
import { innerCorners } from "../shapes";
import { makeRecorder, type Call, type Recorder } from "./recorder";

function scene(state: GameState, over: Partial<Scene> = {}): { s: Scene; rec: Recorder } {
  const rec = makeRecorder();
  const layout = new Layout(state.size);
  layout.ts = 40; layout.ox = 0; layout.oy = 0; layout.width = 400; layout.height = 400;
  const s: Scene = {
    ctx: rec.ctx,
    layout,
    state,
    reveal: new RevealTracker(),
    looks: { you: basicLook("fire"), ai: basicLook("leafcutter") },
    hideCounts: false,
    flood: null,
    selection: null,
    valid: [],
    current: "you",
    // The DRAWN floor, which is what every figure outside a match is on — so the rocks
    // and the gem seams are drawn. A painted region has them in the picture.
    painted: false,
    ...over,
  };
  return { s, rec };
}

const draw = (state: GameState, t: Tile, over?: Partial<Scene>): Recorder => {
  const { s, rec } = scene(state, over);
  drawTile(s, t);
  return rec;
};

describe("reveal direction", () => {
  // Troops moving east must fill the cell starting at its WEST edge, or the territory
  // appears to grow backwards out of the tile it is advancing into.
  it("fills from the edge opposite the direction of travel", () => {
    expect(edgeFor("R")).toBe("L");
    expect(edgeFor("L")).toBe("R");
    expect(edgeFor("D")).toBe("U");
    expect(edgeFor("U")).toBe("D");
  });

  it("locates the attacker's tile from the attack direction", () => {
    expect(sourceOf({ c: 3, r: 3 }, "R")).toEqual({ c: 2, r: 3 });
    expect(sourceOf({ c: 3, r: 3 }, "L")).toEqual({ c: 4, r: 3 });
    expect(sourceOf({ c: 3, r: 3 }, "D")).toEqual({ c: 3, r: 2 });
    expect(sourceOf({ c: 3, r: 3 }, "U")).toEqual({ c: 3, r: 4 });
  });
});

describe("animate: events to animation", () => {
  const sinks = () => ({ reveal: new RevealTracker(), fx: new FxLayer() });

  it("reveals a captured tile from the correct edge, over the previous owner", () => {
    const s = sinks();
    s.reveal.reduced = false;
    animate([{ type: "capture", at: { c: 2, r: 1 }, owner: "you", from: "R", previous: "ai" }], s);
    const st = s.reveal.get(2, 1);
    expect(st).toBeDefined();
    expect(st?.edge).toBe("L");
    expect(st?.prev).toBe("ai");
  });

  it("treats a whole travel path as one sweeping group", () => {
    const s = sinks();
    s.reveal.reduced = false;
    const path: Coord[] = [{ c: 0, r: 0 }, { c: 1, r: 0 }, { c: 2, r: 0 }, { c: 3, r: 0 }];
    // The engine emits one `veinLaid` per step it actually claims, and the animator
    // reveals exactly those — so a faithful test has to include them.
    animate([
      { type: "veinLaid", at: { c: 1, r: 0 }, owner: "you" },
      { type: "veinLaid", at: { c: 2, r: 0 }, owner: "you" },
      { type: "veinLaid", at: { c: 3, r: 0 }, owner: "you" },
      { type: "travel", path, owner: "you", count: 9 },
    ], s);
    // the source tile is not revealed; each step is, and all share one front
    expect(s.reveal.get(0, 0)).toBeUndefined();
    expect(s.reveal.get(1, 0)?.edge).toBe("L");
    expect(s.reveal.get(3, 0)?.edge).toBe("L");
    // the tail has not started while the head is still filling
    s.reveal.step(performance.now());
    expect(s.reveal.progress(3, 0)).toBeLessThan(1);
  });

  /**
   * A long send usually crosses ground the player ALREADY owns. Those tiles must not fill
   * again — they are not being claimed, the troops are only walking over them, and
   * re-revealing them makes the colony look like it is being rebuilt from scratch every
   * time anything moves.
   */
  it("fills only the tiles a travel actually claims", () => {
    const s = sinks();
    s.reveal.reduced = false;
    // Six tiles. The first two steps are already ours; only the last three are new.
    const path: Coord[] = [
      { c: 0, r: 0 }, { c: 1, r: 0 }, { c: 2, r: 0 },
      { c: 3, r: 0 }, { c: 4, r: 0 }, { c: 5, r: 0 },
    ];
    animate([
      { type: "veinLaid", at: { c: 3, r: 0 }, owner: "you" },
      { type: "veinLaid", at: { c: 4, r: 0 }, owner: "you" },
      { type: "veinLaid", at: { c: 5, r: 0 }, owner: "you" },
      { type: "travel", path, owner: "you", count: 9 },
    ], s);

    expect(s.reveal.get(1, 0), "re-filled ground we already held").toBeUndefined();
    expect(s.reveal.get(2, 0), "re-filled ground we already held").toBeUndefined();
    expect(s.reveal.get(3, 0)).toBeDefined();

    // ...and the new ground still fills at its own place in the path, not immediately:
    // the front has five slots to cross and the first new tile sits at the third.
    // Probed by WHERE THE FRONT IS, never by an index times an average step: the front
    // leaves fast and settles (reveal.ts), so those two stopped being the same answer.
    const start = performance.now();
    const at = (slot: number): void => { s.reveal.step(start + s.reveal.slotMs(slot, 5)); };
    at(1.5);
    expect(s.reveal.progress(3, 0), "lit up before the troops got there").toBe(0);
    at(3.5);
    expect(s.reveal.progress(3, 0)).toBe(1);
    expect(s.reveal.progress(4, 0)).toBeGreaterThan(0);
    expect(s.reveal.progress(4, 0)).toBeLessThan(1);
    expect(s.reveal.progress(5, 0)).toBe(0);
  });

  /**
   * TWO ACTIONS IN ONE TURN ARE TWO THINGS ON SCREEN.
   *
   * An ability is a free extra action, so one enemy turn can destroy a tile out of the
   * middle of a line and then march along the ground it opened. Both halves are legal and
   * they arrive as ONE batch — played on the same frame, the tile dies under the comet,
   * which from the sofa is the long move doing the destroying. Reported twice from real
   * matches in exactly those words.
   */
  it("holds the march back until the cast has been seen", () => {
    const s = sinks();
    s.reveal.reduced = false;
    const flow = vi.spyOn(s.fx, "flow");
    const crumble = vi.spyOn(s.fx, "crumble");
    const path: Coord[] = [{ c: 0, r: 0 }, { c: 0, r: 1 }, { c: 0, r: 2 }, { c: 0, r: 3 }];
    // BEFORE the batch, because `animate` stamps the hold off its OWN `performance.now()`.
    // Read afterwards this is a few milliseconds LATER than that stamp, so "one before the
    // hold ends" lands just PAST it and the trail has a fraction of a tile on it — green
    // on a quiet machine and red on a loaded CI runner. Taken first it can only be early.
    const start = performance.now();
    animate([
      { type: "effectDamage", at: { c: 1, r: 1 }, kind: "venom", lost: 4, wiped: true, owner: "you" },
      { type: "veinLaid", at: { c: 0, r: 1 }, owner: "ai" },
      { type: "veinLaid", at: { c: 0, r: 2 }, owner: "ai" },
      { type: "veinLaid", at: { c: 0, r: 3 }, owner: "ai" },
      { type: "travel", path, owner: "ai", count: 9 },
    ], s);

    // The tile that was destroyed goes at once — it is the first thing that happened.
    expect(crumble.mock.calls[0]?.[3], "the cast waited for something").toBe(0);
    const gap = actGapOf([{ type: "move", from: { c: 0, r: 0 }, to: { c: 1, r: 0 }, owner: "ai", count: 1 }]);
    expect(gap, "a plain march waits for nothing").toBe(0);
    const held = flow.mock.calls[0]?.[2] ?? 0;
    expect(held, "the column set off on top of the destruction").toBeGreaterThan(0);

    // ...and the ground the march claims is not filling in the meantime either.
    s.reveal.step(start + held - 1);
    expect(s.reveal.progress(0, 1), "the trail filled before the troops set off").toBe(0);
    s.reveal.step(start + held + s.reveal.slotMs(1.5, 3));
    expect(s.reveal.progress(0, 1)).toBeGreaterThan(0);
  });

  it("does not double-reveal veins that a travel already covered", () => {
    const s = sinks();
    s.reveal.reduced = false;
    const path: Coord[] = [{ c: 0, r: 0 }, { c: 1, r: 0 }, { c: 2, r: 0 }];
    animate([
      { type: "travel", path, owner: "you", count: 5 },
      { type: "veinLaid", at: { c: 1, r: 0 }, owner: "you" },
    ], s);
    expect(s.reveal.get(1, 0)?.edge).toBe("L");   // still the path's edge, not a fresh default
  });

  it("reinforcing your own tile flows troops but captures nothing", () => {
    const s = sinks();
    s.reveal.reduced = false;
    animate([{ type: "move", from: { c: 0, r: 0 }, to: { c: 1, r: 0 }, owner: "you", count: 3 }], s);
    expect(s.reveal.get(1, 0)).toBeUndefined();
  });

  it("honours reduced motion by skipping reveals entirely", () => {
    const s = sinks();
    s.reveal.reduced = true;
    animate([{ type: "capture", at: { c: 2, r: 1 }, owner: "you", from: "R", previous: null }], s);
    expect(s.reveal.get(2, 1)).toBeUndefined();
    expect(s.reveal.progress(2, 1)).toBe(1);       // draws settled, never invisible
  });

  /**
   * The whole reason events exist (PROJECT_GUIDE.md §3): the view may not write to the engine.
   * The legacy build stored reveal progress on the tile, which the AI's snapshot copied.
   */
  it("never mutates game state", () => {
    const state = blankGame("small");
    put(state, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    recomputeConnectivity(state);
    const before = JSON.stringify(state.grid);

    const events: EngineEvent[] = [
      { type: "capture", at: { c: 2, r: 1 }, owner: "you", from: "R", previous: null },
      { type: "combat", at: { c: 3, r: 1 }, attacker: "you", from: "R", won: true, survivors: 4 },
      { type: "rally", to: { c: 1, r: 1 }, owner: "you", sources: [{ c: 2, r: 1 }], count: 3 },
    ];
    animate(events, sinks());
    expect(JSON.stringify(state.grid)).toBe(before);
  });

  it("keeps reveal progress off the tiles", () => {
    const state = blankGame("small");
    const s = sinks();
    s.reveal.reduced = false;
    animate([{ type: "capture", at: { c: 2, r: 1 }, owner: "you", from: "R", previous: null }], s);
    expect(Object.keys(tile(state, 2, 1))).not.toContain("rv");
  });
});

describe("drawTile", () => {
  it("draws a rock for blocked terrain and nothing else", () => {
    const state = blankGame("small");
    const t = put(state, 1, 1, { terrain: "blocked" });
    const rec = draw(state, t);
    // Palette-driven rather than a literal colour, so a recolour does not fail the test
    // but a missing rock still does.
    expect(rec.fills()).toContain(MAP.rock.toLowerCase());
    expect(rec.texts()).toHaveLength(0);          // no count pill on a rock
  });

  /**
   * Every raised object is a stack: a shade on the ground, a solid side, then the lit face.
   * Flattening one back to a single fill is the exact regression this catches.
   */
  it("builds a rock from its ground shade, its side and its top", () => {
    const state = blankGame("small");
    const t = put(state, 1, 1, { terrain: "blocked" });
    const fills = draw(state, t).fills();
    for (const layer of [MAP.groundShade, MAP.rockEdge, MAP.rock, MAP.rockTop]) {
      expect(fills, `rock is missing its ${layer} layer`).toContain(layer.toLowerCase());
    }
  });

  it("draws a resource as a gem with a facet, over a shaded base", () => {
    const state = blankGame("small");
    const t = put(state, 2, 2, { terrain: "resource" });
    const fills = draw(state, t).fills();
    for (const layer of [MAP.gemEdge, MAP.gem, MAP.gemTop]) {
      expect(fills, `gem is missing its ${layer} layer`).toContain(layer.toLowerCase());
    }
  });

  /**
   * A PAINTED REGION ALREADY HAS THE ROCKS AND THE GEM SEAMS IN IT.
   *
   * The picture is placed BY the grid (`ART_GRID`), so the artist can paint a blocked
   * cell as bare ground and a resource as a seam in the slab, exactly where the engine
   * puts them. Drawing ours on top is the same object twice. The DRAWN floor has neither,
   * and the manual's figures are on it — so the marks are the drawn floor's, not deleted.
   */
  it("draws no rock over a region that has one painted in", () => {
    const state = blankGame("small");
    const t = put(state, 1, 1, { terrain: "blocked" });
    const fills = draw(state, t, { painted: true }).fills();
    for (const layer of [MAP.rockEdge, MAP.rock, MAP.rockTop]) {
      expect(fills, `the rock's ${layer} layer was drawn over the picture`)
        .not.toContain(layer.toLowerCase());
    }
  });

  it("draws no gem over a region that has one painted in", () => {
    const state = blankGame("small");
    const t = put(state, 2, 2, { terrain: "resource" });
    const fills = draw(state, t, { painted: true }).fills();
    for (const layer of [MAP.resCell, MAP.gemEdge, MAP.gem, MAP.gemTop]) {
      expect(fills, `the gem's ${layer} layer was drawn over the picture`)
        .not.toContain(layer.toLowerCase());
    }
  });

  /** And a blocked cell is still blocked — the rule never looked at the drawing. */
  it("leaves a wild garrison's count on a painted region", () => {
    const state = blankGame("small");
    const t = put(state, 2, 2, { terrain: "resource", guard: 6 });
    expect(draw(state, t, { painted: true }).texts()).toContain("6");
  });

  /**
   * Veins are infrastructure, not territory (PROJECT_GUIDE.md §4.5). They must render as a thin
   * trail of bars, never as a filled cell — a filled vein reads as captured ground.
   */
  it("draws a vein as connecting bars, not a filled cell", () => {
    const state = blankGame("small");
    put(state, 1, 1, { owner: "you", struct: "nest", soldiers: 5 });
    const vein = put(state, 2, 1, { owner: "you", struct: "vein", soldiers: 0 });
    recomputeConnectivity(state);

    const rec = draw(state, vein);
    const bars = rec.of("fillRect");
    expect(bars.length).toBeGreaterThanOrEqual(2);            // hub + an arm toward the nest
    // a vein must never paint the full tile
    expect(bars.some((b) => b.args[2] === 40 && b.args[3] === 40)).toBe(false);
  });

  it("draws captured territory as a filled cell", () => {
    const state = blankGame("small");
    put(state, 1, 1, { owner: "you", struct: "nest", soldiers: 5 });
    const stable = put(state, 2, 1, { owner: "you", struct: "stable", soldiers: 4 });
    recomputeConnectivity(state);
    const rec = draw(state, stable);
    expect(rec.has("fill")).toBe(true);
    expect(rec.texts()).toContain("4");                        // soldier count pill
  });

  it("greys out a tile cut off from the nest", () => {
    const state = blankGame("small");
    put(state, 1, 1, { owner: "you", struct: "nest", soldiers: 5 });
    const island = put(state, 5, 5, { owner: "you", struct: "stable", soldiers: 7 });
    recomputeConnectivity(state);
    const rec = draw(state, island);
    expect(rec.fills().some((f) => f.includes("56,68,88"))).toBe(true);
  });

  it("hides every count during the win-flood finale", () => {
    const state = blankGame("small");
    const t = put(state, 1, 1, { owner: "you", struct: "stable", soldiers: 9 });
    recomputeConnectivity(state);
    expect(draw(state, t).texts()).toContain("9");
    expect(draw(state, t, { hideCounts: true }).texts()).not.toContain("9");
  });

  it("stamps a shield badge on a wild garrison", () => {
    const state = blankGame("small");
    const t = put(state, 3, 3, { owner: null, guard: 6, terrain: "ground" });
    const rec = draw(state, t);
    expect(rec.texts().some((s) => s.includes("6"))).toBe(true);
  });

  it("draws the nest illustration only on the queen's tile", () => {
    const state = blankGame("small");
    const nest = put(state, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    const stable = put(state, 2, 1, { owner: "you", struct: "stable", soldiers: 3 });
    recomputeConnectivity(state);
    // the mound is drawn with quadratic curves; a plain stable has none
    expect(draw(state, nest).has("quadraticCurveTo")).toBe(true);
    expect(draw(state, stable).has("quadraticCurveTo")).toBe(false);
  });
});

describe("the troop-count badge", () => {
  /**
   * Milan asked for a circle that stretches sideways as the number grows. The badge is
   * drawn with arcTo corners, so its shape is only checkable by the geometry recorded —
   * width against height, and a corner radius of exactly half the height.
   */
  /**
   * The badge is the last rounded rect in the frame — the tile body draws one too, so the
   * corners are collected backwards from the number being stamped.
   */
  const badgeCorners = (rec: Recorder): Call[] => {
    const end = rec.calls.map((c) => c.fn).lastIndexOf("fillText");
    if (end < 0) return [];
    const out: Call[] = [];
    for (let i = end; i >= 0 && out.length < 8; i--) {
      const call = rec.calls[i] as Call;
      if (call.fn === "arcTo") out.push(call);
    }
    return out;
  };

  const badgeBox = (rec: Recorder): { w: number; h: number } | null => {
    // rrect lays down moveTo + four arcTo; the box is the extent of those corner points.
    const pts = badgeCorners(rec).flatMap((c) => [
      { x: c.args[0] as number, y: c.args[1] as number },
      { x: c.args[2] as number, y: c.args[3] as number },
    ]);
    if (!pts.length) return null;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  };

  const badgeFor = (count: number): { w: number; h: number } => {
    const s = blankGame("small");
    const t = put(s, 2, 2, { owner: "you", struct: "stable", soldiers: count });
    recomputeConnectivity(s);
    const box = badgeBox(draw(s, t));
    expect(box, `no badge drawn for ${count}`).toBeTruthy();
    return box as { w: number; h: number };
  };

  it("draws a single digit as a circle", () => {
    const { w, h } = badgeFor(7);
    expect(w).toBeCloseTo(h, 1);
  });

  it("stretches horizontally as the number grows, and never taller", () => {
    const one = badgeFor(7);
    const two = badgeFor(42);
    const three = badgeFor(128);
    expect(two.w).toBeGreaterThan(one.w);
    expect(three.w).toBeGreaterThan(two.w);
    expect(two.h).toBeCloseTo(one.h, 1);
    expect(three.h).toBeCloseTo(one.h, 1);
  });

  it("keeps the corner radius at half the height, so it stays a pill", () => {
    const s = blankGame("small");
    const t = put(s, 2, 2, { owner: "you", struct: "stable", soldiers: 128 });
    recomputeConnectivity(s);
    const rec = draw(s, t);
    const radii = badgeCorners(rec).map((c) => c.args[4] as number);
    const box = badgeBox(rec) as { w: number; h: number };
    for (const r of radii) expect(r).toBeCloseTo(box.h / 2, 1);
  });

  it("still shows the wild garrison's strength on an unowned tile", () => {
    const s = blankGame("small");
    const t = put(s, 2, 2, { owner: null, guard: 4 });
    const rec = draw(s, t);
    expect(rec.texts().join(" ")).toContain("4");
  });
});

describe("the reveal front", () => {
  /**
   * IT LEAVES FAST AND SETTLES. This test used to insist on the opposite — equal ground in
   * equal time — and a constant rate is what made the growth read as a bar filling rather
   * than as something moving under its own power.
   */
  it("leaves fast and settles, rather than running at a constant rate", () => {
    const reveal = new RevealTracker();
    reveal.reduced = false;
    reveal.begin([{ at: { c: 0, r: 0 }, edge: "L", prev: null }]);
    const start = performance.now();

    const at = (fraction: number): number => {
      reveal.step(start + REVEAL_MS_PER_TILE * fraction);
      return reveal.progress(0, 0);
    };
    // Half the time is well past half the distance, and the last quarter of the distance
    // takes far longer than the first.
    const half = at(0.5);
    expect(half).toBeGreaterThan(0.6);
    expect(at(0.75)).toBeGreaterThan(0.85);
    expect(at(1)).toBe(1);
  });

  it("never STOPS at the end — a stall reads as a broken animation, not a settle", () => {
    // A pure ease-out arrives with zero speed, so the last of a send never quite lands.
    // The blend in `frontEase` is what puts a floor under the final speed.
    const near = frontEase(0.98);
    const end = frontEase(1);
    expect(end - near).toBeGreaterThan(0.002);
    // And it really is slower than the start, or there is no deceleration at all.
    expect(frontEase(0.02)).toBeGreaterThan(end - near);
  });

  it("takes the same time per tile whatever the length of the run", () => {
    // The pacing WITHIN a run changed; how long a run lasts did not. A ten-step send must
    // not take ten times as long to watch as a one-step one feels.
    const reveal = new RevealTracker();
    expect(reveal.runMs(1)).toBe(REVEAL_MS_PER_TILE);
    expect(reveal.runMs(4)).toBe(REVEAL_MS_PER_TILE * 4);
    // ...and nothing beyond the first tile starts before the front gets there.
    const many = new RevealTracker(); many.reduced = false;
    many.begin([0, 1, 2, 3].map((c) => ({ at: { c, r: 0 }, edge: "L" as const, prev: null })));
    many.step(performance.now() + many.slotMs(0.9, 4));
    expect(many.progress(0, 0)).toBeLessThan(1);
    expect(many.progress(1, 0)).toBe(0);
  });

  it("fills from the edge the attack came from", () => {
    const reveal = new RevealTracker();
    reveal.reduced = false;
    // Troops moving right into (3,0) must fill it from its left edge.
    reveal.begin([{ at: { c: 3, r: 0 }, edge: edgeFor("R"), prev: "ai" }]);
    expect(reveal.get(3, 0)?.edge).toBe("L");
    expect(reveal.get(3, 0)?.prev).toBe("ai");
  });
});

describe("a batch of captures", () => {
  /**
   * An ability that claims several tiles at once (Pharaoh's Bud) used to
   * start a separate reveal for each one, all on the same frame — so the tiles filled
   * together instead of one after another. They must run as a single ordered front.
   */
  const spread = (n: number): EngineEvent[] =>
    Array.from({ length: n }, (_, i): EngineEvent => ({
      type: "capture", at: { c: i, r: 3 }, owner: "you", from: "R", previous: null,
    }));

  it("fills the tiles one at a time, in the order they were claimed", () => {
    const reveal = new RevealTracker();
    reveal.reduced = false;
    const fx = new FxLayer();
    animate(spread(4), { reveal, fx });

    const start = performance.now();
    const at = (slot: number): void => { reveal.step(start + reveal.slotMs(slot, 4)); };

    // A third of the way into the first tile's slot: it is filling, the rest have not begun.
    at(0.33);
    expect(reveal.progress(0, 3)).toBeGreaterThan(0);
    expect(reveal.progress(0, 3)).toBeLessThan(1);
    expect(reveal.progress(1, 3)).toBe(0);
    expect(reveal.progress(2, 3)).toBe(0);
    expect(reveal.progress(3, 3)).toBe(0);

    // Into the third slot: the first two are done, the third is filling, the fourth waits.
    at(2.5);
    expect(reveal.progress(0, 3)).toBe(1);
    expect(reveal.progress(1, 3)).toBe(1);
    expect(reveal.progress(2, 3)).toBeGreaterThan(0);
    expect(reveal.progress(2, 3)).toBeLessThan(1);
    expect(reveal.progress(3, 3)).toBe(0);
  });

  it("keeps a long run under a second and a half, still one tile at a time", () => {
    const reveal = new RevealTracker();
    reveal.reduced = false;
    animate(spread(12), { reveal, fx: new FxLayer() });

    expect(reveal.runMs(12)).toBeLessThanOrEqual(1600);

    const start = performance.now();
    reveal.step(start + reveal.slotMs(0.5, 12));
    expect(reveal.progress(0, 3)).toBeGreaterThan(0);
    expect(reveal.progress(1, 3)).toBe(0);       // never two at once
  });

  /**
   * EVERY FLOURISH IS SCHEDULED FOR THE MOMENT THE FRONT REACHES ITS TILE.
   *
   * They used to be spaced by an index times the average step, which was the same answer
   * while the front ran at a constant rate and is wrong now: the streak for the fourth tile
   * of a run would set off long after the ground under it had filled in. Nothing about that
   * is visible in a unit test of the reveal alone — the fill would look right and the
   * effects would drift off it — so it is held here.
   */
  it("sets each flourish off as the front reaches its tile, not on an even beat", () => {
    const reveal = new RevealTracker();
    reveal.reduced = false;
    const fx = new FxLayer();
    const flow = vi.spyOn(fx, "flow");
    animate(spread(4), { reveal, fx });

    const delays = flow.mock.calls.map((c) => c[2] ?? 0);
    expect(delays).toHaveLength(4);
    for (let i = 0; i < 4; i++) expect(delays[i]).toBeCloseTo(reveal.slotMs(i, 4), 3);

    // The front decelerates, so the gaps GROW. Evenly spaced would make them all equal.
    const gaps = delays.slice(1).map((d, i) => d - (delays[i] ?? 0));
    for (let i = 1; i < gaps.length; i++) {
      expect(gaps[i]).toBeGreaterThan(gaps[i - 1] ?? 0);
    }
    flow.mockRestore();
  });

  it("leaves a single capture animating immediately", () => {
    const reveal = new RevealTracker();
    reveal.reduced = false;
    animate(spread(1), { reveal, fx: new FxLayer() });
    reveal.step(performance.now() + reveal.slotMs(0.5, 1));
    expect(reveal.progress(0, 3)).toBeCloseTo(0.5, 1);
  });
});

describe("sending troops down a row", () => {
  /**
   * Milan's report, exactly: send troops from tile 1 to tile 6 and the fill must reach
   * tile 2, then 3, then 4, then 5, then 6 — never all at once.
   *
   * The bug was event ORDER, not the reveal. `travel()` emits one `veinLaid` per step and
   * only then the `travel` itself, so the animator met each vein before it knew a travel
   * was coming and opened a separate one-tile reveal for each. All of those start on the
   * same frame, so the whole trail flashed in together. The path has to be known before
   * the events are walked.
   */
  const sendAlongRow = (): { events: EngineEvent[]; reveal: RevealTracker } => {
    const s = blankGame("small");                        // 9x9; the hive sits mid-board
    put(s, 0, 0, { owner: "you", struct: "nest", soldiers: 20 });
    recomputeConnectivity(s);
    const events = travel(s, { c: 0, r: 0 }, { c: 4, r: 0 }) as EngineEvent[];
    const reveal = new RevealTracker();
    reveal.reduced = false;
    animate(events, { reveal, fx: new FxLayer() });
    return { events, reveal };
  };

  it("still emits its trail before the travel itself", () => {
    // If the engine ever emits `travel` first this test fails loudly rather than the
    // animation quietly regressing — the fix above exists because of this ordering.
    const { events } = sendAlongRow();
    const kinds = events.map((e) => e.type);
    expect(kinds.filter((k) => k === "veinLaid").length).toBe(4);   // the far end too
    expect(kinds.indexOf("travel")).toBeGreaterThan(kinds.lastIndexOf("veinLaid"));
  });

  it("fills the trail one tile at a time, in path order", () => {
    const { reveal } = sendAlongRow();
    const start = performance.now();
    const at = (slot: number): void => { reveal.step(start + reveal.slotMs(slot, 4)); };

    // Mid-way through the first step: tile 2 is filling and NOTHING else has started.
    at(0.5);
    expect(reveal.progress(1, 0)).toBeGreaterThan(0);
    expect(reveal.progress(1, 0)).toBeLessThan(1);
    expect(reveal.progress(2, 0)).toBe(0);
    expect(reveal.progress(3, 0)).toBe(0);
    expect(reveal.progress(4, 0)).toBe(0);

    // Mid-way through the third step: two are settled, the third is filling, the last waits.
    at(2.5);
    expect(reveal.progress(1, 0)).toBe(1);
    expect(reveal.progress(2, 0)).toBe(1);
    expect(reveal.progress(3, 0)).toBeGreaterThan(0);
    expect(reveal.progress(3, 0)).toBeLessThan(1);
    expect(reveal.progress(4, 0)).toBe(0);

    // The far end only lands at the very end of the run.
    at(3.5);
    expect(reveal.progress(4, 0)).toBeGreaterThan(0);
    expect(reveal.progress(4, 0)).toBeLessThan(1);
  });

  it("opens exactly one reveal for the whole path", () => {
    // Each extra group is a second front racing the first — that was the visible symptom.
    const { reveal } = sendAlongRow();
    const start = performance.now();
    // Just past the end of the FIRST tile's slot. With per-vein groups every trail tile
    // would already be settled here; with one front only tile 2 is.
    reveal.step(start + reveal.slotMs(1.1, 4));
    expect(reveal.progress(1, 0)).toBe(1);
    expect(reveal.progress(2, 0)).toBeLessThan(1);
    expect(reveal.progress(3, 0)).toBe(0);
  });
});

describe("capturing the Hive", () => {
  /**
   * Taking the queen hands over all five hive tiles in one action and emits no `capture`
   * event for any of them — only `hiveCaptured`. The animator used to pass it straight
   * through without a reveal, so the whole hive snapped to its new colour while every
   * other capture in the game fills tile by tile.
   */
  const captured = (): { reveal: RevealTracker; cells: Coord[] } => {
    // The plus-shape the engine builds: queen at the centre, four guards around her.
    const cells: Coord[] = [
      { c: 4, r: 3 }, { c: 3, r: 4 }, { c: 4, r: 4 }, { c: 5, r: 4 }, { c: 4, r: 5 },
    ];
    const reveal = new RevealTracker();
    reveal.reduced = false;
    animate([{ type: "hiveCaptured", owner: "you", level: 1, cells }], { reveal, fx: new FxLayer() });
    return { reveal, cells };
  };

  it("fills the five tiles one at a time, starting at the queen", () => {
    const { reveal } = captured();
    const start = performance.now();
    const at = (slot: number): void => { reveal.step(start + reveal.slotMs(slot, 5)); };

    // Mid-way through the first slot: the queen is filling, the guards have not begun.
    at(0.5);
    expect(reveal.progress(4, 4)).toBeGreaterThan(0);
    expect(reveal.progress(4, 4)).toBeLessThan(1);
    expect(reveal.progress(4, 3)).toBe(0);
    expect(reveal.progress(3, 4)).toBe(0);

    // ...and the last guard only lands at the end of the run.
    at(4.5);
    const guards = [[4, 3], [3, 4], [5, 4], [4, 5]] as const;
    expect(guards.filter(([c, r]) => reveal.progress(c, r) < 1).length).toBe(1);
  });

});

/**
 * INNER CORNERS.
 *
 * A cell drops its corner radius wherever a same-owner neighbour touches, which is what
 * fuses the cells into one slab — but three cells wrapped round an empty one leave a sharp
 * reflex vertex that no per-cell radius can reach. The fillet pass fills that notch.
 */
describe("rounding a colony's inner corners", () => {
  /** An L: (3,3), (4,3), (3,4) captured, so (4,4) is the notch. The corner is the nest,
   *  so the arm counts as connected and keeps its colour. */
  const ell = (): GameState => {
    const s = blankGame();
    put(s, 3, 3, { owner: "you", struct: "nest", soldiers: 2 });
    put(s, 4, 3, { owner: "you", struct: "stable", soldiers: 2 });
    put(s, 3, 4, { owner: "you", struct: "stable", soldiers: 2 });
    recomputeConnectivity(s);
    return s;
  };

  it("finds the notch three cells leave round an empty one", () => {
    expect(innerCorners(ell(), "you")).toEqual([{ c: 4, r: 4, sx: 1, sy: 1 }]);
  });

  it("finds nothing along a straight edge", () => {
    const s = blankGame();
    for (let c = 2; c <= 5; c++) put(s, c, 3, { owner: "you", struct: "stable", soldiers: 2 });
    recomputeConnectivity(s);
    expect(innerCorners(s, "you")).toHaveLength(0);
  });

  /** Somebody's solid cell fills its own corner; two colonies rounding into one point overlap. */
  it("refuses to fillet into a cell somebody holds", () => {
    const s = ell();
    put(s, 4, 4, { owner: "ai", struct: "stable", soldiers: 2 });
    recomputeConnectivity(s);
    expect(innerCorners(s, "you")).toHaveLength(0);
  });

  /**
   * A rock and a hive tile are inset rounded slabs, so the CORNER of the cell is bare and
   * the fillet has nothing to paint over. Being fussier left sharp notches wherever a colony
   * wrapped round the hive.
   */
  it("fillets into the corner of a rock or a hive tile", () => {
    const rock = ell();
    tile(rock, 4, 4).terrain = "blocked";
    expect(innerCorners(rock, "you")).toHaveLength(1);

    const hive = ell();
    tile(hive, 4, 4).terrain = "hiveG";
    expect(innerCorners(hive, "you")).toHaveLength(1);
  });

  /**
   * A vein is a bar through the MIDDLE of its tile, so its corners are bare ground. Skipping
   * them left sharp notches all over a colony grown by travel, which threads its own veins
   * through its territory.
   */
  it("fillets into the corner of a vein tile", () => {
    const s = ell();
    put(s, 4, 4, { owner: "you", struct: "vein", soldiers: 0 });
    recomputeConnectivity(s);
    expect(innerCorners(s, "you")).toEqual([{ c: 4, r: 4, sx: 1, sy: 1 }]);
  });

  it("draws the fillet as an arc, not a mitre", () => {
    const { s, rec } = scene(ell());
    drawFillets(s);
    expect(rec.of("arc")).toHaveLength(1);
    // Swept about a centre inside the empty cell, one radius in along both axes.
    const [cx, cy] = (rec.of("arc")[0] as Call).args as number[];
    expect(cx).toBeGreaterThan(4 * 40);
    expect(cy).toBeGreaterThan(4 * 40);
    expect(rec.fills()).toContain(ownerCol("you").toLowerCase());
  });

  /** A fillet across a cell that is still filling in paints colour the reveal has not reached. */
  it("waits for the three cells to finish revealing", () => {
    const st = ell();
    const { s, rec } = scene(st);
    s.reveal.begin([{ at: { c: 4, r: 3 }, edge: "L", prev: null }]);
    drawFillets(s);
    expect(rec.of("arc")).toHaveLength(0);
  });

  it("greys the fillet out with the arm it belongs to", () => {
    const s = blankGame();
    // A detached L — no nest anywhere, so nothing is connected.
    put(s, 3, 3, { owner: "you", struct: "stable", soldiers: 2 });
    put(s, 4, 3, { owner: "you", struct: "stable", soldiers: 2 });
    put(s, 3, 4, { owner: "you", struct: "stable", soldiers: 2 });
    recomputeConnectivity(s);
    const { s: sc, rec } = scene(s);
    drawFillets(sc);
    expect(rec.fills()).not.toContain(ownerCol("you").toLowerCase());
  });
});

/**
 * LOSING GROUND.
 *
 * The engine clears a destroyed tile the instant it dies, so without this the ground simply
 * is not there the next time you look — a venom hit that eats a four-tile trail is the
 * biggest thing that can happen on a turn and had no animation at all. The tile gets a stay
 * of execution: it holds, whites out, and shatters.
 */
describe("destroying a tile", () => {
  const clock = () => vi.useFakeTimers({ toFake: ["performance", "Date"] });

  const frame = (fx: FxLayer): Recorder => {
    const rec = makeRecorder();
    const l = new Layout(13);
    l.ts = 40; l.ox = 0; l.oy = 0; l.width = 520; l.height = 520;
    fx.draw(rec.ctx, l);
    return rec;
  };

  /** The cell shape is built with `rrect`, which is the only thing here using `arcTo`. */
  const cells = (rec: Recorder): number => rec.of("arcTo").length / 4;

  const pruned = (at: { c: number; r: number }): EngineEvent =>
    ({ type: "veinPruned", at, owner: "you" });

  it("holds the tile on screen after the engine has cleared it", () => {
    clock();
    const fx = new FxLayer();
    animate([pruned({ c: 3, r: 3 })], { reveal: new RevealTracker(), fx });
    const rec = frame(fx);
    expect(cells(rec), "nothing was drawn where the tile used to be").toBe(1);
    expect(rec.fills()).toContain(ownerCol("you").toLowerCase());
    vi.useRealTimers();
  });

  it("whites the tile out before it goes", () => {
    clock();
    const fx = new FxLayer();
    animate([pruned({ c: 3, r: 3 })], { reveal: new RevealTracker(), fx });
    const early = frame(fx).fills().filter((f) => f.startsWith("rgba(255,255,255"));
    vi.advanceTimersByTime(CRUMBLE_MS * 0.35);
    const late = frame(fx).fills().filter((f) => f.startsWith("rgba(255,255,255"));
    const alpha = (f: string): number => Number(/,([\d.]+)\)$/.exec(f)?.[1] ?? 0);
    expect(alpha(late[0] as string)).toBeGreaterThan(alpha(early[0] as string));
    vi.useRealTimers();
  });

  it("is gone once the destruction has run", () => {
    clock();
    const fx = new FxLayer();
    animate([pruned({ c: 3, r: 3 })], { reveal: new RevealTracker(), fx });
    vi.advanceTimersByTime(CRUMBLE_MS + 50);
    expect(frame(fx).calls).toHaveLength(0);
    vi.useRealTimers();
  });

  /** A collapse travels; a row of tiles blinking out at once reads as a glitch. */
  it("staggers a whole trail collapsing", () => {
    clock();
    const fx = new FxLayer();
    animate([pruned({ c: 3, r: 3 }), pruned({ c: 4, r: 3 }), pruned({ c: 5, r: 3 })],
      { reveal: new RevealTracker(), fx });
    // One is going and the other two still stand, until it is their turn.
    expect(cells(frame(fx)), "one vanished before its turn").toBe(3);
    expect(frame(fx).calls.filter((c) => c.fn === "stroke").length, "all three started on the same frame").toBe(1);
    vi.advanceTimersByTime(150);
    expect(frame(fx).calls.filter((c) => c.fn === "stroke").length).toBe(3);
    vi.useRealTimers();
  });

  it("destroys a tile an effect wiped out, and only clashes on one it merely hurt", () => {
    clock();
    const killed = new FxLayer();
    animate([{ type: "effectDamage", at: { c: 2, r: 2 }, kind: "venom", lost: 9, wiped: true, owner: "ai" }],
      { reveal: new RevealTracker(), fx: killed });
    expect(cells(frame(killed))).toBe(1);

    const hurt = new FxLayer();
    animate([{ type: "effectDamage", at: { c: 2, r: 2 }, kind: "venom", lost: 4, wiped: false, owner: "ai" }],
      { reveal: new RevealTracker(), fx: hurt });
    expect(cells(frame(hurt)), "a survivor must not be destroyed").toBe(0);
    expect(frame(hurt).has("stroke"), "a survivor still takes a hit").toBe(true);
    vi.useRealTimers();
  });
});

/**
 * LEAF ARMOUR IS NOT A COLONY OUTLINE.
 *
 * It used to draw as a dashed rounded rect in the owner's colour, which is now exactly what
 * the marching ants are. Fungal Growth armours every frontline tile at once, so one cast
 * filled the board with dashed rings that read as broken colony outlines. Nothing that is
 * not the trail may draw a dashed border.
 */
describe("the leaf after-armour marker", () => {
  const armoured = (): GameState => {
    const s = blankGame();
    put(s, 3, 3, { owner: "you", struct: "stable", soldiers: 4 });
    recomputeConnectivity(s);
    addEffect(s, 3, 3, "armor", "you", 4);
    return s;
  };

  it("does not draw a dashed line", () => {
    const s = armoured();
    const { s: sc, rec } = scene(s);
    drawTileEffects(sc, tile(s, 3, 3));
    const dashes = rec.of("setLineDash").filter((c) => (c.args[0] as number[]).length > 0);
    expect(dashes, "a dashed border is the ants' language, not armour's").toHaveLength(0);
  });

  it("still marks the tile in the owner's colour", () => {
    const s = armoured();
    const { s: sc, rec } = scene(s);
    drawTileEffects(sc, tile(s, 3, 3));
    expect(rec.calls.length).toBeGreaterThan(0);
    const glow = hexA(ownerCol("you", "glow"), 1).slice(0, -3);   // "rgba(r,g,b,"
    expect(rec.fills().some((f) => f.startsWith(glow.toLowerCase()))).toBe(true);
  });

  it("draws nothing on a tile with no effect on it", () => {
    const s = blankGame();
    put(s, 3, 3, { owner: "you", struct: "stable", soldiers: 4 });
    const { s: sc, rec } = scene(s);
    drawTileEffects(sc, tile(s, 3, 3));
    expect(rec.calls).toHaveLength(0);
  });
});

describe("a leaf wall under troops", () => {
  it("is drawn on the ground, and never over the colony standing on it", () => {
    const s = blankGame("small", { you: "leafcutter", ai: "fire" });
    put(s, 3, 3, { owner: "you", struct: "stable", soldiers: 9 });
    recomputeConnectivity(s);
    const bare = draw(s, tile(s, 3, 3)).calls.length;
    addEffect(s, 3, 3, "leaf", "you", 3);
    expect(draw(s, tile(s, 3, 3)).calls).toHaveLength(bare);
    const { s: sc, rec } = scene(s);
    drawLeafWalls(sc);
    expect(rec.fills()).toHaveLength(1);
  });
});

describe("whose ability it is", () => {
  const ground = (ai: "leafcutter" | "fire", owner: "you" | "ai", kind: "leaf" | "fire" | "venom"): string => {
    const s = blankGame("small", { you: "leafcutter", ai });
    addEffect(s, 3, 3, kind, owner, 3);
    const { s: sc, rec } = scene(s);
    if (kind === "leaf") drawLeafWalls(sc); else drawTileEffects(sc, tile(s, 3, 3));
    return rec.fills()[0] ?? "";
  };
  const light = (rgba: string): number =>
    (/(\d+),(\d+),(\d+)/.exec(rgba) ?? []).slice(1).reduce((sum, v) => sum + Number(v), 0);

  it("paints the enemy's darker when both sides field the same colony", () => {
    for (const kind of ["leaf", "fire", "venom"] as const) {
      const mine = ground("leafcutter", "you", kind), theirs = ground("leafcutter", "ai", kind);
      expect(light(mine), kind).toBeGreaterThan(light(theirs) * 1.5);
      expect(ground("fire", "ai", kind), "changed where there was nothing to tell apart").toBe(mine);
    }
  });
});

/**
 * TAKING GROUND OFF SOMEBODY.
 *
 * A tile that had to be beaten blanks out the way a destroyed one does, and the colony that
 * beat it is filling underneath as the flash clears. Walking onto empty ground destroys
 * nothing, so it just fills.
 */
describe("a tile changing hands", () => {
  const clock = () => vi.useFakeTimers({ toFake: ["performance", "Date"] });

  const frame = (fx: FxLayer): Recorder => {
    const rec = makeRecorder();
    const l = new Layout(13);
    l.ts = 40; l.ox = 0; l.oy = 0; l.width = 520; l.height = 520;
    fx.draw(rec.ctx, l);
    return rec;
  };
  /** The blink paints the whole cell; nothing else in this batch fills a rounded cell. */
  const whites = (rec: Recorder): string[] =>
    rec.fills().filter((f) => f.startsWith("rgba(255,255,255"));

  const run = (events: EngineEvent[]): FxLayer => {
    const fx = new FxLayer();
    const reveal = new RevealTracker();
    reveal.reduced = false;
    animate(events, { reveal, fx });
    return fx;
  };

  it("blanks a tile taken off the enemy", () => {
    clock();
    const fx = run([{ type: "capture", at: { c: 2, r: 2 }, owner: "you", from: "R", previous: "ai" }]);
    vi.advanceTimersByTime(90);
    expect(whites(frame(fx)).length).toBeGreaterThan(0);
    vi.useRealTimers();
  });

  it("clears again so the new owner shows through", () => {
    clock();
    const fx = run([{ type: "capture", at: { c: 2, r: 2 }, owner: "you", from: "R", previous: "ai" }]);
    const alpha = (): number => Number(/,([\d.]+)\)$/.exec(whites(frame(fx))[0] ?? "rgba(0,0,0,0)")?.[1] ?? 0);
    vi.advanceTimersByTime(90);
    const peak = alpha();
    vi.advanceTimersByTime(150);
    expect(alpha(), "the flash has to fade off the tile").toBeLessThan(peak);
    vi.useRealTimers();
  });

  it("does not blank plain expansion onto empty ground", () => {
    clock();
    const fx = run([{ type: "capture", at: { c: 2, r: 2 }, owner: "you", from: "R", previous: null }]);
    vi.advanceTimersByTime(90);
    expect(whites(frame(fx)), "nothing was beaten there").toHaveLength(0);
    vi.useRealTimers();
  });

  /** A wild garrison has no owner, but it still had to be fought through. */
  it("blanks a wild garrison that was fought off", () => {
    clock();
    const fx = run([
      { type: "combat", at: { c: 2, r: 2 }, attacker: "you", from: "R", won: true, survivors: 4 },
      { type: "capture", at: { c: 2, r: 2 }, owner: "you", from: "R", previous: null },
    ]);
    vi.advanceTimersByTime(90);
    expect(whites(frame(fx)).length).toBeGreaterThan(0);
    vi.useRealTimers();
  });

  /** Each tile blanks as its own turn in the run comes round, not all on frame one. */
  it("waits its turn in a multi-tile run", () => {
    clock();
    const fx = run([
      { type: "capture", at: { c: 2, r: 2 }, owner: "you", from: "R", previous: "ai" },
      { type: "capture", at: { c: 3, r: 2 }, owner: "you", from: "R", previous: "ai" },
      { type: "capture", at: { c: 4, r: 2 }, owner: "you", from: "R", previous: "ai" },
    ]);
    expect(whites(frame(fx))).toHaveLength(1);
    vi.advanceTimersByTime(REVEAL_MS_PER_TILE);
    expect(whites(frame(fx)).length).toBeGreaterThan(1);
    vi.useRealTimers();
  });
});

/**
 * A held resource pays three a turn where a plain stable pays one, and nothing on the board
 * said so. Under a colony the stone breathes; unowned it sits still, because an idle seam
 * is not producing anything.
 */
describe("a worked resource seam", () => {
  /**
   * The gem is drawn as diamonds: a moveTo, three lineTo, a closePath. The cell fill under
   * an owned tile rounds its corners with arcTo, so it cannot be mistaken for one.
   */
  const firstDiamondRadius = (rec: Recorder): number => {
    const c = rec.calls;
    for (let i = 0; i + 4 < c.length; i++) {
      if ((c[i] as Call).fn !== "moveTo") continue;
      if ((c[i + 1] as Call).fn !== "lineTo" || (c[i + 2] as Call).fn !== "lineTo") continue;
      if ((c[i + 3] as Call).fn !== "lineTo" || (c[i + 4] as Call).fn !== "closePath") continue;
      return ((c[i + 1] as Call).args[0] as number) - ((c[i] as Call).args[0] as number);
    }
    return 0;
  };

  /** Sampled right across the bloom's period, so it cannot pass or fail on one lucky frame. */
  const gemOverTime = (owner: "you" | null): number[] => {
    const s = blankGame();
    put(s, 3, 3, { terrain: "resource", owner, struct: owner ? "stable" : null, soldiers: owner ? 3 : 0 });
    recomputeConnectivity(s);
    const sizes: number[] = [];
    for (let i = 0; i < 16; i++) {
      const { s: sc, rec } = scene(s);
      drawTile(sc, tile(s, 3, 3));
      sizes.push(Number(firstDiamondRadius(rec).toFixed(4)));
      vi.advanceTimersByTime(250);
    }
    return sizes;
  };

  it("blooms while a colony holds it", () => {
    vi.useFakeTimers({ toFake: ["performance", "Date"] });
    const sizes = gemOverTime("you");
    expect(sizes[0], "no gem was drawn at all").not.toBe(0);
    expect(new Set(sizes).size, "the stone must catch the light at some point").toBeGreaterThan(1);
    vi.useRealTimers();
  });

  /** A short swell in a long period. A gem that is always blooming is just a brighter gem. */
  it("is still for most of the time", () => {
    vi.useFakeTimers({ toFake: ["performance", "Date"] });
    const sizes = gemOverTime("you");
    const commonest = sizes.filter((n) => n === sizes.slice().sort()[0]).length;
    expect(commonest / sizes.length).toBeGreaterThan(0.5);
    vi.useRealTimers();
  });

  it("sits still while nobody does", () => {
    vi.useFakeTimers({ toFake: ["performance", "Date"] });
    const sizes = gemOverTime(null);
    expect(sizes[0]).not.toBe(0);
    expect(new Set(sizes).size, "an idle seam is not producing anything").toBe(1);
    vi.useRealTimers();
  });
});

/** The board layer has to hand its reveal state to the tracer, or none of that reaches the screen. */
describe("drawing the trail against a live reveal", () => {
  const twoTiles = (): GameState => {
    const s = blankGame();
    put(s, 3, 3, { owner: "you", struct: "stable", soldiers: 2 });
    put(s, 4, 3, { owner: "you", struct: "stable", soldiers: 2 });
    recomputeConnectivity(s);
    return s;
  };

  it("draws only the ground that has finished filling", () => {
    const settled = scene(twoTiles());
    drawTrails(settled.s);

    const filling = scene(twoTiles());
    filling.s.reveal.reduced = false;
    filling.s.reveal.begin([{ at: { c: 4, r: 3 }, edge: "L", prev: null }]);
    drawTrails(filling.s);

    // How far right the traced path reaches: one tile ends at x=160, two at x=200.
    const reach = (rec: Recorder): number => Math.max(
      ...rec.calls.filter((c) => c.fn === "moveTo" || c.fn === "arcTo")
        .map((c) => c.args[0] as number),
    );
    expect(reach(filling.rec), "the outline ran ahead of the fill")
      .toBeLessThan(reach(settled.rec));
  });
});

/**
 * THE HIVE, ONCE SOMEBODY HOLDS IT.
 *
 * Violet is the colour of the thing nobody owns — it is what makes the shared objective read
 * as neutral. Leaving the slab on captured tiles said the prize still belonged to the board.
 */
describe("a captured hive tile", () => {
  // The hive's own colour. Two more violets used to be here — the slab under her and its
  // lit face — and they are gone with it (§ THE QUEEN IS A CIRCLE AND A NUMBER).
  const VIOLETS = ["#b14de0"];

  const drawn = (owner: "you" | null): string[] => {
    const s = blankGame("small");
    s.hive.phase = owner ? "buff" : "awake";
    s.hive.owner = owner;
    const q = hiveCells(s).find((t) => t.terrain === "hiveQ") as { c: number; r: number };
    if (owner) put(s, q.c, q.r, { owner, struct: "stable", soldiers: 8 });
    recomputeConnectivity(s);
    const { s: sc, rec } = scene(s);
    drawTile(sc, tile(s, q.c, q.r));
    return rec.fills().concat(rec.calls.map((c) => (c.stroke ?? "").toLowerCase()));
  };

  it("is painted in the holder's colour, not the hive's", () => {
    const used = drawn("you");
    for (const v of VIOLETS) expect(used, `still ${v}`).not.toContain(v);
    expect(used.some((f) => f.includes(ownerCol("you", "glow").toLowerCase().slice(1)))
      || used.includes(ownerCol("you", "glow").toLowerCase())).toBe(true);
  });

  it("keeps the violet while it is still nobody's", () => {
    expect(drawn(null).some((f) => VIOLETS.includes(f))).toBe(true);
  });
});

/**
 * THE SURGE, MADE VISIBLE.
 *
 * The surge is a colony-wide effect — every tile is producing more — so it has to look like
 * one. A wave leaves the queen and washes out across EVERYTHING the holder owns, each tile
 * lighting as the front reaches its distance from her.
 */
describe("the surge wave", () => {
  /** A colony strung out along a row, so distance from the queen is easy to reason about. */
  const board = (phase: "buff" | "awake"): GameState => {
    const s = blankGame("small");
    s.hive.phase = phase;
    s.hive.owner = phase === "buff" ? "you" : null;
    const q = hiveCells(s).find((t) => t.terrain === "hiveQ") as { c: number; r: number };
    for (let i = 0; i <= 3; i++) {
      put(s, q.c, q.r + i, { owner: "you", struct: i === 0 ? "stable" : "stable", soldiers: 3 });
    }
    recomputeConnectivity(s);
    return s;
  };

  /** Which rows the wave painted this frame, as tile rows. */
  const litRows = (s: GameState): number[] => {
    const { s: sc, rec } = scene(s);
    drawSurge(sc);
    return rec.calls.filter((c) => c.fn === "moveTo").map((c) => Math.round((c.args[1] as number) / 40));
  };

  it("washes over the colony while the surge runs", () => {
    vi.useFakeTimers({ toFake: ["performance", "Date"] });
    const s = board("buff");
    const seen: number[] = [];
    for (let i = 0; i < 20; i++) { seen.push(litRows(s).length); vi.advanceTimersByTime(60); }
    expect(Math.max(...seen), "nothing ever lights up").toBeGreaterThan(0);
    expect(new Set(seen).size, "the wave has to MOVE").toBeGreaterThan(1);
    vi.useRealTimers();
  });

  /**
   * The whole point of the change: it is not a hive effect, it is a colony effect. A tile
   * three away from the queen has to light up too.
   */
  it("reaches ground far from the queen", () => {
    vi.useFakeTimers({ toFake: ["performance", "Date"] });
    const s = board("buff");
    const q = hiveCells(s).find((t) => t.terrain === "hiveQ") as { r: number };
    let reached = false;
    for (let i = 0; i < 40; i++) {
      if (litRows(s).some((r) => r >= q.r + 3)) { reached = true; break; }
      vi.advanceTimersByTime(30);
    }
    expect(reached, "the wave never left the hive").toBe(true);
    vi.useRealTimers();
  });

  it("leaves the queen before it reaches the far end", () => {
    vi.useFakeTimers({ toFake: ["performance", "Date"] });
    const s = board("buff");
    const q = hiveCells(s).find((t) => t.terrain === "hiveQ") as { r: number };
    const at = (row: number): number => {
      for (let i = 0; i < 60; i++) {
        if (litRows(s).includes(row)) return i;
        vi.advanceTimersByTime(20);
      }
      return 999;
    };
    const queenAt = at(q.r);
    vi.setSystemTime(0);
    const farAt = at(q.r + 3);
    expect(queenAt, "the far tile lit before the queen did").toBeLessThan(farAt);
    vi.useRealTimers();
  });

  /** Pinned to t = 0, where the front sits on the queen — the one moment it must be silent. */
  it("draws nothing when nobody holds her", () => {
    vi.useFakeTimers({ toFake: ["performance", "Date"] });
    const s = board("awake");
    const { s: sc, rec } = scene(s);
    drawSurge(sc);
    expect(rec.of("fill"), "a colony with no surge is pulsing").toHaveLength(0);
    vi.useRealTimers();
  });
});

/**
 * A held resource pays three a turn where a plain stable pays one, and nothing on the board
 * said so. Under a colony the stone breathes; unowned it sits still, because an idle seam
 * is not producing anything.
 */
describe("a worked resource seam", () => {
  /**
   * The gem is drawn as diamonds: a moveTo, three lineTo, a closePath. The cell fill under
   * an owned tile rounds its corners with arcTo, so it cannot be mistaken for one.
   */
  const firstDiamondRadius = (rec: Recorder): number => {
    const c = rec.calls;
    for (let i = 0; i + 4 < c.length; i++) {
      if ((c[i] as Call).fn !== "moveTo") continue;
      if ((c[i + 1] as Call).fn !== "lineTo" || (c[i + 2] as Call).fn !== "lineTo") continue;
      if ((c[i + 3] as Call).fn !== "lineTo" || (c[i + 4] as Call).fn !== "closePath") continue;
      return ((c[i + 1] as Call).args[0] as number) - ((c[i] as Call).args[0] as number);
    }
    return 0;
  };

  /** Sampled right across the bloom's period, so it cannot pass or fail on one lucky frame. */
  const gemOverTime = (owner: "you" | null): number[] => {
    const s = blankGame();
    put(s, 3, 3, { terrain: "resource", owner, struct: owner ? "stable" : null, soldiers: owner ? 3 : 0 });
    recomputeConnectivity(s);
    const sizes: number[] = [];
    for (let i = 0; i < 16; i++) {
      const { s: sc, rec } = scene(s);
      drawTile(sc, tile(s, 3, 3));
      sizes.push(Number(firstDiamondRadius(rec).toFixed(4)));
      vi.advanceTimersByTime(250);
    }
    return sizes;
  };

  it("blooms while a colony holds it", () => {
    vi.useFakeTimers({ toFake: ["performance", "Date"] });
    const sizes = gemOverTime("you");
    expect(sizes[0], "no gem was drawn at all").not.toBe(0);
    expect(new Set(sizes).size, "the stone must catch the light at some point").toBeGreaterThan(1);
    vi.useRealTimers();
  });

  /** A short swell in a long period. A gem that is always blooming is just a brighter gem. */
  it("is still for most of the time", () => {
    vi.useFakeTimers({ toFake: ["performance", "Date"] });
    const sizes = gemOverTime("you");
    const commonest = sizes.filter((n) => n === sizes.slice().sort()[0]).length;
    expect(commonest / sizes.length).toBeGreaterThan(0.5);
    vi.useRealTimers();
  });

  it("sits still while nobody does", () => {
    vi.useFakeTimers({ toFake: ["performance", "Date"] });
    const sizes = gemOverTime(null);
    expect(sizes[0]).not.toBe(0);
    expect(new Set(sizes).size, "an idle seam is not producing anything").toBe(1);
    vi.useRealTimers();
  });
});

/** The board layer has to hand its reveal state to the tracer, or none of that reaches the screen. */
describe("drawing the trail against a live reveal", () => {
  const twoTiles = (): GameState => {
    const s = blankGame();
    put(s, 3, 3, { owner: "you", struct: "stable", soldiers: 2 });
    put(s, 4, 3, { owner: "you", struct: "stable", soldiers: 2 });
    recomputeConnectivity(s);
    return s;
  };

  it("draws only the ground that has finished filling", () => {
    const settled = scene(twoTiles());
    drawTrails(settled.s);

    const filling = scene(twoTiles());
    filling.s.reveal.reduced = false;
    filling.s.reveal.begin([{ at: { c: 4, r: 3 }, edge: "L", prev: null }]);
    drawTrails(filling.s);

    // How far right the traced path reaches: one tile ends at x=160, two at x=200.
    const reach = (rec: Recorder): number => Math.max(
      ...rec.calls.filter((c) => c.fn === "moveTo" || c.fn === "arcTo")
        .map((c) => c.args[0] as number),
    );
    expect(reach(filling.rec), "the outline ran ahead of the fill")
      .toBeLessThan(reach(settled.rec));
  });
});

/**
 * THE HIVE, ONCE SOMEBODY HOLDS IT.
 *
 * Violet is the colour of the thing nobody owns — it is what makes the shared objective read
 * as neutral. Leaving the slab on captured tiles said the prize still belonged to the board.
 */
describe("a captured hive tile", () => {
  // The hive's own colour. Two more violets used to be here — the slab under her and its
  // lit face — and they are gone with it (§ THE QUEEN IS A CIRCLE AND A NUMBER).
  const VIOLETS = ["#b14de0"];

  const drawn = (owner: "you" | null): string[] => {
    const s = blankGame("small");
    s.hive.phase = owner ? "buff" : "awake";
    s.hive.owner = owner;
    const q = hiveCells(s).find((t) => t.terrain === "hiveQ") as { c: number; r: number };
    if (owner) put(s, q.c, q.r, { owner, struct: "stable", soldiers: 8 });
    recomputeConnectivity(s);
    const { s: sc, rec } = scene(s);
    drawTile(sc, tile(s, q.c, q.r));
    return rec.fills().concat(rec.calls.map((c) => (c.stroke ?? "").toLowerCase()));
  };

  it("is painted in the holder's colour, not the hive's", () => {
    const used = drawn("you");
    for (const v of VIOLETS) expect(used, `still ${v}`).not.toContain(v);
    expect(used.some((f) => f.includes(ownerCol("you", "glow").toLowerCase().slice(1)))
      || used.includes(ownerCol("you", "glow").toLowerCase())).toBe(true);
  });

  it("keeps the violet while it is still nobody's", () => {
    expect(drawn(null).some((f) => VIOLETS.includes(f))).toBe(true);
  });
});

/**
 * THE ROUT.
 *
 * Flee emitted nothing the renderer understood, so garrisons vanished off one tile and
 * appeared on another with no streak, no fill and no sign they had run — the single biggest
 * reason the ability read as broken rather than dramatic.
 */
describe("animating a rout", () => {
  const rout = (over: Partial<Extract<EngineEvent, { type: "fled" }>> = {}): EngineEvent => ({
    type: "fled", from: { c: 3, r: 2 }, to: { c: 5, r: 2 }, owner: "ai", count: 6,
    claimed: true, ...over,
  });

  const run = (events: EngineEvent[]) => {
    const reveal = new RevealTracker();
    reveal.reduced = false;
    const fx = new FxLayer();
    animate(events, { reveal, fx });
    return { reveal, fx };
  };

  it("fills the ground the runner took", () => {
    const { reveal } = run([rout()]);
    expect(reveal.get(5, 2), "the tile it ran to never filled in").toBeDefined();
    expect(reveal.get(5, 2)?.edge, "it fills from the side the runner came from").toBe("L");
  });

  it("does not re-fill ground the colony already held", () => {
    const { reveal } = run([rout({ claimed: false })]);
    expect(reveal.get(5, 2)).toBeUndefined();
  });

  it("draws nothing for a garrison that had nowhere to run", () => {
    const { reveal, fx } = run([rout({ to: null })]);
    expect(reveal.animating).toBe(false);
    const rec = makeRecorder();
    const l = new Layout(13);
    l.ts = 40; l.ox = 0; l.oy = 0; l.width = 520; l.height = 520;
    fx.draw(rec.ctx, l);
    expect(rec.calls).toHaveLength(0);
  });

  /** A tile somebody else was pushed ONTO never emptied, so it must not white out. */
  it("blanks the tile that emptied, but not one another runner landed on", () => {
    vi.useFakeTimers({ toFake: ["performance", "Date"] });
    const { fx } = run([
      rout({ from: { c: 3, r: 2 }, to: { c: 5, r: 2 } }),
      rout({ from: { c: 5, r: 2 }, to: { c: 7, r: 2 } }),
    ]);
    const rec = makeRecorder();
    const l = new Layout(13);
    l.ts = 40; l.ox = 0; l.oy = 0; l.width = 520; l.height = 520;
    vi.advanceTimersByTime(60);
    fx.draw(rec.ctx, l);
    // The blink paints a whole rounded cell, whose path starts one corner radius in.
    const corner = 40 * 0.2;
    const blanked = rec.calls.filter((c) => c.fn === "moveTo").map((c) => c.args[0] as number);
    expect(blanked, "the tile it left never whited out").toContain(3 * 40 + corner);
    expect(blanked, "a tile another runner landed on must not white out")
      .not.toContain(5 * 40 + corner);
    vi.useRealTimers();
  });
});

/**
 * A TILE TAKEN OFF THE PLAYER MUST BE SEEN TO BE TAKEN — even when a travel crosses it.
 *
 * Reported from a real match: "the enemy played his tile across mine, through my line of
 * tiles, destroying one in the process." The engine turned out to be innocent — eight
 * thousand audited turns found no action reaching anywhere it should not
 * (`engine/__tests__/reach.test.ts`). This is what was actually happening, and it is a
 * drawing bug.
 *
 * An ability is a free extra action (§4.10), so one turn can EAT a tile out of the middle
 * of a line and then send a column along the ground it just took. `travel()` lays a
 * `veinLaid` only over ground that was EMPTY, so the tile it just captured is not in the
 * travel's reveal run — but the animator skipped any capture that merely sat on the travel
 * PATH. So that tile got no fill and no white-out: it simply was the other colour on the
 * next frame, under a comet flying across it. Which is exactly what "he went through my
 * line" looks like from the sofa.
 */
describe("a capture under a travel", () => {
  const eaten: Coord = { c: 2, r: 2 };
  const batch = (): EngineEvent[] => [
    { type: "abilityCast", owner: "ai", kind: "swarm", name: "Feeding Swarm" },
    { type: "devoured", at: eaten, into: { c: 2, r: 3 }, owner: "ai", count: 4 },
    { type: "capture", at: eaten, owner: "ai", from: "R", previous: "you" },
    // Empty ground further along the send, which IS the travel's own reveal run.
    { type: "veinLaid", at: { c: 2, r: 1 }, owner: "ai" },
    {
      type: "travel", owner: "ai", count: 9,
      path: [{ c: 0, r: 2 }, { c: 1, r: 2 }, eaten, { c: 2, r: 1 }],
    },
  ];

  it("fills the tile it took, rather than snapping it to the new colour", () => {
    const reveal = new RevealTracker();
    reveal.reduced = false;
    animate(batch(), { reveal, fx: new FxLayer() });
    // Mid-animation it must be part-filled. Settled (1) means it never animated at all.
    reveal.step(performance.now() + 10);
    expect(reveal.progress(eaten.c, eaten.r), "the captured tile never filled in").toBeLessThan(1);
  });

  it("whites the tile out, so the ground reads as beaten rather than repainted", () => {
    const reveal = new RevealTracker();
    reveal.reduced = false;
    const fx = new FxLayer();
    const blink = vi.spyOn(fx, "blink");
    animate(batch(), { reveal, fx });
    const hit = blink.mock.calls.some(([at]) => at.c === eaten.c && at.r === eaten.r);
    expect(hit, "the tile changed hands with no white-out").toBe(true);
    blink.mockRestore();
  });

  it("still fills a vein that no travel laid", () => {
    /*
     * The other half of the same predicate, and it is load-bearing: "is this tile in a
     * travel's reveal run" is BOTH "on the path" and "claimed". A vein laid with no travel
     * in the batch at all — an ability's trail — is claimed and on no path, so it has to
     * open its own reveal or it would never fill in.
     */
    const reveal = new RevealTracker();
    reveal.reduced = false;
    animate([{ type: "veinLaid", at: { c: 5, r: 5 }, owner: "you" }], {
      reveal, fx: new FxLayer(),
    });
    reveal.step(performance.now() + 10);
    expect(reveal.progress(5, 5), "a lone vein never filled").toBeLessThan(1);
  });

  it("still leaves the travel's OWN new ground to the travel's single sweep", () => {
    // The fix must not go the other way and open a second front over the trail — that is
    // the bug the pre-scan exists to prevent (§5, "a travel's trail is emitted BEFORE").
    const reveal = new RevealTracker();
    reveal.reduced = false;
    const begin = vi.spyOn(reveal, "begin");
    animate(batch(), { reveal, fx: new FxLayer() });
    const trailRuns = begin.mock.calls.filter(([tiles]) =>
      tiles.some((t) => t.at.c === 2 && t.at.r === 1));
    expect(trailRuns, "the trail opened more than one reveal").toHaveLength(1);
    begin.mockRestore();
  });
});

/**
 * WHERE YOU MAY GO IS WHITE.
 *
 * The rings marking a move's legal targets were drawn in the mover's own glow. That was
 * fine on one drawn forest floor and is not fine now: the ground is a painted region, so
 * no single hue reads against every map, and a pale skin puts the offer in the same colour
 * as the colony making it. White is the one mark that stands out over anything, and it is
 * what the SELECTION ring already uses — so the pair reads as one language.
 */
describe("the move targets", () => {
  const ringColours = (rec: Recorder): string[] =>
    rec.of("stroke").map((c) => (c.stroke ?? "").toLowerCase());

  it("are stroked white, whichever colony is moving", () => {
    for (const current of ["you", "ai"] as const) {
      const state = blankGame();
      const { s, rec } = scene(state, {
        current, selection: { c: 1, r: 1 }, valid: [{ c: 2, r: 1 }, { c: 1, r: 2 }],
      });
      drawSelection(s);
      const strokes = ringColours(rec);
      expect(strokes.length, "nothing was stroked").toBeGreaterThan(0);
      for (const col of strokes) expect(col, `${current} drew a target in ${col}`).toBe("#ffffff");
      expect(strokes).not.toContain(ownerCol(current, "glow").toLowerCase());
    }
  });

  /** ...and they are still DASHED, which is what tells a target from the tile picked up. */
  it("are dashed, and the selection ring is not", () => {
    const state = blankGame();
    const { s, rec } = scene(state, { selection: { c: 1, r: 1 }, valid: [{ c: 2, r: 1 }] });
    drawSelection(s);
    const dashes = rec.of("setLineDash").map((c) => c.args[0] as number[]);
    expect(dashes.some((d) => d.length > 0 && d.every((n) => n > 0)), "no dashed ring").toBe(true);
  });
});

/**
 * THE QUEEN IS A CIRCLE AND A NUMBER, AND NOTHING ELSE.
 *
 * She used to sit on a violet SLAB the same rounded shape a colony's own tiles are drawn
 * as, with spore stalks erupting from the middle one — so the thing nobody owns was drawn
 * like a unit standing on the board. Asked for directly: the circle and the garrison, and
 * not even the tile shape.
 */
describe("the neutral hive", () => {
  const SLAB = ["#7c4fd0", "#9166e0", "#a99ab8", "#bbaec8"];

  const queen = (): { rec: Recorder; cells: number } => {
    const s = blankGame("small");
    s.hive.phase = "awake";
    s.hive.owner = null;
    const q = hiveCells(s).find((t) => t.terrain === "hiveQ") as { c: number; r: number };
    put(s, q.c, q.r, { soldiers: 12 });
    const { s: sc, rec } = scene(s);
    drawTile(sc, tile(s, q.c, q.r));
    return { rec, cells: 0 };
  };

  it("draws no slab under her", () => {
    const fills = queen().rec.fills();
    for (const v of SLAB) expect(fills, `the slab's ${v} is back`).not.toContain(v);
    expect(fills, "the slab's drop shadow is back").not.toContain(MAP.groundShade.toLowerCase());
  });

  /**
   * Counted rather than named: the stalks were five curves with a cap on the end of each,
   * so putting them back takes the arcs on her tile from two to seven. The shield beside
   * her number is drawn with curves of its own, which is why this cannot simply ask
   * whether anything was stroked.
   */
  it("draws no spore stalks", () => {
    const { rec } = queen();
    expect(rec.of("arc").length, "the five stalk caps are back").toBeLessThan(4);
    const glow = (COL["hive-soft"] ?? "#d9c2ff").toLowerCase();
    const strokes = rec.calls.map((c) => (c.stroke ?? "").toLowerCase());
    expect(strokes, "the stalks are stroked on her tile again").not.toContain(glow);
  });

  it("still draws her circle and her garrison", () => {
    const { rec } = queen();
    expect(rec.of("arc").length).toBeGreaterThan(0);
    expect(rec.fills()).toContain((COL.hive ?? "#b14de0").toLowerCase());
    expect(rec.texts()).toContain("12");
  });

  /** The queen is the big circle and a guard the small one — which is what the stalks said. */
  it("draws the queen larger than a guard", () => {
    const s = blankGame("small");
    s.hive.phase = "awake";
    const q = hiveCells(s).find((t) => t.terrain === "hiveQ") as { c: number; r: number };
    const g = hiveCells(s).find((t) => t.terrain === "hiveG") as { c: number; r: number };
    const radius = (c: number, r: number): number => {
      const { s: sc, rec } = scene(s);
      drawTile(sc, tile(s, c, r));
      return Math.max(...rec.of("arc").map((a) => a.args[2] as number));
    };
    expect(radius(q.c, q.r)).toBeGreaterThan(radius(g.c, g.r));
  });
});

/** "Fortify ability has no indication on affected tiles after it is used. We need some." */
describe("a fortified colony", () => {
  const gold = "#f2b632";
  const marked = (g: GameState, c: number, r: number): boolean => {
    const { s, rec } = scene(g);
    drawTileEffects(s, tile(g, c, r));
    return rec.calls.some((call) => call.stroke === gold);
  };
  it("is framed in gold on every tile that defends, for as long as it is braced", () => {
    const g = blankGame();
    put(g, 0, 8, { owner: "you", struct: "nest", soldiers: 10 });
    put(g, 1, 8, { owner: "you", struct: "stable", soldiers: 6 });
    put(g, 2, 8, { owner: "you", struct: "vein", soldiers: 0 });
    put(g, 8, 0, { owner: "ai", struct: "nest", soldiers: 10 });
    expect(marked(g, 1, 8)).toBe(false);
    g.shield.you = 3;
    expect([marked(g, 0, 8), marked(g, 1, 8)]).toEqual([true, true]);
    expect(marked(g, 2, 8), "a trail defends nothing").toBe(false);
    expect(marked(g, 8, 0), "the other side was marked").toBe(false);
    expect(marked(g, 4, 7), "empty ground was marked").toBe(false);
    g.shield.you = 0;
    expect(marked(g, 1, 8), "it outlived the ability").toBe(false);
  });
});
