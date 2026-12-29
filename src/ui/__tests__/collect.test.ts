/** Resources taken anywhere fly to where Home keeps them. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DAILY_GIFT, MemoryStore, ProfileStore, TOUR_VERSION } from "../../platform";
import { App } from "../app";
import { collecting } from "../collect";
import { purseFigure } from "../chrome";
import { hudIcon } from "../hud";
import { MOST, counted, landMs, leaveMs, placeFlyer, settledMs } from "../flight";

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

/** Let it run, a frame at a time, up to `at`. */
const run = (at: number): void => { while (now < at) step(Math.min(at, now + 16)); };
const figures = (): string[] => Array.from(host.querySelectorAll(".collect .tn-num"), (n) => n.textContent ?? "");
const takeGift = (): void => {
  host.querySelector<HTMLElement>('.navitem[data-nav="shop"]')!.click();
  host.querySelector<HTMLElement>('[title="Daily gift"]')!.click();
  expect(host.querySelector(".reward-reveal"), "resources opened a popup").toBeNull();
};

describe("taking resources", () => {
  it("has the three of them on Home, crystals, mycelium and honey, each with its mark", () => {
    store.update((p) => { p.honey = 12; p.mycel = 123_456; });
    app.destroy();
    host.replaceChildren();
    app = new App(host, store);
    app.start();
    const chips = Array.from(host.querySelectorAll("#home .tn-coin"));
    expect(chips.map((c) => c.querySelector(".tn-num")?.textContent)).toEqual(["7", "123K", "12"]);
    expect(chips.map((c) => c.querySelector(".tn-ic img")?.getAttribute("src")))
      .toEqual([hudIcon("pheromone"), hudIcon("mycel"), hudIcon("honey")]);
  });

  it("flies a gift to Home's figures and counts it in, once", () => {
    takeGift();
    step(0);
    expect(figures(), "it was counted before it landed").toEqual(["7", "50"]);
    expect(host.querySelectorAll(".collect .home-gain-unit")).toHaveLength(2 * MOST);
    step(settledMs(MOST));
    expect(figures()).toEqual([String(7 + DAILY_GIFT.pheromone), String(50 + DAILY_GIFT.mycel)]);
    run(settledMs(MOST) + 2000);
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

  it("keeps all three short enough to stand side by side", () => {
    expect([purseFigure(0), purseFigure(99_999), purseFigure(100_000)]).toEqual(["0", "99999", "100K"]);
  });

  it("counts honey into its own figure on Home", () => {
    win("honey", 5);
    step(0);
    expect(figures()).toEqual(["0"]);
    run(settledMs(5));
    expect(figures()).toEqual(["5"]);
  });

  /** Two things won a moment apart, straight through the same door every screen uses. */
  const win = (key: "mycel" | "pheromone" | "honey", amount: number): void => {
    const land = collecting(host.querySelector<HTMLElement>("#home")!, store);
    store.update((p) => { p[key] += amount; });
    land(() => null);
  };

  it("lets two different things fly at once, each to its end", () => {
    win("mycel", 20);
    step(0); run(500);
    const first = Array.from(host.querySelectorAll(".collect .home-gain-unit"));
    win("pheromone", 9);
    step(516);
    for (const flyer of first) expect(flyer.isConnected, "the first was taken away").toBe(true);
    run(settledMs(MOST));
    expect(figures()).toContain("70");
    expect(figures(), "the second had not got there yet").not.toContain("16");
    run(516 + settledMs(9));
    expect(figures()).toContain("16");
  });

  it("adds more of the same to the one figure, and never counts back", () => {
    win("mycel", 20);
    step(0); run(settledMs(MOST) - 60);
    const field = host.querySelector(".collect .tn-num")!;
    win("mycel", 30);
    let was = Number(field.textContent);
    expect(was).toBeGreaterThan(50);
    for (const until = now + settledMs(MOST) + 32; now < until;) {
      step(now + 16);
      expect(host.querySelectorAll(".collect .tn-num"), "one over the other").toHaveLength(1);
      expect(host.querySelector(".collect .tn-num")).toBe(field);
      expect(Number(field.textContent)).toBeGreaterThanOrEqual(was);
      was = Number(field.textContent);
    }
    expect(was).toBe(100);
  });

  it("counts nothing twice when two claims are settled together", () => {
    const home = host.querySelector<HTMLElement>("#home")!;
    const one = collecting(home, store);
    store.update((p) => { p.mycel += 5; });
    const two = collecting(home, store);
    store.update((p) => { p.mycel += 7; });
    one(() => null); two(() => null);
    step(0); run(settledMs(MOST));
    expect(figures()).toEqual(["62"]);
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
      expect(counted(amount, count, landMs(0) - 1)).toBe(0);
      expect(counted(amount, count, settledMs(count))).toBeCloseTo(amount, 6);
    }
  });

  it("wells up slowly, hangs, and is then drawn in faster and faster", () => {
    expect(leaveMs(1) - leaveMs(0)).toBeLessThan(50);
    const el = document.createElement("i");
    const height = (t: number): number => {
      placeFlyer(el, 0, t * landMs(0), { x: 0, y: 0 }, { x: 0, y: -1000 });
      return -Number(/,(-?[\d.e-]+)px/.exec(el.style.transform)?.[1]);
    };
    expect(height(0.5)).toBeLessThan(250);
    expect(height(0.95) - height(0.8)).toBeGreaterThan(height(0.5) - height(0.35));
    // Round what was won, each somewhere of its own, and still on the move after a third of a second.
    const spots = Array.from({ length: MOST }, (_, i) => {
      placeFlyer(el, i, leaveMs(0), { x: 0, y: 0 }, { x: 0, y: -1000 });
      const [x = 0, y = 0] = (el.style.transform.match(/-?[\d.]+(?=px)/g) ?? []).map(Number);
      return { x, y, far: Math.hypot(x, y) };
    });
    for (const spot of spots) expect(spot.far).toBeLessThan(75);
    expect(new Set(spots.map((s) => `${s.x > 0}${s.y > 0}`)).size, "they went one way").toBe(4);
    expect(Math.max(...spots.map((s) => s.far)) - Math.min(...spots.map((s) => s.far))).toBeGreaterThan(15);
  });
});
