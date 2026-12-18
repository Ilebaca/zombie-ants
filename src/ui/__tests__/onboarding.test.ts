/**
 * FIRST RUN.
 *
 * The tour is the one thing in the app that must appear by itself, exactly once, and hold
 * the match still while it is up. All three of those are asserted here: the app raises it
 * on a fresh profile and not on a used one, skipping settles it for good, and a match with
 * the tour running does not let the turn clock take the turn away from someone reading.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { arrangeTutorial, createGame, defaultContext, NEUTRAL_MODS } from "../../engine";
import { MemoryStore, ProfileStore, TOUR_VERSION } from "../../platform";
import { App } from "../app";
import { normalise } from "../../platform";
import { MatchScreen } from "../match";
import { Tour } from "../tour";
import type { TourStep } from "../tour";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { vi.useRealTimers(); });

const mount = (): HTMLElement => {
  const host = document.createElement("div");
  host.id = "app";
  document.body.appendChild(host);
  return host;
};

/** Walk the meta tour to the step with this id, pressing whatever each one offers. */
function walkTo(host: HTMLElement, id: string): string {
  for (let i = 0; i < 20; i++) {
    const count = host.querySelector(".tourcount")?.textContent ?? "";
    const text = host.querySelector(".tourbubble")?.textContent ?? "";
    if (text.includes(id)) return count;
    const next = host.querySelector<HTMLButtonElement>("#tourNext");
    if (!next) return count;
    next.click();
  }
  return "";
}

describe("counting the walk", () => {
  /*
   * ONE WALK, AND IT IS THE META SCREENS. It used to be two runs counted as one — the
   * screens, then a scripted first turn — because the first PLAY went to an arranged
   * board. PLAY searches for a real match now (ui/app.ts), so the walk ends on the PLAY
   * button and the count is its own steps.
   */
  it("counts only the steps it is actually going to show", () => {
    const host = mount();
    new App(host, new ProfileStore(new MemoryStore())).start();
    const total = Number((host.querySelector(".tourcount")?.textContent ?? "").split("/")[1]);
    expect(host.querySelector(".tourcount")?.textContent?.trim()).toBe(`1 / ${total}`);
    expect(total, "the walk has no steps at all").toBeGreaterThan(1);
    // The match half is no longer part of this count: it is a separate thing a player
    // asks for on How to play.
    expect(total).toBeLessThan(MatchScreen.TOUR_STEPS + 20);
  });
});

describe("the button that starts the setup flow", () => {
  /**
   * A SIGNAL, NOT A TAP. Advancing on the tap itself marched the tour on to "pick a board"
   * whether or not the button had actually opened one — and when it had not, the tutorial
   * sat asking for a screen that was never coming, with nothing but Skip.
   */
  it("waits for the screen to open, not for the press", () => {
    const host = mount();
    new App(host, new ProfileStore(new MemoryStore())).start();
    const at = walkTo(host, "Into a match");
    expect(at, "never reached the PLAY step").not.toBe("");

    // A press the app did not act on: the tour must be exactly where it was.
    const play = host.querySelector<HTMLButtonElement>("#goPlay") as HTMLButtonElement;
    const real = play.onclick;
    play.onclick = null;
    play.click();
    expect(host.querySelector(".tourcount")?.textContent, "the tour walked off without the app")
      .toBe(at);

    // ...and the real press moves it on, because the setup screen actually opened.
    play.onclick = real;
    play.click();
    expect(host.querySelector(".tourcount")?.textContent, "the tour did not follow the app")
      .not.toBe(at);
    expect(host.querySelector("#formation"), "the setup flow never opened").not.toBeNull();
  });
});

/**
 * WHAT THE CARD REPORTS. The enemy's army is not on it: by the time it is up their colony
 * has been overrun — the finale has just washed the whole board in one colour — so a number
 * for what they had is a number for something that is not there. How long it took is the
 * fact the player does not otherwise have.
 */
describe("the result card", () => {
  const card = (recap: Record<string, unknown>): HTMLElement => {
    const host = mount();
    const app = new App(host, new ProfileStore(new MemoryStore()));
    (app as unknown as {
      showResult: (w: string, r: Record<string, unknown>) => void;
    }).showResult(recap.won === false ? "ai" : "you", {
      challenge: null, turns: 12, played: 187_000, youArmy: 44, species: "fire",
      xpGained: 30, colony: 1_284_000, colonyDelta: 158_000, mycel: 40,
      leveledTo: null, reason: null, ...recap,
    });
    return host;
  };

  it("reports the match clock where the enemy's army used to be", () => {
    const host = card({});
    const facts = host.querySelector("#overRecap");
    expect(facts, "no recap on the card").not.toBeNull();
    expect(facts?.textContent).toContain("Time");
    expect(facts?.textContent, "the clock was not on the card").toContain("3:07");
    expect(facts?.textContent, "the enemy's army is still being reported")
      .not.toContain("Enemy");
  });

  /**
   * THE COLONY LEADS THE CARD, because it is what the match was played for — written the
   * way it is written everywhere else, and against the size it has now rather than alone.
   */
  it("leads with what the match did to the colony", () => {
    const cell = card({}).querySelector(".pay-colony");
    expect(cell, "the colony is not on the card").not.toBeNull();
    expect(cell?.textContent).toContain("+158K");
    expect(cell?.textContent).toContain("1.2M troops");
  });

  /** A defeat COSTS troops, and must not print the figure in the colour of gaining them. */
  it("marks a loss as a loss", () => {
    const cell = card({ won: false, colonyDelta: -64_000, colony: 1_220_000 })
      .querySelector(".pay-colony");
    expect(cell?.textContent).toContain("\u2212" + "64K");
    expect(cell?.classList.contains("down"), "a loss was dressed as a gain").toBe(true);
  });
});

describe("the first match", () => {
  /**
   * A FIRST MATCH IS PLAYED ON EASY, whatever the setting says. The walk hands the turn
   * over four times and the enemy answers each one from a script; the moment it ends the
   * real opponent takes over, and the first one a new player meets should not be the one
   * that beats `normal` 96% of the time.
   */
  /*
   * A BRAND-NEW COLONY PRESSING PLAY GETS A MATCH, not a lesson — "every time i click
   * play i need it to try to find actual game. If it cant it should give you ai the way
   * we already set it up." It used to get the arranged tutorial board, which is also
   * what a player who had just RESET their colony got, with no way to ask for anything
   * else.
   */
  it("searches for an opponent on the very first play", () => {
    const host = mount();
    const profile = new ProfileStore(new MemoryStore());
    const app = new App(host, profile);
    app.start();

    // STRAIGHT TO PLAY, with the walk still unfinished — which is the state a colony is
    // in the moment it is reset, and the one that used to get the arranged board.
    expect(profile.get().tourSeen, "the walk was already settled").toBeLessThan(TOUR_VERSION);
    host.querySelector<HTMLButtonElement>("#goPlay")?.click();
    host.querySelector<HTMLButtonElement>("#setupGo")?.click();   // the formation
    host.querySelector<HTMLButtonElement>("#setupGo")?.click();   // the colony, then play

    const inner = app as unknown as {
      match: { destroy: () => void } | null;
      matchmaking: { destroy: () => void } | null;
    };
    expect(inner.matchmaking, "the first play skipped the search").toBeTruthy();
    expect(inner.match, "a match started without looking for anybody").toBeNull();
    inner.matchmaking?.destroy();
  });

  /*
   * ...AND THE LESSON IS STILL THERE, behind its own button on How to play: an arranged
   * board and an opponent on easy, whatever the save's difficulty says.
   */
  it("plays the walkthrough on easy when it is asked for", () => {
    const host = mount();
    const profile = new ProfileStore(new MemoryStore());
    profile.update((p) => { p.difficulty = "hard"; p.tourSeen = TOUR_VERSION; });
    const app = new App(host, profile);
    app.start();

    host.querySelector<HTMLButtonElement>(".settingsfab")?.click();
    host.querySelector<HTMLButtonElement>('.menuitem[data-go="rules"]')?.click();
    const go = host.querySelector<HTMLButtonElement>("#rulesWalkthrough");
    expect(go, "How to play offers no walkthrough").toBeTruthy();
    go?.click();

    const match = (app as unknown as {
      match: { opts: { difficulty: string; tutorial?: boolean }; destroy: () => void };
    }).match;
    expect(match, "the walkthrough never started").toBeTruthy();
    expect(match.opts.tutorial, "the walkthrough played an ordinary board").toBe(true);
    expect(match.opts.difficulty, "the lesson was handed the hard opponent").toBe("easy");
    match.destroy();
  });
});

describe("the first-run tour", () => {
  it("opens on a fresh profile", () => {
    const host = mount();
    new App(host, new ProfileStore(new MemoryStore())).start();
    const bubble = host.querySelector(".tourbubble");
    expect(bubble, "a new player got no tour").not.toBeNull();
    expect(bubble?.textContent).toContain("Welcome");
  });

  it("stays away once it has been seen", () => {
    const host = mount();
    const profile = new ProfileStore(new MemoryStore());
    profile.update((p) => { p.tourSeen = TOUR_VERSION; });
    new App(host, profile).start();
    expect(host.querySelector(".tourwrap")).toBeNull();
  });

  /**
   * The build before this one wrote `tutorialDone: true` for three coaching toasts that no
   * longer exist. Honouring that flag hid the real walkthrough from everyone who had ever
   * started a match — which is exactly how it was found.
   */
  it("still runs for a save from before the tour existed", () => {
    const store = new MemoryStore();
    store.set("zombie-ants.profile", JSON.stringify({ mycel: 500, trophies: 90, tutorialDone: true }));
    expect(normalise(JSON.parse(store.get("zombie-ants.profile") as string)).tourSeen).toBe(0);

    const host = mount();
    new App(host, new ProfileStore(store)).start();
    expect(host.querySelector(".tourbubble"), "an existing player was skipped over").not.toBeNull();
  });

  it("does not come back after a skip", () => {
    const host = mount();
    const profile = new ProfileStore(new MemoryStore());
    new App(host, profile).start();
    host.querySelector<HTMLButtonElement>("#tourSkip")?.click();

    expect(host.querySelector(".tourwrap")).toBeNull();
    expect(profile.get().tourSeen, "a skip did not settle it").toBe(TOUR_VERSION);

    // A second launch on the same profile is a returning player.
    const again = mount();
    new App(again, profile).start();
    expect(again.querySelector(".tourwrap")).toBeNull();
  });

  it("can be replayed from settings", () => {
    const host = mount();
    const profile = new ProfileStore(new MemoryStore());
    profile.update((p) => { p.tourSeen = TOUR_VERSION; });
    const app = new App(host, profile);
    app.start();

    host.querySelector<HTMLButtonElement>("#mainNav .navitem[data-nav='home']");
    // Walk to settings the way the player does: the menu, then Settings.
    host.querySelector<HTMLButtonElement>(".settingsfab")?.click();
    const settings = Array.from(host.querySelectorAll<HTMLElement>(".menuitem"))
      .find((b) => b.textContent?.includes("Settings"));
    settings?.click();
    host.querySelector<HTMLButtonElement>("#setTutorial")?.click();

    expect(host.querySelector(".tourbubble")?.textContent).toContain("Welcome");
  });
});

describe("a match with the tour up", () => {
  /**
   * Long enough for the whole beat between two lessons: the player's move animating, the
   * enemy's reply, and the beat after that. Deliberately generous — this is a test of the
   * ORDER, and pinning it to the exact arithmetic would make it a test of `watchMs`.
   */
  const WATCH = 5000;

  const running = (): { state: ReturnType<typeof createGame>; screen: MatchScreen; host: HTMLElement } => {
    const host = mount();
    const state = createGame({ map: "small", species: { you: "fire", ai: "fire" }, seed: 7 });
    arrangeTutorial(state);
    const screen = new MatchScreen(host, {
      state,
      mods: { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } },
      ctx: defaultContext(),
      difficulty: "easy",
      map: "small",
      tutorial: true,
      tour: new Tour(host),
    });
    return { state, screen, host };
  };

  /**
   * The colonies grow out of their nests before the turn begins (`playIntro`), and
   * the tour waits for it. A tap cuts it short, which is what a player does — and doing it
   * that way keeps these tests about the tour rather than about the opening's length.
   */
  const opened = (host: HTMLElement): void => {
    host.querySelector("canvas")?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
  };

  /**
   * `MatchScreen.TOUR_STEPS` is what the meta half puts on its counter before this screen
   * exists, so it has to match the list this screen actually builds — for every species,
   * since the ability step is a different step for a digging colony.
   */
  it("has as many steps as the meta walk was told to expect", () => {
    for (const you of ["fire", "carpenter"] as const) {
      const host = mount();
      const tour = new Tour(host);
      const state = createGame({ map: "small", species: { you, ai: "fire" }, seed: 7 });
      arrangeTutorial(state);
      const screen = new MatchScreen(host, {
        state,
        mods: { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } },
        ctx: defaultContext(),
        difficulty: "easy",
        map: "small",
        tutorial: true,
        tour,
        tourFrom: 12,
      });
      screen.start();
      opened(host);
      expect(tour.length, `the match walk is a different length on ${you}`)
        .toBe(MatchScreen.TOUR_STEPS);
      expect(host.querySelector(".tourcount")?.textContent?.trim(), `on ${you}`)
        .toBe(`13 / ${12 + MatchScreen.TOUR_STEPS}`);
      screen.destroy();
    }
  });

  /**
   * EVERY ACTION IS TWO TAPS, and the walkthrough teaches it that way every time.
   *
   * Picking a tile up and saying where it goes is how the player will act for the rest of
   * their life in this game. An earlier walk did the first tap FOR them on every step but
   * the first, which taught half a control and left them holding a board they could not
   * start.
   */
  it("asks for the tile and then the destination, every time", () => {
    const { screen, host } = running();
    screen.start();
    opened(host);
    const tour = (screen as unknown as { opts: { tour: Tour } }).opts.tour;
    host.querySelector<HTMLButtonElement>("#tourNext")?.click();   // past the opening line

    // Walk the whole thing, answering each step with the deed it names.
    const seen: string[] = [];
    for (let i = 0; i < 40 && tour.running; i++) {
      const step = tour.step;
      if (!step) break;
      seen.push(step.id);
      const wants = step.awaits ?? step.id;
      if ((step.advance ?? "next") === "signal") tour.signal(wants);
      else host.querySelector<HTMLButtonElement>("#tourNext")?.click();
      if (tour.step === step) break;                                // refused to move on
    }

    // Each of the five lessons is a pick-up followed by a destination.
    for (const [pick, deed] of [["pickMove", "move"], ["pickSend", "send"],
      ["pickAttack", "attack"], ["pickQueen", "queen"]] as const) {
      expect(seen.indexOf(pick), `${pick} was never asked for`).toBeGreaterThan(-1);
      expect(seen.indexOf(deed), `${deed} did not follow ${pick}`)
        .toBe(seen.indexOf(pick) + 1);
    }
    expect(seen[seen.length - 1], "the walk did not run to the end").toBe("done");
    screen.destroy();
  });

  /**
   * A STEP MAY NOT PUT THE THING IT IS TALKING ABOUT IN THE DARK.
   *
   * "Where your first five tiles sit in the corner" lit the PICKER and shaded the BOARD,
   * so the player stepped through arrangements they could not see. Reported directly:
   * "make sure you're not covering important content the tutorial is mentioning."
   *
   * The tour has exactly one hole, so the answer is to widen it over both boxes. jsdom
   * measures everything at zero, so what is held here is the step's own `rect` naming
   * the stage — an assertion on the measured hole would pass against anything.
   */
  it("lights the board as well as the picker on the setup steps", () => {
    const host = mount();
    const app = new App(host, new ProfileStore(new MemoryStore()));
    app.start();
    const steps = (app as unknown as { metaSteps: () => TourStep[] }).metaSteps();
    for (const id of ["shape", "species"]) {
      const step = steps.find((x) => x.id === id);
      expect(step, `the ${id} step is gone`).toBeTruthy();
      expect(step?.rect, `the ${id} step lights one box again`).toBeTruthy();
      expect(step?.find, `the ${id} step is back on a single element`).toBeUndefined();
    }
    app.destroy();
  });

  /**
   * EVERY STEP LIGHTS SOMETHING THAT IS STILL THERE.
   *
   * A step's target is a SELECTOR resolved at the moment the step opens, and a selector
   * that matches nothing does not fail — the overlay simply cuts no hole, so one shade
   * panel covers the whole screen and the player gets a black page with a bubble on it.
   * That is what the "Colony Road" step did for as long as it looked for `.troadbar`: a
   * class that lives only in the LEGACY stylesheet, left behind when the banner was
   * rebuilt as `#colonyHero`. Nothing in this suite noticed, because nothing asked.
   *
   * It runs each step's own `enter` first — that is how the tour brings the screen up —
   * and then resolves the step's `find` against the real DOM the app built.
   *
   * ONE STEP IS ALLOWED TO LIGHT NOTHING, and it is named rather than counted: the
   * welcome card is a greeting over a dark screen, which is deliberate. Naming it is what
   * stops the next targetless step being waved through as "the exempt one".
   */
  it("gives every step a target that still exists", () => {
    const host = mount();
    const app = new App(host, new ProfileStore(new MemoryStore()));
    app.start();
    const steps = (app as unknown as { metaSteps: () => TourStep[] }).metaSteps();
    expect(steps.length, "the meta walk is empty").toBeGreaterThan(5);

    const dark: string[] = [];
    for (const step of steps) {
      step.enter?.();
      if (!step.find) {
        // `rect` steps are the setup screen's, held by the test above; a step with
        // neither is the one that lights nothing.
        if (!step.rect) dark.push(step.id);
        continue;
      }
      expect(step.find(), `the ${step.id} step points at nothing`).toBeTruthy();
    }
    expect(dark, "a step other than the welcome card lights nothing").toEqual(["welcome"]);
    app.destroy();
  });

  /**
   * THE COPY CANNOT NAME SOMETHING THE GAME DOES NOT HAVE.
   *
   * The purse step said "Your three currencies" and named mycelium, pheromone and
   * TROPHIES — and there are no trophies: that ladder became the colony, troops won and
   * lost a match at a time. The box the step lights holds exactly two coins, which is the
   * assertion: the tour's count has to come from the chrome rather than from memory.
   */
  it("names as many currencies as the top bar shows", () => {
    const host = mount();
    const app = new App(host, new ProfileStore(new MemoryStore()));
    app.start();
    const steps = (app as unknown as { metaSteps: () => TourStep[] }).metaSteps();
    const purse = steps.find((x) => x.id === "currency");
    expect(purse, "the purse step is gone").toBeTruthy();

    const coins = (purse?.find?.() as Element | null)?.children.length ?? 0;
    expect(coins, "the purse step lights no coins").toBeGreaterThan(0);
    const said = `${purse?.title ?? ""} ${purse?.text ?? ""}`;
    expect(said, "the tour still counts a currency the top bar does not carry")
      .not.toMatch(/\bthree\b/i);
    expect(said, "trophies are not a thing this game has").not.toMatch(/troph/i);
    app.destroy();
  });

  /**
   * THE ENEMY ANSWERS BETWEEN THE LESSONS. A walkthrough where the board never replies
   * teaches a solitaire — and the hand-over is half of how the game works.
   *
   * It answers in the WATCH now rather than under the next step's `enter`, so this has to
   * advance a clock: the deed, a beat for the player's own move to animate, the reply, a
   * beat for that, and only then the next instruction.
   */
  it("gives the enemy a turn between one lesson and the next", async () => {
    vi.useFakeTimers();
    const { state, screen, host } = running();
    screen.start();
    opened(host);
    const tour = (screen as unknown as { opts: { tour: Tour } }).opts.tour;
    expect(state.turn, "the match had already moved on").toBe(1);

    host.querySelector<HTMLButtonElement>("#tourNext")?.click();
    tour.signal("select");
    (screen as unknown as { consume: (e: unknown[]) => void }).consume(
      [{ type: "capture", at: { c: 0, r: 7 }, owner: "you" }],
    );
    await vi.advanceTimersByTimeAsync(WATCH);
    expect(tour.step?.id, "expected the long send next").toBe("pickSend");
    expect(state.turn, "the enemy never got a turn").toBe(2);
    expect(state.current, "the turn did not come back to the player").toBe("you");
    screen.destroy();
  });

  /**
   * AND THE SCREEN IS CLEAR WHILE IT HAPPENS.
   *
   * Everything a lesson teaches happens after the tap it asks for, and all of it used to
   * happen behind four black panels — the player's own move between them and the enemy's
   * reply under the next instruction. Reported directly: "we need to see what happens...
   * delay the animation a bit so the whole screen can get visible again, then the action
   * is played, the enemy plays their move, and then we get the next step."
   */
  it("stands the dark back while the board plays, and brings it back after", async () => {
    vi.useFakeTimers();
    const { screen, host } = running();
    screen.start();
    opened(host);
    const tour = (screen as unknown as { opts: { tour: Tour } }).opts.tour;
    const wrap = (): HTMLElement | null => host.querySelector(".tourwrap");
    host.querySelector<HTMLButtonElement>("#tourNext")?.click();
    tour.signal("select");
    expect(wrap()?.classList.contains("tourwatch"), "it was already standing back").toBe(false);

    (screen as unknown as { consume: (e: unknown[]) => void }).consume(
      [{ type: "capture", at: { c: 0, r: 7 }, owner: "you" }],
    );
    expect(wrap()?.classList.contains("tourwatch"), "the move resolved behind the dark")
      .toBe(true);
    await vi.advanceTimersByTimeAsync(WATCH);
    expect(wrap()?.classList.contains("tourwatch"), "the dark never came back").toBe(false);
    expect(host.querySelector(".tourbubble"), "the next instruction never arrived").not.toBeNull();
    screen.destroy();
  });

  it("holds the turn while a step is showing", async () => {
    vi.useFakeTimers();
    const { state, screen, host } = running();
    screen.start();
    opened(host);
    expect(host.querySelector(".tourbubble"), "the match tour never opened").not.toBeNull();

    // Well past the 15-second move clock: a player reading a step must not be timed out.
    // `current` is no use here — a turn that ran away and came back is "you" again. The
    // turn NUMBER is what says the match stood still.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(state.turn, "the clock took the turn during the tutorial").toBe(1);
    expect(state.current).toBe("you");
    screen.destroy();
  });

  /**
   * A step's `enter` picks a tile up for the player, and the step opens the moment the
   * previous deed resolves — which is in the MIDDLE of the handler that resolved it.
   * `onAbility` clears the selection after consuming its events and a rally puts the mode
   * back the same way, so a step opened inside the batch had the tile taken straight back
   * out of its hand and the walkthrough stalled on a board it could not act from.
   */
  it("does not open the next step until the action that ended this one is finished", async () => {
    vi.useFakeTimers();
    const { screen, host } = running();
    screen.start();
    opened(host);
    const tour = (screen as unknown as { opts: { tour: Tour } }).opts.tour;

    host.querySelector<HTMLButtonElement>("#tourNext")?.click();   // past the opening line
    tour.signal("select");
    expect(tour.step?.id, "expected to be waiting on a move").toBe("move");
    // The step after it hands the turn over, which is the batch this is about.

    (screen as unknown as { consume: (e: unknown[]) => void }).consume(
      [{ type: "move", from: { c: 0, r: 0 }, to: { c: 0, r: 1 }, owner: "you", count: 2 }],
    );
    expect(tour.step?.id, "the step advanced inside the batch that ended it").toBe("move");
    await vi.advanceTimersByTimeAsync(WATCH);
    expect(tour.step?.id, "the step never advanced at all").toBe("pickSend");
    screen.destroy();
  });

  it("starts the clock once the tour is out of the way", async () => {
    vi.useFakeTimers();
    const { state, screen, host } = running();
    screen.start();
    opened(host);
    host.querySelector<HTMLButtonElement>("#tourSkip")?.click();
    expect(host.querySelector(".tourwrap")).toBeNull();

    await vi.advanceTimersByTimeAsync(30_000);
    expect(state.turn, "the match never resumed").toBeGreaterThan(1);
    screen.destroy();
  });
});
