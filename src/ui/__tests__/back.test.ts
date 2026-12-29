/**
 * THE HARDWARE BACK BUTTON (platform/back.ts, App.goBack).
 *
 * In an Android WebView there is no history to go back through, so the shell's own answer
 * to a press is to CLOSE THE APP — anywhere, including mid-match. What is asserted here is
 * the two halves of the rule that replaces it: every screen with something above it goes
 * up one, and the home screen with nothing over it still LEAVES. An app that swallows
 * every press is the more annoying of the two failures.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { MemoryStore, ProfileStore, TOUR_VERSION } from "../../platform";
import { App } from "../app";
import { openMatch } from "./openmatch";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { vi.useRealTimers(); });

function open(): { host: HTMLElement; app: App; profile: ProfileStore } {
  const host = document.createElement("div");
  host.id = "app";
  document.body.appendChild(host);
  const profile = new ProfileStore(new MemoryStore());
  profile.update((p) => { p.tourSeen = TOUR_VERSION; });
  const app = new App(host, profile);
  app.start();
  return { host, app, profile };
}

/**
 * Whichever page is over the deck, by its id.
 *
 * By the `hidden` class rather than by anything measured: jsdom has no layout, so every
 * element on the page reports the same zero box and `offsetParent` is always null.
 */
const showing = (host: HTMLElement): string[] =>
  Array.from(host.querySelectorAll<HTMLElement>(".screen"))
    .filter((el) => !el.classList.contains("hidden") && !el.closest(".deck"))
    .map((el) => el.id);

describe("going up one", () => {
  /** The only press that closes the app, and it has to stay that way. */
  it("says no on the home screen with nothing over it", async () => {
    const { app } = open();
    expect(app.goBack()).toBe(false);
    app.destroy();
  });

  it("puts away what the Shop is asking, and a chest, and stays in the Shop", () => {
    const { host, app, profile } = open();
    profile.update((p) => { p.honey = 100; });
    host.querySelector<HTMLButtonElement>("[data-nav='shop']")!.click();
    host.querySelector<HTMLButtonElement>("[data-tab='chests']")!.click();
    const ask = (): void => host.querySelector<HTMLButtonElement>("[data-chest='worker'] .buybar")!.click();
    ask();
    expect(app.goBack()).toBe(true);
    expect(host.querySelector(".shopask")).toBeNull();
    expect(profile.get().honey, "Back paid for it").toBe(100);
    ask();
    host.querySelector<HTMLButtonElement>(".shopask .buyask-yes")!.click();
    expect(app.goBack()).toBe(true);
    expect(app.goBack()).toBe(true);
    expect(host.querySelector(".chestopen")).toBeNull();
    expect(host.querySelector(".shoptab.on")?.textContent).toBe("Chests");
    app.destroy();
  });

  it("dismisses inline trait layers before leaving the owning page", async () => {
    const {host,app,profile}=open(); profile.findTrait("u.mandible","rare");
    host.querySelector<HTMLButtonElement>("[data-nav='anthill']")!.click();
    host.querySelector<HTMLButtonElement>("#hillTraits [data-slot='0']")!.click();
    host.querySelector<HTMLButtonElement>(".trait-picker-grid .trtile")!.click();
    expect(host.querySelector(".trait-detail-layer")).not.toBeNull();
    expect(app.goBack()).toBe(true);
    expect(host.querySelector(".trait-detail-layer")).toBeNull();
    expect(host.querySelector(".trait-picker")).not.toBeNull();
    expect(host.querySelector("#traits")).toBeNull();
    expect(app.goBack()).toBe(true);
    expect(host.querySelector(".trait-picker")).toBeNull();
    expect(app.goBack()).toBe(true);
    expect(app.goBack()).toBe(false); app.destroy();
  });

  it("comes back to home from another deck screen", async () => {
    const { host, app } = open();
    host.querySelector<HTMLButtonElement>("[data-nav='shop']")?.click();
    expect(app.goBack()).toBe(true);
    expect(app.goBack(), "it did not actually land on home").toBe(false);
    app.destroy();
  });

  /**
   * A PAGE GOES WHERE ITS OWN BACK BUTTON GOES. Pressing the one the player can see is
   * the whole rule — a second table of which screen sits above which would be a second
   * answer to a question the screens already answer, and the one that goes stale.
   */
  it("presses the screen's own back button on a page over the deck", async () => {
    const { host, app } = open();
    host.querySelector<HTMLButtonElement>(".settingsfab")?.click();
    host.querySelector<HTMLButtonElement>("[data-go='rules']")?.click();
    expect(showing(host)).toContain("rules");
    expect(app.goBack()).toBe(true);
    expect(showing(host)).not.toContain("rules");
    app.destroy();
  });

  it("closes the drawer rather than the app", async () => {
    const { host, app } = open();
    host.querySelector<HTMLButtonElement>(".settingsfab")?.click();
    expect(app.goBack()).toBe(true);
    // And now it is back to being the home screen with nothing over it.
    expect(app.goBack()).toBe(false);
    app.destroy();
  });

  /**
   * A LIVE MATCH SWALLOWS THE PRESS, and this reverses what stood here.
   *
   * It used to go home, which was right while a match WAITED there to be picked back up.
   * Nothing waits there any more (§suspend: a match holds thirty seconds and is then
   * forfeited), so going home would abandon it with nothing paid — the exact failure the
   * suspension feature exists to prevent. The way out is Surrender, one control in the
   * corner of the board that says what it costs. Same answer the tour gives, for the
   * same reason: closing the app is not what somebody meant by a back press.
   */
  it("holds a live match rather than walking away from it", async () => {
    vi.useFakeTimers();
    const host = document.createElement("div");
    host.id = "app";
    document.body.appendChild(host);
    const profile = new ProfileStore(new MemoryStore());
    profile.update((p) => { p.tourSeen = TOUR_VERSION; });
    const app = new App(host, profile);
    app.start();
    const colony = profile.get().colony;

    await openMatch(host);
    expect(host.querySelector("#cv"), "no match opened").not.toBeNull();

    // Consumed, so the press never reaches the shell and the app stays open...
    expect(app.goBack(), "the press fell through and would have closed the app").toBe(true);
    // ...and the board is still there, with nothing settled either way.
    expect(host.querySelector("#cv"), "back walked away from a live match").not.toBeNull();
    expect(host.querySelector(".resultcard"), "it was settled as a loss").toBeNull();
    expect(profile.get().colony, "the colony moved for a match nobody finished").toBe(colony);
    app.destroy();
  });

  /**
   * NOT A BACK-BUTTON RULE, but found by pressing one: a CHALLENGE goes straight to
   * `startMatch` from the Challenges tab rather than through the setup flow, so the deck
   * was left on screen UNDER the board — and `.challist` sat on top of the action bar,
   * which made End turn, the ability and Surrender unpressable. Measured in a browser
   * (`elementFromPoint` at the centre of End turn returned the challenge list); jsdom has
   * no layout, so what is asserted here is the cause rather than the hit test.
   */
  it("hides the deck under a match started from a deck screen", async () => {
    vi.useFakeTimers();
    const { host } = open();
    await openMatch(host);

    // The deck hides with the app's own `hidden` class, not the DOM attribute.
    const deck = host.querySelector<HTMLElement>(".deck");
    expect(host.querySelector("#cv"), "no match opened").not.toBeNull();
    expect(deck?.classList.contains("hidden"),
      "the deck was left on screen under the board").toBe(true);
  });

  /**
   * THE TOUR IS A GATE OVER EVERYTHING. Closing the app is not the answer to a step
   * somebody is halfway through reading.
   */
  it("is swallowed while the tutorial is up", async () => {
    const host = document.createElement("div");
    host.id = "app";
    document.body.appendChild(host);
    const app = new App(host, new ProfileStore(new MemoryStore()));
    app.start();
    expect(host.querySelector(".tourbubble"), "the tour never opened").not.toBeNull();
    expect(app.goBack()).toBe(true);
    expect(host.querySelector(".tourbubble"), "the tour was closed by it").not.toBeNull();
    app.destroy();
  });
});
