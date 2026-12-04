/**
 * LEAVING A MATCH, AND THE THIRTY SECONDS IT HOLDS FOR (platform/suspend.ts).
 *
 * A match used to wait on the home screen indefinitely, with a band offering it back. It
 * does not any more: leaving starts a disconnect clock, coming back inside it puts the
 * player straight onto the board, and missing it forfeits the match to the enemy. That is
 * a solitaire rule replaced by one that can survive an opponent — nobody can be left
 * sitting across the board for as long as the other player feels like leaving them.
 *
 * The assertions here are end-to-end on purpose, because the failure they exist for is
 * silent either way: a real App plays some of a match, goes off screen, is thrown away
 * the way a killed process throws one away, and a second App on the SAME SAVE has to do
 * the right one of two things depending only on the clock.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import {
  DISCONNECT_MS, MemoryStore, PROFILE_KEY, ProfileStore, SuspendStore, TOUR_VERSION, suspendKey,
} from "../../platform";
import { App } from "../app";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

/*
 * THE APP GOING OFF SCREEN AND COMING BACK.
 *
 * `document.hidden` is defined on Document.PROTOTYPE in jsdom, so spying on the instance
 * does not take and the handler goes on reading `false` — which is the case these tests
 * are least about, and it passes quietly. Redefining it on the document itself is what
 * actually moves the answer.
 */
function onScreen(there: boolean): void {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => !there });
  document.dispatchEvent(new Event("visibilitychange"));
}
const leave = (): void => onScreen(false);
const returns = (): void => onScreen(true);

const mount = (): HTMLElement => {
  const host = document.createElement("div");
  host.id = "app";
  document.body.appendChild(host);
  return host;
};

/** A save that has seen the tour, so the app opens on home rather than on the walkthrough. */
function played(store: MemoryStore): ProfileStore {
  const profile = new ProfileStore(store);
  // AND A COLONY OFF ITS FLOOR. A defeat never takes a colony below its starting 40
  // (PROJECT_GUIDE.md §8a), so a forfeit measured at 40 costs nothing and every
  // assertion about what it cost passes against code that charges nothing at all.
  profile.update((p) => { p.tourSeen = TOUR_VERSION; p.colony = 5000; });
  return profile;
}

/**
 * The SAME save, opened again — a second launch rather than a second colony.
 *
 * It must not go through `played`: that writes a colony, so re-dressing the save on the
 * way back in put the figure back after a forfeit had just taken it off. Every assertion
 * about what a forfeit cost passed against code that charged nothing.
 */
const reopen = (store: MemoryStore): ProfileStore => new ProfileStore(store);

/**
 * Play a couple of turns of a real match.
 *
 * Through a CHALLENGE rather than the ordinary flow, and that is a shortcut worth naming:
 * an ordinary match goes through the opponent search, which is a deliberate five-second
 * wait with a reel spinning on a timer (ui/matchmaking.ts). Driving that on a fake clock
 * is five thousand timer steps for a screen this file is not about. A challenge opens the
 * same board through the same `startMatch`, and it also proves the challenge latch
 * survives a suspension.
 */
function playSome(host: HTMLElement): void {
  host.querySelector<HTMLButtonElement>("[data-nav='challenges']")?.click();
  host.querySelector<HTMLButtonElement>(".challplay")?.click();
  // Tap through the opening descent, then hand the turn over twice.
  host.querySelector("#cv")?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
  for (let i = 0; i < 2; i++) {
    host.querySelector<HTMLButtonElement>("#bEnd")?.click();
    vi.advanceTimersByTime(6000);
  }
}

describe("who moves first", () => {
  /**
   * A CHALLENGE IS A SCENARIO, NOT AN OPPONENT. A live match flips a coin for the opening
   * turn — moving first is worth roughly two to one — but a challenge is a fixed position
   * judged against an objective, so a coin would quietly make the same challenge a
   * different difficulty on different days. Read off the suspended record, which is what
   * the match was actually opened from.
   */
  it("always gives a challenge to the player", () => {
    vi.useFakeTimers();
    // The seed is rolled per match, so this is only worth anything run more than once.
    for (let i = 0; i < 8; i++) {
      const store = new MemoryStore();
      const host = mount();
      new App(host, played(store)).start();
      playSome(host);
      expect(new SuspendStore(store, PROFILE_KEY).peek()?.setup.first).toBe("you");
      document.body.replaceChildren();
    }
  });
});

describe("leaving a match", () => {
  /*
   * THE CLOCK STARTS WHEN THE APP GOES OFF SCREEN, and not before. Every move rewrites
   * the record without a leave stamp, so "is there one" is also "did they leave rather
   * than play on" — there is nothing to clear and nothing that can disagree.
   */
  it("stamps the match only once the app goes off screen", () => {
    vi.useFakeTimers();
    const store = new MemoryStore();
    const host = mount();
    new App(host, played(store)).start();
    playSome(host);

    const held = new SuspendStore(store, PROFILE_KEY);
    expect(held.peek()?.leftAt, "a match being played is already counting down")
      .toBeUndefined();
    // A match being PLAYED has no leave stamp, so it cannot be judged — which is exactly
    // what "nobody is waiting on it" looks like from here. The app drops such a record
    // only when it finds one at BOOT.
    expect(held.standing().kind, "a match on screen is already counting down").toBe("stale");

    leave();
    const left = held.peek()?.leftAt;
    expect(left, "leaving started no clock").toBeTruthy();
    expect(held.standing().kind).toBe("live");

    // Leaving twice without playing in between keeps the FIRST stamp, or an OS waking
    // and sleeping the app would hold the window open for ever.
    vi.advanceTimersByTime(10_000);
    leave();
    expect(held.peek()?.leftAt, "the second leave restarted the clock").toBe(left);
  });

  /*
   * BACK INSIDE THE WINDOW AND THE APP OPENS ON THE BOARD, asked for directly: "when
   * player closes the app and goes back to it within the 30 seconds he always goes
   * straight to the match that's being played instead of home screen."
   */
  it("opens straight onto the board when the player comes back in time", () => {
    vi.useFakeTimers();
    const store = new MemoryStore();
    const host = mount();
    new App(host, played(store)).start();
    playSome(host);
    leave();
    const left = new SuspendStore(store, PROFILE_KEY).peek();

    // The process dies here. Nothing tidies up; the save is all that survives.
    document.body.replaceChildren();
    vi.advanceTimersByTime(DISCONNECT_MS - 1000);
    const again = mount();
    new App(again, reopen(store)).start();

    expect(again.querySelector("#cv"), "the app did not open on the match").not.toBeNull();
    expect(again.querySelector(".overModalWrap"), "the match was ended anyway").toBeNull();
    // The same board, carrying on from the moves that got it here.
    const now = new SuspendStore(store, PROFILE_KEY).peek();
    expect(now?.setup.seed, "a different board was opened").toBe(left?.setup.seed);
    expect(now?.moves.length).toBeGreaterThanOrEqual(left?.moves.length ?? 0);
    // And it is being played again, so it is no longer counting down.
    expect(now?.leftAt, "the board opened still disconnected").toBeUndefined();
  });

  /*
   * AND PAST IT THE MATCH IS FORFEITED TO THE ENEMY. The board is rebuilt and conceded
   * rather than settled headlessly: the result card reports the armies and the ground as
   * they actually stood, and a card about a match the player will never see again is the
   * one place that has to be true.
   */
  it("forfeits the match when the player does not come back", () => {
    vi.useFakeTimers();
    const store = new MemoryStore();
    const host = mount();
    const profile = played(store);
    new App(host, profile).start();
    playSome(host);
    leave();
    const before = profile.get().colony;

    document.body.replaceChildren();
    vi.advanceTimersByTime(DISCONNECT_MS + 1000);
    const again = mount();
    new App(again, reopen(store)).start();
    vi.advanceTimersByTime(6000);                      // the finale, then the card

    expect(again.querySelector(".overModalWrap"), "no result card for the forfeit")
      .not.toBeNull();
    expect(new SuspendStore(store, PROFILE_KEY).peek(),
      "the forfeited match was left on offer").toBeNull();
    const after = reopen(store).get();
    expect(after.colony, "a forfeit cost the colony nothing").toBeLessThan(before);
    expect(after.stats.games, "the forfeit was not counted as a match").toBe(1);
    expect(after.stats.wins, "the forfeit was counted as a win").toBe(0);
  });

  /*
   * AND THE SAME ANSWER WHEN THE PROCESS SURVIVED THE WAIT. A backgrounded app is still
   * running, so coming back finds the match screen exactly where it was — which must not
   * be a way to sit out the clock. Both ways in ask the same function.
   */
  it("forfeits a backgrounded match the player left running too long", () => {
    vi.useFakeTimers();
    const store = new MemoryStore();
    const host = mount();
    const profile = played(store);
    new App(host, profile).start();
    playSome(host);
    const before = profile.get().colony;

    leave();
    vi.advanceTimersByTime(DISCONNECT_MS + 1000);
    returns();
    vi.advanceTimersByTime(6000);

    expect(host.querySelector(".overModalWrap"), "the match carried on regardless")
      .not.toBeNull();
    expect(profile.get().colony).toBeLessThan(before);
  });

  /** ...and a short absence costs nothing at all, with the board still there. */
  it("leaves a briefly backgrounded match alone", () => {
    vi.useFakeTimers();
    const store = new MemoryStore();
    const host = mount();
    const profile = played(store);
    new App(host, profile).start();
    playSome(host);
    const before = profile.get().colony;

    leave();
    vi.advanceTimersByTime(DISCONNECT_MS - 1000);
    returns();
    vi.advanceTimersByTime(2000);

    expect(host.querySelector(".overModalWrap"), "a short absence ended the match").toBeNull();
    expect(host.querySelector("#cv"), "the board went away").not.toBeNull();
    expect(profile.get().colony).toBe(before);
  });

  /*
   * A RECORD WITH NO LEAVE STAMP IS DROPPED, NEVER FORFEITED.
   *
   * It cannot be judged: the app was killed without the browser reporting it, or it was
   * written by the build BEFORE this rule, where leaving a match cost nothing. A colony
   * must never shrink for a rule that did not exist when the match was put down — and
   * every player updating into this build has exactly such a record sitting in storage.
   */
  it("drops a match it cannot judge rather than charging for it", () => {
    vi.useFakeTimers();
    const store = new MemoryStore();
    const host = mount();
    const profile = played(store);
    new App(host, profile).start();
    playSome(host);
    const before = profile.get().colony;
    expect(new SuspendStore(store, PROFILE_KEY).peek()?.leftAt).toBeUndefined();

    document.body.replaceChildren();
    vi.advanceTimersByTime(DISCONNECT_MS * 10);
    const again = mount();
    new App(again, reopen(store)).start();

    expect(again.querySelector("#cv"), "an unjudgeable match was opened").toBeNull();
    expect(again.querySelector(".overModalWrap"), "an unjudgeable match was settled").toBeNull();
    expect(new SuspendStore(store, PROFILE_KEY).peek(), "it was kept to be charged later")
      .toBeNull();
    expect(profile.get().colony, "the colony was charged for it").toBe(before);
  });

  /*
   * AND HOME NO LONGER OFFERS ONE, which is the band that went away. Inside the window
   * the player never reaches home; outside it there is no match left to offer.
   */
  it("says nothing about a match on the home screen", () => {
    vi.useFakeTimers();
    const store = new MemoryStore();
    const host = mount();
    new App(host, played(store)).start();
    playSome(host);
    leave();

    document.body.replaceChildren();
    vi.advanceTimersByTime(DISCONNECT_MS + 1000);
    const again = mount();
    new App(again, reopen(store)).start();
    vi.advanceTimersByTime(6000);
    again.querySelector<HTMLButtonElement>(".overModalWrap button")?.click();

    expect(again.querySelector("#resumeBand"), "the resume band is back").toBeNull();
    expect(again.textContent, "home still talks about a waiting match")
      .not.toMatch(/resume your match/i);
  });

  /**
   * A NEW MATCH REPLACES THE WAITING ONE, and it does so the moment it opens rather than
   * on its first move — otherwise an app closed on turn one reopens offering the match
   * before this one, on a board the player has already walked away from.
   */
  it("drops the waiting match the moment a new one opens", () => {
    vi.useFakeTimers();
    const store = new MemoryStore();
    const host = mount();
    new App(host, played(store)).start();
    playSome(host);
    expect(new SuspendStore(store, PROFILE_KEY).peek()).not.toBeNull();

    // Another match, closed before a single move is played.
    document.body.replaceChildren();
    const again = mount();
    new App(again, reopen(store)).start();
    again.querySelector<HTMLButtonElement>("[data-nav='challenges']")?.click();
    again.querySelector<HTMLButtonElement>(".challplay")?.click();

    // The record is rewritten the moment a match opens rather than on its first move,
    // so what is there is the NEW one — the point being that the previous match can
    // never be the thing a disconnect is judged against.
    const now = new SuspendStore(store, PROFILE_KEY).peek();
    expect(now, "the new match was not written down").not.toBeNull();
    expect(now?.moves.length, "the match before this one was still on offer").toBe(0);
  });

  /** A save with no match waiting shows nothing: a band that is always there is noise. */
  it("shows nothing when no match is waiting", () => {
    const host = mount();
    new App(host, played(new MemoryStore())).start();
    expect(host.querySelector("#resumeBand")).toBeNull();
  });

  /**
   * THE TUTORIAL IS NEVER SUSPENDED. It is a walkthrough with an overlay counting through
   * it, and half of one is not something to hand back to anybody.
   */
  it("does not write down the first-run walkthrough", () => {
    vi.useFakeTimers();
    const store = new MemoryStore();
    const host = mount();
    // A fresh profile: the app opens straight into the tour and its arranged match.
    new App(host, new ProfileStore(store)).start();
    for (let i = 0; i < 30; i++) {
      const next = host.querySelector<HTMLButtonElement>("#tourNext");
      if (!next) break;
      next.click();
      vi.advanceTimersByTime(500);
    }
    expect(store.get(suspendKey(PROFILE_KEY)), "the tutorial was suspended").toBeNull();
  });
});
