/**
 * THE AI'S MOVE MUST LAND WITH THE ANIMATION THAT SHOWS IT.
 *
 * The search runs off the main thread and its answer can arrive well before the AI is due
 * to move. Adopting the searched board the moment it arrived put the finished move on the
 * board — troops already on the far tile, in the enemy's colour — and only then played the
 * reveal that was supposed to be showing it happen. It read as the destination flashing and
 * then being animated into.
 *
 * This drives the real match screen on a fake clock and watches the BOARD, sampling it
 * between every timer step: nothing may change until the batch of events is handed over.
 */
import { describe, expect, it, vi, beforeAll, beforeEach, afterEach } from "vitest";
import {
  allTiles, armyOf, createGame, defaultContext, NEUTRAL_MODS, SPECIES, seeded, snapshot,
} from "../../engine";
import type { EngineEvent, GameState, Move, SpeciesId, Tile } from "../../engine";
import type { LiveMatch, LiveMatchScreen, Verdict } from "../../platform/online/live-match";
import type { OpponentSource } from "../opponent";
import { MatchScreen, loudestOf, thinkingTime } from "../match";
import { RemoteOpponent } from "../opponent";
import type { BoardRenderer } from "../../render";
import { slowDown } from "../../render/clock";
import { SPELLS } from "../../render/spells";
import { AbilityBlocks, SHOWN_MS } from "../ability-blocks";
import { abilityArtFor } from "../abilityart";

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
// The last blow of a match slows the board's clock for everybody, the next test in here included.
beforeEach(() => { slowDown(1, 0); });

const sig = (s: GameState): string => JSON.stringify(snapshot(s).tiles);

interface Watch {
  host: HTMLElement; screen: MatchScreen; state: GameState; log: string[]; exits: number;
}

/**
 * A match sitting on the AI's turn, with the board sampled on every observation.
 *
 * Which is also a match OPENING on the AI's turn, now that a coin decides who moves first
 * (engine/state.ts, `startsFirst`): `start()` runs the opening and `beginTurn` sets the AI
 * going, so a board handed over with the enemy to move plays itself rather than sitting
 * there waiting for a tap that would do nothing.
 */
function watch(
  seat?: (w: Omit<Watch, "screen">) => OpponentSource,
  species: { you: SpeciesId; ai: SpeciesId } = { you: "fire", ai: "fire" },
  moves?: Move[],
): Watch {
  const state = createGame({ map: "small", species, seed: 11 });
  state.current = "ai";
  const host = document.createElement("div");
  document.body.appendChild(host);
  const log: string[] = [];
  // `screen` is filled in the moment the constructor returns; onExit cannot fire before.
  const w: Partial<Watch> & Omit<Watch, "screen"> = { host, state, log, exits: 0 };
  const screen = new MatchScreen(host, {
    state,
    plates: {
      you: { name: "Milan", colony: 1_284_000 },
      ai: { name: "Formica42", colony: 1_100_000 },
    },
    mods: { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } },
    ctx: defaultContext(),
    difficulty: "normal",
    ...(moves ? { resumed: { moves, playedMs: 0 } } : {}),
    map: "small",
    opponent: seat?.(w as Omit<Watch, "screen">),
    onEvents: (events: readonly EngineEvent[]) => {
      if (events.length) log.push("events");
    },
    onExit: () => { w.exits++; },
  });
  w.screen = screen;
  return w as Watch;
}

describe("the AI's turn", () => {
  it("does not touch the board until its move is animated", async () => {
    vi.useFakeTimers();
    const w = watch();
    const before = sig(w.state);
    w.screen.start();
    opened(w);

    // Step forward in small slices, noting when the board first moves and when the events
    // are handed over. They have to be the same slice.
    // The AI sits on its move for up to seven and a half seconds, so the sampling has to
    // run past the longest of those.
    let boardMovedAt = -1, eventsAt = -1;
    for (let t = 0; t < 360; t++) {
      await vi.advanceTimersByTimeAsync(25);
      if (boardMovedAt < 0 && sig(w.state) !== before) boardMovedAt = t;
      if (eventsAt < 0 && w.log.length) eventsAt = t;
      if (boardMovedAt >= 0 && eventsAt >= 0) break;
    }
    w.screen.destroy();

    expect(eventsAt, "the AI never took its turn").toBeGreaterThanOrEqual(0);
    expect(boardMovedAt, "the board moved before anything was animated").toBe(eventsAt);
  });

  /**
   * An answer that lands the instant the turn flips reads as a machine, not an opponent.
   * The search finishes in a few milliseconds on this board, so without the pause the move
   * would already be on the board here.
   */
  it("sits on its move rather than answering instantly", async () => {
    vi.useFakeTimers();
    /*
     * THE PAUSE IS PART REAL CLOCK, and that is what made this flaky on CI.
     *
     * `runAI` sits on the answer for the REST of its think time — `thinkFor` minus however
     * long the search actually took, read off `performance.now()`, which the fake clock does
     * not move. So on a slow machine the search eats the pause: `thinkFor` rolls near its
     * 1000 ms floor, a couple of hundred milliseconds of real searching comes off it, and
     * the move lands inside the 900 ms this test advances. The test was measuring the
     * runner as much as the code — the same trap the AI's own budgets have (PROJECT_GUIDE.md §4a).
     *
     * Pinning the roll to the top of the range takes the machine out of it: four seconds
     * of think time survives any search this board can produce.
     */
    vi.spyOn(Math, "random").mockReturnValue(1);
    const w = watch();
    const before = sig(w.state);
    w.screen.start();
    opened(w);
    await vi.advanceTimersByTimeAsync(900);
    const still = sig(w.state);
    w.screen.destroy();
    expect(still, "the AI answered before it had thought").toBe(before);
  });

  it("still plays the turn", async () => {
    vi.useFakeTimers();
    const w = watch();
    const before = sig(w.state);
    w.screen.start();
    opened(w);
    await vi.advanceTimersByTimeAsync(9000);
    w.screen.destroy();
    expect(sig(w.state), "the AI stood still").not.toBe(before);
  });
});

/**
 * The colonies grow out of their nests before the turn begins (`playIntro`). A tap
 * cuts it short, which is what a player does — and it keeps these tests about the AI.
 */
const opened = (w: Watch): void => {
  // #cv, not "canvas": the nameplates draw a head onto a canvas of their own, and the
  // first one in the tree is the enemy's portrait rather than the board.
  w.host.querySelector("#cv")?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
};

/** Ends the match the way the player does: surrender takes two taps. */
const quit = (w: Watch): void => {
  const button = w.host.querySelector<HTMLButtonElement>("#bSurr");
  button?.click();
  button?.click();
};

/**
 * THE FINALE HOLDS THE CARD BACK.
 *
 * A popup over a board frozen mid-fight told the player it was over without ever showing
 * it. The winner takes the whole board first (render/flood.ts), and the result card waits
 * for that — so `onExit` must not fire in the same tick the match ends.
 */
/**
 * THE MATCH CLOCK. It lives in the screen and not the engine, and it has to: the engine is
 * pure and seeded so the same moves replay identically, and a real clock is the one input
 * that never does. It is a fact ABOUT the match, reported when it is over.
 */
describe("how long the match took", () => {
  it("counts from the hand-over to the moment it is decided, and stops", async () => {
    vi.useFakeTimers();
    const now = vi.spyOn(performance, "now");
    const w = watch();
    w.state.current = "you";

    now.mockReturnValue(1000);
    w.screen.start();
    // The descent is not counted: it plays the same length every match and nothing can be
    // done during it, so charging the player for it puts the same seconds on every card.
    // Time has to have PASSED for that to mean anything, hence the second reading.
    now.mockReturnValue(4000);
    expect(w.screen.playedMs, "the clock ran before the turn did").toBe(0);

    await vi.advanceTimersByTimeAsync(3000);          // through the opening
    now.mockReturnValue(9000);
    expect(w.screen.playedMs, "the clock did not start").toBeGreaterThan(0);

    let reported = -1;
    (w.screen as unknown as { opts: { onExit: (a: unknown, b: unknown, c: number) => void } })
      .opts.onExit = (_a, _b, played) => { reported = played; };

    quit(w);
    now.mockReturnValue(60_000);                      // the card sits on screen a while
    await vi.advanceTimersByTimeAsync(9000);
    expect(reported, "the clock was still running with the match over").toBeLessThan(20_000);
    expect(reported, "nothing was reported at all").toBeGreaterThan(0);
    w.screen.destroy();
    now.mockRestore();
  });
});

/**
 * A SURRENDER HAS TO SAY IT WAS A SURRENDER.
 *
 * The button handed its events straight to the RENDERER, and `MatchScreen.consume` is the
 * one place that reads the `gameOver` reason off a batch — so the reason stayed null and
 * the result card fell through to its other line: "the enemy reached your queen". A card
 * lying about how the match ended, on the one screen that reports the match. The same slip
 * skipped the cue and the app's own listeners, which is how a surrender fed nothing to the
 * quest counters either.
 */
describe("the armies at the top", () => {
  it("are only their numbers, and still named to somebody listening", () => {
    const { host, screen } = watch();
    const said = Array.from(host.querySelectorAll("header .stat"), (s) => [s.textContent?.trim(), s.getAttribute("aria-label")]);
    screen.destroy();
    expect(said.map(([, name]) => name)).toEqual(["Your army", "Enemy army"]);
    for (const [text] of said) expect(text).toMatch(/^\d+ \/ \+\d+$/);
  });
});

describe("the Hive at the top", () => {
  it("is its state alone, and a surge wears its owner's colour", () => {
    const { host, screen, state } = watch();
    const chip = host.querySelector<HTMLElement>("#hiveChip")!;
    const now = (hive: Partial<GameState["hive"]>): string => {
      Object.assign(state.hive, hive);
      (screen as unknown as { refreshHUD: () => void }).refreshHUD();
      return `${chip.textContent?.trim()} ${chip.className}`;
    };
    expect(now({})).toBe("Lvl 1 hivechip awake");
    expect(now({ phase: "buff", owner: "you", buffLeft: 4 })).toBe("×2 (4) hivechip awake yours");
    expect(now({ owner: "ai" })).toBe("×2 (4) hivechip awake theirs");
    expect(now({ phase: "cooling", owner: null, coolLeft: 3 })).toBe("Back in 3 hivechip");
    screen.destroy();
  });
});

describe("the blow that ends it", () => {
  /** The cues from the end of a match, and whether its card had come up yet at each. */
  const ending = async (end: (w: Watch) => void): Promise<string[]> => {
    vi.useFakeTimers();
    const w = watch(), heard: string[] = [];
    const feedback = { play: (cue: string) => { if (["blow", "win", "lose"].includes(cue)) heard.push(cue); }, setMusic: () => {} };
    Object.assign((w.screen as unknown as { opts: object }).opts, { feedback, onExit: () => { heard.push("card"); } });
    w.state.current = "you";
    w.screen.start();
    opened(w);
    end(w);
    expect(heard, "the winner did not wait for the blow").not.toContain("win");
    await vi.advanceTimersByTimeAsync(9000);
    w.screen.destroy();
    return heard;
  };

  it("is heard before the win when a nest falls", async () => {
    const heard = await ending((w) => { w.screen.conclude("you", "nest"); });
    expect(heard).toEqual(["blow", "win", "card"]);
  });

  it("is nowhere in a surrender", async () => {
    expect(await ending((w) => { quit(w); })).toEqual(["lose", "card"]);
  });
});

describe("giving up", () => {
  it("reports the reason as a surrender, not as a queen that fell", async () => {
    vi.useFakeTimers();
    const w = watch();
    w.state.current = "you";
    let said: string | null = "untouched";
    (w.screen as unknown as { opts: { onExit: (a: unknown, b: string | null) => void } })
      .opts.onExit = (_a, reason) => { said = reason; };
    w.screen.start();
    opened(w);

    quit(w);
    await vi.advanceTimersByTimeAsync(9000);
    expect(said, "the card was told nothing about how the match ended").not.toBe("untouched");
    expect(said, "a surrender was reported as something else").toBe("surrender");
    w.screen.destroy();
  });

  /** ...and the batch reaches the app, which is what credits a quest and plays the cue. */
  it("tells the app's listeners about it", async () => {
    vi.useFakeTimers();
    const w = watch();
    w.state.current = "you";
    w.screen.start();
    opened(w);
    const before = w.log.length;

    quit(w);
    expect(w.log.length, "the surrender never reached onEvents").toBeGreaterThan(before);
    await vi.advanceTimersByTimeAsync(9000);
    w.screen.destroy();
  });
});

describe("the end of a match", () => {
  it("plays the winner's wash before the result card", async () => {
    vi.useFakeTimers();
    const w = watch();
    w.state.current = "you";
    w.screen.start();
    opened(w);

    quit(w);
    expect(w.state.over, "the surrender did not take").toBe(true);
    expect(w.exits, "the card came up over a board still mid-fight").toBe(0);

    await vi.advanceTimersByTimeAsync(400);
    expect(w.exits, "the wash was not given time to play").toBe(0);

    await vi.advanceTimersByTimeAsync(4000);
    expect(w.exits, "the card never came up").toBe(1);
    w.screen.destroy();
  });

  /** The screen going away mid-wash must not hand a card to a match nobody is watching. */
  it("drops the card if the screen is torn down mid-wash", async () => {
    vi.useFakeTimers();
    const w = watch();
    w.state.current = "you";
    w.screen.start();
    opened(w);
    quit(w);
    w.screen.destroy();
    await vi.advanceTimersByTimeAsync(4000);
    expect(w.exits).toBe(0);
  });
});

/**
 * THE OPENING HOLDS THE TURN.
 *
 * The camera comes down through the canopy and the colonies grow out of their nests before
 * anything can be played (`playIntro`). The clock must not be running under it — and a
 * tap must cut it short, because sitting through the same descent every match is the
 * fastest way to make an animation hated.
 */
describe("the opening", () => {
  /**
   * The AI's own pause is one to four seconds, so a still board proves nothing inside the
   * opening. The turn CLOCK does: it only starts ticking at `beginTurn`, so the bar sits at
   * full width for the whole descent and can be at nothing else a few seconds later.
   *
   * Watched on the PLAYER's turn, deliberately. The bar snaps back to full at every
   * hand-over, so on the AI's turn a move landing inside the window resets it and the test
   * reads "never started" — flaky on the AI's own random pause, which is nothing to do with
   * what is being checked here.
   */
  const clock = (w: Watch): string =>
    (w.host.querySelector<HTMLElement>("#timeFill"))?.style.transform ?? "";

  it("holds the turn until the camera has landed", async () => {
    vi.useFakeTimers();
    const w = watch();
    w.state.current = "you";
    w.screen.start();
    expect(clock(w), "the clock was running before the descent was").toBe("scaleX(1)");

    await vi.advanceTimersByTimeAsync(1200);            // still coming down
    expect(clock(w), "the match began under the canopy").toBe("scaleX(1)");

    await vi.advanceTimersByTimeAsync(4000);
    expect(clock(w), "the match never began at all").not.toBe("scaleX(1)");
    w.screen.destroy();
  });

  /**
   * THE FOOTER HAS TO BE ITS FINAL SIZE BEFORE THE FIRST FRAME IS DRAWN. The ability
   * button's label is one line in the markup and two once it names the ability and its
   * cooldown — so filling it in at the first turn grew the footer, which shrank the canvas,
   * which fired the ResizeObserver, which re-measured the board and re-baked its scenery.
   * A blink at the exact moment the opening handed over, with different ground behind it.
   */
  it("dresses the controls before the camera comes down, not after", () => {
    vi.useFakeTimers();
    const w = watch();
    w.screen.start();
    // Two steps, not "#bAbility .lb": a scoped descendant query off an id is answered from
    // the DOCUMENT's id map, so a torn-down screen still sitting in the body can win it.
    const button = w.host.querySelector<HTMLElement>("#bAbility");
    const label = button?.querySelector(".lb")?.textContent ?? "";
    expect(label, "the ability button was still wearing its placeholder").not.toBe("Ability");
    expect(label.length, "the label grew after the opening had started").toBeGreaterThan(6);
    w.screen.destroy();
  });

  it("is cut short by a tap", async () => {
    vi.useFakeTimers();
    promptly();
    const w = watch();
    const before = sig(w.state);
    w.screen.start();
    opened(w);
    // The AI thinks for a second here. Without the skip the opening would put another two
    // and a bit on top of that, and this would still be the board it was.
    await vi.advanceTimersByTimeAsync(2000);
    expect(sig(w.state), "the tap did not get the match going").not.toBe(before);
    w.screen.destroy();
  });

  /**
   * EACH SIDE'S ABILITY STANDS AT THE EDGE OF THE SCREEN, comes in when it is used, and says
   * what it does when it is tapped. Reading it must not cost the turn, and must not buy one:
   * the clock is PAUSED, never restarted.
   */
  const block = (w: Watch, who: "you" | "ai"): HTMLButtonElement =>
    w.host.querySelector<HTMLButtonElement>(`#${who}Block`)!;
  const says = (w: Watch): HTMLElement | null => w.host.querySelector<HTMLElement>(".says");
  /** On the player's own turn, with their ability ready and the clock running. */
  const readied = async (): Promise<Watch> => {
    const w = watch();
    w.state.current = "you";
    w.state.cooldown.you = 0;
    w.screen.start();
    opened(w);
    await vi.advanceTimersByTimeAsync(4000);
    return w;
  };

  it("keeps both abilities at the edges, and brings in the one that was used", async () => {
    vi.useFakeTimers();
    const w = await readied();
    const art = abilityArtFor(SPECIES.fire.ability);
    expect(art, "the Fire Ant's ability lost its painting").toBeTruthy();
    for (const who of ["you", "ai"] as const) {
      expect(block(w, who).querySelector("img")?.getAttribute("src")).toBe(art);
      expect(block(w, who).classList.contains("in"), "it was in before anything was used").toBe(false);
    }
    w.host.querySelector<HTMLButtonElement>("#bAbility")?.click();
    expect(block(w, "you").classList.contains("in"), "the cast did not bring it in").toBe(true);
    expect(block(w, "ai").classList.contains("in"), "the wrong side came in").toBe(false);
    expect(says(w), "it opened by itself").toBeNull();
    // Wildfire is one turn's work: it stays for the turn, and goes back with it.
    await vi.advanceTimersByTimeAsync(SHOWN_MS + 2000);
    expect(block(w, "you").classList.contains("in"), "it went back before the turn did").toBe(true);
    w.host.querySelector<HTMLButtonElement>("#bEnd")?.click();
    expect(w.state.current).toBe("ai");
    expect(block(w, "you").classList.contains("in"), "it never went back").toBe(false);
    w.screen.destroy();
  });

  /** The board's own clock with the rest of them, for what is drawn over a moment. */
  const CLOCKS = ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"] as NonNullable<Parameters<typeof vi.useFakeTimers>[0]>["toFake"];

  it("shows an ability before anything it did, and takes no tap in the meantime", async () => {
    vi.useFakeTimers({ toFake: CLOCKS });
    const w = watch(undefined, { you: "carpenter", ai: "fire" });
    w.state.current = "you";
    w.state.cooldown.you = 0;
    w.screen.start();
    opened(w);
    await vi.advanceTimersByTimeAsync(4000);
    const { renderer } = w.screen as unknown as { renderer: BoardRenderer };
    const army = (): string => w.host.querySelector("#youArmy")!.textContent!, was = army(), had = armyOf(w.state, "you");
    const hit = vi.spyOn(renderer, "hit").mockReturnValue(null), tap = (): void => {
      w.host.querySelector("canvas")!.dispatchEvent(new Event("pointerdown"));
    };
    w.host.querySelector<HTMLButtonElement>("#bAbility")?.click();
    expect(armyOf(w.state, "you"), "nobody was added to anything").toBeGreaterThan(had);
    await vi.advanceTimersByTimeAsync(SPELLS.fortify.ms - 60);
    expect(army(), "it was counted before it was seen").toBe(was);
    tap();
    expect(hit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(120);
    expect(army()).toContain(`${armyOf(w.state, "you")} /`);
    tap();
    expect(hit).toHaveBeenCalledTimes(1);
    w.screen.destroy();
  });

  it("does not end on an ability until it has been seen to end it", async () => {
    vi.useFakeTimers({ toFake: CLOCKS });
    const w = await readied();
    const { renderer } = w.screen as unknown as { renderer: BoardRenderer }, wash = vi.spyOn(renderer, "floodWin");
    for (const t of allTiles(w.state)) if (t.owner === "ai" && t.struct !== "nest") Object.assign(t, { owner: null, struct: null, soldiers: 0 });
    w.host.querySelector<HTMLButtonElement>("#bAbility")?.click();
    w.screen.conclude("you", "nest");
    await vi.advanceTimersByTimeAsync(SPELLS.fire.ms - 60);
    expect([wash.mock.calls.length, renderer.casting > 0]).toEqual([0, true]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(wash).toHaveBeenCalledTimes(1);
    w.screen.destroy();
  });

  it("keeps a block in for as long as its ability lasts, and no longer", async () => {
    vi.useFakeTimers();
    const pass = (): OpponentSource => new RemoteOpponent("ai", async () => [{ do: "end" }] as Move[],
      { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } }, defaultContext());
    const w = watch(pass, { you: "carpenter", ai: "fire" });
    w.state.current = "you";
    w.state.cooldown.you = 0;
    w.screen.start();
    opened(w);
    await vi.advanceTimersByTimeAsync(4000);
    w.host.querySelector<HTMLButtonElement>("#bAbility")?.click();
    const seen: boolean[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(block(w, "you").classList.contains("in"));
      expect(seen[i], `round ${i}`).toBe(w.state.shield.you > 0);
      w.host.querySelector<HTMLButtonElement>("#bEnd")?.click();
      for (let t = 0; t < 30 && w.state.current === "you"; t++) await vi.advanceTimersByTimeAsync(100);
      for (let t = 0; t < 100 && w.state.current !== "you"; t++) await vi.advanceTimersByTimeAsync(100);
      await vi.advanceTimersByTimeAsync(SHOWN_MS);
    }
    expect(seen).toEqual([true, true, true, false]);
    w.screen.destroy();
  });

  it("is in from the start when a match is picked up with the ability going on", () => {
    vi.useFakeTimers();
    const w = watch(undefined, { you: "fire", ai: "carpenter" });
    w.state.shield.ai = 2;
    w.screen.start();
    opened(w);
    expect(block(w, "ai").classList.contains("in")).toBe(true);
    w.screen.destroy();
  });

  it("shows one that costs the turn for a moment all the same", async () => {
    vi.useFakeTimers();
    const host = document.createElement("div"), shown = new AbilityBlocks(host,
      { you: SPECIES.ghost.ability, ai: SPECIES.fire.ability }, () => {});
    const mine = host.querySelector("#youBlock")!;
    shown.show("you");
    shown.keep({ you: false, ai: false });
    expect(mine.classList.contains("in")).toBe(true);
    await vi.advanceTimersByTimeAsync(SHOWN_MS + 10);
    expect(mine.classList.contains("in")).toBe(false);
    shown.destroy();
  });

  it("says what an ability does when its block is tapped, and whose it is", async () => {
    vi.useFakeTimers();
    const w = await readied();
    for (const [who, name] of [["you", "Milan"], ["ai", "Formica42"]] as const) {
      block(w, who).click();
      expect(says(w)?.querySelector(".trait-detail-name")?.textContent).toBe(SPECIES.fire.ability.name);
      expect(says(w)?.querySelector(".trait-detail-note")?.textContent).toBe(SPECIES.fire.ability.desc);
      expect(says(w)?.querySelector(".says-over")?.textContent).toBe(name);
      expect(says(w)?.querySelector(".says-art img")?.getAttribute("src")).toBe(abilityArtFor(SPECIES.fire.ability));
      says(w)?.querySelector<HTMLButtonElement>(".trait-detail-close")?.click();
      expect(says(w), "it would not close").toBeNull();
    }
    w.screen.destroy();
  });

  /** "My time or enemy time always goes on as it does. Nothing can pause it." */
  it("lets the clock run while an ability is being read, right to the end of the turn", async () => {
    vi.useFakeTimers();
    const w = await readied();
    const left = (): number => Number(/[\d.]+/.exec(clock(w))?.[0]);
    const before = left();
    await vi.advanceTimersByTimeAsync(2000);
    const usual = before - left();
    expect(usual).toBeGreaterThan(0);
    block(w, "ai").click();
    const opened = left();
    await vi.advanceTimersByTimeAsync(2000);
    expect(opened - left(), "it ran at another pace behind it").toBeCloseTo(usual);
    const closed = left();
    w.host.querySelector<HTMLElement>(".says-layer")?.click();       // a tap beside it
    expect(says(w), "a tap outside did not close it").toBeNull();
    expect(left(), "closing it touched the clock").toBe(closed);
    block(w, "ai").click();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(w.state.turn > 1 || w.state.current === "ai", "the turn never ran out").toBe(true);
    // And the next one counts down too, with the popup still up.
    expect(says(w)).not.toBeNull();
    const next = new Set<number>();
    for (let t = 0; t < 8; t++) { await vi.advanceTimersByTimeAsync(1000); next.add(left()); }
    expect(next.size, "the turn after it never started counting").toBeGreaterThan(2);
    w.screen.destroy();
  });

  it("is heard as it is seen", async () => {
    vi.useFakeTimers();
    const w = await readied();
    const play = vi.fn();
    (w.screen as unknown as { opts: { feedback: unknown } }).opts.feedback = { play, setMusic: () => {}, stopMusic: () => {} };
    w.host.querySelector<HTMLButtonElement>("#bAbility")?.click();
    expect(play.mock.calls.map((c) => c[0] as string)).toContain("cast-fire");
    w.screen.destroy();
  });

  it("takes what is being read away with the match", async () => {
    vi.useFakeTimers();
    const w = await readied();
    block(w, "you").click();
    expect(says(w)).not.toBeNull();
    w.screen.destroy();
    expect(document.querySelector(".says"), "it was left over the next screen").toBeNull();
  });

  /**
   * The enemy's turn, played at a KNOWN moment.
   *
   * `runAI` sits on the answer for one to four seconds, and the card's watchdog is six —
   * so an unpinned think puts the release anywhere between 7.7s and 10.7s, and a test
   * that advances past one of those is a test that passes on some runs.
   */
  const promptly = (): void => { vi.spyOn(Math, "random").mockReturnValue(0); };

  /**
   * An opponent whose turn is one cast, as plain data.
   *
   * No `end` in it: that is the shape the local search hands back — the move played, the
   * turn still its own, the hand-over left to the screen — and a remote one that DOES
   * send its own end is the test below.
   */
  const caster = (): OpponentSource =>
    new RemoteOpponent(
      "ai",
      async () => [{ do: "ability" }] as Move[],
      { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } },
      defaultContext(),
    );

  /** Two people have to be watching the same match from two chairs. */
  it.each(["fire", "ghost"] as const)("brings the enemy's block in when the enemy (%s) uses theirs", async (ai) => {
    vi.useFakeTimers();
    promptly();
    const w = watch(() => caster(), { you: "fire", ai });
    w.state.cooldown.ai = 0;
    w.screen.start();
    opened(w);
    let came = false;
    for (let t = 0; t < 30 && !came; t++) {
      await vi.advanceTimersByTimeAsync(100);
      came = block(w, "ai").classList.contains("in");
    }
    expect(came, "nothing on the screen said what hit them").toBe(true);
    expect(block(w, "you").classList.contains("in")).toBe(false);
    w.screen.destroy();
  });

  /**
   * AND A TURN THAT ENDED ITSELF IS NOT ENDED TWICE. The local search hands back a board
   * with its move played and the turn still its own; a REMOTE opponent sends a whole turn
   * as data, `end` included, so the board it lands is already the player's move. Running
   * the hand-over on top of that took the player's turn away the instant it began — a
   * fault with no way to show up before there is somebody on the other side.
   */
  it("does not end the player's turn for them when the opponent ended its own", async () => {
    vi.useFakeTimers();
    promptly();
    const w = watch(() => new RemoteOpponent(
      "ai",
      async () => [{ do: "end" }] as Move[],
      { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } },
      defaultContext(),
    ));
    w.screen.start();
    opened(w);
    // Sampled ACROSS the span, not at one moment: ending it twice hands the turn straight
    // back to the enemy, which thinks again and ends again — a ping-pong that is on "you"
    // half the times you happen to look.
    for (let t = 0; t < 12; t++) {
      await vi.advanceTimersByTimeAsync(1000);
      expect(w.state.current, `the player's turn was ended for them at ${t}s`).toBe("you");
    }
    w.screen.destroy();
  });

  /** A match with nobody named draws no names, rather than throwing. */
  it("survives a match with nobody named", () => {
    vi.useFakeTimers();
    const state = createGame({ map: "small", species: { you: "fire", ai: "fire" }, seed: 3 });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const screen = new MatchScreen(host, {
      state, mods: { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } },
      ctx: defaultContext(), difficulty: "normal", map: "small",
    });
    expect(() => screen.start()).not.toThrow();
    screen.destroy();
  });
});
/**
 * ONE CUE PER BATCH, AND IT IS THE LOUDEST THING IN IT.
 *
 * A single action produces a whole batch, and a sound each would be a rattle. What this
 * had never been tested for is the other half: a batch whose loudest thing has NO case
 * here is silent, and silence is indistinguishable from a broken speaker. Reinforcing a
 * tile you already hold emits `move` and no capture, and for a long time it played nothing
 * at all — which is a large fraction of everything a player does.
 */
/*
 * THE LAST FIVE SECONDS WARN, asked for directly: "when time is low, on the last 5
 * seconds the whole timer block should blink red as a warning that the time is running
 * out." The class is the mechanism and `css-sanity` holds what it draws — jsdom runs no
 * animations, so nothing here can see the blink itself.
 */
describe("running out of time", () => {
  const band = (w: Watch): HTMLElement => w.host.querySelector<HTMLElement>("#timeBand")!;

  it("marks the clock low for the last five seconds of the player's turn", async () => {
    vi.useFakeTimers();
    const w = watch();
    w.state.current = "you";
    w.screen.start();
    // The clock starts when the opening hands the turn over, and the turn is 15s long;
    // the warning is its last five. Sampled either side of that boundary rather than
    // assumed — the opening's own hold is in the number.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(band(w).classList.contains("low"), "the warning came early").toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(band(w).classList.contains("low"), "the clock never warned").toBe(true);
    // And a fresh turn clears it rather than carrying the alarm over.
    await vi.advanceTimersByTimeAsync(5000);
    expect(band(w).classList.contains("low"), "the warning outlived the turn").toBe(false);
    w.screen.destroy();
  });

  /*
   * AND IT NEVER WARNS ON THE ENEMY'S CLOCK, which only bites after a turn the player
   * nearly ran out of: the count is not reset when the turn is handed over, so a player
   * who ends on two seconds leaves `timeLeft` at two. Read off the time alone, the
   * enemy's turn would then open blinking red at somebody who has nothing to hurry for.
   */
  /*
   * AND IT NEVER WARNS ON THE ENEMY'S CLOCK.
   *
   * The local search answers inside a few seconds, so the AI's own turn can never run
   * the clock down and the guard looks like belt and braces against it. It is not: a
   * turn can arrive from somewhere ELSE (`ui/opponent.ts` lands a remote turn through
   * the same path), and one that is slow leaves the band counting down to a warning
   * aimed at a player who has nothing to hurry for. Tested with the shape a real
   * opponent has, which is the whole argument for that class existing before a server
   * does.
   */
  it("never warns on the enemy's clock", async () => {
    vi.useFakeTimers();
    const w = watch(() => new RemoteOpponent(
      "ai",
      () => new Promise<Move[]>(() => {}),            // a turn that never arrives
      { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } },
      defaultContext(),
    ));
    w.screen.start();
    let sawEnemy = false;
    for (let t = 0; t < 20_000; t += 250) {
      await vi.advanceTimersByTimeAsync(250);
      const classes = band(w).classList;
      if (!classes.contains("ai")) continue;
      sawEnemy = true;
      expect(classes.contains("low"),
        "the player was warned about a turn that is not theirs").toBe(false);
    }
    expect(sawEnemy, "the enemy never took the clock").toBe(true);
    w.screen.destroy();
  });
});

describe("what a batch sounds like", () => {
  const cue = (...events: EngineEvent[]): string | null => loudestOf(events);
  const at = { c: 1, r: 1 };

  it("sounds a plain move, not just a capture", () => {
    expect(cue({ type: "move", from: at, to: { c: 1, r: 2 }, owner: "you", count: 3 })).toBe("move");
    expect(cue({ type: "rally", to: at, owner: "you", sources: [], count: 9 })).toBe("move");
  });

  it("gives a long send its own, longer sound", () => {
    expect(cue(
      { type: "veinLaid", at, owner: "you" },
      { type: "travel", path: [at], owner: "you", count: 4 },
      { type: "capture", at, owner: "you", from: "U", previous: null },
    )).toBe("travel");
  });

  it("ranks ground coming apart above the fight that caused it", () => {
    expect(cue(
      { type: "combat", at, attacker: "you", from: "U", won: true, survivors: 2 },
      { type: "capture", at, owner: "you", from: "U", previous: "ai" },
      { type: "veinPruned", at: { c: 2, r: 2 }, owner: "ai" },
    )).toBe("destroy");
  });

  it("keeps the Hive above everything", () => {
    expect(cue(
      { type: "combat", at, attacker: "you", from: "U", won: true, survivors: 1 },
      { type: "veinPruned", at, owner: "ai" },
      { type: "hiveCaptured", owner: "you", level: 1, cells: [] },
    )).toBe("hive");
  });

  it("stays quiet for a batch with nothing worth marking", () => {
    expect(cue({ type: "production", owner: "you", gained: 4 })).toBeNull();
  });
});

/**
 * PICKING A MATCH BACK UP (platform/suspend.ts).
 *
 * The screen is handed a board that is already thirty turns old, the moves that got it
 * there, and the clock already spent on them. Three things have to be true or the resumed
 * match is a different match: the record it hands back at the end must be the WHOLE game,
 * the result card must report the whole game's length, and every move must be written down
 * as it is played or the next resume lands on a board the player never reached.
 */
describe("a match picked back up", () => {
  /** The End turn button, which is how a player ends one. */
  const end = (host: HTMLElement): void => {
    host.querySelector<HTMLButtonElement>("#bEnd")?.click();
  };

  const resumed = (moves: Move[], playedMs: number, onProgress?: () => void): {
    host: HTMLElement; screen: MatchScreen; state: GameState;
  } => {
    const state = createGame({ map: "small", species: { you: "fire", ai: "fire" }, seed: 11 });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const screen = new MatchScreen(host, {
      state,
      mods: { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } },
      ctx: defaultContext(),
      difficulty: "normal",
      map: "small",
      resumed: { moves, playedMs },
      ...(onProgress ? { onProgress } : {}),
    });
    return { host, screen, state };
  };

  it("hands back the whole match, not the half played after it was picked up", () => {
    const earlier: Move[] = [{ do: "end" }, { do: "end" }];
    const { host, screen } = resumed(earlier, 120_000);
    expect(screen.record).toEqual(earlier);

    screen.start();
    end(host);
    expect(screen.record).toHaveLength(3);
    expect(screen.record[0]).toEqual(earlier[0]);
    screen.destroy();
  });

  it("carries the clock over, so the card reports the match and not the sitting", () => {
    const { screen } = resumed([], 120_000);
    expect(screen.playedMs).toBe(120_000);
    screen.destroy();
  });

  /**
   * NO OPENING DESCENT. `playIntro()` is a match STARTING, and the clock does not run
   * during it — so a fresh match is still at zero here while a resumed one is already
   * counting, which is exactly the difference being asserted.
   */
  it("goes straight to the turn instead of flying the camera in", async () => {
    vi.useFakeTimers();
    const fresh = watch();
    fresh.screen.start();
    const picked = resumed([], 0);
    picked.screen.start();

    await vi.advanceTimersByTimeAsync(200);
    expect(picked.screen.playedMs, "the resumed match never started its clock")
      .toBeGreaterThan(0);
    expect(fresh.screen.playedMs, "the opening was skipped on a fresh match").toBe(0);
    fresh.screen.destroy();
    picked.screen.destroy();
  });

  /**
   * ONE PLACE WRITES A MOVE DOWN (`remember`). A move that is played and not reported is a
   * resume onto a board the player never reached, and it is silent — the match plays on
   * perfectly and only the NEXT sitting is wrong.
   */
  it("reports every accepted move so the shell can write it down", () => {
    let told = 0;
    const { host, screen } = resumed([], 0, () => { told++; });
    screen.start();
    end(host);
    expect(told).toBeGreaterThan(0);
    expect(told).toBe(screen.record.length);
    screen.destroy();
  });
});

/** Two phones agree because one server decides. A board that thinks it has won says nothing yet. */
it("waits for the server to say who won a match against a person", () => {
  vi.useFakeTimers();
  try {
    const host = document.createElement("div");
    document.body.replaceChildren(host);
    const state = createGame({ map: "small", species: { you: "fire", ai: "fire" }, first: "you" });
    state.over = true;
    state.winner = "you";
    let hear: LiveMatchScreen | undefined;
    const live = {
      verdict: null, gone: false, reconnecting: false, foeAwayUntil: null, land: () => {}, sync: () => {},
      resign: () => {}, dispose: () => {}, next: () => new Promise(() => {}),
      attach: (screen: LiveMatchScreen) => { hear = screen; },
    } as unknown as LiveMatch & { verdict: Verdict | null };
    const onExit = vi.fn();
    const mods = { you: NEUTRAL_MODS, ai: NEUTRAL_MODS };
    const screen = new MatchScreen(host, { state, mods, ctx: { mods }, difficulty: "normal", map: "small", live, onExit });
    screen.start();
    vi.advanceTimersByTime(20_000);
    expect(onExit).not.toHaveBeenCalled();
    live.verdict = { won: false, why: "left" };
    hear?.onOver(live.verdict);
    vi.advanceTimersByTime(20_000);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit.mock.calls[0]?.slice(0, 2)).toEqual(["ai", "left"]);
    screen.destroy();
  } finally { vi.useRealTimers(); }
});

/** A person does not take the same time over every move, and never the whole clock. */
it("thinks for as long as a person might, and not always the same", () => {
  const rand = seeded(5), turns = Array.from({ length: 2000 }, () => thinkingTime(rand)).sort((a, b) => a - b);
  expect(turns[0]).toBeGreaterThanOrEqual(900);
  expect(turns.at(-1)).toBeLessThanOrEqual(7500);
  expect(turns[1000]).toBeGreaterThan(1800);
  expect(turns[1000]).toBeLessThan(2900);
  expect(turns[1900]).toBeGreaterThan(4000);
});

/**
 * "The calculation is in my turn and during my turn when I'm attacking, and then after the
 * calculation, then it switches to his turn."
 */
describe("the player's own attack", () => {
  /** One of theirs beside one of the player's, and it the player's turn. */
  const facing = async (): Promise<{ w: Watch; hit: () => void; mine: Tile; theirs: Tile }> => {
    vi.useFakeTimers();
    const w = watch();
    w.state.current = "you";
    w.screen.start();
    opened(w);
    await vi.advanceTimersByTimeAsync(4000);
    const at = (c: number, r: number): Tile => w.state.grid[r]![c]!;
    const mine = w.state.grid.flat().find((t) => t.owner === "you" && t.soldiers > 1 && t.struct === "stable"
      && at(t.c, t.r - 1)?.terrain === "ground" && !at(t.c, t.r - 1).owner)!;
    const theirs = at(mine.c, mine.r - 1);
    Object.assign(theirs, { owner: "ai", struct: "nest", soldiers: 40, guard: 0 });
    mine.soldiers = 12;
    const tap = (t: Tile): void => (w.screen as unknown as { tap(at: Tile): void }).tap(t);
    return { w, mine, theirs, hit: () => { tap(mine); tap(theirs); } };
  };
  const says = (w: Watch): string => w.host.querySelector("#timeLabel")!.textContent!;

  it("is worked out and seen on their turn, and only then is it the enemy's", async () => {
    const { w, hit, theirs } = await facing();
    hit();
    const left = theirs.soldiers;
    expect(left).toBeLessThan(40);
    expect(says(w)).toContain("Your turn");
    await vi.advanceTimersByTimeAsync(620);
    expect(says(w), "the turn passed while the troops were still falling").toContain("Your turn");
    expect(theirs.soldiers, "the enemy grew before the turn was theirs").toBe(left);
    await vi.advanceTimersByTimeAsync(200);
    expect(says(w)).toContain("Enemy turn");
    expect(theirs.soldiers).toBeGreaterThan(left);
    w.screen.destroy();
  });

  it("is all they get: nothing else can be done while it is seen", async () => {
    const { w, hit, theirs } = await facing();
    hit();
    const left = theirs.soldiers, { turn } = w.state;
    hit();
    w.state.cooldown.you = 0;
    for (const at of ["#bEnd", "#bAbility", "#bEnd"]) w.host.querySelector<HTMLButtonElement>(at)!.click();
    expect(theirs.soldiers).toBe(left);
    expect(w.state.cooldown.you).toBe(0);
    await vi.advanceTimersByTimeAsync(750);
    expect([w.state.current, w.state.turn - turn]).toEqual(["ai", 0]);
    w.screen.destroy();
  });

  it("passes the turn once, even when the clock runs out in the same moment", async () => {
    const { w, hit } = await facing();
    (w.screen as unknown as { timeLeft: number }).timeLeft = 1;
    await vi.advanceTimersByTimeAsync(500);
    const ends = (): number => (w.screen as unknown as { moves: Move[] }).moves.filter((m) => m.do === "end").length;
    if (w.state.current === "you") hit();
    (w.screen as unknown as { passTurn(): void }).passTurn();
    await vi.advanceTimersByTimeAsync(1500);
    expect(ends()).toBe(1);
    expect(w.state.current).toBe("ai");
    w.screen.destroy();
  });

  it("is still spent when the app was closed before the turn had passed", async () => {
    vi.useFakeTimers();
    const w = watch(undefined, undefined, [{ do: "move", from: { c: 0, r: 0 }, to: { c: 0, r: 1 } }]);
    w.state.current = "you";
    w.screen.start();
    opened(w);
    await vi.advanceTimersByTimeAsync(50);
    expect(w.state.current).toBe("ai");
    w.screen.destroy();
  });
});
