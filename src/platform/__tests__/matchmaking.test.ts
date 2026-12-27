/**
 * THE COMPUTER OPPONENT. It stands in for a person, so what is tested is that it is as hard
 * to predict as one, that the search waits, and that leaving abandons it.
 */
import { describe, expect, it, vi } from "vitest";
import { seeded } from "../../engine";
import type { SpeciesId } from "../../engine";
import { AVATAR_IDS } from "../avatars";
import { tierOf } from "../catalogue";
import { COLONY_START } from "../colony";
import { LocalMatchmaker, SEARCH_MS, REEL, fieldOdds, makeRival, reelOf } from "../matchmaking";
import type { Opponent } from "../matchmaking";
import { plainName } from "../online/loadout";
import { ROAD_CHAPTER_STOPS, stopColony } from "../road";

const colonyIn = (chapter: number): number => stopColony((chapter - 1) * ROAD_CHAPTER_STOPS) + 3;

/** A career of matches in one chapter, each remembered the way the history remembers it. */
function career(chapter: number, games = 3000): Opponent[] {
  const rand = seeded(chapter * 7919 + 1), met: Array<{ foe: SpeciesId; foeName: string }> = [];
  return Array.from({ length: games }, () => {
    const foe = makeRival(colonyIn(chapter), met, rand);
    met.unshift({ foe: foe.species, foeName: foe.name });
    return foe;
  });
}
const share = (foes: Opponent[], test: (id: SpeciesId) => boolean): number =>
  foes.filter((f) => test(f.species)).length / foes.length;

describe("who the computer fields", () => {
  /** "Most of the time I play versus fire ant, that's odd. It should be random." */
  it("favours nobody: every colony of a rarity is met equally often", () => {
    for (const chapter of [1, 3, 5, 6, 10, 16, 50]) {
      const foes = career(chapter);
      for (const tier of ["uncommon", "rare", "exceptional"]) {
        const ids = (Object.keys(fieldOdds(chapter)) as SpeciesId[]).filter((id) => tierOf(id).k === tier);
        const shares = ids.map((id) => share(foes, (at) => at === id));
        if (ids.length) expect(Math.max(...shares) - Math.min(...shares), `chapter ${chapter}, ${tier}`).toBeLessThan(0.05);
      }
    }
  });

  it("keeps to the starting colonies in the first area and brings the rest in after it", () => {
    const beyond = (id: SpeciesId): boolean => tierOf(id).k !== "uncommon";
    for (const chapter of [1, 5]) expect(share(career(chapter), beyond)).toBe(0);
    for (const tier of ["rare", "exceptional"]) {
      const shares = [6, 11, 16].map((chapter) => share(career(chapter), (id) => tierOf(id).k === tier));
      expect(shares[0], `no ${tier} colony in chapter 6`).toBeGreaterThan(0.08);
      expect(shares[1]).toBeGreaterThan(shares[0]!);
      expect(shares[2]).toBeGreaterThan(shares[1]!);
    }
    expect(fieldOdds(50).demon, "a colony that is only sold").toBeUndefined();
  });

  it("is never the same colony twice running, nor somebody just met", () => {
    const foes = career(4, 400);
    foes.forEach((foe, i) => {
      if (i) expect(foe.species).not.toBe(foes[i - 1]!.species);
      expect(foes.slice(Math.max(0, i - 20), i).map((f) => f.name)).not.toContain(foe.name);
    });
  });
});

describe("a computer opponent, as somebody to look at", () => {
  it("is about the player's size, with a face, and never claims to be a person", () => {
    for (const chapter of [1, 12, 50]) {
      for (const foe of career(chapter, 200)) {
        const mine = colonyIn(chapter);
        expect(foe.colony).toBeGreaterThanOrEqual(Math.min(COLONY_START, Math.floor(mine * 0.75)));
        expect(foe.colony).toBeLessThanOrEqual(Math.max(COLONY_START, Math.ceil(mine * 1.35)));
        expect(AVATAR_IDS).toContain(foe.avatar);
        expect(foe.human).toBe(false);
      }
    }
  });

  it("is called what a player might be called, in more than one way", () => {
    const names = career(8, 4000).map((f) => f.name);
    for (const name of names) expect(plainName(name), "a name no player would be allowed").toBe(name);
    expect(new Set(names).size).toBeGreaterThan(1500);
    const some = (test: RegExp): number => names.filter((n) => test.test(n)).length / names.length;
    for (const [what, test] of [["a number", /\d$/], ["none", /^\D+$/], ["lower case", /^[^A-Z]+$/], ["_", /_/], ["a space", / /]] as const) {
      expect(some(test), what).toBeGreaterThan(0.05);
      expect(some(test), what).toBeLessThan(0.8);
    }
  });

  it("always fields its colony in that colony's own colours", () => {
    expect(career(20, 1000).filter((f) => f.look)).toHaveLength(0);
  });

  it("goes past in a crowd of different people while the search runs", () => {
    const reel = reelOf(colonyIn(9), seeded(4));
    for (let seed = 0; seed < 300; seed++) {
      expect(new Set(reelOf(400, seeded(seed)).map((f) => f.name)).size, `seed ${seed}`).toBe(REEL);
    }
    expect(new Set(reel.map((f) => f.species)).size).toBeGreaterThan(3);
  });
});

describe("the offline matchmaker", () => {
  /** The five seconds are real. A search that resolves at once is not a search. */
  it("waits for a person before it seats a bot", async () => {
    vi.useFakeTimers();
    const seated = vi.fn();
    new LocalMatchmaker().find(5000).then(seated);

    await vi.advanceTimersByTimeAsync(SEARCH_MS - 100);
    expect(seated, "it gave up early").not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(seated).toHaveBeenCalledTimes(1);
    expect(seated.mock.calls[0]?.[0]).toMatchObject({ human: false });
    vi.useRealTimers();
  });

  it("never goes by the name of a real player", async () => {
    vi.useFakeTimers();
    for (let i = 0; i < 20; i++) {
      let people: string[] = [];
      const found = new LocalMatchmaker(10, seeded(i), async (names) => (people = names.slice(0, -1).map((n) => n.toUpperCase()))).find(500);
      await vi.advanceTimersByTimeAsync(20);
      expect(people).toHaveLength(7);
      expect(people).not.toContain((await found).name.toUpperCase());
    }
    vi.useRealTimers();
  });

  it("remembers who was met last", async () => {
    vi.useFakeTimers();
    for (let i = 0; i < 30; i++) {
      const found = new LocalMatchmaker(10, seeded(i)).find(500, undefined, [{ foe: "fire", foeName: "Ada" }]);
      await vi.advanceTimersByTimeAsync(20);
      expect((await found).species).not.toBe("fire");
    }
    vi.useRealTimers();
  });

  /** A player who backs out must not have a match start behind the screen they went to. */
  it("abandons a search that was called off", async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    const search = new LocalMatchmaker().find(500, stop.signal);
    const outcome = search.then(() => "seated").catch((e: Error) => e.name);
    stop.abort();
    await vi.advanceTimersByTimeAsync(SEARCH_MS * 2);
    expect(await outcome).toBe("AbortError");
    vi.useRealTimers();
  });
});
