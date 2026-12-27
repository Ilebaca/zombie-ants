/** Practice: the 9x9 against the computer, with a pause and a tip, and nothing at stake. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyMove } from "../../engine";
import type { GameState, Move, PlayerMods } from "../../engine";
import { MemoryStore, ProfileStore, TOUR_VERSION } from "../../platform";
import { App } from "../app";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

let app: App, host: HTMLElement, store: ProfileStore;
const $ = <T extends HTMLElement>(at: string): T | null => host.querySelector<T>(at);
interface Inside {
  opts: { state: GameState; difficulty: string; mods: Record<"you" | "ai", PlayerMods>; aiControl?: unknown };
  moves: Move[]; pause(): void; point(move?: Move): void; tap(at: { c: number; r: number }): void;
}
const match = (): Inside => (app as unknown as { match: Inside }).match;
const state = (): GameState => match().opts.state;
const wait = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
const clock = (): string => $("#timeFill")!.style.transform;

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date(2026, 11, 29, 12).getTime(),
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"],
  });
  store = new ProfileStore(new MemoryStore());
  store.update((p) => { p.tourSeen = TOUR_VERSION; p.newsSeen = 9e15; p.chapterSeen = 50; p.colony = 900; });
  host = document.createElement("div");
  host.id = "app";
  document.body.replaceChildren(host);
  app = new App(host, store);
  app.start();
});
afterEach(() => { app.destroy(); vi.useRealTimers(); });

const pick = (): void => {
  $("#goPlay")!.click();
  $("#modePractice")!.click();
  $("#modesNext")!.click();
};
/** Into a match, on the player's own turn. */
const open = async (level?: "easy" | "normal" | "hard"): Promise<void> => {
  if (level) store.update((p) => { p.difficulty = level; });
  pick();
  $("#practice #setupGo")!.click();
  $("#practice #setupGo")!.click();
  await wait(4000);
  for (let i = 0; i < 60 && state().current !== "you"; i++) await wait(200);
  await wait(900);
};

describe("getting to it", () => {
  it("asks for a formation and an ant, exactly as the 9x9 does", () => {
    pick();
    expect($("#practice .screenh")!.textContent).toBe("Formation");
    $("#practice #setupGo")!.click();
    expect($("#practice .screenh")!.textContent).toBe("Colony");
    expect($("#practice")!.textContent).not.toMatch(/Easy|Normal|Hard/);
  });

  it("offers a save that held a harder level the hardest there is here", async () => {
    store.update((p) => { p.difficulty = "impossible"; });
    await open();
    expect($("#practiceLevel")!.textContent).toBe("Hard");
  });

  it("goes straight to the board, looking for nobody, against that level", async () => {
    for (const level of ["easy", "normal", "hard"] as const) {
      const look = vi.spyOn(app as unknown as { findOpponent(): void }, "findOpponent");
      await open(level);
      expect(look).not.toHaveBeenCalled();
      expect(match().opts.difficulty).toBe(level);
      expect(match().opts.aiControl, "the campaign was playing it").toBeUndefined();
      expect($("#practiceLevel")!.textContent!.toLowerCase()).toBe(level);
      (app as unknown as { show(id: string): void }).show("home");
    }
  });

  it("leaves every other match without any of it", async () => {
    $("#goPlay")!.click();
    $("#modesNext")!.click();
    $("#formation #setupGo")!.click();
    $("#formation #setupGo")!.click();
    await wait(9000);
    expect(match()).toBeTruthy();
    expect($("#bPause")).toBeNull();
    expect($("#bTip")).toBeNull();
    match().pause();
    expect($("#timeLabel")!.textContent).not.toContain("Paused");
  });
});

describe("how hard", () => {
  it("is changed on the board, round and round, and is there next time", async () => {
    await open();
    const plays = (): string => (match() as unknown as { opponent: { difficulty: string } }).opponent.difficulty;
    const seen = [$("#practiceLevel")!.textContent];
    for (let i = 0; i < 3; i++) {
      $("#practiceLevel")!.click();
      seen.push($("#practiceLevel")!.textContent);
      expect(plays(), "the button changed and the computer did not").toBe(seen.at(-1)!.toLowerCase());
    }
    expect(seen).toEqual(["Normal", "Hard", "Easy", "Normal"]);
    expect(state().current, "it cost the turn").toBe("you");
    $("#bPause")!.click();
    $("#practiceLevel")!.click();
    expect(plays()).toBe("hard");
    expect(store.get().difficulty).toBe("hard");
    $("#bPause")!.click();
    $("#bSurr")!.click(); $("#bSurr")!.click();
    await wait(9000);
    expect($("#overLevel")!.textContent).toBe("Practice · Hard");
    $("#again")!.click();
    expect($("#practiceLevel")!.textContent).toBe("Hard");
  });
});

describe("the pause", () => {
  it("stops the clock where it is, and carries on from there", async () => {
    await open();
    await wait(2000);
    const at = clock();
    $("#bPause")!.click();
    expect($("#timeLabel")!.textContent).toContain("Paused");
    expect($("#bPause")!.getAttribute("aria-label")).toBe("Resume");
    await wait(60_000);
    expect(clock()).toBe(at);
    expect(state().current).toBe("you");
    $("#bPause")!.click();
    expect($("#timeLabel")!.textContent).toContain("Your turn");
    await wait(1100);
    expect(clock()).not.toBe(at);
    expect(state().current).toBe("you");
  });

  it("holds the first turn too, when it is pressed during the opening", async () => {
    pick();
    $("#practice #setupGo")!.click();
    $("#practice #setupGo")!.click();
    $("#bPause")!.click();
    const { current } = state();
    await wait(60_000);
    expect([clock(), state().current, match().moves.length]).toEqual(["scaleX(1)", current, 0]);
    $("#bPause")!.click();
    await wait(2500);
    expect(clock() !== "scaleX(1)" || match().moves.length > 0).toBe(true);
  });

  it("lets nothing be played while it stands", async () => {
    await open();
    $("#bPause")!.click();
    const before = match().moves.length;
    for (const at of ["#bEnd", "#bAbility"]) $(at)!.click();
    await wait(3000);
    expect(match().moves).toHaveLength(before);
  });

  it("holds the computer's turn as well, and lets it finish afterwards", async () => {
    await open();
    $("#bEnd")!.click();
    expect(state().current).toBe("ai");
    $("#bPause")!.click();
    const before = JSON.stringify(state().grid);
    await wait(60_000);
    expect(state().current).toBe("ai");
    expect(JSON.stringify(state().grid)).toBe(before);
    $("#bPause")!.click();
    await wait(9000);
    expect(state().current).toBe("you");
  });

  it("happens by itself when the game is put away", async () => {
    await open();
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await wait(120_000);
    expect($("#timeLabel")!.textContent).toContain("Paused");
    expect(state().over).toBe(false);
  });
});

describe("a tip", () => {
  it("suggests a move that can be played, without playing it", async () => {
    await open();
    const before = JSON.stringify(state().grid), said = vi.spyOn(match(), "point");
    $("#bTip")!.click();
    await wait(3000);
    expect(said).toHaveBeenCalledTimes(1);
    const move = said.mock.calls[0]![0];
    expect(JSON.stringify(state().grid)).toBe(before);
    expect($("#tipSays")!.hidden).toBe(false);
    expect($("#tipSays")!.textContent!.length).toBeGreaterThan(5);
    expect(move).toBeTruthy();
    expect(applyMove(structuredClone(state()), "you", move!, match().opts.mods, { mods: match().opts.mods }).ok).toBe(true);
  });

  it("stays up while they tap around, takes nothing out of their hand, and goes with their move", async () => {
    await open();
    const from = state().grid.flat().find((t) => t.owner === "you" && t.soldiers > 1 && state().grid[t.r - 1]?.[t.c]?.owner === null
      && state().grid[t.r - 1]![t.c]!.terrain === "ground" && !state().grid[t.r - 1]![t.c]!.guard)!;
    const at = { c: from.c, r: from.r }, to = { c: from.c, r: from.r - 1 };
    match().point({ do: "move", from: at, to });
    expect($("#tipSays")!.textContent).toBe("Take this tile");
    const inside = match() as unknown as { renderer: { hit(): unknown }; canvas: HTMLElement };
    // The first tap picks the troops up, as on any other turn, and the second sends them.
    vi.spyOn(inside.renderer, "hit").mockReturnValueOnce(at).mockReturnValueOnce(to);
    const press = (): void => { inside.canvas.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })); };
    press();
    expect(state().grid[to.r]![to.c]!.owner).toBe(null);
    expect($("#tipSays")!.hidden, "a tap took it away").toBe(false);
    press();
    expect(state().grid[to.r]![to.c]!.owner).toBe("you");
    expect($("#tipSays")!.hidden, "it stayed up after the move").toBe(true);
  });

  it("leaves what they were doing as it was", async () => {
    await open();
    const nest = state().grid.flat().find((t) => t.owner === "you" && t.struct === "nest")!, at = { c: nest.c, r: nest.r };
    const mode = (): string => (match() as unknown as { mode: string }).mode;
    match().point({ do: "rally", to: at });
    expect([mode(), $(".advised")!.id]).toEqual(["go", "bRally"]);
    $("#bRally")!.click();
    match().point({ do: "end" });
    expect(mode()).toBe("rally");
  });

  it("can be asked for while the game is paused, and is still there on carrying on", async () => {
    await open();
    $("#bPause")!.click();
    $("#bTip")!.click();
    await wait(3000);
    expect($("#tipSays")!.hidden).toBe(false);
    $("#bPause")!.click();
    expect($("#tipSays")!.hidden, "carrying on took it away").toBe(false);
    $("#bEnd")!.click();
    await wait(50);
    expect($("#tipSays")!.hidden).toBe(true);
  });

  it("says what a fight would come to, and which button to press for the rest", async () => {
    await open();
    const from = state().grid.flat().find((t) => t.owner === "you" && t.soldiers > 1 && state().grid[t.r - 1]?.[t.c]?.owner === null
      && state().grid[t.r - 1]![t.c]!.terrain === "ground")!;
    Object.assign(state().grid[from.r - 1]![from.c]!, { owner: "ai", struct: "stable", soldiers: 1 });
    from.soldiers = 40;
    const move: Move = { do: "move", from: { c: from.c, r: from.r }, to: { c: from.c, r: from.r - 1 } };
    match().point(move);
    expect($("#tipSays")!.textContent).toMatch(/^Attack: you win with \d+ left$/);
    from.soldiers = 2;
    state().grid[from.r - 1]![from.c]!.soldiers = 60;
    match().point(move);
    expect($("#tipSays")!.textContent).toMatch(/^Attack: it leaves them \d+$/);
    const press = (m: Move | undefined): string | undefined => { match().point(m); return host.querySelector(".advised")?.id; };
    expect(press({ do: "ability" })).toBe("bAbility");
    expect(press({ do: "rally", to: { c: from.c, r: from.r } })).toBe("bRally");
    expect(press(undefined)).toBe("bEnd");
    expect(host.querySelectorAll(".advised")).toHaveLength(1);
  });
});

describe("the end of one", () => {
  it("says how it went, and leaves the career exactly as it was", async () => {
    await open("easy");
    const { colony, mycel, larva, xp, stats, history, quests } = structuredClone(store.get());
    state().cooldown.you = 0;
    $("#bAbility")!.click();
    const from = state().grid.flat().find((t) => t.owner === "you" && t.soldiers > 1 && state().grid[t.r - 1]?.[t.c]?.owner === null
      && state().grid[t.r - 1]![t.c]!.terrain === "ground" && !state().grid[t.r - 1]![t.c]!.guard)!;
    match().tap({ c: from.c, r: from.r });
    match().tap({ c: from.c, r: from.r - 1 });
    expect(match().moves.map((m) => m.do).slice(-2)).toEqual(["ability", "move"]);
    expect((app as unknown as { suspended: { peek(): unknown } }).suspended.peek(), "it was written down").toBeNull();
    for (let i = 0; i < 60 && (state().current !== "you" || match().moves.at(-1)?.do !== "end"); i++) await wait(300);
    $("#bSurr")!.click();
    $("#bSurr")!.click();
    await wait(9000);
    expect($("#overTitle")!.textContent).toBe("Defeat");
    expect($("#overLevel")!.textContent).toBe("Practice · Easy");
    expect($("#overRewards")).toBeNull();
    const now = store.get();
    expect({ colony: now.colony, mycel: now.mycel, larva: now.larva, xp: now.xp, stats: now.stats, history: now.history, quests: now.quests })
      .toEqual({ colony, mycel, larva, xp, stats, history, quests });
    $("#again")!.click();
    expect(match().opts.difficulty).toBe("easy");
  });

  it("is not there to be forfeited when the app comes back", async () => {
    await open();
    await wait(1000);
    app.destroy();
    host.replaceChildren();
    vi.setSystemTime(Date.now() + 3_600_000);
    app = new App(host, store);
    app.start();
    await wait(200);
    expect($("#over")).toBeNull();
    expect(match()).toBeNull();
    expect(store.get().colony).toBe(900);
  });
});
