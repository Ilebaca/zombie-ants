/**
 * THE MATCHMAKING SCREEN.
 *
 * It shows a search, so the things worth holding are the ones a player would notice if
 * they broke: that both seats are on it, that the right one REELS until somebody is found
 * and stops dead on them, that the halves part and the match starts UNDER them, and that
 * leaving abandons the search instead of starting a match behind the next screen.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi, afterEach } from "vitest";
import { MatchmakingScreen } from "../matchmaking";
import { DEFAULT_AVATAR, botsForChapter } from "../../platform";
import { cutCoverFor } from "../covers";
import { avatarArt } from "../avatars";
import type { Opponent } from "../../platform";

const ROSTER = botsForChapter(4);
const FOE: Opponent = { name: "Chitin64", colony: 1_100_000, species: "fire", avatar: "av46", human: false };

const mount = (): HTMLElement => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  return host;
};

afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

interface Built { host: HTMLElement; screen: MatchmakingScreen; found: Opponent[] }

function open(search?: () => Promise<Opponent>): Built {
  const host = mount();
  const found: Opponent[] = [];
  const screen = new MatchmakingScreen(host, {
    you: { name: "Milan", colony: 1_284_000, species: "leafcutter" },
    roster: ROSTER,
    search: search ?? (() => new Promise<Opponent>((r) => setTimeout(() => r(FOE), 5000))),
    onFound: (f) => found.push(f),
  });
  screen.start();
  return { host, screen, found };
}

describe("searching for an opponent", () => {
  it("puts you above the opponent search", () => {
    vi.useFakeTimers();
    const { host, screen } = open();
    expect(host.querySelector(".mmk-you .mmk-name")?.textContent).toBe("Milan");
    expect(host.querySelector(".mmk-you .mmk-colony")?.textContent).toBe("1.2M troops");
    // Nobody is seated below yet — it is still looking.
    expect(host.querySelector(".mmk-found")?.textContent).toBe("");
    expect(host.querySelector(".mmk-reel"), "the search is not reeling").toBeTruthy();
    screen.destroy();
  });

  it("keeps the versus badge on the top curtain and separates identity from full-body art", () => {
    vi.useFakeTimers();
    const { host, screen } = open();
    expect(host.querySelector(".mmk-you > .mmk-versus")?.textContent).toBe("VERSUS");
    const card = host.querySelector(".mmk-you .mmk-card")!;
    expect(card.querySelector(".mmk-profile .mmk-head")).toBeTruthy();
    expect(card.querySelector(".mmk-profile .mmk-name")?.textContent).toBe("Milan");
    expect(card.querySelector<HTMLImageElement>(".mmk-body")?.getAttribute("src")).toBe(cutCoverFor("leafcutter"));
    expect(card.querySelector(".mmk-profile .mmk-body")).toBeNull();
    screen.destroy();
    expect(document.querySelector(".mmk-versus")).toBeNull();
  });

  it("uses the selected account avatar independently of the chosen colony", () => {
    vi.useFakeTimers();
    const host = mount();
    const screen = new MatchmakingScreen(host, {
      you: { name: "Milan", colony: 40, species: "fire", avatar: "av83" },
      roster: ROSTER,
      search: () => new Promise<Opponent>(() => {}),
      onFound: () => {},
    });
    expect(host.querySelector<HTMLImageElement>(".mmk-you .mmk-head img")?.getAttribute("src"))
      .toBe(avatarArt("av83"));
    expect(host.querySelector<HTMLImageElement>(".mmk-you .mmk-body")?.getAttribute("src"))
      .toBe(cutCoverFor("fire"));
    screen.destroy();
  });

  /**
   * The reel is ONE STRIP that drifts, not a card swapped on a timer: a swap is a hard cut
   * however short the interval, and no blur hides a jump. The roster is laid down TWICE and
   * the strip travels exactly half its height, so the wrap shows what it was already
   * showing — the loop has no seam. Both halves are what this holds.
   */
  it("reels one continuous strip, with a seamless loop", () => {
    vi.useFakeTimers();
    const { host, screen } = open();
    const strip = host.querySelector(".mmk-strip");
    expect(strip, "the reel is not a strip").toBeTruthy();

    const names = Array.from(strip?.querySelectorAll(".mmk-name") ?? [])
      .map((n) => n.textContent);
    // Every profile in the roster is on it, so there is a list to scroll...
    expect(new Set(names).size).toBe(ROSTER.length);
    // ...and exactly twice, which is what makes the wrap invisible.
    expect(names.length).toBe(ROSTER.length * 2);
    expect(names.slice(0, ROSTER.length)).toEqual(names.slice(ROSTER.length));

    // It takes its pace from how many there are, so a longer roster is not faster.
    expect((strip as HTMLElement).style.animationDuration).toMatch(/^\d+ms$/);
    screen.destroy();
  });

  /*
   * EVERYTHING ON A PASSING CARD IS OUT OF FOCUS — "player info is blured but specie
   * sharp, it should all be blured" — and the strip moves at a pace that reads as a
   * search rather than a queue: "goo a bit faster".
   *
   * jsdom computes no cascade and runs no animation, so the blur is read out of the
   * stylesheet by NAME and the pace off the duration the screen actually set.
   */
  it("blurs the whole passing card, and reels at a brisk pace", () => {
    vi.useFakeTimers();
    const { host, screen } = open();
    const sheet = readFileSync(resolve(__dirname, "..", "skin.css"), "utf8");
    const rule = /#app \.mmk-reel \.mmk-card \{([^}]*)\}/.exec(sheet)?.[1] ?? "";
    expect(rule, "the passing cards are not blurred as one thing").toMatch(/blur\(/);
    // ...and nothing INSIDE the card carries its own blur, which is what left the ant
    // sharp behind an out-of-focus nameplate.
    expect(sheet, "a part of the card is blurred on its own")
      .not.toMatch(/#app \.mmk-reel \.mmk-(profile|body) \{[^}]*blur\(/);

    const strip = host.querySelector<HTMLElement>(".mmk-strip")!;
    const perCard = parseInt(strip.style.animationDuration, 10) / ROSTER.length;
    expect(perCard, "the reel crawls").toBeLessThanOrEqual(600);
    expect(perCard, "the reel is a shuffle rather than a list").toBeGreaterThan(200);
    screen.destroy();
  });

  it("stops dead on whoever is seated", async () => {
    vi.useFakeTimers();
    const { host, screen } = open();
    await vi.advanceTimersByTimeAsync(5100);

    expect(host.querySelector(".mmk-reel"), "the reel kept turning").toBeNull();
    expect(host.querySelector(".mmk-found .mmk-name")?.textContent).toBe("Chitin64");
    expect(host.querySelector(".mmk-found .mmk-colony")?.textContent).toBe("1.1M troops");
    expect(host.querySelector(".mmk")?.className).toContain("found");
    expect(host.querySelector(".mmk-bot")).toBeNull();
    expect(host.querySelector<HTMLImageElement>(".mmk-found .mmk-body")?.getAttribute("src")).toBe(cutCoverFor("fire"));
    expect(host.querySelector<HTMLImageElement>(".mmk-found .mmk-head img")?.getAttribute("src"))
      .toBe(avatarArt(FOE.avatar!));
    screen.destroy();
  });

  /**
   * The match starts while the halves are still moving, so the camera's descent plays
   * through the widening gap. Starting it after would cut from a bare screen to a board.
   */
  it("parts the halves and starts the match under them", async () => {
    vi.useFakeTimers();
    const { host, found } = open();
    await vi.advanceTimersByTimeAsync(5000);
    expect(host.querySelector(".mmk-found .mmk-name")?.textContent).toBe(FOE.name);
    expect(found, "the match started before the opponent was shown").toEqual([]);

    await vi.advanceTimersByTimeAsync(1999);
    expect(host.querySelector(".mmk")?.classList.contains("split")).toBe(false);
    expect(found).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(host.querySelector(".mmk")?.className, "the halves never parted").toContain("split");
    expect(found).toEqual([FOE]);

    // ...and the screen takes itself away once they are off.
    await vi.advanceTimersByTimeAsync(600);
    expect(document.querySelector(".mmk")).toBeNull();
  });

  /** A player who backs out must not have a match start behind the screen they went to. */
  it("starts nothing when the search is abandoned", async () => {
    vi.useFakeTimers();
    const { screen, found } = open();
    screen.destroy();
    await vi.advanceTimersByTimeAsync(20000);
    expect(found).toEqual([]);
    expect(document.querySelector(".mmk")).toBeNull();
  });

  it("survives a search that fails", async () => {
    vi.useFakeTimers();
    const { host, found } = open(() => Promise.reject(new Error("offline")));
    await vi.advanceTimersByTimeAsync(100);
    expect(found).toEqual([]);
    // It stays put rather than throwing the player at a board with nobody on it.
    expect(host.querySelector(".mmk")).toBeTruthy();
  });

  /**
   * The search runs on `start`, not on construction — the caller's search closure wants
   * the screen (it hands over the abort signal), so a constructor that searched at once
   * ran it while that binding was still in its temporal dead zone. The throw was
   * swallowed and the reel turned for ever. This is that bug, held down.
   */
  it("does not search until it is started", async () => {
    vi.useFakeTimers();
    const host = mount();
    let asked = 0;
    const screen = new MatchmakingScreen(host, {
      you: { name: "Milan", colony: 40, species: "fire" },
      roster: ROSTER,
      search: () => { asked++; return Promise.resolve(FOE); },
      onFound: () => {},
    });
    await vi.advanceTimersByTimeAsync(50);
    expect(asked, "it searched from the constructor").toBe(0);
    screen.start();
    await vi.advanceTimersByTimeAsync(50);
    expect(asked).toBe(1);
    screen.destroy();
  });
});
it("uses player avatars throughout the search reel", () => {
  vi.useFakeTimers();
  const { host, screen } = open();
  const images = Array.from(host.querySelectorAll<HTMLImageElement>(".mmk-strip .mmk-head img"));
  expect(images.map((image) => image.getAttribute("src"))).toEqual(
    [...ROSTER, ...ROSTER].map((foe) => avatarArt(foe.avatar!)));
  screen.destroy();
});

it("uses the default player avatar when an older identity has no avatar", () => {
  vi.useFakeTimers();
  const { host, screen } = open();
  expect(host.querySelector<HTMLImageElement>(".mmk-you .mmk-head img")?.getAttribute("src"))
    .toBe(avatarArt(DEFAULT_AVATAR));
  screen.destroy();
});

it("does not start a match when leaving during the two-second opponent hold", async () => {
  vi.useFakeTimers();
  const { host, screen, found } = open(() => Promise.resolve(FOE));
  await vi.advanceTimersByTimeAsync(1000);
  expect(host.querySelector(".mmk.found")).toBeTruthy();
  screen.destroy();
  await vi.advanceTimersByTimeAsync(3000);
  expect(found).toEqual([]);
  expect(host.querySelector(".mmk")).toBeNull();
});

describe("the seat card's two numbers", () => {
  /*
   * THE RATING IS ON THE TROOPS LINE, asked for directly — "total power indicator
   * should be on the specie in line with troops instead on icon."
   *
   * It was pinned over the avatar, where it covered the picture and read as a badge
   * stuck on somebody's portrait. What the colony is WORTH and what it is MADE of are
   * two readings of the same colony, so they sit on one line; the face is a face.
   */
  it("puts the rating beside the troops rather than over the face", () => {
    const { host, screen } = open();
    const card = host.querySelector<HTMLElement>(".mmk-you .mmk-card")!;
    const stats = card.querySelector<HTMLElement>(".mmk-stats")!;
    expect(stats, "the troops and the rating are not on one line").toBeTruthy();
    expect(stats.querySelector(".mmk-colony")?.textContent).toMatch(/troops$/);
    expect(stats.querySelector(".power-tag"), "the rating left the troops line").toBeTruthy();
    expect(card.querySelector(".mmk-avatar .power-tag"),
      "the rating is back on the avatar").toBeNull();
    expect(card.querySelector(".mmk-avatar")?.classList.contains("power-host"),
      "the avatar still reserves itself for a badge it does not carry").toBe(false);
    screen.destroy();
  });

  /*
   * AND THE CAPTION UNDER A SEATED OPPONENT IS GONE, asked for in the same breath. The
   * card is already a face, a name and a colony size — "Your opponent" was a caption
   * for a picture that captions itself. The line stays for the WAIT, which is the one
   * moment nothing else on the screen explains.
   */
  it("drops the caption once somebody is seated, keeping the one for the wait", async () => {
    const { host, screen } = open(async () => FOE);
    expect(host.querySelector(".mmk-status")?.textContent,
      "the wait says nothing at all").toBeTruthy();
    await vi.waitFor(() => expect(host.querySelector(".mmk-found .mmk-card")).not.toBeNull());
    expect(host.querySelector(".mmk-status")?.textContent).toBe("");
    expect(host.textContent, "the seated card is still captioned")
      .not.toMatch(/your opponent/i);
    screen.destroy();
  });
});
