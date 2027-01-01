/** The ladder: a page for every league, and the player's own points on theirs and nowhere else. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LEAGUES, MemoryStore, ProfileStore, WEEKLY, seasonOf } from "../../platform";
import { weekOf } from "../../platform/standings";
import { buildRanked, rankBadge } from "../ranked";
import { placeOf } from "../../platform";

let store: ProfileStore;
const spy = { back: vi.fn(), play: vi.fn(), board: vi.fn() };
const build = (points: number, ended: { season: number; points: number; best: number } | null = null): HTMLElement => {
  store.update((p) => { p.ranked = { ...p.ranked, points, games: 3, ended }; });
  const root = buildRanked({ profile: store, onBack: spy.back, onPlay: spy.play, onBoard: spy.board });
  document.body.replaceChildren(root);
  return root;
};
const page = (root: HTMLElement, id: string): HTMLElement => root.querySelector(`.rkpage.is-${id}`)!;
const filled = (root: HTMLElement, id: string): string => page(root, id).querySelector<HTMLElement>(".rkpole i")!.style.height;
const file = (img: Element | null): string => /([a-z]+(?:-[a-z0-9]+)?)\.(?:webp|svg)/.exec((img as HTMLImageElement).src)?.[1] ?? "";

beforeEach(() => { store = new ProfileStore(new MemoryStore()); vi.clearAllMocks(); });

describe("the ladder", () => {
  it("has every league, weakest first, each with its own pictures and the name of the next", () => {
    const root = build(0), pages = Array.from(root.querySelectorAll(".rkpage"));
    expect(pages).toHaveLength(9);
    for (const [i, l] of LEAGUES.entries()) {
      const at = pages[i] as HTMLElement, last = i === 8;
      expect(Array.from(at.querySelectorAll(".rkmask"), file)).toEqual(last ? ["divine-1"] : [1, 2, 3].map((d) => `${l.id}-${d}`));
      expect(Array.from(at.querySelectorAll(".rktitle"), file)).toEqual(last ? ["divine-title"] : [`${LEAGUES[i + 1]!.id}-title`, `${l.id}-title`]);
    }
  });

  it("fills the leagues behind, none ahead, and this one as far as they are", () => {
    const root = build(2950);
    expect([filled(root, "gold"), filled(root, "sapphire")]).toEqual(["100%", "0%"]);
    const here = parseFloat(filled(root, "emerald"));
    expect(here).toBeGreaterThan(33);
    expect(here).toBeLessThan(69);
    expect(Array.from(root.querySelectorAll("#rankedPoints"), (e) => e.textContent)).toEqual(["2,950"]);
    expect(page(root, "emerald").querySelector("#rankedPoints")).not.toBeNull();
    // Each mask stands at the points its division starts from.
    expect(parseFloat(filled(build(2350), "emerald"))).toBe(0);
    expect(parseFloat(filled(build(3549), "emerald"))).toBeGreaterThan(99);
  });

  it("counts on in Divine, and says from where until then", () => {
    expect(page(build(10_869), "divine").querySelector(".rkcount")!.textContent).toBe("10,869");
    expect(page(build(9999), "divine").querySelector(".rkcount")!.textContent).toBe("From 10,000 points");
  });

  it("has one Play, one leaderboard and one season, which do not go by with the pages", () => {
    const root = build(100);
    for (const one of [".rkplay", ".rkboard", ".rkseason"]) {
      expect(root.querySelectorAll(one), one).toHaveLength(1);
      expect(root.querySelector(one)!.closest(".rkrail"), one).toBeNull();
    }
    root.querySelector<HTMLElement>(".rkplay")!.click();
    root.querySelector<HTMLElement>(".rkboard")!.click();
    root.querySelector<HTMLElement>(".backbtn")!.click();
    expect([spy.play, spy.board, spy.back].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
    expect(root.querySelector(".rkseason")!.textContent).toContain(`Season ${seasonOf()}`);
  });

  it("only fetches the scenes a swipe away", () => {
    const has = Array.from(build(2950).querySelectorAll<HTMLImageElement>(".rkback"), (i) => !!i.getAttribute("src"));
    expect(has).toEqual([false, false, true, true, true, false, false, false, false]);
  });

  it("says once how the last season went", async () => {
    build(0, { season: 1, points: 2950, best: 11 });
    await Promise.resolve();
    expect(document.querySelector(".sheet")!.textContent).toContain("Season 1 is overYou finished in Emerald II.");
    expect(store.ranked().ended).toBeNull();
  });
});

describe("what it pays", () => {
  const chip = (root: HTMLElement, rung: number): HTMLButtonElement => root.querySelector(`.rkprize[data-rung="${rung}"]`)!;
  const owe = (owed: number[], best: number, points: number, wins = 0): HTMLElement => {
    store.update((p) => { p.ranked = { ...p.ranked, best, owed, week: { at: weekOf(), wins } }; });
    return build(points);
  };

  it("has something beside every mask but the first, and says which are won and which are taken", () => {
    const root = owe([4, 6], 6, 1500);
    expect(root.querySelectorAll(".rkprize")).toHaveLength(24);
    expect([chip(root, 4), chip(root, 6), chip(root, 3), chip(root, 7)].map((c) => [c.classList.contains("ready"), c.classList.contains("got"), c.disabled]))
      .toEqual([[true, false, false], [true, false, false], [false, true, true], [false, false, true]]);
    expect(root.querySelectorAll(".rkprize .newtag")).toHaveLength(2);
  });

  it("gives what is tapped, once, and ticks it off", () => {
    const root = owe([4, 6], 6, 1500), before = store.get().pheromone;
    chip(root, 4).click();
    chip(root, 4).click();
    expect(store.get().pheromone - before).toBe(30);
    expect(chip(root, 4).classList.contains("got")).toBe(true);
    chip(root, 6).click();
    expect(root.querySelector(".chestopen.is-worker"), "a chest is opened").not.toBeNull();
    expect(store.ranked().owed).toEqual([]);
  });

  it("counts the week's wins to a chest, and says what it is for when it is not there yet", () => {
    const root = owe([], 3, 700, 7), week = root.querySelector<HTMLElement>(".rkweek")!;
    expect(week.textContent).toBe("7/10");
    week.click();
    const sheet = (): HTMLElement => Array.from(document.querySelectorAll<HTMLElement>(".sheet")).pop()!;
    expect(sheet().querySelector("h2")!.textContent).toBe("Win 10 ranked matches in a week");
    expect(Array.from(sheet().querySelectorAll(".rkwins i"), (i) => i.classList.contains("won"))).toEqual(Array.from({ length: 10 }, (_, i) => i < 7));
    sheet().querySelector<HTMLButtonElement>(".buyask-no")!.click();
    expect(document.querySelector(".sheet"), "it did not go away").toBeNull();
    const full = owe([WEEKLY], 3, 700, 10).querySelector<HTMLElement>(".rkweek")!;
    expect(full.classList.contains("ready")).toBe(true);
    full.click();
    expect(document.querySelector(".chestopen")).not.toBeNull();
    expect(full.classList.contains("got")).toBe(true);
    full.click();
    expect(sheet().querySelector("h2")!.textContent).toBe("A new chest on Monday");
    expect(sheet().querySelectorAll(".rkwins .won")).toHaveLength(10);
  });

  it("has one chest in Divine that is always the next, a thousand points on", () => {
    const root = owe([24, 25], 25, 11_300), b = root.querySelector<HTMLButtonElement>(".rkendless")!;
    const says = (): unknown[] => [b.textContent!.replace("!", ""), b.classList.contains("ready"), b.disabled, b.classList.contains("got")];
    expect(says()).toEqual(["10,000", true, false, false]);
    b.click();
    expect(root.querySelector(".chestopen.is-angel")).not.toBeNull();
    expect([store.ranked().owed, ...says()]).toEqual([[25], "11,000", true, false, false]);
    b.click();
    expect([store.ranked().owed, ...says()]).toEqual([[], "12,000", false, true, false]);
  });

  it("starts that chest at the line for whoever is not there yet", () => {
    expect(owe([], 14, 4900).querySelector(".rkendless")!.textContent).toBe("10,000");
  });

  it("shows the mask a season left, once", async () => {
    store.update((p) => { p.avatars = ["rank-1-emerald"]; });
    const root = build(0, { season: 1, points: 2950, best: 11 });
    await Promise.resolve();
    expect(root.querySelector(".reward-name")?.textContent).toBe("Emerald, season 1");
  });
});

describe("the badge", () => {
  it("is the mask with its division on it, and Divine has none", () => {
    expect(Array.from(rankBadge(placeOf(1700)).children, file)).toEqual(["gold-2", "numeral-2"]);
    expect(Array.from(rankBadge(placeOf(10_000)).children, file)).toEqual(["divine-1"]);
  });
});
