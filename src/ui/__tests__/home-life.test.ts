import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { MemoryStore, ProfileStore, ROAD_CHAPTER_STOPS, TOUR_VERSION, stopColony } from "../../platform";
import { App } from "../app";
import { FIRST, HomeLife, Programme, RARELY } from "../home-life";
import { ACTS } from "../life/acts";
import type { Act } from "../life/acts";
import { areaAt, blink, lids } from "../life/areas";
import type { Ctx } from "../life/kit";
import { falling, spell, sway } from "../life/weather";

/** A canvas that draws nothing, and will not be given a number that is not one. */
function pen(): { ctx: Ctx; calls: Array<[string, unknown[]]>; depth: () => number } {
  const calls: Array<[string, unknown[]]> = [];
  let depth = 0;
  const state: Record<string, unknown> = { globalAlpha: 1 };
  const ctx = new Proxy(state, {
    get: (_t, key: string) => (key in state ? state[key] : (...args: unknown[]) => {
      for (const arg of args) if (typeof arg === "number" && !Number.isFinite(arg)) throw new Error(`${key}(${args.join()})`);
      if ((key === "ellipse" && ((args[2] as number) < 0 || (args[3] as number) < 0)) || (key === "arc" && (args[2] as number) < 0)) throw new Error(`${key}: a negative radius`);
      if (key === "save") depth++;
      if (key === "restore") depth--;
      calls.push([key, args]);
      return key === "createRadialGradient" ? { addColorStop: () => {} } : undefined;
    }),
    set: (_t, key: string, value) => {
      if (typeof value === "number" && !Number.isFinite(value)) throw new Error(`${key} = ${value}`);
      state[key] = value;
      return true;
    },
  }) as unknown as Ctx;
  return { ctx, calls, depth: () => depth };
}
const moments = (seconds: number, step = 0.13): number[] => Array.from({ length: Math.floor(seconds / step) }, (_, i) => i * step);
const named = (name: string): Act => ACTS.flat().find((act) => act.name === name) as Act;

describe("what goes on behind Home", () => {
  it("can be drawn at any moment of any area, and puts the pen back as it found it", () => {
    for (let region = 1; region <= 10; region++) {
      const area = areaAt(region, 1);
      for (const act of area.acts) for (const t of [...moments(act.seconds), act.seconds]) {
        const { ctx, depth } = pen();
        act.draw(ctx, t, 0.4);
        lids(ctx, area, act.shut?.(t) ?? 0);
        expect([region, act.name, t, depth(), ctx.globalAlpha]).toEqual([region, act.name, t, 0, 1]);
      }
      for (const t of moments(90, 0.41)) {
        const { ctx, depth } = pen();
        area.air(ctx, t);
        expect([region, t, depth(), ctx.globalAlpha]).toEqual([region, t, 0, 1]);
      }
    }
  });

  it("gives every area but the cave, the tundra and the amber a story of its own or more, and no two of a name", () => {
    expect(ACTS).toHaveLength(10);
    for (const [i, acts] of ACTS.entries()) expect(acts.length > 0, String(i + 1)).toBe(i < 6 || i === 9);
    const names = ACTS.flat().map((act) => act.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("has somebody looking out only of a mound nobody has reached yet", () => {
    const mouths = [1154, 1006, 884, 636.5];       // The second mound to the fifth, by how far down they are.
    for (let region = 1; region <= 10; region++) for (let step = 1; step <= 5; step++) {
      const out = areaAt(region, step).acts.filter((act) => act.name === "somebody home");
      expect(out).toHaveLength(step < 5 ? 1 : 0);
      if (!out[0]) continue;
      const { ctx, calls } = pen();
      out[0].draw(ctx, 2, 0);
      const mouth = calls.find(([call]) => call === "ellipse")?.[1][1] as number;
      expect(mouths.indexOf(mouth)).toBeGreaterThanOrEqual(step - 1);
    }
  });

  it("keeps the fish over open water, both ways, and as something rare", () => {
    const fish = named("fish");
    expect(fish.rare).toBe(true);
    // Between the roots on the left and the ones on the right, and below those at the back.
    for (const t of moments(fish.seconds, 0.05)) {
      const { ctx, calls } = pen();
      fish.draw(ctx, t, 0);
      // The first move is to where the fish is. Any after it are about the fish.
      for (const [, [x, y]] of calls.filter(([call]) => call === "translate").slice(0, 1) as Array<[string, [number, number]]>) {
        expect(x).toBeGreaterThan(580); expect(x).toBeLessThan(690);
        expect(y).toBeGreaterThan(415); expect(y).toBeLessThan(495);
      }
    }
  });

  it("lets the spider down from over the top of the screen to under the foot of it, never up and never off its thread", () => {
    const spider = named("spider");
    for (const seed of [0, 0.5, 1]) {
      const way = moments(spider.seconds, 0.05).map((t) => {
        const { ctx, calls } = pen();
        spider.draw(ctx, t, seed);
        const [x, y] = calls.find(([call]) => call === "translate")?.[1] as [number, number];
        const thread = calls.find(([call]) => call === "quadraticCurveTo")?.[1] as number[] | undefined;
        if (y < 1880) expect(thread?.slice(2)).toEqual([x, y - 8]);
        expect(x).toBeGreaterThan(320); expect(x).toBeLessThan(680);
        return y;
      });
      expect(way[0]).toBeLessThan(-20);
      expect(way.at(-1)).toBeGreaterThan(1900);
      for (let i = 1; i < way.length; i++) expect((way[i] as number) - (way[i - 1] as number)).toBeGreaterThan(0);
    }
  });

  it("lets its leaves fall straight down, rocking a little, with no wind to throw them about", () => {
    const at = (t: number): [number, number] | undefined => {
      const { ctx, calls } = pen();
      falling(ctx, t, 1, 11, [["#000", "#000"]]);
      return calls.find(([call]) => call === "translate")?.[1] as [number, number] | undefined;
    };
    let last: [number, number] | undefined, left = 0, right = 0, seen = 0;
    for (const t of moments(300, 0.05)) {
      const now = at(t);
      if (now && last && now[1] > last[1] - 600) {      // The same leaf as a moment ago.
        seen++;
        expect(now[1]).toBeGreaterThan(last[1]);
        left = Math.min(left, now[0]); right = Math.max(right, now[0]);
        expect(right - left).toBeLessThanOrEqual(40);
      } else if (now) left = right = now[0];
      last = now;
    }
    expect(seen).toBeGreaterThan(2000);
  });

  it("never stops snowing on the tundra", () => {
    for (const t of moments(120, 0.5)) {
      const { ctx, calls } = pen();
      areaAt(8, 1).air(ctx, t);
      expect(calls.filter(([call]) => call === "ellipse").length).toBeGreaterThan(70);
    }
  });

  it("rains all the time in the rainforest", () => {
    for (const t of moments(60, 0.25)) {
      const { ctx, calls } = pen();
      areaAt(4, 1).air(ctx, t);
      expect(calls.filter(([call]) => call === "stroke").length).toBeGreaterThan(80);
    }
  });

  it("has things come over for a while, go, and come again", () => {
    const at = [0, 9, 10.5, 13, 16, 20, 33].map((t) => spell(t, 10, 20, 6, 2));
    expect(at).toEqual([0, 0, 0.25, 1, 0, 0, 1]);
  });

  it("blinks, and mostly does not", () => {
    const all = moments(300, 0.02).map(blink);
    expect(Math.max(...all)).toBe(1);
    expect(Math.min(...all)).toBe(0);
    expect(all.filter((shut) => shut > 0.01).length / all.length).toBeLessThan(0.08);
  });

  it("holds the grass still at its edges and at its foot", () => {
    const { ctx, calls } = pen();
    sway(ctx, 1, 1, { naturalWidth: 842, naturalHeight: 1871 } as HTMLImageElement, [[100, 300, 400, 600]]);
    const parts = calls.map(([, args]) => args.slice(5) as [number, number, number, number]);
    expect(parts.length).toBeGreaterThan(20);
    for (let i = 0; i < parts.length; i += 2) {
      const [a, b] = [parts[i], parts[i + 1]] as [number[], number[]] as [[number, number, number], [number, number, number]];
      expect(a[0]).toBe(100);
      expect(a[0] + a[2]).toBeCloseTo(b[0]);        // No gap between the halves of a row.
      expect(b[0] + b[2]).toBeCloseTo(300);
    }
    const lean = (i: number): number => (parts[i] as number[])[2] as number;
    expect(Math.abs(lean(0) - 100)).toBeLessThan(0.01);
    expect(Math.abs(lean(parts.length - 2) - 100)).toBeLessThan(0.5);
    expect(lean(Math.floor(parts.length / 4) * 2)).toBeGreaterThan(102);
  });
});

describe("whose turn it is", () => {
  const act = (name: string, more: Partial<Act> = {}): Act => ({ name, seconds: 1, draw: () => {}, ...more });

  it("is everybody's once before it is anybody's again, and never the same one twice running", () => {
    const programme = new Programme(["a", "b", "c"].map((name) => act(name)));
    let last = "";
    for (let round = 0; round < 40; round++) {
      const names = [0, 1, 2].map(() => programme.next()?.name ?? "");
      expect([...names].sort()).toEqual(["a", "b", "c"]);
      expect(names[0]).not.toBe(last);
      last = names[2] as string;
    }
  });
  it("does not go quiet when there is only one", () => {
    expect(new Programme([]).next()).toBeNull();
    const alone = new Programme([act("a"), act("fish", { rare: true })], () => 0.99);
    for (let i = 0; i < 5; i++) expect(alone.next()?.name).toBe("a");
  });
  it("sees a rare one now and then", () => {
    let n = 7;
    const random = (): number => (n = (n * 16807) % 2147483647) / 2147483647;
    const programme = new Programme([act("a"), act("b"), act("fish", { rare: true })], random);
    const seen = Array.from({ length: 4000 }, () => programme.next()?.name);
    const fish = seen.filter((name) => name === "fish").length, rounds = seen.filter((name) => name === "a").length;
    expect(Math.abs((fish / rounds) * 100 - RARELY)).toBeLessThan(4);
  });
});

describe("the canvas it is on", () => {
  let home: HTMLElement, drawn: ReturnType<typeof pen>, clock = 0, frames: FrameRequestCallback[] = [];
  const life = new HomeLife();
  /** So many pictures, a thirtieth of a second apart. */
  const run = (count: number): void => {
    for (let i = 0; i < count; i++) { clock += 34; vi.advanceTimersByTime(34); const now = frames; frames = []; for (const frame of now) frame(clock); }
  };
  const canvas = (): HTMLCanvasElement | null => home.querySelector(".home-life");
  const pictures = (): number => drawn.calls.filter(([call]) => call === "clearRect").length;

  beforeEach(() => {
    vi.useFakeTimers();
    drawn = pen(); clock = 1000; frames = [];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => drawn.ctx) as never);
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal("cancelAnimationFrame", () => { frames = []; });
    home = document.createElement("div");
    home.dataset.chapter = "1";
    home.appendChild(document.createElement("header"));
    document.body.appendChild(home);
  });
  afterEach(() => { life.stop(); home.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("is under everything there is to press, and cannot be pressed", () => {
    life.start(home, () => true);
    expect(home.firstElementChild).toBe(canvas());
    expect(canvas()?.getAttribute("aria-hidden")).toBe("true");
    const css = readFileSync("src/ui/home-life.css", "utf8");
    expect(css).toMatch(/pointer-events: none/);
    expect(css).toMatch(/z-index: 0/);
  });
  it("draws while Home is looked at and not otherwise", () => {
    let seen = true;
    life.start(home, () => seen);
    run(10);
    expect(pictures()).toBeGreaterThan(5);
    expect(canvas()?.classList.contains("on")).toBe(true);
    seen = false;
    run(1);
    const before = pictures();
    run(60);
    expect(pictures()).toBe(before);
    expect(canvas()?.classList.contains("on")).toBe(false);
    seen = true;
    run(20);
    expect(pictures()).toBeGreaterThan(before);
  });
  it("puts on a story after a moment, and picks up where it was after a pause", () => {
    const draws = vi.spyOn(named("birds"), "draw");
    vi.spyOn(Math, "random").mockReturnValue(0);      // The first of them.
    home.dataset.chapter = "6";
    let seen = true;
    life.start(home, () => seen);
    run(Math.floor((FIRST * 1000) / 34) - 5);
    expect(draws).not.toHaveBeenCalled();
    run(20);
    expect(draws).toHaveBeenCalled();
    const at = (): number => draws.mock.calls.at(-1)?.[1] as number;
    const before = at();
    seen = false; run(200); seen = true; run(15);
    expect(at()).toBeGreaterThan(before);
    expect(at() - before).toBeLessThan(1);
  });
  it("goes where the colony goes, and is gone when Home is", () => {
    const later = vi.spyOn(named("cough"), "draw");
    vi.spyOn(Math, "random").mockReturnValue(0);
    life.start(home, () => true);
    run(10);
    home.dataset.chapter = "11";
    run(110);
    expect(later).toHaveBeenCalled();
    life.start(home, () => true);
    expect(home.querySelectorAll(".home-life")).toHaveLength(1);
    run(3);
    home.remove();
    run(3);
    expect(canvas()).toBeNull();
    expect(frames).toHaveLength(0);
  });
  it("leaves the painting alone for somebody who asked for less movement, or a phone that cannot", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    life.start(home, () => true);
    expect(canvas()).toBeNull();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    life.start(home, () => true);
    expect(canvas()).toBeNull();
  });
});

describe("in the app", () => {
  let host: HTMLElement, app: App, drawn: ReturnType<typeof pen>;
  const open = (colony: number, chapterSeen: number): void => {
    const store = new ProfileStore(new MemoryStore());
    store.update((p) => { p.tourSeen = TOUR_VERSION; p.newsSeen = 9e15; p.colony = colony; p.chapterSeen = chapterSeen; });
    app = new App(host, store);
    app.start();
  };
  /** How many pictures are drawn in this long, after this long. */
  const pictures = async (wait = 600, during = 1000): Promise<number> => {
    await vi.advanceTimersByTimeAsync(wait);
    const count = (): number => drawn.calls.filter(([call]) => call === "clearRect").length, before = count();
    await vi.advanceTimersByTimeAsync(during);
    return count() - before;
  };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    drawn = pen();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => drawn.ctx) as never);
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      { x: 0, y: 0, left: 0, top: 0, width: 390, height: 844, right: 390, bottom: 844, toJSON: () => ({}) });
    host = document.createElement("div");
    document.body.appendChild(host);
  });
  afterEach(() => { app.destroy(); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it("holds still while the ground changes under it", async () => {
    open(stopColony(2 * ROAD_CHAPTER_STOPS) + 3, 2);
    expect(await pictures(500, 700)).toBe(0);
    expect(host.querySelector(".home-was")).not.toBeNull();
    expect(await pictures(1500)).toBeGreaterThan(15);
    expect(host.querySelector(".home-was")).toBeNull();
  });
  it("is on Home, moving, and holds still under the menu and on another tab", async () => {
    open(100, 1);
    expect(host.querySelectorAll("#home > .home-life")).toHaveLength(1);
    expect(await pictures()).toBeGreaterThan(15);
    host.querySelector<HTMLElement>(".settingsfab")?.click();
    expect(await pictures()).toBe(0);
    host.querySelector<HTMLElement>('.navitem[data-nav="home"]')?.click();
    expect(await pictures()).toBeGreaterThan(15);
    host.querySelector<HTMLElement>('.navitem[data-nav="shop"]')?.click();
    expect(await pictures()).toBe(0);
    app.destroy();
    expect(host.querySelector(".home-life")).toBeNull();
  });
});
