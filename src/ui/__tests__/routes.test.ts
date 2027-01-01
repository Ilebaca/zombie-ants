/**
 * WHERE A SCREEN IS REACHED FROM.
 *
 * Two routes swapped places, asked for directly: HOW TO PLAY moved off home's artwork
 * into the drawer, and the LUCKY HATCH came out of the drawer onto a button under the
 * Daily one. Neither screen changed at all — only the way in — and that is exactly the
 * kind of change nothing else in the suite would notice, because every other test opens
 * these screens through the router rather than through the app.
 *
 * What is held here is that each has EXACTLY ONE way in and it is the one intended: a
 * screen reachable from both is two places to keep in step, and one reachable from
 * neither is a screen nobody can get to with every unit test still green.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { FREE_AVATARS, MemoryStore, ProfileStore, TOUR_VERSION } from "../../platform";
import { App } from "../app";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

beforeEach(() => { document.body.replaceChildren(); });

function open(): { host: HTMLElement; app: App } {
  const host = document.createElement("div");
  host.id = "app";
  document.body.appendChild(host);
  const profile = new ProfileStore(new MemoryStore());
  profile.update((p) => { p.tourSeen = TOUR_VERSION; });
  const app = new App(host, profile);
  app.start();
  return { host, app };
}

/** The page over the deck, by id — jsdom has no layout, so it is read off `hidden`. */
const showing = (host: HTMLElement): string[] =>
  Array.from(host.querySelectorAll<HTMLElement>(".screen"))
    .filter((el) => !el.classList.contains("hidden") && !el.closest(".deck"))
    .map((el) => el.id);

/** Whether the tab bar is standing on whatever is showing. */
const navShowing = (host: HTMLElement): boolean => {
  const nav = host.querySelector("#mainNav");
  return !!nav && !nav.classList.contains("hidden");
};

const drawer = (host: HTMLElement): void => {
  host.querySelector<HTMLButtonElement>(".settingsfab")?.click();
};

describe("how to play", () => {
  it("is in the drawer", () => {
    const { host, app } = open();
    drawer(host);
    const row = host.querySelector<HTMLButtonElement>(".menuitem[data-go='rules']");
    expect(row, "the manual has no way in at all").toBeTruthy();
    row?.click();
    expect(showing(host)).toContain("rules");
    app.destroy();
  });

  /**
   * And NOT on home. It was the one control in this app written straight onto a picture,
   * which is why it needed dark ink and a halo to be legible at all (§ CONTRAST).
   */
  it("is no longer written on the artwork", () => {
    const { host, app } = open();
    expect(host.querySelector(".howtolink"), "home still writes it on the picture")
      .toBeNull();
    app.destroy();
  });
});

describe("the lucky hatch", () => {
  /**
   * NO GRANARY PILL UNTIL THERE IS A GRANARY.
   *
   * It starts undug now — five levels from zero, like every other room in the nest — and
   * a store reading "+0.0/h · foraging" over an empty hole is the screen describing
   * something that does not exist. The Anthill is where it gets dug.
   */
  /*
   * THE PILL HOLDS ITS ROW BEFORE THE ROOM EXISTS — "I know it's not unlocked but we need
   * to still have it for the ui, just to show it as locked or unavailable or resting or
   * just being 0." It used to be drawn only once the granary was dug, so a reset colony
   * lost a whole row off home and everything under it moved up.
   */
  it("keeps the granary pill on home before the room is dug, resting", () => {
    const { host, app } = open();
    const pill = host.querySelector<HTMLElement>("#home .granpill");
    expect(pill, "the row went missing on a colony with no granary").toBeTruthy();
    expect(pill?.className).toContain("undug");
    expect(pill?.textContent).toContain("+0.0/h");
    // ...and it leads to the room that digs it rather than paying out nothing.
    pill?.click();
    expect(host.querySelector<HTMLElement>(".navitem.active")?.dataset.nav,
      "the tap did not lead to the room that digs it").toBe("anthill");
    app.destroy();
  });

  it("is the bottom button on home, under the menu and Ranked", () => {
    const { host, app } = open();
    const fabs = Array.from(host.querySelectorAll<HTMLElement>(".settingsfab, .dailyfab:not(.weekfab)"));
    const hatch = host.querySelector<HTMLButtonElement>(".hatchfab");
    expect(hatch, "the hatch has no button on home").toBeTruthy();
    // THREE: the leaderboard went into the menu, and the daily button went to the bottom bar, where the list already
    // had a tab. On a stack laid out in DOM order the hatch is the last of them.
    expect(fabs.length, "another floating button came back to home").toBe(3);
    expect(fabs.indexOf(hatch as HTMLElement), "the hatch is not the bottom one")
      .toBe(fabs.length - 1);
    hatch?.click();
    expect(showing(host)).toContain("luckyhatch");
    app.destroy();
  });

  it("is off the drawer", () => {
    const { host, app } = open();
    drawer(host);
    expect(host.querySelector(".menuitem[data-go='luckyhatch']"),
      "the drawer still carries it as well").toBeNull();
    app.destroy();
  });

  /**
   * It is shown BEFORE chapter 10, when the screen behind it is still shut — that screen
   * names the chapter rather than drawing a padlock, and a button that only appears once
   * a feature is open is one nobody knows is coming.
   */
  it("is offered to a colony that cannot use it yet", () => {
    const { host, app } = open();
    expect(host.querySelector(".hatchfab"), "a new colony is not told the hatch exists")
      .toBeTruthy();
    app.destroy();
  });
});

/**
 * THE BAR IS THE FIVE SCREENS IT HAS TILES FOR, AND NOTHING ELSE. Asked for directly.
 *
 * It rode eight more — the profile, the manual, Settings, News, Friends, Support, the
 * hatch and the Colony Road, which is the legacy build's own list — and on every one of
 * them the lit tile named whichever tab the player had come FROM, so the bar was lit for
 * a screen that was no longer on the glass.
 *
 * This walks the real app, because the bar is the shell's and a screen built directly is
 * a screen whose chrome never ran.
 */
describe("the bottom bar", () => {
  it("stands on the five deck screens", () => {
    const { host, app } = open();
    for (const tab of ["shop", "anthill", "home", "antarium", "challenges"]) {
      host.querySelector<HTMLButtonElement>(`.navitem[data-nav='${tab}']`)?.click();
      expect(navShowing(host), `the bar is missing on ${tab}`).toBe(true);
    }
    app.destroy();
  });

  it("leaves every page over the deck", () => {
    const { host, app } = open();
    drawer(host);
    for (const page of ["rules", "settings", "news", "support", "profile", "leaderboard"]) {
      drawer(host);
      const row = host.querySelector<HTMLButtonElement>(`.menuitem[data-go='${page}']`);
      if (page === "profile" && !row) continue;
      row!.click();
      expect(showing(host), `${page} did not open`).toContain(page);
      expect(navShowing(host), `the bar is still standing on ${page}`).toBe(false);
    }
    for (const [fab, page] of [["hatchfab", "luckyhatch"], ["rankedfab", "ranked"]] as const) {
      host.querySelector<HTMLButtonElement>(`.${fab}`)?.click();
      expect(showing(host)).toContain(page);
      expect(navShowing(host), `the bar is still standing on ${page}`).toBe(false);
    }
    app.destroy();
  });

  /**
   * AND THE MANUAL KEPT A WAY OUT. It was dressed as a bottom-nav screen like the legacy
   * build — no back arrow, because the five tabs under it were the way off. Without one
   * it is a page a phone with no hardware back button cannot leave.
   */
  it("leaves the manual with its own way back", () => {
    const { host, app } = open();
    drawer(host);
    host.querySelector<HTMLButtonElement>(".menuitem[data-go='rules']")?.click();
    const back = host.querySelector<HTMLButtonElement>("#rules .backbtn");
    expect(back, "the manual has no way out at all").toBeTruthy();
    back?.click();
    expect(showing(host), "back off the manual goes nowhere").not.toContain("rules");
    app.destroy();
  });
});

/**
 * THE AVATARS, which are reached from the one screen they change.
 *
 * A face is the player's own, so the picker hangs off the PROFILE rather than off the
 * drawer or a colony's page — and there are two ways in from it, the hero face and the
 * collection row, because the hero is where a player looks and the row is where they
 * browse. Both land on the same screen, which is the thing a route test can see and a
 * unit test cannot: every other test here builds the picker directly.
 */
describe("the avatars", () => {
  const profile = (host: HTMLElement): void => {
    host.querySelector<HTMLButtonElement>(".tn-id")?.click();
  };

  it("opens from the face on the profile", () => {
    const { host, app } = open();
    profile(host);
    host.querySelector<HTMLButtonElement>("#profile .pf-face")?.click();
    expect(showing(host)).toContain("avatars");
    app.destroy();
  });

  it("opens from the collection row as well, and both land in one place", () => {
    const { host, app } = open();
    profile(host);
    host.querySelector<HTMLButtonElement>("#pfAvatars")?.click();
    expect(showing(host)).toContain("avatars");
    app.destroy();
  });

  /** Back goes to the profile, which is the face it just changed. */
  it("goes back to the profile", () => {
    const { host, app } = open();
    profile(host);
    host.querySelector<HTMLButtonElement>("#pfAvatars")?.click();
    host.querySelector<HTMLButtonElement>("#avBack")?.click();
    expect(showing(host)).toContain("profile");
    expect(showing(host)).not.toContain("avatars");
    app.destroy();
  });

  /**
   * AND THE TOP BAR WEARS IT — which is most of the point of choosing one.
   *
   * The disc is the drawn worker until a face is chosen and the chosen face after, so
   * what is held is the tag: `avatarFace` answers an `<img>` for a painting and a
   * `<canvas>` for the drawn fallback, and that swap IS the feature working.
   */
  it("puts the chosen face on the top bar", () => {
    const host = document.createElement("div");
    host.id = "app";
    document.body.appendChild(host);
    const store = new ProfileStore(new MemoryStore());
    store.update((p) => { p.tourSeen = TOUR_VERSION; });
    const app = new App(host, store);
    app.start();

    const src = (): string =>
      host.querySelector<HTMLImageElement>("#home .tn-av img")?.src ?? "";
    // A brand-new colony already wears one, so the bar is a painting from the start.
    expect(src(), "the bar opens on no face at all").not.toBe("");
    const before = src();

    profile(host);
    host.querySelector<HTMLButtonElement>("#pfAvatars")?.click();
    host.querySelector<HTMLButtonElement>(`.av-t[data-av="${FREE_AVATARS[1]}"]`)?.click();
    host.querySelector<HTMLButtonElement>("#avBack")?.click();
    host.querySelector<HTMLButtonElement>("#profile .backbtn")?.click();
    expect(src(), "the bar is still wearing the one it opened on").not.toBe(before);
    app.destroy();
  });

  /**
   * And the profile's own hero wears it too — one picture of the player, on both the
   * screen the picker opens from and the bar behind it.
   */
  it("puts the chosen face on the profile", () => {
    const { host, app } = open();
    profile(host);
    const src = (): string =>
      host.querySelector<HTMLImageElement>("#profile .pf-face img.pf-av")?.src ?? "";
    expect(src(), "the hero is not wearing a face at all").not.toBe("");
    const before = src();
    host.querySelector<HTMLButtonElement>("#pfAvatars")?.click();
    host.querySelector<HTMLButtonElement>(`.av-t[data-av="${FREE_AVATARS[1]}"]`)?.click();
    host.querySelector<HTMLButtonElement>("#avBack")?.click();
    expect(src(), "the hero did not take the new face").not.toBe(before);
    app.destroy();
  });

  /** And the tab bar does not stand on it: it is a page over the deck, not a deck screen. */
  it("does not stand the tab bar on it", () => {
    const { host, app } = open();
    profile(host);
    host.querySelector<HTMLButtonElement>("#pfAvatars")?.click();
    expect(navShowing(host), "the bar is still standing on the avatars").toBe(false);
    app.destroy();
  });
});
