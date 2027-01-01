/** The leaderboard on the screen: the way in, the two boards, and what the server adds. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStore, ProfileStore, TOUR_VERSION, compact, exact } from "../../platform";
import type { Board, Period, RealStandings } from "../../platform";
import { App } from "../app";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

let app: App, host: HTMLElement, store: ProfileStore;
const $ = <T extends HTMLElement>(at: string): T | null => host.querySelector<T>(at);
const texts = (at: string): (string | null)[] => Array.from(host.querySelectorAll(at), (n) => n.textContent);
beforeEach(() => {
  store = new ProfileStore(new MemoryStore());
  store.update((p) => { p.name = "Zed"; p.tourSeen = TOUR_VERSION; p.newsSeen = 9e15; p.chapterSeen = 50; p.colony = 12_345; p.week.from = 12_345; });
  host = document.createElement("div");
  host.id = "app";
  document.body.replaceChildren(host);
  app = new App(host, store);
  app.start();
});
afterEach(() => { app.destroy(); vi.restoreAllMocks(); });

const answer = (make: (board: Board, period: Period) => RealStandings): void => {
  const { online } = app as unknown as { online: { standings(board: Board, period: Period): Promise<RealStandings | null> } };
  vi.spyOn(online, "standings").mockImplementation((board, period) => Promise.resolve(make(board, period)));
};

/** It is in the drawer, and nowhere on Home itself. */
const open = (): void => { $(".settingsfab")!.click(); $(".menuitem[data-go=leaderboard]")!.click(); };

describe("the leaderboard", () => {
  it("opens from Home on the colonies, with the player's own place always in sight, and goes back", () => {
    open();
    expect($("#leaderboard .screenh")!.textContent).toBe("Leaderboard");
    expect($("#leaderboard .tabbtn.on")!.textContent).toBe("Colony");
    expect(texts(".lb-list .me .lb-name")).toEqual(["Zed"]);
    expect(texts(".lb-mine .lb-name, .lb-mine .lb-score")).toEqual(["Zed", compact(12_345)]);
    expect($(".lb-mine .lb-rank")!.textContent).toBe($(".lb-list .me .lb-rank")!.textContent);
    expect(app.goBack()).toBe(true);
    expect($("#home")).toBeTruthy();
  });

  it("switches to Infinite, which wants a score first", () => {
    open();
    $('[data-tab="climb"]')!.click();
    expect($("#leaderboard .tabbtn.on")!.textContent).toBe("Infinite");
    expect($(".lb-mine")!.textContent).toBe("Play Infinite to get a place here.");
    expect($(".lb-list .me")).toBeNull();
    store.recordClimb(1234, 90);
    $('[data-tab="colony"]')!.click();
    $('[data-tab="climb"]')!.click();
    expect(texts(".lb-mine .lb-score")).toEqual([exact(1234)]);
    $('[data-tab="colony"]')!.click();
    expect(texts(".lb-mine .lb-score")).toEqual([compact(12_345)]);
  });

  it("keeps its buttons, and brings each list in from the side its button is on", async () => {
    answer((board, period) => ({ board, period, total: 1, above: 1, top: [] }));
    open();
    const buttons = Array.from(host.querySelectorAll("#leaderboard .tabbtn"));
    const way = (): string | null => $(".lb-list")!.classList.contains("in") ? $(".lb-list")!.style.getPropertyValue("--way") : null;
    expect(way()).toBeNull();
    $('[data-tab="ranked"]')!.click();
    expect(way()).toBe("1");
    expect($("#leaderboard .tabrow.small")!.hidden, "ranked has a season and no weeks").toBe(true);
    await Promise.resolve(); await Promise.resolve();
    expect(way(), "the server's answer is the same list, and does not come in again").toBeNull();
    $('[data-tab="colony"]')!.click();
    expect(way()).toBe("-1");
    expect(Array.from(host.querySelectorAll("#leaderboard .tabbtn")).every((b, i) => b === buttons[i])).toBe(true);
  });

  it("puts real players on it when the server answers, each on their own board", async () => {
    answer((board, period) => ({ board, period, total: 1, above: 1, top: [{ id: "x", name: `Best ${board} ${period}`, species: "fire", avatar: null, score: 9e8 }] }));
    open();
    await Promise.resolve(); await Promise.resolve();
    expect(texts(".lb-list .lb-name")[0]).toBe("Best colony all");
    $('[data-tab="climb"]')!.click();
    await Promise.resolve(); await Promise.resolve();
    expect(texts(".lb-list .lb-name")[0]).toBe("Best climb all");
    $('[data-tab="week"]')!.click();
    await Promise.resolve(); await Promise.resolve();
    expect(texts(".lb-list .lb-name")[0]).toBe("Best climb week");
  });

  it("is of all time until this week is asked for, and stays on it from one board to the other", () => {
    open();
    expect(texts(".tabrow.small .tabbtn.on")).toEqual(["All time"]);
    expect($(".lb-left")!.hidden).toBe(true);
    $('[data-tab="week"]')!.click();
    expect(texts(".tabrow.small .tabbtn.on")).toEqual(["This week"]);
    expect($(".lb-left")!.textContent).toMatch(/left$/);
    expect($(".lb-mine")!.textContent).toBe("Win a match to get a place here.");
    store.update((p) => { p.colony += 250; });
    $('[data-tab="all"]')!.click();
    $('[data-tab="week"]')!.click();
    expect(texts(".lb-mine .lb-score")).toEqual(["+250"]);
    $('[data-tab="climb"]')!.click();
    expect(texts(".tabrow.small .tabbtn.on")).toEqual(["This week"]);
    $('[data-tab="all"]')!.click();
    expect($(".lb-left")!.hidden).toBe(true);
  });
});
