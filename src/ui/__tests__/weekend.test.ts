/** Wild Weekend on the screens: the way in, the ladder, and the match it leads to. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStore, ProfileStore, TOUR_VERSION, WEEKEND_STEPS, weekendAt } from "../../platform";
import { createGame } from "../../engine";
import { App } from "../app";
import { buildProfile } from "../profile";
import { settleMatch } from "../settle";
import { timeLeft } from "../weekend";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

let app: App, host: HTMLElement, store: ProfileStore;
const SATURDAY = new Date(2026, 11, 26, 12).getTime(), TUESDAY = new Date(2026, 11, 29, 12).getTime();
const open = (at: number, prepare: () => void = () => {}): void => {
  vi.useFakeTimers({ now: at });
  store = new ProfileStore(new MemoryStore());
  store.update((p) => { p.tourSeen = TOUR_VERSION; p.newsSeen = 9e15; p.chapterSeen = 50; });
  prepare();
  host = document.createElement("div");
  host.id = "app";
  document.body.replaceChildren(host);
  app = new App(host, store);
  app.start();
};
const $ = <T extends HTMLElement>(at: string): T | null => host.querySelector<T>(at);

beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { app.destroy(); vi.useRealTimers(); });

describe("getting to it", () => {
  it("is on Home while it is on, and says how long is left", () => {
    open(SATURDAY);
    expect($(".weekfab .wk-left")?.textContent).toBe("1d");
    $(".weekfab")!.click();
    expect($("#weekend .wk-name")?.textContent).toBe(weekendAt().name);
    expect($<HTMLButtonElement>("#weekendPlay")!.disabled).toBe(false);
  });

  it("leaves Home between weekends, and can still be looked up from the challenges", () => {
    open(TUESDAY);
    expect($(".weekfab")).toBeNull();
    $('.navitem[data-nav="challenges"]')!.click();
    expect($("#toWeekend .pf-rows")?.textContent).toBe("Starts in 2d 12h");
    $("#toWeekend")!.click();
    expect($("#weekend .wk-clock")?.textContent).toBe("Starts in 2d 12h");
    expect($<HTMLButtonElement>("#weekendPlay")!.disabled, "it can be played before it starts").toBe(true);
  });

  it("stays while a prize from it is waiting", () => {
    open(TUESDAY, () => { store.weekend(SATURDAY); store.weekendWon(weekendAt(SATURDAY).rule); });
    expect($(".weekfab .newtag")).toBeTruthy();
    $(".weekfab")!.click();
    expect($(".wk-what")!.textContent).toBe("Win matches to earn rewards");
    expect(host.querySelectorAll(".wk-step"), "a circle for every win there is").toHaveLength(5);
    expect(Array.from(host.querySelectorAll(".wk-step"), (s) => !!s.querySelector(".wk-dot svg"))).toEqual([true, false, false, false, false]);
    $(".wk-step.ready")!.click();
    expect(store.get().weekend.claimed).toEqual([0]);
    expect($(".wk-step.ready")).toBeNull();
  });
});

describe("playing it", () => {
  /** From the event's Play to the board, the way a player goes. */
  const play = async (): Promise<{ rule?: string }> => {
    // Home's own Play is a tap away only while Home is up.
    if (!$("#formation:not(.hidden)")) { $("#goPlay")?.click(); $("#modeBoard")?.click(); }
    const next = (): HTMLElement | undefined => Array.from(host.querySelectorAll<HTMLElement>(".cta"))
      .find((b) => !b.closest(".hidden") && !b.closest(".deck") && b.id !== "weekendPlay");
    for (let i = 0; i < 3; i++) next()?.click();
    await vi.advanceTimersByTimeAsync(9000);
    return (app as unknown as { match: { opts: { state: { rule?: string } } } }).match.opts.state;
  };

  it("puts the weekend's rule on the board and says it before the first turn", async () => {
    open(SATURDAY);
    $(".weekfab")!.click();
    $("#weekendPlay")!.click();
    const state = await play();
    expect(state.rule).toBe(weekendAt().rule);
    expect($(".says .trait-detail-name")?.textContent).toBe(weekendAt().name);
    expect($(".says .trait-detail-note")?.textContent).toBe(weekendAt().says);
    // Nothing starts until it has been read and put away.
    const clock = (): string => $("#timeFill")?.style.transform ?? "";
    expect(clock(), "the match began behind it").toBe("scaleX(1)");
    $<HTMLButtonElement>(".says .trait-detail-close")!.click();
    expect($(".says")).toBeNull();
    await vi.advanceTimersByTimeAsync(9000);
    expect(clock(), "the match never began").not.toBe("scaleX(1)");
  });

  it("does not follow a player who went Home into an ordinary match", async () => {
    open(SATURDAY);
    $(".weekfab")!.click();
    $("#weekendPlay")!.click();
    (app as unknown as { show: (id: string) => void }).show("home");
    expect((await play()).rule).toBeUndefined();
  });
});

describe("winning one", () => {
  const settle = (rule: ReturnType<typeof weekendAt>["rule"] | undefined, winner: "you" | "ai") => {
    const setup = { map: "small" as const, species: { you: "fire" as const, ai: "fire" as const }, seed: 1, ...(rule ? { rule } : {}) };
    return settleMatch({
      store, state: createGame(setup), winner, reason: "nest", playedMs: 1, queens: 0, map: "small",
      species: "fire", foe: { species: "fire", name: "x", human: false }, record: { setup, moves: [] },
    });
  };

  it("is a rung, and the card says which; losing and ordinary wins are not", () => {
    open(SATURDAY);
    store.weekend();
    const { rule } = weekendAt();
    expect(settle(rule, "you").weekendWins).toBe(1);
    expect(settle(rule, "ai").weekendWins).toBeNull();
    expect(settle(undefined, "you").weekendWins).toBeNull();
    expect(store.get().weekend.wins).toBe(1);
  });

  it("leaves a crown by the player's name once it has been won right through", () => {
    open(SATURDAY);
    const crowns = (): string | undefined => buildProfile(store, {} as never).querySelector(".pf-crowns")?.textContent ?? undefined;
    store.weekend();
    expect(crowns()).toBeUndefined();
    for (const [i] of WEEKEND_STEPS.entries()) { settle(weekendAt().rule, "you"); store.claimWeekend(i); }
    expect(crowns()).toBe("1");
  });
});

it("writes time as its two biggest parts", () => {
  open(SATURDAY);
  expect(timeLeft(36 * 3_600_000)).toBe("1d 12h");
  expect(timeLeft(3_600_000 + 60_000)).toBe("1h 1m");
  expect(timeLeft(59_000)).toBe("1m");
});
