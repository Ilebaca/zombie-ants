/**
 * THE END OF A MATCH, HEARD FROM OUTSIDE.
 *
 * `MatchScreen.finish()` plays `win` or `lose` as the winner's colour starts across the
 * board, and every test of that lives inside the match screen. What is held here is the
 * whole path a player actually takes — open a challenge, surrender, get a card — because
 * the cue is one line inside a method reachable from three places, and the way it breaks
 * is not that it stops working but that the app stops reaching it.
 *
 * And that it is played on the RIGHT SIDE. A fanfare after a defeat is worse than silence.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { MemoryStore, ProfileStore, TOUR_VERSION } from "../../platform";
import type { Cue, Feedback, Track } from "../../platform";
import { App } from "../app";
import { openMatch } from "./openmatch";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { vi.useRealTimers(); });

/** A device that only remembers what it was asked to play, and what bed it was asked for. */
function listener(): {
  cues: Cue[]; music: (Track | null)[]; unlocks: number; feedback: Feedback;
} {
  const cues: Cue[] = [];
  const music: (Track | null)[] = [];
  const seen = { unlocks: 0 };
  const feedback: Feedback = {
    play: (cue: Cue) => { cues.push(cue); },
    setMusic: (t: Track | null) => { music.push(t); },
    unlock: () => { seen.unlocks++; }, setSound: () => {}, setMusicEnabled: () => {},
    setHaptics: () => {}, setAwake: () => {}, close: () => {},
  };
  return { cues, music, get unlocks() { return seen.unlocks; }, feedback };
}

/** Play a challenge and surrender it, which is the shortest real route to a result card. */
async function playAndSurrender(): Promise<{ cues: Cue[]; music: (Track | null)[]; host: HTMLElement }> {
  vi.useFakeTimers();
  const host = document.createElement("div");
  host.id = "app";
  document.body.appendChild(host);
  const profile = new ProfileStore(new MemoryStore());
  profile.update((p) => { p.tourSeen = TOUR_VERSION; });
  const { cues, music, feedback } = listener();
  new App(host, profile, undefined, feedback).start();

  await openMatch(host);
  // Tap through the opening descent: the action bar is inert while the camera comes down.
  host.querySelector("#cv")?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
  // AND WAIT FOR THE PLAYER'S TURN. Who opens is a coin now that the scripted positions
  // are gone (§4.11), and Surrender refuses on the opponent's turn — so without this the
  // whole file passes or fails on the seed.
  await vi.advanceTimersByTimeAsync(8000);
  // Surrender asks twice on the same button, the way the reset row does.
  host.querySelector<HTMLButtonElement>("#bSurr")?.click();
  host.querySelector<HTMLButtonElement>("#bSurr")?.click();
  // The winner's colour washes the board before the card comes up (render/flood.ts).
  vi.advanceTimersByTime(8000);
  return { cues, music, host };
}

/**
 * THE BED IS ASKED FOR AT BOOT, AND SO IS THE DEVICE.
 *
 * Reported directly: "when I enter the game music doesn't start until I click on
 * something." The bed was always wished for at boot and the DEVICE was not — it waited
 * for the first press — so an installed app, which browsers exempt from the autoplay
 * policy, opened in silence for no reason. A refusal still costs nothing; what must not
 * happen is never asking.
 */
describe("opening the game", () => {
  it("asks for the audio device before anything is pressed", async () => {
    const host = document.createElement("div");
    host.id = "app";
    document.body.appendChild(host);
    const profile = new ProfileStore(new MemoryStore());
    profile.update((p) => { p.tourSeen = TOUR_VERSION; });
    const rig = listener();
    new App(host, profile, undefined, rig.feedback).start();
    expect(rig.unlocks, "the device is only asked for on a press").toBeGreaterThan(0);
    expect(rig.music, "the menu bed was not wished for at boot").toContain("menu");
  });
});

describe("the end of a match", () => {
  it("sounds, and sounds like a defeat when it is one", async () => {
    const { cues, host } = await playAndSurrender();
    expect(host.querySelector("#over"), "no result card came up").not.toBeNull();
    expect(cues, "the card arrived in silence").toContain("lose");
    expect(cues, "a surrender played the victory cue").not.toContain("win");
  });

  /**
   * NOTHING SOUNDS WHILE THE MATCH IS STILL BEING PLAYED. The cue belongs to the moment it
   * is decided; a board that announced a result on the way to one would be lying.
   *
   * The wash the cue rides on has no length in jsdom — there is no canvas to draw it into
   * — so the card and the sound land in the same tick here. Their ORDER is the match
   * screen's business and is tested there; this only holds that neither happens early.
   */
  /**
   * THE WAR BED STOPS WHERE THE MATCH DOES. It used to play on under the result card, so
   * the fanfare landed on top of a drum kit — two pieces of music at once, on the one
   * moment the whole match was played for.
   */
  it("stops the match music when the match is decided", async () => {
    const { music } = await playAndSurrender();
    expect(music, "the board never got its own bed").toContain("match");
    expect(music[music.length - 1], "the war bed played on under the card").not.toBe("match");
    expect(music, "the bed was never stopped").toContain(null);
  });

  it("puts the menu bed back on the way home", async () => {
    const { music, host } = await playAndSurrender();
    host.querySelector<HTMLButtonElement>("#overHome")?.click();
    expect(music[music.length - 1]).toBe("menu");
  });

  /**
   * AND THE WAR BED COMES BACK FOR THE NEXT MATCH. Asking for it before the old match was
   * torn down was the bug: `clearMatch` puts the MENU bed back, so "Play again" ran a whole
   * match under menu music. Order, not idempotency.
   */
  it("plays the war bed again when the next match starts", async () => {
    const { music, host } = await playAndSurrender();
    host.querySelector<HTMLButtonElement>("#again")?.click();
    // Play again goes through the opponent search, which really waits (platform/matchmaking).
    await vi.advanceTimersByTimeAsync(9000);
    expect(music[music.length - 1], "the rematch is playing menu music").toBe("match");
  });

  it("says nothing until the match is decided", async () => {
    vi.useFakeTimers();
    const host = document.createElement("div");
    host.id = "app";
    document.body.appendChild(host);
    const profile = new ProfileStore(new MemoryStore());
    profile.update((p) => { p.tourSeen = TOUR_VERSION; });
    const { cues, feedback } = listener();
    new App(host, profile, undefined, feedback).start();

    await openMatch(host);
    host.querySelector("#cv")?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    // WAIT FOR THE PLAYER'S TURN. Who opens is a coin now that the scripted positions
    // are gone (§4.11), and Surrender refuses on the opponent's turn — so a test that
    // pressed it immediately passed or failed on the seed.
    await vi.advanceTimersByTimeAsync(8000);
    // The board is up and nothing is decided: the match must not be announcing anything.
    expect(cues, "it sounded while the match was still being played").not.toContain("lose");
    expect(cues).not.toContain("win");

    host.querySelector<HTMLButtonElement>("#bSurr")?.click();
    host.querySelector<HTMLButtonElement>("#bSurr")?.click();
    vi.advanceTimersByTime(8000);
    expect(host.querySelector("#over")).not.toBeNull();
    expect(cues).toContain("lose");
  });
});
