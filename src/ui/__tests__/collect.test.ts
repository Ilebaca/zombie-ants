/** Resources taken anywhere fly to where Home keeps them. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DAILY_GIFT, MemoryStore, ProfileStore, TOUR_VERSION } from "../../platform";
import { App } from "../app";
import { MOST, counted, flyMs, leaveMs, placeFlyer, settledMs } from "../flight";

let app: App, host: HTMLElement, store: ProfileStore, now = 0;
let frames: Map<number, FrameRequestCallback>, serial = 0;
const step = (at: number): void => {
  now = at;
  const batch = [...frames.values()];
  frames.clear();
  batch.forEach((fn) => fn(now));
};

beforeEach(() => {
  frames = new Map();
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { frames.set(++serial, fn); return serial; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { frames.delete(id); });
  HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    { x: 0, y: 0, left: 0, top: 0, width: 100, height: 40, right: 100, bottom: 40, toJSON: () => ({}) });
  store = new ProfileStore(new MemoryStore());
  store.update((p) => { p.tourSeen = TOUR_VERSION; p.newsSeen = 9e15; p.mycel = 50; p.pheromone = 7; });
  host = document.createElement("div");
  host.id = "app";
  document.body.replaceChildren(host);
  app = new App(host, store);
  app.start();
});
afterEach(() => { app.destroy(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const figures = (): string[] => Array.from(host.querySelectorAll(".collect .tn-num"), (n) => n.textContent ?? "");
const takeGift = (): void => {
  host.querySelector<HTMLElement>('.navitem[data-nav="shop"]')!.click();
  host.querySelector<HTMLElement>('[title="Daily gift"]')!.click();
  expect(host.querySelector(".collect"), "they flew from under the reveal").toBeNull();
  host.querySelector<HTMLElement>(".reward-reveal")!.click();
};

describe("taking resources", () => {
  it("flies a gift to Home's figures and counts it in, once", () => {
    takeGift();
    step(0);
    expect(figures(), "it was counted before it landed").toEqual(["7", "50"]);
    expect(host.querySelectorAll(".collect .home-gain-unit")).toHaveLength(2 * MOST);
    step(settledMs(MOST));
    expect(figures()).toEqual([String(7 + DAILY_GIFT.pheromone), String(50 + DAILY_GIFT.mycel)]);
    step(settledMs(MOST) + 2000);
    expect(host.querySelector(".collect")).toBeNull();
    expect(store.get().mycel, "showing it paid it again").toBe(50 + DAILY_GIFT.mycel);
  });

  it("flies a daily challenge's reward from its tile", () => {
    store.dailyQuests();
    store.update((p) => { for (const q of p.quests) q.progress = 9999; });
    host.querySelector<HTMLElement>('.navitem[data-nav="challenges"]')!.click();
    app.destroy();
    host.replaceChildren();
    app = new App(host, store);
    app.start();
    host.querySelector<HTMLElement>('.navitem[data-nav="challenges"]')!.click();
    host.querySelector<HTMLElement>(".dqc.ready")!.click();
    step(0);
    expect(host.querySelectorAll(".collect .home-gain-unit").length).toBeGreaterThan(0);
  });

  it("gives a figure the room it needs as it grows", () => {
    for (const real of Array.from(host.querySelectorAll<HTMLElement>("#home .tn-num"))) real.style.width = "9px";
    takeGift();
    step(0);
    const copies = Array.from(host.querySelectorAll<HTMLElement>(".collect .tn-num"));
    expect(copies).toHaveLength(2);
    for (const copy of copies) {
      expect(copy.style.width, "held at the width of the shorter number").toBe("");
      expect(copy.style.overflow).toBe("visible");
    }
  });

  it("is put away by going somewhere else, with nothing lost", () => {
    takeGift();
    step(0);
    host.querySelector<HTMLElement>('.navitem[data-nav="anthill"]')!.click();
    expect(host.querySelector(".collect")).toBeNull();
    expect(store.get().pheromone).toBe(7 + DAILY_GIFT.pheromone);
  });

  it("shows nothing flying to somebody who has asked for less motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    takeGift();
    expect(host.querySelector(".collect")).toBeNull();
  });
});

describe("the flight", () => {
  it("counts every one of them and never more", () => {
    for (const amount of [1, 5, 12, 100]) {
      const count = Math.min(MOST, amount);
      expect(counted(amount, count, flyMs(0) - 1)).toBe(0);
      expect(counted(amount, count, settledMs(count))).toBeCloseTo(amount, 6);
    }
  });

  it("leaves close together, hangs, and is drawn in faster and faster", () => {
    expect(leaveMs(1)).toBeLessThan(50);
    const el = document.createElement("i");
    const height = (t: number): number => {
      placeFlyer(el, 0, t * flyMs(0), { x: 0, y: 0 }, { x: 0, y: -1000 });
      return -Number(/,(-?[\d.e-]+)px/.exec(el.style.transform)?.[1]);
    };
    expect(height(0.5)).toBeLessThan(250);
    expect(height(0.95) - height(0.8)).toBeGreaterThan(height(0.5) - height(0.35));
  });
});
