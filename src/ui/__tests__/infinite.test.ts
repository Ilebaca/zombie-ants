/** Infinite on the screens: the way in, a turn, the clock, the way out and what is kept. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLIMB_ABILITY, INFINITE, climbMoves, climbScore } from "../../engine";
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
  slot = new MemoryStore();
  store = new ProfileStore(slot);
  store.update((p) => { p.tourSeen = TOUR_VERSION; p.newsSeen = 9e15; p.chapterSeen = 50; });
  host = document.createElement("div");
  host.id = "app";
  document.body.replaceChildren(host);
  app = new App(host, store);
  app.start();
});
afterEach(() => { app.destroy(); vi.useRealTimers(); });

const toClimb = (): void => {
  $("#goPlay")!.click();
  $("#modeInfinite")!.click();
  $("#setupGo")!.click();
};

describe("getting to it", () => {
  it("asks which mode first, and the 9x9 is as it was", () => {
    $("#goPlay")!.click();
    expect($("#modes")!.classList.contains("hidden")).toBe(false);
    $("#modeBoard")!.click();
    expect($("#formation .screenh")!.textContent).toBe("Formation");
    expect($("#formation .setupclimb")!.hidden).toBe(true);
    $("#setupBack")!.click();
    expect($("#home")).toBeTruthy();
  });

  it("asks for the ant and nothing else, and says what its ability does there", () => {
    $("#goPlay")!.click();
    $("#modeInfinite")!.click();
    expect($("#climbers .screenh")!.textContent).toBe("Colony");
    expect($("#climbers .setupsteps")).toBeNull();
    expect(Object.values(CLIMB_ABILITY)).toContain($("#climbers .setupclimb")!.textContent);
    $("#climbers #setupBack")!.click();
    expect($("#modes")!.classList.contains("hidden")).toBe(false);
    $("#modeInfinite")!.click();
    $("#climbers #setupGo")!.click();
    expect($("#infinite")).toBeTruthy();
    expect($(".navbar")?.classList.contains("hidden") ?? true).toBe(true);
  });

  it("goes back up a screen at a time", () => {
    $("#goPlay")!.click();
    expect(app.goBack()).toBe(true);
    expect($("#modes")!.classList.contains("hidden")).toBe(true);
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
    drown();
    expect($("#overTitle")!.textContent).toBe("11");
    expect($("#overSub")!.textContent).toBe("New best score");
    const now = store.get();
    expect(now.climb).toEqual({ best: 11, rows: 1 });
    for (const k of ["colony", "mycel", "pheromone", "larva", "xp"] as const) expect(now[k], k).toBe(before[k]);
    expect(now.stats).toEqual(before.stats);
    $("#overHome")!.click();
    expect($("#infinite")).toBeNull();
    $("#goPlay")!.click();
    expect($("#modeInfinite .mode-best")!.textContent).toBe("Best 11");
  });

  it("never lowers the best, and starts again on a board of its own", () => {
    store.recordClimb(5000, 90);
    toClimb();
    const seed = JSON.stringify([...state().rows]);
    drown();
    expect($("#overSub")!.textContent).toBe("Best 5,000");
    expect(store.get().climb).toEqual({ best: 5000, rows: 90 });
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
    expect(new ProfileStore(slot).get().climb.best).toBe(11);
  });
});

it("keeps the best score and the best row, whichever runs they came from", () => {
  store.recordClimb(900, 40);
  store.recordClimb(700, 55);
  expect(store.get().climb).toEqual({ best: 900, rows: 55 });
});

it("reads a save that has never heard of it, or has been spoiled", () => {
  expect(normalise({}).climb).toEqual({ best: 0, rows: 0 });
  expect(normalise({ climb: { best: "x", rows: -4 } }).climb).toEqual({ best: 0, rows: 0 });
  expect(normalise({ climb: null }).climb).toEqual({ best: 0, rows: 0 });
});
