/** What Ranked pays: every step once a season, a chest a week, and a mask when the season is over. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LEAGUES, MemoryStore, PROFILE_KEY, ProfileStore, WEEKLY, WEEK_WINS, avatarName, avatarProgress, chestById, isAvatar,
  placeOf, rankFace, rankPrize, rungOf, seasonOf, weekWins,
} from "../index";
import { MASKS } from "../rank-face";
import { withPrizes } from "../rank-prizes";
import { newRanked } from "../ranked";
import type { Ranked } from "../ranked";

const NOW = Date.UTC(2027, 0, 13, 12), DAY = 86_400_000;
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });
const at = (points: number, over: Partial<Ranked> = {}): Ranked => ({ ...newRanked(), points, games: 20, ...over });
const store = (ranked: Partial<Ranked> = {}): ProfileStore => {
  const s = new ProfileStore(new MemoryStore());
  s.update((p) => { p.ranked = { ...p.ranked, ...ranked }; });
  return s;
};

describe("the steps", () => {
  it("has something on every one, a chest at each league and better ones the higher it is", () => {
    const steps = Array.from({ length: 24 }, (_, i) => rankPrize(i + 1));
    expect(steps.every(Boolean)).toBe(true);
    expect([3, 6, 9, 12, 15, 18, 21, 24].map((r) => { const p = rankPrize(r)!; return p.kind === "chest" ? p.chest : p.kind; }))
      .toEqual(["worker", "worker", "soldier", "soldier", "royal", "royal", "angel", "demon"]);
    const price = (r: number): number => { const p = rankPrize(r); return p?.kind === "chest" ? chestById(p.chest)!.price : 0; };
    for (let r = 6; r <= 24; r += 3) expect(price(r)).toBeGreaterThanOrEqual(price(r - 3));
    expect(LEAGUES.map((l) => rungOf(l.from))).toEqual([0, 3, 6, 9, 12, 15, 18, 21, 24]);
  });

  it("pays each the first time it is reached in a season, and never for winning it back", () => {
    // Up over the line and down again, ten times.
    let r = at(540);
    for (let i = 0; i < 10; i++) for (const points of [610, 590, 860, 830]) r = withPrizes({ ...r, points }, points > r.points);
    // Bronze II and III were passed on the way, and everything up to Silver II after that, once each.
    expect(r.owed.filter((s) => s !== WEEKLY).sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
    expect(r.best).toBe(4);
  });

  it("gives another Demon Chest for every thousand points in Divine, each of them once a season", () => {
    for (const rung of [24, 25, 40]) expect(rankPrize(rung)).toEqual({ kind: "chest", chest: "demon" });
    expect([9999, 10_000, 10_999, 11_000, 12_999, 13_000].map(rungOf)).toEqual([23, 24, 24, 25, 26, 27]);
    let r = at(10_950, { best: 24 });
    for (let i = 0; i < 5; i++) for (const points of [11_030, 10_960]) r = withPrizes({ ...r, points }, points > r.points);
    expect([r.best, r.owed.filter((s) => s !== WEEKLY)]).toEqual([25, [25]]);
    r = withPrizes({ ...r, points: 12_010 }, true);
    expect([r.best, r.owed.filter((s) => s !== WEEKLY)]).toEqual([26, [25, 26]]);
    const s = store({ points: 12_010, games: 90, best: 26, owed: [25, 26] });
    expect([s.takeRank(25)?.traits.length, s.takeRank(25), s.ranked().owed]).toEqual([chestById("demon")!.traits, null, [26]]);
  });

  it("pays them again in the next season, from where it starts", () => {
    vi.setSystemTime(Date.UTC(2027, 2, 30));
    const s = store({ season: seasonOf(), points: 4940, games: 9, best: 14, owed: [] });
    vi.setSystemTime(Date.UTC(2027, 3, 2));
    s.recordResult(true, "fire", 20, { ranked: { theirs: null } });
    // Sapphire begins again in Silver. What is under that start is not there to be won.
    expect(placeOf(s.ranked().points).league.id).toBe("silver");
    expect([s.ranked().best, s.ranked().owed]).toEqual([3, []]);
    for (let i = 0; i < 10; i++) s.recordResult(true, "fire", 20, { ranked: { theirs: null } });
    expect(s.ranked().owed.filter(Boolean)).toEqual([4, 5, 6]);
  });
});

describe("taking them", () => {
  it("hands each over once, in one write, and what was won last season too", () => {
    const s = store({ points: 700, games: 9, best: 3, owed: [1, 2, 3, 3] }), before = { ...s.get() };
    expect(s.takeRank(4), "it was never won").toBeNull();
    expect(s.takeRank(1)).toMatchObject({ pheromone: 20 });
    expect(s.takeRank(1), "twice").toBeNull();
    expect(s.takeRank(2)).toMatchObject({ larva: 1 });
    expect([s.get().pheromone - before.pheromone, s.get().larva - before.larva]).toEqual([20, 1]);
    const mycel = s.get().mycel, chest = s.takeRank(3)!;
    expect(chest.traits).toHaveLength(1);
    expect(s.get().honey, "a chest that was won was charged for").toBe(before.honey);
    expect(s.get().mycel - mycel).toBe(chest.mycel);
    expect(s.ranked().owed).toEqual([3]);
  });

  it("keeps a chest the bag has no room for", () => {
    const s = store({ points: 700, games: 9, best: 3, owed: [3] });
    s.update((p) => { p.bag = Array.from({ length: 300 }, (_, i) => ({ uid: `x${i}`, def: "u.mandible", tier: "common" as const })); });
    expect(s.rankStop(3)).toBe("bag");
    expect(s.takeRank(3)).toBeNull();
    expect(s.ranked().owed).toEqual([3]);
  });

  it("owes a save from before there were any every step it has climbed", () => {
    const kv = new MemoryStore();
    kv.set(PROFILE_KEY, JSON.stringify({ v: 1, ranked: { season: 1, points: 1500, games: 12, wins: 8 } }));
    const s = new ProfileStore(kv);
    expect([s.ranked().best, s.ranked().owed]).toEqual([6, [1, 2, 3, 4, 5, 6]]);
    s.takeRank(1);
    expect(new ProfileStore(kv).ranked().owed, "it was owed all over again").toEqual([2, 3, 4, 5, 6]);
  });
});

describe("the week's chest", () => {
  it("comes with the tenth win of the week, once, and starts again on Monday", () => {
    const s = store({ best: 24 });
    const win = (n: number): void => { for (let i = 0; i < n; i++) s.recordResult(true, "fire", 20, { ranked: { theirs: null } }); };
    win(WEEK_WINS - 1);
    s.recordResult(false, "fire", 20, { ranked: { theirs: null } });
    s.recordResult(true, "fire", 20);
    expect([weekWins(s.ranked()), s.ranked().owed]).toEqual([WEEK_WINS - 1, []]);
    win(1);
    expect(s.ranked().owed).toEqual([WEEKLY]);
    win(15);
    expect(s.ranked().owed, "a second in the same week").toEqual([WEEKLY]);
    vi.setSystemTime(NOW + 7 * DAY);
    expect(weekWins(s.ranked())).toBe(0);
    win(WEEK_WINS);
    expect(s.ranked().owed, "last week's was still there to take").toEqual([WEEKLY, WEEKLY]);
  });
});

describe("the mask", () => {
  it("is left by a season that was played, of the highest league reached in it", () => {
    vi.setSystemTime(Date.UTC(2027, 2, 30));
    // Gold was reached and they are still in it, because no league is ever lost.
    const s = store({ season: 1, points: 1400, games: 30, best: 8 }), none = store({ season: 1, points: 0, games: 0 });
    const far = store({ season: 1, points: 14_200, games: 300, best: 28 });
    expect(s.get().avatars).toEqual([]);
    vi.setSystemTime(Date.UTC(2027, 3, 1));
    for (const one of [s, none, far]) one.update(() => {});
    expect(s.get().avatars).toEqual(["rank-1-gold"]);
    expect(none.get().avatars).toEqual([]);
    expect(far.get().avatars).toEqual(["rank-1-divine"]);
    expect(s.wearAvatar("rank-1-gold")).toBe(true);
    expect(s.wearAvatar("rank-1-divine"), "somebody else's").toBe(false);
    s.update(() => {});
    expect(s.get().avatars).toHaveLength(1);
  });

  it("is a face with a name, and no part of the collection that can be finished", () => {
    expect(MASKS).toEqual(LEAGUES.map((l) => l.id));
    for (const l of LEAGUES) expect(rankFace(`rank-3-${l.id}`)).toMatchObject({ season: 3, league: l.id, name: l.name });
    expect(avatarName("rank-12-divine")).toBe("Divine, season 12");
    for (const no of ["rank-0-gold", "rank-1-tin", "rank-1-gold2", "rank--gold", "rank-1-"]) expect(isAvatar(no), no).toBe(false);
    expect(avatarProgress(["rank-1-gold"]).has).toBe(avatarProgress([]).has);
  });
});
