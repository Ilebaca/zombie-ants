/** Infinite on the screens: the way in, a turn, the clock, the way out and what is kept. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLIMB_ABILITY, INFINITE, SPECIES, climbMoves, climbScore } from "../../engine";
import { abilityArtFor } from "../abilityart";
import type { ClimbState } from "../../engine";
import { MemoryStore, ProfileStore, TOUR_VERSION, exact, normalise } from "../../platform";
import { App } from "../app";
import type { InfiniteScreen } from "../infinite";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

let app: App, host: HTMLElement, store: ProfileStore, slot: MemoryStore;
const $ = <T extends HTMLElement>(at: string): T | null => host.querySelector<T>(at);
const run = (): InfiniteScreen => (app as unknown as { climb: InfiniteScreen }).climb;
const state = (): ClimbState => run().state;
/** Let some time go by, a picture at a time. */
const wait = (ms: number): void => { for (let t = 0; t < ms; t += 50) { vi.advanceTimersByTime(50); run()?.frame(); } };
const press = (key: string): void => { window.dispatchEvent(new KeyboardEvent("keydown", { key })); };

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date(2026, 11, 29, 12).getTime(),
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance", "requestAnimationFrame", "cancelAnimationFrame"],
  });
  // The same map every time: on a random one the tile ahead is now and then too strong to take.
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  slot = new MemoryStore();
  store = new ProfileStore(slot);
  store.update((p) => { p.tourSeen = TOUR_VERSION; p.newsSeen = 9e15; p.chapterSeen = 50; });
  host = document.createElement("div");
  host.id = "app";
  document.body.replaceChildren(host);
  app = new App(host, store);
  app.start();
});
afterEach(() => { app.destroy(); vi.restoreAllMocks(); vi.useRealTimers(); });

/** Bring it to the middle, and then play it. */
const infinite = (): void => { $("#modeInfinite")!.click(); $("#modeInfinite")!.click(); };
const toClimb = (): void => {
  $("#goPlay")!.click();
  infinite();
  $("#setupGo")!.click();
};

describe("getting to it", () => {
  it("asks which mode first, and the 9x9 is as it was", () => {
    $("#goPlay")!.click();
    expect($("#modes")!.classList.contains("hidden")).toBe(false);
    $("#modeBoard")!.click();
    expect($("#formation .screenh")!.textContent).toBe("Formation");
    $("#setupBack")!.click();
    expect($("#home")).toBeTruthy();
  });

  it("asks for the ant and nothing else, and says what its ability does there", () => {
    $("#goPlay")!.click();
    infinite();
    expect($("#climbers .screenh")!.textContent).toBe("Colony");
    // What the ability does is asked for, and shown as a match shows it.
    const { ability } = SPECIES[store.get().lastSpecies], does = CLIMB_ABILITY[ability.kind];
    expect($("#climbers")!.textContent).not.toContain(does);
    $("#climbers .setup-info")!.click();
    expect($(".says .trait-detail-name")!.textContent).toBe(ability.name);
    expect($(".says .trait-detail-note")!.textContent).toBe(does);
    expect($(".says .says-art img")!.getAttribute("src")).toBe(abilityArtFor(ability));
    expect(app.goBack()).toBe(true);
    expect($(".says"), "Back left it up").toBeNull();
    expect($("#climbers")).not.toBeNull();
    $("#climbers #setupBack")!.click();
    expect($("#modes")!.classList.contains("hidden")).toBe(false);
    infinite();
    $("#climbers #setupGo")!.click();
    expect($("#infinite")).toBeTruthy();
    expect($(".navbar")?.classList.contains("hidden") ?? true).toBe(true);
  });

  it("says the 9x9's own words about the same ant on the 9x9's screen", () => {
    $("#goPlay")!.click();
    $("#modeBoard")!.click();
    $("#formation #setupGo")!.click();
    $("#formation .setup-info")!.click();
    expect($(".says .trait-detail-note")!.textContent).toBe(SPECIES[store.get().lastSpecies].ability.desc);
  });

  it("goes back up a screen at a time", () => {
    $("#goPlay")!.click();
    expect(app.goBack()).toBe(true);
    expect($("#modes")!.classList.contains("hidden")).toBe(true);
  });
});

describe("the slider", () => {
  const swipe = (dx: number, type = "pointerup"): void => {
    const box = $(".modeslide")!, at = (kind: string, x: number): void => {
      box.dispatchEvent(new MouseEvent(kind, { bubbles: true, clientX: x, clientY: 300 }));
    };
    at("pointerdown", 200); at("pointermove", 200 + dx / 2); at("pointermove", 200 + dx); at(type, 200 + dx);
  };
  const middle = (): string => $(".mode-card.on")!.id;
  const away = (id: string): string => $(id)!.style.getPropertyValue("--away");

  it("opens on the 9x9 every time, with the other one waiting smaller beside it", () => {
    for (let i = 0; i < 2; i++) {
      $("#goPlay")!.click();
      expect([middle(), away("#modeBoard"), away("#modeInfinite")]).toEqual(["modeBoard", "0.000", "1.000"]);
      swipe(-150);
      expect([middle(), away("#modeBoard"), away("#modeInfinite")]).toEqual(["modeInfinite", "1.000", "0.000"]);
      app.goBack();
    }
  });

  it("follows the finger, goes back from a small nudge, and stops at both ends", () => {
    $("#goPlay")!.click();
    swipe(-30); expect(middle()).toBe("modeBoard");
    swipe(200); expect(middle()).toBe("modeBoard");
    swipe(-200, "pointercancel"); expect(middle()).toBe("modeBoard");
    swipe(-200); expect(middle()).toBe("modeInfinite");
    swipe(-200); expect(middle()).toBe("modeRanked");
    swipe(-200); swipe(-200); expect(middle()).toBe("modePractice");
    swipe(200); swipe(200); swipe(200); expect(middle()).toBe("modeBoard");
  });

  it("plays only the one in the middle, and never on the end of a swipe", () => {
    $("#goPlay")!.click();
    swipe(-150);
    $("#modeInfinite")!.click();
    expect($("#climbers"), "a swipe started a run").toBeNull();
    $("#modeBoard")!.click();
    expect([middle(), $("#formation")]).toEqual(["modeBoard", null]);
    $("#modeBoard")!.click();
    expect($("#formation")).toBeTruthy();
  });

  it("shows a line for each one under it, and which one this is", () => {
    $("#goPlay")!.click();
    const lines = (): boolean[] => Array.from($(".modelines")!.children, (l) => l.classList.contains("on"));
    expect(lines()).toEqual([true, false, false, false]);
    swipe(-150);
    expect(lines()).toEqual([false, true, false, false]);
  });

  it("goes to the ladder from Ranked", () => {
    $("#goPlay")!.click();
    $("#modeRanked")!.click();
    $("#modesNext")!.click();
    expect($("#ranked")!.classList.contains("hidden")).toBe(false);
  });

  it("has a Next under it, for whichever is in the middle", () => {
    $("#goPlay")!.click();
    expect($("#modesNext")!.textContent).toBe("Next");
    $("#modesNext")!.click();
    expect($("#formation")!.classList.contains("hidden")).toBe(false);
    $("#setupBack")!.click();
    $("#goPlay")!.click();
    swipe(-150);
    $("#modesNext")!.click();
    expect($("#climbers")!.classList.contains("hidden")).toBe(false);
  });

  it("is a painting and a sticker each, with the best score on Infinite once there is one", () => {
    $("#goPlay")!.click();
    expect($(".mode-best"), "a best score before the first run").toBeNull();
    app.goBack();
    store.recordClimb(4118, 90);
    $("#goPlay")!.click();
    const cards = Array.from(host.querySelectorAll(".mode-card"));
    expect(cards.map((c) => c.textContent)).toEqual(["", "4,118", "", ""]);
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual(["9x9", "Infinite. Best score 4,118", "Ranked", "9x9 practice"]);
    expect(cards.map((c) => Array.from(c.querySelectorAll("img"), (i) => /[a-z]+\.(webp|svg)/.exec(i.src)?.[0])))
      .toEqual(["board", "infinite", "ranked", "practice"].map((m) => [`${m}.webp`, `${m}.svg`]));
  });
});

describe("a run", () => {
  it("moves, plays it back, and only then takes the next move", () => {
    toClimb();
    press("ArrowUp");
    expect(state().r).toBe(1);
    press("ArrowUp");
    expect(state().r, "a move was taken while the last was still being shown").toBe(1);
    wait(900);
    press("ArrowUp");
    expect(state().r).toBe(2);
    expect($(".inf-score")!.textContent).toBe(exact(climbScore(state())));
  });

  it("gives ten seconds, then the lava comes whether they moved or not", () => {
    toClimb();
    const { lava } = state();
    wait(INFINITE.seconds * 1000 - 200);
    expect(state().lava).toBe(lava);
    wait(400);
    expect(state().lava).toBe(lava + 1);
    expect(state().turn).toBe(2);
  });

  it("keeps the clock running while they are asked about leaving", () => {
    toClimb();
    $("#infQuit")!.click();
    expect($("#infLeave")).toBeTruthy();
    wait(INFINITE.seconds * 1000 + 300);
    expect(state().turn).toBe(2);
    $("#infLeave .buyask-no")!.click();
    expect($("#infLeave")).toBeNull();
    expect(state().over).toBe(false);
  });

  it("does not give time back for using an ability", () => {
    toClimb();
    state().cooldown = 0;
    wait(6000);
    $("#infAbility")!.click();
    expect(state().cooldown).toBeGreaterThan(0);
    expect(state().turn).toBe(1);
    wait(4300);
    expect(state().turn, "the ability bought more time").toBe(2);
  });

  it("teaches somebody new, a line a turn, and nobody else", () => {
    toClimb();
    expect($(".inf-lesson")!.textContent).toContain("Tap a lit tile");
    store.recordClimb(500, 20);
    $("#infQuit")!.click();
    $("#infLeave .buyask-yes")!.click();
    $("#again")!.click();
    expect($(".inf-lesson")!.hidden).toBe(true);
  });

  it("says so when a tile is too strong, and stays put", () => {
    toClimb();
    const up = state().rows.get(1)![3]!;
    Object.assign(up, { kind: "ants", troops: 999 });
    (run() as unknown as { moves: unknown }).moves = climbMoves(state());
    press("ArrowUp");
    expect(state().r).toBe(0);
    expect($(".inf-say")!.textContent).toBe("Too strong");
  });
});

describe("the end of one", () => {
  const drown = (): void => { for (let i = 0; i < INFINITE.lead + 1; i++) wait(INFINITE.seconds * 1000 + 600); wait(1500); };

  it("shows the score, keeps the best, and pays nothing", () => {
    const before = { ...store.get() };
    toClimb();
    press("ArrowUp");
    const most = state().most;
    drown();
    expect($("#overTitle")!.textContent).toBe("11");
    expect($("#overSub")!.textContent).toBe("New best score");
    const now = store.get();
    expect(now.climb).toMatchObject({ best: 11, rows: 1, runs: 1 });
    expect(now.climb.most).toBeGreaterThanOrEqual(most);
    expect(most).toBeGreaterThan(0);
    for (const k of ["colony", "mycel", "pheromone", "larva", "xp"] as const) expect(now[k], k).toBe(before[k]);
    expect(now.stats).toEqual(before.stats);
    $("#overHome")!.click();
    expect($("#infinite")).toBeNull();
    $("#goPlay")!.click();
    expect($("#modeInfinite")!.getAttribute("aria-label")).toContain("Best score 11");
  });

  it("is heard, once the music has stopped for it, and the music comes back", () => {
    const heard: string[] = [];
    const { feedback } = app as unknown as { feedback: { play: (cue: string) => void; setMusic: (bed: string | null) => void } };
    vi.spyOn(feedback, "play").mockImplementation((cue) => { heard.push(cue); });
    vi.spyOn(feedback, "setMusic").mockImplementation((bed) => { heard.push(`music ${bed}`); });
    toClimb();
    drown();
    const end = heard.filter((one) => one === "lose" || one.startsWith("music"));
    expect(end.slice(-2)).toEqual(["music null", "lose"]);
    $("#overHome")!.click();
    expect(heard.filter((one) => one.startsWith("music")).pop()).toBe("music menu");
  });

  it("never lowers the best, and starts again on a board of its own", () => {
    store.recordClimb(5000, 90);
    toClimb();
    const seed = JSON.stringify([...state().rows]);
    drown();
    expect($("#overSub")!.textContent).toBe("Best 5,000");
    expect(store.get().climb).toMatchObject({ best: 5000, rows: 90, runs: 1 });
    $("#again")!.click();
    expect($("#over")).toBeNull();
    expect(state().turn).toBe(1);
    expect(host.querySelectorAll("#infinite")).toHaveLength(1);
    vi.setSystemTime(Date.now() + 5);
    expect(JSON.stringify([...state().rows])).not.toBe(seed);
  });

  it("asks before the phone's own back button ends it", () => {
    toClimb();
    expect(app.goBack()).toBe(true);
    expect($("#infLeave")).toBeTruthy();
    $("#infLeave .buyask-yes")!.click();
    expect($("#overCard")).toBeTruthy();
  });

  it("writes the run down when the app is put away, in case it never comes back", () => {
    toClimb();
    press("ArrowUp");
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    expect(new ProfileStore(slot).get().climb).toMatchObject({ best: 11, runs: 0, most: state().most });
  });
});

it("keeps the best score and the best row, whichever runs they came from", () => {
  store.recordClimb(900, 40);
  store.recordClimb(700, 55);
  expect(store.get().climb).toMatchObject({ best: 900, rows: 55 });
});

it("reads a save that has never heard of it, or has been spoiled", () => {
  expect(normalise({}).climb).toEqual({ best: 0, rows: 0, most: 0, runs: 0, tiles: 0 });
  expect(normalise({ climb: { best: "x", rows: -4 } }).climb).toEqual({ best: 0, rows: 0, most: 0, runs: 0, tiles: 0 });
  expect(normalise({ climb: null }).climb).toEqual({ best: 0, rows: 0, most: 0, runs: 0, tiles: 0 });
});
