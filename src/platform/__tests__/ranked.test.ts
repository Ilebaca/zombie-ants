/** Ranked: the ladder, the season, and whether three months of it come out the way they are meant to. */
import { describe, expect, it } from "vitest";
import { seeded } from "../../engine";
import { COLONY_START } from "../colony";
import { ProfileStore } from "../profile";
import { MemoryStore } from "../storage";
import {
  DIVINE, LEAGUES, RANKED_WIN, STRONGEST, WEAKEST, inSeason, kitOf, leagueAt, newRanked, placeName, placeOf, rankedAfter, rankedOf, rankedScore,
  seasonBegan, seasonLeft, seasonOf, startAfter, strengthOf, swing, wantsPerson, RANKED_MOST, rungOf,
} from "../ranked";
import type { Ranked } from "../ranked";

const NOW = Date.UTC(2027, 0, 15), DAY = 86_400_000;
const at = (points: number, over: Partial<Ranked> = {}): Ranked => ({ ...newRanked(NOW), points, games: 20, strength: 0.5, ...over });
const after = (points: number, won: boolean, theirs: number | null = null): number => rankedAfter(at(points), won, theirs, 5000).points;

describe("the ladder", () => {
  it("is nine leagues on end, three divisions each but the last, and Divine at ten thousand", () => {
    expect(LEAGUES.map((l) => l.from)).toEqual([0, 600, 1350, 2350, 3550, 4950, 6450, 8150, 10_000]);
    expect(LEAGUES.map((l) => l.divisions.length)).toEqual([3, 3, 3, 3, 3, 3, 3, 3, 0]);
    for (const [i, l] of LEAGUES.entries()) {
      const before = LEAGUES[i - 1];
      if (!before) continue;
      expect(l.loss, l.name).toBeGreaterThan(before.loss);
      expect(l.target, l.name).toBeLessThan(before.target);
      expect(l.least, l.name).toBeGreaterThan(before.least);
    }
  });

  it("says where any number of points is", () => {
    const names = [0, 149, 150, 350, 599, 600, 1650, 9999, 10_000, 54_321].map((p) => placeName(placeOf(p)));
    expect(names).toEqual(["Bronze I", "Bronze I", "Bronze II", "Bronze III", "Bronze III", "Silver I", "Gold II", "Mycelium III", "Divine", "Divine"]);
    expect(placeOf(1700)).toMatchObject({ from: 1650, to: 2000, division: 2 });
    expect(placeOf(12_000).to).toBe(Infinity);
  });
});

describe("what a match is worth", () => {
  it("is 80 for a win everywhere, and more to lose the higher it is, never as much as a win", () => {
    for (const l of LEAGUES) {
      expect(after(l.from + 100, true) - (l.from + 100)).toBe(RANKED_WIN);
      expect(after(l.from + 100, false) - (l.from + 100)).toBe(-l.loss);
      expect(l.loss).toBeLessThan(RANKED_WIN);
    }
  });

  it("is a little more against somebody above, and a little less against somebody below", () => {
    expect([swing(5000, 5500, true), swing(5000, 4500, true)]).toEqual([90, 70]);
    expect([swing(5000, 5500, false), swing(5000, 4500, false)]).toEqual([-46, -66]);
    expect([swing(5000, 99_999, true), swing(5000, 0, false)]).toEqual([100, -76]);
    expect(swing(5000, Number.NaN, true)).toBe(80);
    // What one is up by is what the other is down by, so nobody gains by who they are put with.
    expect(swing(5000, 5500, true) - swing(5000, null, true)).toBe(-(swing(5500, 5000, false) - swing(5500, null, false)));
  });

  it("can cost a division and never a league", () => {
    expect(placeName(placeOf(after(1660, false)))).toBe("Gold I");
    for (const l of LEAGUES) expect(after(l.from, false), l.name).toBe(l.from);
    expect(after(10_010, false)).toBe(10_000);
  });
});

describe("a season", () => {
  it("is a quarter of the year, but for the first which began early", () => {
    expect(seasonBegan(1)).toBe(Date.UTC(2026, 11, 28));
    expect([Date.UTC(2026, 11, 29), NOW, Date.UTC(2027, 2, 31, 23), Date.UTC(2027, 3, 1), Date.UTC(2028, 0, 1)].map(seasonOf)).toEqual([1, 1, 1, 2, 5]);
    for (const season of [2, 3, 4, 5, 9]) expect(seasonOf(seasonBegan(season))).toBe(season);
    expect(seasonLeft(Date.UTC(2027, 2, 31))).toBe(DAY);
  });

  it("starts everybody three leagues back, once for each they missed, and says how the last one went", () => {
    expect([0, 700, 3000, 5000, 10_869].map(startAfter)).toEqual([0, 0, 0, 1350, 4950]);
    const now = Date.UTC(2027, 3, 2);
    expect(inSeason(at(10_869), now)).toMatchObject({ season: 2, points: 4950, games: 0, wins: 0, strength: 0.5, ended: { season: 1, points: 10_869 } });
    expect(inSeason(at(10_869), Date.UTC(2027, 6, 2)).points).toBe(1350);
    expect(inSeason(at(0, { games: 0 }), now).ended, "a season nobody played").toBeNull();
    const same = at(500);
    expect(inSeason(same, NOW)).toBe(same);
  });

  it("puts nobody on the board who has not played in it", () => {
    expect([rankedScore(at(500), NOW), rankedScore(at(500, { games: 0 }), NOW), rankedScore(at(500), Date.UTC(2027, 3, 2))]).toEqual([500, 0, 0]);
  });
});

describe("a save", () => {
  it("moves the points of a ranked match and leaves the colony alone, and the other way about", () => {
    const store = new ProfileStore(new MemoryStore());
    store.recordResult(true, "fire", 20, { ranked: { theirs: null } });
    expect([store.ranked().points, store.get().colony, store.get().pendingHomeGain]).toEqual([RANKED_WIN, COLONY_START, null]);
    expect(store.get().mycel, "it pays like any other").toBeGreaterThan(new ProfileStore(new MemoryStore()).get().mycel);
    store.recordResult(true, "fire", 20);
    expect(store.ranked().points).toBe(RANKED_WIN);
    expect(store.get().colony).toBeGreaterThan(COLONY_START);
  });

  it("is held to what there is, whatever is in it", () => {
    for (const junk of [null, 7, "x", { points: "9", games: -4, strength: "a", ended: 3 }, { points: Number.NaN, ended: {} }]) {
      expect(rankedOf(junk)).toEqual({ season: 0, points: 0, games: 0, wins: 0, strength: null, ended: null, best: 0, owed: [], week: { at: 0, wins: 0 } });
    }
    expect(rankedOf({ points: 1e12, strength: 99 })).toMatchObject({ points: 200_000, strength: STRONGEST });
    expect(rankedOf({ strength: -99 }).strength).toBe(WEAKEST);
    expect(rankedOf({ points: 700, best: 9999, owed: [1, 9999, -1, "2", 2.5, 3] })).toMatchObject({ best: rungOf(RANKED_MOST), owed: [1, 3] });
  });
});

/**
 * WHOLE SEASONS, PLAYED. Somebody is as good as the opponent they beat half the time, and the odds
 * move from there as `tools/ranked-sim.ts` measured them: from about 62% against one of strength 0
 * to 26% against one of 1.2, and much faster the other way, where it is worse equipped.
 */
function season(skill: number, matches: number, rand: () => number) {
  let r = newRanked(NOW);
  const seen = LEAGUES.map(() => ({ games: 0, wins: 0 })), reached = LEAGUES.map(() => Infinity);
  for (let i = 1; i <= matches; i++) {
    const league = leagueAt(r.points), s = strengthOf(r, 1000);
    const odds = 1 / (1 + Math.exp((s < 0 ? 4 : 1.3) * s - 1.3 * skill));
    const won = rand() < odds, here = seen[league]!;
    here.games++;
    here.wins += Number(won);
    r = rankedAfter(r, won, null, 1000);
    reached[leagueAt(r.points)] = Math.min(reached[leagueAt(r.points)]!, i);
  }
  return { r, seen, reached };
}
const many = (skill: number, perDay: number, n = 60) => Array.from({ length: n }, (_, i) => season(skill, perDay * 90, seeded(i * 7919 + 3)));
const middle = (all: number[]): number => all.sort((a, b) => a - b)[Math.floor(all.length / 2)]!;

describe("three months of it", () => {
  it("wins about two in three on the way up and one in two at the top, for good players and ordinary ones", () => {
    for (const skill of [0.6, 1, 1.4]) {
      const runs = many(skill, 12);
      for (const [i, l] of LEAGUES.entries()) {
        const games = runs.reduce((n, s) => n + s.seen[i]!.games, 0), wins = runs.reduce((n, s) => n + s.seen[i]!.wins, 0);
        // Bronze is over before anybody has been measured.
        if (i > 0 && games > 400) expect(Math.abs(wins / games - l.target), `${l.name} at ${skill}: ${wins / games}`).toBeLessThan(0.07);
      }
    }
  });

  it("reaches Divine in a season at about five matches a day, and Crimson or so at two", () => {
    const first = middle(many(1.1, 12).map((s) => s.reached[DIVINE]!));
    expect(first).toBeGreaterThan(330);
    expect(first).toBeLessThan(520);
    const casual = LEAGUES[leagueAt(middle(many(1.1, 2).map((s) => s.r.points)))]!.name;
    expect(["Sapphire", "Crimson", "Eternal"]).toContain(casual);
  });

  it("goes on counting in Divine, and stops somebody weaker short of it", () => {
    const top = middle(many(1.4, 12).map((s) => s.r.points)), weak = middle(many(-0.3, 5).map((s) => s.r.points));
    expect(top).toBeGreaterThan(12_000);
    expect(weak).toBeGreaterThan(1350);
    expect(weak).toBeLessThan(8150);
  });
});

describe("who is met", () => {
  it("is found from how the player does, and never weaker than the league allows", () => {
    expect(strengthOf(newRanked(NOW), COLONY_START)).toBe(0);
    const up = rankedAfter(at(5000), true, null, 5000), down = rankedAfter(at(5000), false, null, 5000);
    expect(up.strength).toBeGreaterThan(0.5);
    expect(down.strength).toBeLessThan(0.5);
    expect(strengthOf(at(9000, { strength: -0.5 }), 100)).toBe(0.45);
    expect(strengthOf(at(100, { strength: -0.5 }), 100)).toBe(-0.5);
    expect([kitOf(-0.5), kitOf(0.5), kitOf(1.5)]).toEqual([{ chapter: 1, extra: -0.25 }, { chapter: 26, extra: 0 }, { chapter: 50, extra: 0.5 }]);
  });

  it("is a person every time at the top, and every other time at the bottom", () => {
    const share = (points: number): number => { const rand = seeded(5); return Array.from({ length: 2000 }, () => wantsPerson(points, rand)).filter(Boolean).length / 2000; };
    expect(share(0)).toBeCloseTo(0.5, 1);
    expect(share(5000)).toBe(1);
  });
});
