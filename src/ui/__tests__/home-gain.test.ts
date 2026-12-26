import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GRANARY_MAX, MemoryStore, ProfileStore, ROAD_CHAPTER_STOPS, TOUR_VERSION, chapterOf, roadKey, stopColony } from "../../platform";
import { backdropFor } from "../backdrops";
import { HomeGainAnimation } from "../home-gain";
import { topBar, updateColonyBanner } from "../chrome";
import { App } from "../app";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

let frames: Map<number, FrameRequestCallback>;
let serial = 0;
const animations: HomeGainAnimation[] = [];
const apps: App[] = [];

beforeEach(() => {
  document.body.replaceChildren();
  frames = new Map();
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
    frames.set(++serial, fn);
    return serial;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { frames.delete(id); });
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const number = this.classList.contains("col-n");
    const play = this.id === "goPlay";
    return { x: 0, y: 0, left: 0, top: play ? 680 : number ? 100 : 0,
      width: number ? 50 : 390, height: number ? 40 : play ? 60 : 844,
      right: 390, bottom: 844, toJSON: () => ({}) } as DOMRect;
  });
});

afterEach(() => {
  apps.splice(0).forEach((app) => app.destroy());
  animations.splice(0).forEach((animation) => animation.cancel());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function step(now: number): void {
  const batch = Array.from(frames.values());
  frames.clear();
  batch.forEach((fn) => fn(now));
}

function fixture() {
  const store = new ProfileStore(new MemoryStore());
  store.update((p) => {
    p.colony = 136;
    p.pendingHomeGain = { from: 128, amount: 8 };
    p.tourSeen = TOUR_VERSION;
  });
  const animation = new HomeGainAnimation();
  animations.push(animation);
  const root = document.createElement("section");
  root.id = "home";
  root.appendChild(topBar({ ...store.get(), colony: animation.displayedColony(store) }, {
    onProfile: () => {}, onShop: () => {}, onColonyRoad: () => {},
  }));
  const play = document.createElement("button");
  play.id = "goPlay";
  root.appendChild(play);
  document.body.appendChild(root);
  return { store, animation, root, number: () => Number(root.querySelector("#colonyHero")?.getAttribute("data-colony")) };
}

describe("Home match reward presentation", () => {
  it("counts collected units with a quick hop on each number change and a synchronized fill", () => {
    const { store, animation, root, number } = fixture();
    store.update((p) => { p.pendingHomeGain = { from: 128, amount: 8, source: "granary" }; });
    animation.start(root, store, () => true);
    step(0);
    expect(number()).toBe(128);
    step(80);
    expect(number()).toBe(129);
    step(96);
    expect(root.querySelector<HTMLElement>(".col-n")!.style.transform).toContain("translateY(-");
    step(145);
    expect(root.querySelector<HTMLElement>(".col-n")!.style.transform).toBe("");
    step(160);
    expect(number()).toBe(130);
    step(176);
    expect(root.querySelector<HTMLElement>(".col-n")!.style.transform).toContain("translateY(-");
    step(600);
    expect(number()).toBe(136);
    expect(root.querySelector<HTMLElement>("#colonyHero")!.dataset.progressColony).toBe("136");
    expect(root.querySelector(".home-gain")).toBeNull();
    step(700);
    expect(store.get().colony).toBe(136);
    expect(store.get().pendingHomeGain).toBeNull();
    expect(root.querySelector<HTMLElement>(".col-n")!.style.transform).toBe("");
  });

  it("counts a collection in before the chapter it wins changes the artwork", () => {
    const store = new ProfileStore(new MemoryStore());
    const edge = stopColony(10 * ROAD_CHAPTER_STOPS);
    store.update((p) => {
      p.colony = edge - 1;
      p.chapterSeen = chapterOf(edge - 1);
      p.tourSeen = TOUR_VERSION;
      // DUG, AND DUG DEEP: the granary starts at zero now and a hole forages nothing,
      // and a level-one store left for seven hours carries a single troop — too small
      // for the count-up below to show a partial frame apart from where it started.
      p.granary = GRANARY_MAX;
      p.granaryAt = Date.now() - 24 * 3_600_000;
    });
    expect(store.granary().stored).toBeGreaterThan(0);
    const host = document.createElement("div");
    host.id = "app";
    document.body.appendChild(host);
    const app = new App(host, store);
    apps.push(app);
    app.start();
    const root = host.querySelector<HTMLElement>("#home")!;
    const before = store.get().colony;
    const chapter = chapterOf(before);
    expect(root.style.backgroundImage).toContain(backdropFor(chapter));
    root.querySelector<HTMLButtonElement>("#granaryPill")!.click();
    const nextChapter = chapterOf(store.get().colony);
    expect(nextChapter).toBeGreaterThan(chapter);
    expect(host.querySelector("#home")).toBe(root);
    expect(root.style.backgroundImage, "the chapter changed before its troops were in").toContain(backdropFor(chapter));
    expect(Number(root.querySelector<HTMLElement>("#colonyHero")!.dataset.colony)).toBe(before);
    expect(host.querySelector(".reward-reveal")).toBeNull();
    step(0); step(100);
    const partial = Number(root.querySelector<HTMLElement>("#colonyHero")!.dataset.colony);
    expect(partial).toBeGreaterThan(before);
    expect(partial).toBeLessThan(store.get().colony);
    step(2000);
    expect(Number(root.querySelector<HTMLElement>("#colonyHero")!.dataset.colony)).toBe(store.get().colony);
    expect(store.get().pendingHomeGain).toBeNull();
  });

  it("keeps an interrupted collection in count mode across a reload", () => {
    const { store, animation, root, number } = fixture();
    store.update((p) => { p.pendingHomeGain = { from: 128, amount: 8, source: "granary" }; });
    animation.start(root, store, () => true);
    step(0); step(160);
    const partial = number();
    animation.cancel();
    const restored = new ProfileStore(store.slot.store, store.slot.key);
    expect(restored.get().pendingHomeGain).toEqual({ from: partial, amount: 136 - partial, source: "granary" });
    animation.start(root, restored, () => true);
    step(800); step(2800);
    expect(number()).toBe(136);
    expect(root.querySelector(".home-gain")).toBeNull();
    expect(restored.get().pendingHomeGain).toBeNull();
  });

  /*
   * THE BAR RUNS THE WHOLE FLIGHT, AND IT LEADS THE COUNTER.
   *
   * It used to be driven off the packets the icons deliver, so it sat still for the
   * first two thirds of the animation and then did all its travel in about 320ms. It
   * has one eased ramp of its own now, from the first icon leaving PLAY to the last one
   * settling: a bar is the quantity and the figure is the tally of what has landed, so
   * the bar is ahead of the number in the middle and the two finish together.
   */
  it("fills across the whole flight and lands with the count", () => {
    const { store, animation, root, number } = fixture();
    const banner = root.querySelector<HTMLElement>("#colonyHero")!;
    const fill = (): number => parseFloat(banner.querySelector<HTMLElement>(".tr-fill")!.style.width);
    const initial = fill();
    const expected = topBar(store.get(), {
      onProfile: () => {}, onShop: () => {}, onColonyRoad: () => {},
    });
    const final = parseFloat(expected.querySelector<HTMLElement>(".tr-fill")!.style.width);
    animation.start(root, store, () => true);
    // The flight only launches once the screen has stopped sliding (180ms), and the
    // ramp starts from that frame — so the bar is still untouched on the launch frame
    // itself and moving on the next one.
    step(0); step(200);
    expect(fill(), "the bar moved before the icons launched").toBe(initial);
    step(300);
    // Already filling while the first icons are in the air, with nothing yet counted.
    const early = fill();
    expect(early, "the bar waits for the first icon to land").toBeGreaterThan(initial);
    expect(number()).toBe(128);
    step(600);
    expect(fill()).toBeGreaterThan(early);
    expect(number()).toBe(128);
    // Through the deliveries the bar never overshoots and never goes backwards.
    let previous = fill();
    for (let now = 620; now <= 1600; now += 10) {
      step(now);
      expect(fill(), "the fill went backwards").toBeGreaterThanOrEqual(previous);
      expect(fill(), "the fill overshot the real total").toBeLessThanOrEqual(final);
      previous = fill();
      if (number() >= 136) break;
      // AND IT MUST NOT ARRIVE EARLY. The bar leads the counter through the middle,
      // which is the point of it having a clock of its own — but a bar sitting full
      // while the figure is still climbing reads as the count being stuck. Both end on
      // the frame the last icon has finished settling, which is what `lastSettled`
      // measures and the one thing that keeps them together.
      expect(fill(), "the bar finished before the count did").toBeLessThan(final);
    }
    expect(number(), "the count never finished").toBe(136);
    expect(fill(), "the bar did not land with the count").toBe(final);
    step(2200);
    expect(store.get().pendingHomeGain).toBeNull();
    expect(store.get().colony).toBe(136);
  });

  /*
   * AND THE MOTION IS MEASURED, because "smooth" is not something a jsdom test can see
   * and not something a reviewer can read off a curve.
   *
   * The figure is the fastest single frame against the average moving frame. A cubic
   * ease-in-out reaches 3x and lurches through the middle of its own travel; the packet
   * ramps it replaced measured 2.87 to 3.05. Smoothstep is the flattest curve that
   * still leaves and arrives at rest, and it holds at 1.5 whatever the gain is.
   */
  it("fills on a curve that never races through the middle", () => {
    for (const amount of [4, 8, 30]) {
      const store = new ProfileStore(new MemoryStore());
      store.update((p) => {
        p.colony = 128 + amount;
        p.pendingHomeGain = { from: 128, amount };
        p.tourSeen = TOUR_VERSION;
      });
      const animation = new HomeGainAnimation();
      animations.push(animation);
      const root = document.createElement("section");
      root.id = "home";
      root.appendChild(topBar({ ...store.get(), colony: animation.displayedColony(store) }, {
        onProfile: () => {}, onShop: () => {}, onColonyRoad: () => {},
      }));
      const play = document.createElement("button");
      play.id = "goPlay";
      root.appendChild(play);
      document.body.replaceChildren(root);
      const banner = root.querySelector<HTMLElement>("#colonyHero")!;
      animation.start(root, store, () => true);
      const widths: number[] = [];
      for (let now = 0; now <= 2600; now += 16) {
        step(now);
        const bar = banner.querySelector<HTMLElement>(".tr-fill");
        if (bar) widths.push(parseFloat(bar.style.width));
      }
      const moving = widths.slice(1)
        .map((w, i) => w - widths[i]!)
        .filter((d) => d > 1e-6);
      expect(moving.length, `a gain of ${amount} barely moved the bar`).toBeGreaterThan(40);
      const mean = moving.reduce((sum, d) => sum + d, 0) / moving.length;
      expect(Math.max(...moving) / mean, `a gain of ${amount} lurches`).toBeLessThan(1.8);
    }
  });

  it("flies multiple swords from Play and counts only as they arrive, without crediting twice", () => {
    const { store, animation, root, number } = fixture();
    const before = structuredClone(store.get());
    animation.start(root, store, () => true);
    expect(number()).toBe(128);
    step(0); step(200);
    expect(root.querySelectorAll(".home-gain-unit").length).toBeGreaterThan(1);
    expect(root.querySelectorAll(".home-gain-unit .hudmark").length).toBeGreaterThan(1);
    step(900);
    expect(number()).toBe(128);
    step(1330);
    expect(number()).toBeGreaterThan(128);
    expect(number()).toBeLessThan(136);
    step(2200);
    expect(number()).toBe(136);
    expect(root.querySelector(".home-gain")).toBeNull();
    expect(store.get()).toEqual({ ...before, pendingHomeGain: null });
    animation.start(root, store, () => true);
    step(2400);
    expect(root.querySelector(".home-gain")).toBeNull();
  });

  it("retains only unshown units across navigation, reload and a later Home visit", () => {
    const { store, animation, root, number } = fixture();
    let visible = true;
    animation.start(root, store, () => visible);
    step(0); step(200); step(1330);
    const partial = number();
    expect(partial).toBeGreaterThan(128);
    expect(partial).toBeLessThan(136);
    visible = false;
    step(1120);
    expect(root.querySelector(".home-gain")).toBeNull();
    const reloaded = new ProfileStore(store.slot.store, store.slot.key);
    expect(reloaded.get().pendingHomeGain?.amount).toBe(136 - partial);
    expect(animation.displayedColony(reloaded)).toBe(partial);
    animation.start(root, reloaded, () => true);
    step(1200); step(1400); step(3500);
    expect(number()).toBe(136);
    expect(reloaded.get().pendingHomeGain).toBeNull();
  });

  it("waits offscreen and respects reduced motion", () => {
    const { store, animation, root, number } = fixture();
    animation.start(root, store, () => false);
    step(0); step(200);
    expect(root.querySelector(".home-gain")).toBeNull();
    expect(store.get().pendingHomeGain?.amount).toBe(8);
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    animation.start(root, store, () => true);
    step(300); step(500);
    expect(number()).toBe(136);
    expect(root.querySelector(".home-gain")).toBeNull();
    expect(store.get().pendingHomeGain).toBeNull();
  });

  it("does not consume winnings behind the launch cover", () => {
    const { store, animation, root, number } = fixture();
    const splash = document.createElement("div");
    splash.id = "splash";
    document.body.appendChild(splash);
    animation.start(root, store, () => true);
    step(0); step(3000);
    expect(number()).toBe(128);
    expect(root.querySelector(".home-gain")).toBeNull();
    expect(store.get().pendingHomeGain?.amount).toBe(8);
    splash.remove();
    step(3100); step(3300); step(5500);
    expect(number()).toBe(136);
    expect(store.get().pendingHomeGain).toBeNull();
  });

  it("bounds particle work for a large reward and includes other credited earnings", () => {
    const { store, animation, root, number } = fixture();
    store.update((p) => { p.colony = 1_000_000; p.pendingHomeGain = { from: 100, amount: 999_900 }; });
    animation.start(root, store, () => true);
    step(0); step(200);
    expect(root.querySelectorAll(".home-gain-unit").length).toBeLessThanOrEqual(12);
    store.update((p) => { p.colony += 10; });
    step(210);
    expect(number()).toBe(110);
    step(3000);
    expect(number()).toBe(1_000_010);
    expect(store.get().colony).toBe(1_000_010);
  });

  it("does not carry one colony's presentation into another colony", () => {
    const { store, animation, root } = fixture();
    animation.start(root, store, () => true);
    step(0); step(200);
    const other = new ProfileStore(new MemoryStore());
    animation.start(root, other, () => true);
    expect(root.querySelector(".home-gain")).toBeNull();
    expect(animation.displayedColony(other)).toBe(other.get().colony);
    expect(other.get().pendingHomeGain).toBeNull();
    expect(store.get().pendingHomeGain?.amount).toBe(8);
  });

  it("the App resumes pending winnings only on Home, even after visiting another tab", () => {
    const { store, root } = fixture();
    root.remove();
    const host = document.createElement("div");
    host.id = "app";
    document.body.appendChild(host);
    const app = new App(host, store);
    apps.push(app);
    app.start();
    host.querySelector<HTMLButtonElement>('.navitem[data-nav="anthill"]')!.click();
    step(0); step(200);
    expect(host.querySelector(".home-gain")).toBeNull();
    expect(store.get().pendingHomeGain?.amount).toBe(8);
    host.querySelector<HTMLButtonElement>('.navitem[data-nav="home"]')!.click();
    step(300); step(500);
    expect(host.querySelectorAll(".home-gain-unit").length).toBeGreaterThan(1);
    step(2600);
    expect(host.querySelector("#colonyHero")?.getAttribute("data-colony")).toBe("136");
    expect(store.get().pendingHomeGain).toBeNull();
  });
});

it("crosses checkpoint boundaries on the count-up clock while retaining paid reward states", () => {
  const { store, animation, root } = fixture();
  const first = roadKey("free", 1), second = roadKey("free", 2);
  // A count that walks over the first two checkpoints and ends inside the third's
  // segment. The rungs are a ratio apart (platform/road.ts), so they are read from the
  // road rather than typed in — a retune of the ladder moves them, not this test.
  const from = stopColony(1) - 3, to = stopColony(2) + 4;
  store.update((p) => {
    p.colony = to;
    p.pendingHomeGain = { from, amount: to - from };
    p.roadClaimed = [first, second];
  });
  const banner = root.querySelector<HTMLElement>("#colonyHero")!;
  updateColonyBanner(banner, from, from, store.get().roadClaimed);
  animation.start(root, store, () => true);
  let sawSecond = false, sawThird = false;
  for (let now = 0; now <= 2200; now += 10) {
    step(now);
    const pay = banner.querySelector<HTMLElement>(".col-pay")!;
    if (banner.dataset.rewardKey === second) {
      sawSecond = true;
      expect(pay.classList.contains("claimed")).toBe(true);
    }
    if (banner.dataset.rewardKey === roadKey("free", 3)) {
      sawThird = true;
      expect(pay.classList.contains("claimed")).toBe(false);
      expect(pay.querySelector(".col-reward-avatar")).not.toBeNull();
    }
  }
  expect(sawSecond).toBe(true);
  expect(sawThird).toBe(true);
  const across = (to - stopColony(2)) / (stopColony(3) - stopColony(2)) * 100;
  expect(parseFloat(banner.querySelector<HTMLElement>(".tr-fill")!.style.width))
    .toBeCloseTo(across, 1);
  expect(store.get().roadClaimed).toEqual([first, second]);
  expect(store.get().pendingHomeGain).toBeNull();
});
