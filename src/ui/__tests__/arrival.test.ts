/** The first time Home is seen in a new chapter, and only the first. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MemoryStore, ProfileStore, REGIONS, ROAD_CHAPTER_STOPS, TOUR_VERSION, areaUnlocks, chapterOf, normalise, stopColony,
} from "../../platform";
import { App } from "../app";
import { AREA_LOOKS } from "../area-looks";
import { BURST, CLEAR, DONE, LEAVE, LISTED, blend, draw } from "../area-scene";
import type { AreaScene } from "../area-scene";
import { chapterShown } from "../arrival";
import { backdropFor } from "../backdrops";

/** A context that draws nothing and minds nothing. */
const paper = (): CanvasRenderingContext2D => new Proxy({} as Record<string, unknown>, {
  get: (held, key) => held[key as string] ?? ((): unknown =>
    (key === "measureText" ? { width: 300 } : { addColorStop: () => {} })),
}) as unknown as CanvasRenderingContext2D;

const colonyAt = (chapter: number): number => stopColony((chapter - 1) * ROAD_CHAPTER_STOPS) + 3;
let app: App | null = null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  document.body.replaceChildren();
  HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];
  HTMLImageElement.prototype.decode = () => Promise.resolve();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    { x: 0, y: 0, left: 0, top: 0, width: 390, height: 844, right: 390, bottom: 844, toJSON: () => ({}) });
});
afterEach(() => { app?.destroy(); app = null; vi.useRealTimers(); vi.restoreAllMocks(); });

function open(colony: number, seen: number) {
  const store = new ProfileStore(new MemoryStore());
  store.update((p) => { p.colony = colony; p.chapterSeen = seen; p.tourSeen = TOUR_VERSION; p.newsSeen = 9e15; });
  const host = document.createElement("div");
  document.body.appendChild(host);
  app = new App(host, store);
  app.start();
  const home = host.querySelector<HTMLElement>("#home")!;
  return { store, host, home, painted: () => home.style.backgroundImage };
}
/** Enough frames for the paintings to load and the first of it to be up. */
const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(200);

describe("arriving in a new chapter", () => {
  it("fades the old painting off the new one, once", async () => {
    const { store, home, painted } = open(colonyAt(3), 2);
    expect(chapterOf(store.get().colony)).toBe(3);
    expect(painted(), "the new chapter gave itself away").toContain(backdropFor(2));
    await settle();
    const over = home.querySelector<HTMLElement>(".home-was")!;
    expect(over.style.backgroundImage).toContain(backdropFor(2));
    expect(painted()).toContain(backdropFor(3));
    expect(store.get().chapterSeen).toBe(3);
    await vi.advanceTimersByTimeAsync(2000);
    expect(home.querySelector(".home-was")).toBeNull();
    // Falling back and winning it again is not a first time.
    store.update((p) => { p.colony = colonyAt(2); });
    expect(chapterShown(store)).toBe(2);
    store.update((p) => { p.colony = colonyAt(3); });
    expect(chapterShown(store)).toBe(3);
  });

  it("waits for the troops that won it to land", async () => {
    const store = new ProfileStore(new MemoryStore());
    const colony = colonyAt(3);
    store.update((p) => {
      Object.assign(p, { colony, chapterSeen: 2, tourSeen: TOUR_VERSION, newsSeen: 9e15 });
      p.pendingHomeGain = { from: colony - 8, amount: 8 };
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    app = new App(host, store);
    app.start();
    await vi.advanceTimersByTimeAsync(800);
    expect(host.querySelector(".home-gain")).not.toBeNull();
    expect(host.querySelector(".home-was")).toBeNull();
    await vi.advanceTimersByTimeAsync(1500);
    expect(host.querySelector(".home-was")).not.toBeNull();
  });

  it("shows nothing to somebody who is where they were", async () => {
    const { host } = open(colonyAt(6), 6);
    await settle();
    expect(host.querySelector(".home-was, .area-travel")).toBeNull();
    expect(normalise({ colony: colonyAt(6) }).chapterSeen, "an old save was replayed at").toBe(6);
    expect(normalise({ colony: 100, chapterSeen: 900 }).chapterSeen).toBeLessThanOrEqual(50);
  });
});

describe("arriving in a new area", () => {
  beforeEach(() => { HTMLCanvasElement.prototype.getContext = (() => paper()) as unknown as HTMLCanvasElement["getContext"]; });

  it("travels there, names it, and leaves Home in it", async () => {
    const { store, host, painted } = open(colonyAt(6), 5);
    await settle();
    const cover = host.querySelector(".area-travel")!;
    expect(cover.getAttribute("aria-label")).toBe("New area: Desert. Chapters 6–10. Unlocked: "
      + "New home screen, New battle map, 5 new avatars to win, New ants to fight, New trait slot, Granary up to level 2");
    expect(painted()).toContain(backdropFor(5));
    const list = cover.querySelector(".area-unlocks")!;
    await vi.advanceTimersByTimeAsync(CLEAR - 300);
    expect(list.classList.contains("in"), "listed over the tunnel").toBe(false);
    await vi.advanceTimersByTimeAsync(LISTED - CLEAR + 200);
    expect(list.classList.contains("in")).toBe(true);
    await vi.advanceTimersByTimeAsync(LEAVE - LISTED);
    expect(painted()).toContain(backdropFor(6));
    await vi.advanceTimersByTimeAsync(DONE - LEAVE + 100);
    expect(host.querySelector(".area-travel")).toBeNull();
    expect(store.get().chapterSeen).toBe(6);
  });

  it("skips the journey on a tap and the list on the next, and counts as seen", async () => {
    const { store, host } = open(colonyAt(6), 5);
    await settle();
    const cover = host.querySelector<HTMLElement>(".area-travel")!;
    cover.click();
    await vi.advanceTimersByTimeAsync(DONE - LEAVE + 100);
    expect(cover.isConnected, "what was unlocked was skipped as well").toBe(true);
    expect(cover.querySelector(".area-unlocks.in")).not.toBeNull();
    cover.click();
    await vi.advanceTimersByTimeAsync(DONE - LEAVE + 100);
    expect(host.querySelector(".area-travel")).toBeNull();
    expect(store.get().chapterSeen).toBe(6);
  });

  it("plays again if the player was called away in the middle of it", async () => {
    const { store, host } = open(colonyAt(6), 5);
    await vi.advanceTimersByTimeAsync(1200);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(host.querySelector(".area-travel")).toBeNull();
    expect(store.get().chapterSeen).toBe(5);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(host.querySelector(".area-travel")).not.toBeNull();
  });

  it("only fades for somebody who has asked for less motion", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    const { host } = open(colonyAt(6), 5);
    await settle();
    expect(host.querySelector(".area-travel")).toBeNull();
    expect(host.querySelector(".home-was")).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it("draws the area by itself once the light clears", () => {
    // Only the painting is an image and only it may be drawn: no ants, no rocks, no walls.
    const shapes = (t: number): number => {
      let count = 0;
      const ctx = new Proxy({} as Record<string, unknown>, {
        get: (_, key) => (): unknown => {
          if (key === "fill" || key === "stroke") count++;
          return key === "measureText" ? { width: 300 } : { addColorStop: () => {} };
        },
        set: () => true,
      }) as unknown as CanvasRenderingContext2D;
      const [old, next] = [AREA_LOOKS[0]!, AREA_LOOKS[1]!];
      draw(ctx, { from: new Image(), to: new Image(), old, next, name: "Desert", chapters: "", width: 390, height: 844, art: 400, drop: 20 }, t);
      return count;
    };
    expect(shapes(BURST - 400)).toBeGreaterThan(20);
    for (let t = CLEAR; t <= DONE; t += 50) expect(shapes(t), `something over the area at ${t}`).toBe(0);
  });

  it("lists only what the game really opens there", () => {
    expect(areaUnlocks(5, 6, 0)).toEqual({ avatars: 5, slots: 1, granary: 2, rivals: 4, passTraits: null });
    expect(areaUnlocks(5, 6, 2).granary, "a level already dug").toBeNull();
    expect(areaUnlocks(10, 11, 0)).toEqual({ avatars: 5, slots: 1, granary: 3, rivals: 0, passTraits: "uncommon" });
    expect(areaUnlocks(30, 31, 0)).toEqual({ avatars: 5, slots: 0, granary: null, rivals: 0, passTraits: "exceptional" });
    expect(areaUnlocks(4, 11, 0).slots, "two areas at once").toBe(2);
  });

  it("has a look for every area, and can draw any frame of any of them", () => {
    expect(AREA_LOOKS).toHaveLength(REGIONS.length);
    expect(blend(blend("#000000", "#ffffff", 0.5), "#ffffff", 1)).toBe("#ffffff");
    AREA_LOOKS.forEach((next, i) => {
      for (const hex of [...next.rock, ...next.studs, next.light]) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
      const scene: AreaScene = {
        from: new Image(), to: new Image(), old: AREA_LOOKS[Math.max(0, i - 1)]!, next,
        name: REGIONS[i]!, chapters: "Chapters 1–5", width: 390, height: 844, art: 400, drop: 20,
      };
      for (let t = 0; t <= DONE; t += 97) draw(paper(), scene, t);
    });
  });
});
