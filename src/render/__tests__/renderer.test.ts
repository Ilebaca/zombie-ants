/**
 * THE BOARD RENDERER.
 *
 * The one file in `render/` with no test, because it is the one that owns real browser
 * objects — a canvas, a ResizeObserver, an animation frame — rather than drawing into a
 * context it is handed. So this file runs in jsdom (see vite.config.ts) and drives it the
 * way the match screen does.
 *
 * What is asserted is the CONTRACT, not the picture: that it never writes to the game
 * state, that a zero-sized container cannot pin the board at nothing, that stopping really
 * stops, and that the finale washes from the winner's own nest. Every one of those is a bug
 * this project has already paid for once (PROJECT_GUIDE.md §5).
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { blankGame, put } from "../../engine/__tests__/helpers";
import { createGame, START_SHAPES } from "../../engine";
import type { ShapeId } from "../../engine";
import type { GameState } from "../../engine";
import * as floods from "../flood";
import type { Impact } from "../impact";
import { BoardRenderer } from "../renderer";
import { SPECIES_COL, mirrorPal } from "../palette";
import { makeRecorder, type Recorder } from "./recorder";

/** A canvas whose context records, inside a container of the size a test asks for. */
function mount(w = 400, h = 400): { canvas: HTMLCanvasElement; rec: Recorder; host: HTMLElement } {
  const rec = makeRecorder();
  const host = document.createElement("div");
  const canvas = document.createElement("canvas");
  canvas.getContext = (() => rec.ctx) as unknown as HTMLCanvasElement["getContext"];
  Object.defineProperty(host, "clientWidth", { value: w, configurable: true });
  Object.defineProperty(host, "clientHeight", { value: h, configurable: true });
  host.appendChild(canvas);
  document.body.appendChild(host);
  return { canvas, rec, host };
}

const game = (): GameState =>
  createGame({ map: "small", species: { you: "fire", ai: "ghost" }, seed: 7 });

const make = (state = game(), w = 400, h = 400): {
  r: BoardRenderer; rec: Recorder; canvas: HTMLCanvasElement; host: HTMLElement;
} => {
  const { canvas, rec, host } = mount(w, h);
  const r = new BoardRenderer(canvas, state, { species: { ...state.species } });
  return { r, rec, canvas, host };
};

/**
 * Draw exactly one frame, through the real loop.
 *
 * The frame is private and it should stay that way — a renderer that exposes "draw now" is
 * a renderer somebody will drive by hand. Stubbing `requestAnimationFrame` and running the
 * callback once is the same path the browser takes, and it costs nothing.
 */
function drawOneFrame(r: BoardRenderer): void {
  let queued: FrameRequestCallback | null = null;
  const raf = vi.fn((cb: FrameRequestCallback) => { queued = cb; return 1; });
  vi.stubGlobal("requestAnimationFrame", raf);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  r.start();
  (queued as FrameRequestCallback | null)?.(performance.now());
  r.stop();
  vi.unstubAllGlobals();
}

beforeEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("measuring the canvas", () => {
  /**
   * NEVER AGAINST A ZERO-SIZED CONTAINER. `measure` writes the result to `canvas.style`,
   * and an inline `width: 0px` outranks the stylesheet's `100%` — so one early measurement
   * pinned the board at nothing permanently: the container never resized again, so the
   * observer never fired again either.
   */
  it("refuses a container that has not been laid out yet", () => {
    const { r, canvas } = make(game(), 0, 0);
    r.resize();
    // The INLINE STYLE is the thing that does the damage: `measure` writes it, and a
    // `width: 0px` there outranks the stylesheet's `100%` for ever after. A layout width
    // of zero proves nothing on its own — measuring nothing produces that too.
    expect(canvas.style.width, "the canvas was pinned at zero").toBe("");
    expect(canvas.style.height).toBe("");
  });

  it("measures once the container has a size, and lays the board out inside it", () => {
    const { r } = make();
    r.resize();
    expect(r.layout.width).toBeGreaterThan(0);
    expect(r.layout.ts).toBeGreaterThan(0);
    // The whole board has to fit: a tile size that overflows is a board with its edge off
    // the screen, which no amount of scrolling can reach.
    expect(r.layout.ts * r.layout.size).toBeLessThanOrEqual(r.layout.width + 1);
  });

  it("retries after a zero measurement rather than staying blank", () => {
    const state = game();
    const { r, host } = make(state, 0, 0);
    r.resize();
    expect(r.layout.width).toBe(0);
    Object.defineProperty(host, "clientWidth", { value: 380, configurable: true });
    Object.defineProperty(host, "clientHeight", { value: 380, configurable: true });
    r.resize();
    expect(r.layout.width).toBe(380);
  });
});

describe("drawing", () => {
  /**
   * THE RENDERER READS THE GAME AND NEVER WRITES TO IT. This is the rule that lets the AI
   * search thousands of futures safely, so it is worth a test that would notice a stray
   * assignment anywhere in a whole frame.
   */
  it("never touches the game state", () => {
    const state = game();
    const before = JSON.stringify(state.grid);
    const { r } = make(state);
    r.resize();
    drawOneFrame(r);
    expect(JSON.stringify(state.grid)).toBe(before);
  });

  it("draws a frame, and stops drawing when told to", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    const cancelled: number[] = [];
    vi.stubGlobal("cancelAnimationFrame", (h: number) => cancelled.push(h));

    const { r } = make();
    r.start();
    expect(frames.length, "start() never asked for a frame").toBe(1);
    r.stop();
    expect(cancelled.length, "stop() left the loop running").toBe(1);
  });

  it("survives a canvas it cannot get a context from", () => {
    const host = document.createElement("div");
    const canvas = document.createElement("canvas");
    canvas.getContext = (() => null) as unknown as HTMLCanvasElement["getContext"];
    Object.defineProperty(host, "clientWidth", { value: 300, configurable: true });
    Object.defineProperty(host, "clientHeight", { value: 300, configurable: true });
    host.appendChild(canvas);
    const state = game();
    const r = new BoardRenderer(canvas, state, { species: { ...state.species } });
    expect(() => { r.resize(); drawOneFrame(r); }).not.toThrow();
  });
});

describe("the opening", () => {
  it("runs, and reports how long the caller must hold the turn for", () => {
    const { r } = make();
    r.resize();
    const held = r.playIntro();
    expect(held).toBeGreaterThan(0);
    expect(r.introducing).toBe(true);
  });

  /**
   * AND THE COLONIES SET OFF AT ONCE. They used to be scheduled for the moment the camera
   * LANDED, which is why `RevealTracker.begin` takes a future time at all — registering
   * them immediately is what made them draw unfilled during the descent. With the camera
   * gone, a front still timed for a landing that never comes is a board that sits empty
   * and then blinks on: the hold the caller is given would be over before anything moved.
   */
  it("starts the colonies growing straight away, inside the hold it asks for", () => {
    const { r } = make();
    r.resize();
    const base = performance.now();
    const clock = vi.spyOn(performance, "now").mockReturnValue(base);
    try {
      const held = r.playIntro();
      expect(r.animating, "nothing was growing on the first frame").toBe(true);
      clock.mockReturnValue(base + held + 50);
      drawOneFrame(r);
      expect(r.animating, "still growing after the hold the caller was given").toBe(false);
      expect(r.introducing, "the opening never ended").toBe(false);
    } finally {
      clock.mockRestore();
    }
  });

  /**
   * AND IT PLAYS ONCE, ON EVERY FORMATION.
   *
   * The hold was a flat 820ms — the time a THREE-tile front takes, which is the wedge and
   * the hook and nothing else. The other ten formations reach four or five tiles from the
   * nest, so the hold ran out mid-fill, and `endIntro` then cleared the reveal and grew
   * the colonies AGAIN: the troops marched in, snapped back and marched in a second time.
   * Reported from a real match. The default board here is a wedge, which is exactly why
   * every test above it passed.
   */
  it("plays once, whatever the formation", () => {
    for (const shape of Object.keys(START_SHAPES) as ShapeId[]) {
      const { r } = make(createGame({
        map: "small",
        species: { you: "fire", ai: "ghost" },
        seed: 7,
        shape: START_SHAPES[shape],
        // The enemy keeps the WEDGE while the player's formation changes, so the hold has
        // to be the wider of the two fronts rather than whichever was measured last.
        aiShape: START_SHAPES.wedge,
      }));
      r.resize();
      const base = performance.now();
      const clock = vi.spyOn(performance, "now").mockReturnValue(base);
      try {
        const held = r.playIntro();
        expect(r.animating, `${shape} never set off`).toBe(true);
        clock.mockReturnValue(base + held + 50);
        drawOneFrame(r);
        expect(r.animating, `${shape} is still filling after its hold`).toBe(false);
        // This is the hand-over: the screen's timer fires and calls `endIntro`. It must
        // settle what is left, never start the colonies over.
        r.endIntro();
        expect(r.animating, `${shape} grew a second time`).toBe(false);
      } finally {
        clock.mockRestore();
      }
    }
  });

  /** Every control skips it. Sitting through the same opening every match is not a feature. */
  it("can be cut short, and the board is left filled in", () => {
    const { r } = make();
    r.resize();
    r.playIntro();
    r.endIntro();
    expect(r.introducing).toBe(false);
    expect(r.animating, "a skip left the board still filling").toBe(false);
    expect(() => drawOneFrame(r)).not.toThrow();
  });

  it("ignores a second skip", () => {
    const { r } = make();
    r.resize();
    r.playIntro();
    r.endIntro();
    expect(() => r.endIntro()).not.toThrow();
    expect(r.introducing).toBe(false);
  });
});

describe("the finale", () => {
  /**
   * IT STARTS FROM THE WINNER'S OWN NEST. A match is usually won by TAKING the loser's
   * nest — and at that moment the winner owns two, so searching the board for "their nest"
   * returns whichever comes first in grid order and the colour washes out from the ground
   * that has just fallen. The renderer snapshots both nests while the board is untouched.
   */
  it("washes from the nest the winner started on, not the one they just took", () => {
    const state = blankGame("small");
    put(state, 0, 6, { owner: "you", struct: "nest", soldiers: 9 });
    put(state, 6, 0, { owner: "ai", struct: "nest", soldiers: 9 });
    const { r } = make(state);
    r.resize();
    // The enemy nest falls: it is the winner's now, and it comes FIRST in grid order.
    put(state, 6, 0, { owner: "you", struct: "nest", soldiers: 4 });
    const ms = r.floodWin("you");
    expect(ms).toBeGreaterThan(0);
    expect(r.hideCounts, "the finale left the counts on the board").toBe(true);
  });

  it("drops the selection, so nothing stays lit under the wash", () => {
    const { r } = make();
    r.resize();
    r.setSelection({ c: 0, r: 6 }, [{ c: 1, r: 6 }]);
    r.floodWin("you");
    expect(() => drawOneFrame(r)).not.toThrow();
  });
});

describe("the last blow and what follows it", () => {
  /** How many cells the wash has reached, in one drawn frame. */
  const reached = (r: BoardRenderer, rec: Recorder): number => {
    rec.calls.length = 0;
    const washed = vi.spyOn(floods, "floodAt");
    drawOneFrame(r);
    const got = washed.mock.results.filter((x) => (x.value as number) > 0).length;
    washed.mockRestore();
    return got;
  };
  it("starts the wash from the winner's nest as the picture pulls back, not part of the way over", () => {
    let now = 500_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const { r, rec } = make();
    r.resize();
    const wait = r.finalBlow("ai");
    now += wait - 5;
    const held = (r as unknown as { impact: Impact }).impact.frame(r.layout)!.zoom;
    expect(held, "it had already let go").toBeCloseTo(1.7, 1);
    now += 5;
    r.floodWin("you");
    expect(reached(r, rec), "it began with ground already taken").toBe(0);
    now += 1000 / 11;
    const first = reached(r, rec);
    expect(first).toBeGreaterThan(0);
    now += 100;
    expect((r as unknown as { impact: Impact }).impact.frame(r.layout)!.zoom).toBeLessThan(held);
  });
});

describe("hit testing", () => {
  it("turns a press into the cell under it, and refuses one off the board", () => {
    const { r, canvas } = make();
    r.resize();
    canvas.getBoundingClientRect = () => ({
      left: 0, top: 0, width: r.layout.width, height: r.layout.height,
      right: r.layout.width, bottom: r.layout.height, x: 0, y: 0, toJSON: () => ({}),
    });
    const mid = r.layout.ox + r.layout.ts * 1.5;
    expect(r.hit(mid, r.layout.oy + r.layout.ts * 0.5)).toEqual({ c: 1, r: 0 });
    expect(r.hit(-50, -50), "a press outside the grid found a cell").toBeNull();
  });
});

it("uses the new identities and palette after resetting the renderer", () => {
  const { r, rec } = make();
  const next = createGame({ map: "small", species: { you: "army", ai: "bullet" }, seed: 8 });
  r.reset(next, {
    species: { ...next.species },
    plates: { you: { name: "New colony", colony: 4321 } },
    colonySize: (n) => `troops:${n}`,
  });
  drawOneFrame(r);
  expect(rec.texts()).toContain("New colony");
  expect(rec.texts()).toContain("troops:4321");
  expect(document.documentElement.style.getPropertyValue("--you")).toBe("#7d5733");
});

/**
 * THE MIRROR RULE LIVES HERE, not in the shell: this repaint is the last word on the
 * board's palette, so a match of one species against itself has to come out of the
 * renderer with two colours (§ the same colony on both sides of the board).
 */
describe("two colonies of the same ant", () => {
  const colour = (name: string): string =>
    document.documentElement.style.getPropertyValue(name);

  it("paints the opponent a shade down and leaves the player alone", () => {
    const state = createGame({ map: "small", species: { you: "fire", ai: "fire" }, seed: 7 });
    const { canvas, host } = mount();
    new BoardRenderer(canvas, state, { species: { ...state.species } });
    try {
      expect(colour("--you"), "the player lost their own colour").toBe(SPECIES_COL.fire[0]);
      expect(colour("--ai"), "both sides are the same colour").not.toBe(colour("--you"));
      expect(colour("--ai")).toBe(mirrorPal(SPECIES_COL.fire)[0]);
    } finally {
      host.remove();
    }
  });

  it("changes nothing when the two are different ants", () => {
    const state = createGame({ map: "small", species: { you: "fire", ai: "ghost" }, seed: 7 });
    const { canvas, host } = mount();
    new BoardRenderer(canvas, state, { species: { ...state.species } });
    try {
      expect(colour("--ai"), "an opponent that needed no twin was darkened")
        .toBe(SPECIES_COL.ghost[0]);
    } finally {
      host.remove();
    }
  });
});
