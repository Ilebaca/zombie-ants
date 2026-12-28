import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { MemoryStore, ProfileStore, REGIONS, ROAD_CHAPTER_STOPS, TOUR_VERSION, stopColony } from "../../platform";
import { App } from "../app";
import { HomeLife } from "../home-life";
import { AIRS, descent, falling, quake, rain, smoke, snow, spell } from "../life/air";
import type { Ctx, Room } from "../life/kit";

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
const PHONE: Room = { wide: 842, high: 1822 }, SMALL: Room = { wide: 842, high: 1495 }, TABLET: Room = { wide: 1396, high: 1862 };
type Place = [number, number];
/** Where things have been put down, by the first move of each. */
const places = (draw: (ctx: Ctx) => void): Place[] => {
  const { ctx, calls } = pen();
  draw(ctx);
  return calls.filter(([call]) => call === "translate").map(([, args]) => args as Place);
};

describe("what is in the air behind Home", () => {
  it("is something in every area, at any moment, on any screen, and puts the pen back as it found it", () => {
    expect(AIRS).toHaveLength(REGIONS.length);
    for (const [i, air] of AIRS.entries()) for (const room of [PHONE, SMALL, TABLET]) {
      let drawn = 0;
      for (const t of moments(90, 0.41)) {
        const { ctx, calls, depth } = pen();
        air(ctx, t, room);
        drawn += calls.length;
        expect([i, t, depth(), ctx.globalAlpha]).toEqual([i, t, 0, 1]);
      }
      expect(drawn, String(i + 1)).toBeGreaterThan(500);
    }
  });

  it("lets the spider down from over the top of the screen to under the foot of it, never up and never off its thread", () => {
    for (const room of [PHONE, SMALL, TABLET]) {
      let last: Place | null = null, trips = 0, over = false;
      const across = new Set<number>();
      for (const t of moments(170, 0.05)) {
        const { ctx, calls } = pen();
        descent(ctx, t, room);
        const at = calls.find(([call]) => call === "translate")?.[1] as Place | undefined;
        if (!at) { last = null; continue; }
        const [x, y] = at;
        if (!last) { expect(y).toBeLessThan(-20); trips++; over = false; across.add(Math.round(x)); } else expect(y).toBeGreaterThan(last[1]);
        if (y > room.high + 20) over = true;
        else if (!over) expect((calls.find(([call]) => call === "quadraticCurveTo")?.[1] as number[]).slice(2)).toEqual([x, y - 8]);
        expect(x).toBeGreaterThan(room.wide * 0.3); expect(x).toBeLessThan(room.wide * 0.8);
        last = at;
        if (y > room.high + 80) expect(over).toBe(true);
      }
      expect(trips).toBeGreaterThanOrEqual(3);
      expect(across.size).toBe(trips);          // Somewhere else every time.
    }
  });

  it("lets its leaves fall straight down the whole of the screen, rocking a little, with no wind to throw them about", () => {
    let last: Place | undefined, left = 0, right = 0, seen = 0, top = 999, foot = 0;
    for (const t of moments(400, 0.05)) {
      const now = places((ctx) => falling(ctx, t, PHONE, 1, [["#000", "#000"]]))[0];
      if (now && last && now[1] > last[1] - 600) {      // The same leaf as a moment ago.
        seen++;
        expect(now[1]).toBeGreaterThan(last[1]);
        left = Math.min(left, now[0]); right = Math.max(right, now[0]);
        expect(right - left).toBeLessThanOrEqual(40);
      } else if (now) left = right = now[0];
      if (now) { top = Math.min(top, now[1]); foot = Math.max(foot, now[1]); }
      last = now;
    }
    expect(seen).toBeGreaterThan(2000);
    expect(top).toBeLessThan(-20); expect(foot).toBeGreaterThan(PHONE.high + 20);
  });

  it("never stops raining, nor snowing, and reaches both sides and the foot of any screen", () => {
    for (const room of [PHONE, SMALL, TABLET]) for (const fall of [rain, snow]) {
      let left = 999, right = 0, foot = 0;
      for (const t of moments(60, 0.25)) {
        const { ctx, calls } = pen();
        fall(ctx, t, room);
        expect(calls.length).toBeGreaterThan(150);
        for (const [call, args] of calls) if (call === "ellipse") { const [x, y] = args as Place; left = Math.min(left, x); right = Math.max(right, x); foot = Math.max(foot, y); }
      }
      expect(left).toBeLessThan(room.wide * 0.05); expect(right).toBeGreaterThan(room.wide * 0.95); expect(foot).toBeGreaterThan(room.high * 0.95);
    }
  });

  it("has a small earthquake now and then, short and never far, and the smoke comes after it", () => {
    const all = moments(200, 0.034).map((t) => ({ t, far: Math.hypot(...quake(t)) }));
    const moving = all.filter(({ far }) => far > 0);
    expect(Math.max(...moving.map(({ far }) => far))).toBeGreaterThan(1.5);
    expect(Math.max(...moving.map(({ far }) => far))).toBeLessThan(5);
    expect(moving.length / all.length).toBeLessThan(0.08);
    const starts = moving.filter(({ t }, i) => i === 0 || t - (moving[i - 1]?.t ?? 0) > 10).map(({ t }) => t);
    expect(starts).toHaveLength(5);
    for (const start of starts) {
      expect(places((ctx) => smoke(ctx, start - 1, PHONE))).toHaveLength(0);
      expect(places((ctx) => smoke(ctx, start + 6, PHONE)).length).toBeGreaterThan(0);
    }
  });

  it("has smoke come over, go, and come back the other way", () => {
    const middle = (t: number): number => { const all = places((ctx) => smoke(ctx, t, PHONE)); return all.length ? all.reduce((sum, [x]) => sum + x, 0) / all.length : NaN; };
    expect(middle(3)).toBeNaN();
    expect(middle(18)).toBeGreaterThan(middle(9));
    expect(middle(30)).toBeNaN();
    expect(middle(58)).toBeLessThan(middle(49));
    expect([0, 9, 10.5, 13, 16, 20, 33].map((t) => spell(t, 10, 20, 6, 2))).toEqual([0, 0, 0.25, 1, 0, 0, 1]);
  });
});

describe("the canvas it is on", () => {
  let home: HTMLElement, drawn: ReturnType<typeof pen>, clock = 0, frames: FrameRequestCallback[] = [], size = [390, 844];
  const life = new HomeLife();
  /** So many pictures, a thirtieth of a second apart. */
  const run = (count: number): void => {
    for (let i = 0; i < count; i++) { clock += 34; vi.advanceTimersByTime(34); const now = frames; frames = []; for (const frame of now) frame(clock); }
  };
  const canvas = (): HTMLCanvasElement | null => home.querySelector(".home-life");
  const pictures = (): number => drawn.calls.filter(([call]) => call === "clearRect").length;

  beforeEach(() => {
    vi.useFakeTimers();
    drawn = pen(); clock = 1000; frames = []; size = [390, 844];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => drawn.ctx) as never);
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal("cancelAnimationFrame", () => { frames = []; });
    home = document.createElement("div");
    Object.defineProperty(home, "clientWidth", { get: () => size[0] });
    Object.defineProperty(home, "clientHeight", { get: () => size[1] });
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
    // The shade over the foot of the painting is the first layer, and a second one of it darkens the top.
    expect(css).toMatch(/#home\.quaking \{[^}]*background-repeat: no-repeat, repeat;/);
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
  it("is the size of the screen, whatever that turns into, and is measured by it", () => {
    const rooms = vi.fn();
    const forest = AIRS[0] as (typeof AIRS)[number];
    (AIRS as Array<(typeof AIRS)[number]>)[0] = (_ctx, _t, room) => rooms(room);
    try {
      life.start(home, () => true);
      run(3);
      const shape = (): [number, number, Room] => [canvas()?.width ?? 0, canvas()?.height ?? 0, rooms.mock.calls.at(-1)?.[0] as Room];
      expect(shape().slice(0, 2)).toEqual([390, 844]);
      expect(shape()[2].wide).toBeCloseTo(842); expect(shape()[2].high).toBeCloseTo(1822, 0);
      size = [320, 568]; run(2);
      expect(shape().slice(0, 2)).toEqual([320, 568]);
      expect(shape()[2].wide).toBeCloseTo(842); expect(shape()[2].high).toBeCloseTo(1494.6, 0);
      size = [768, 1024]; run(2);
      // Nothing gets bigger than on a big phone: there is only more of it.
      expect(shape()[2].wide).toBeGreaterThan(1300);
    } finally { (AIRS as Array<(typeof AIRS)[number]>)[0] = forest; }
  });
  it("picks up where it was after a pause, and starts again in another area", () => {
    const times: Array<[number, number]> = [], was = [...AIRS], airs = AIRS as Array<(typeof AIRS)[number]>;
    for (const i of [0, 1]) airs[i] = (_ctx, t) => { times.push([i, t]); };
    try {
      let seen = true;
      life.start(home, () => seen);
      run(60);
      const [, before] = times.at(-1) as [number, number];
      expect(before).toBeGreaterThan(1.5);
      seen = false; run(200); seen = true; run(15);
      const [, after] = times.at(-1) as [number, number];
      expect(after).toBeGreaterThan(before); expect(after - before).toBeLessThan(1);
      home.dataset.chapter = "5"; run(1);
      expect(times.at(-1)?.[0]).toBe(0); expect(times.at(-1)?.[1]).toBeGreaterThan(before);
      home.dataset.chapter = "6"; run(1);
      expect(times.at(-1)?.[0]).toBe(1); expect(times.at(-1)?.[1]).toBeLessThan(0.1);
    } finally { was.forEach((air, i) => { airs[i] = air; }); }
  });
  it("shakes the painting at the volcano, and leaves it where it was", () => {
    let seen = true;
    const shaking = (): boolean => home.classList.contains("quaking") && /px$/.test(home.style.getPropertyValue("--quake-x"));
    const still = (): boolean => !home.classList.contains("quaking") && !home.style.getPropertyValue("--quake-x") && !home.style.getPropertyValue("--quake-y");
    life.start(home, () => seen);
    run(110);
    expect(still()).toBe(true);                  // The forest does not.
    home.dataset.chapter = "11";
    run(90);
    expect(still()).toBe(true);
    run(25);
    expect(shaking()).toBe(true);
    seen = false; run(1);
    expect(still()).toBe(true);
    seen = true; run(15);
    expect(shaking()).toBe(true);
    run(120);
    expect(still()).toBe(true);
    life.start(home, () => true);
    run(115);
    expect(shaking()).toBe(true);
    life.stop();
    expect(still()).toBe(true);
  });
  it("is gone when Home is, and there is only ever one", () => {
    life.start(home, () => true);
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
