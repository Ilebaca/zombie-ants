/** The leaderboards, and who holds a place on them. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLONY_START, winnings } from "../colony";
import { MemoryStore } from "../storage";
import { ProfileStore } from "../profile";
import { BOARD_SIZE, RIVALS, placesOn, rivalNames, scoreFor, weekLeft, weekOf } from "../standings";
import type { Board, RealStandings, Standing } from "../standings";

const NOW = Date.UTC(2026, 11, 28), DAY = 86_400_000;
const me = (score: number): Standing => ({ id: "me", name: "Me", species: "fire", avatar: null, score });
const others = (n: number, score = (i: number) => 1000 - i): Standing[] =>
  Array.from({ length: n }, (_, i) => ({ ...me(score(i)), id: `real-${i}`, name: `Real ${i}` }));
const real = (over: Partial<RealStandings>): RealStandings => ({ board: "colony", period: "all", top: [], total: 0, above: 0, ...over });

describe("a leaderboard", () => {
  it("is best first, numbered, with everybody on it once and the player among them", () => {
    for (const [board, score] of [["colony", 5000], ["climb", 700]] as const) {
      const { list, mine } = placesOn(board, "all", me(score), null, NOW);
      expect(list.length).toBeGreaterThan(50);
      expect(list.map((p) => p.rank)).toEqual(list.map((_, i) => i + 1));
      expect(list.map((p) => p.score)).toEqual([...list.map((p) => p.score)].sort((a, b) => b - a));
      expect(new Set(list.map((p) => p.name.toLowerCase())).size).toBe(list.length);
      expect(list.filter((p) => p.me)).toEqual([mine]);
      expect(mine!.rank).toBeGreaterThan(5);
      expect(mine!.rank).toBeLessThan(list.length - 5);
    }
  });

  it("starts a new colony at the bottom, with somebody a few wins ahead", () => {
    const first = placesOn("colony", "all", me(COLONY_START), null, NOW);
    expect(first.mine!.rank).toBe(RIVALS + 1);
    let colony = COLONY_START;
    for (let i = 0; i < 5; i++) colony += winnings(colony);
    expect(placesOn("colony", "all", me(colony), null, NOW).mine!.rank).toBeLessThan(RIVALS);
  });

  it("gives no place in Infinite to somebody who has not played it", () => {
    const { list, mine } = placesOn("climb", "all", me(0), null, NOW);
    expect(mine).toBeNull();
    expect(list.some((p) => p.me)).toBe(false);
  });

  it("is the same whenever it is looked at, and grows from day to day but never shrinks", () => {
    for (const board of ["colony", "climb"] as Board[]) {
      const at = (now: number): Map<string, number> => new Map(placesOn(board, "all", me(0), null, now).list.map((p) => [p.id, p.score]));
      const today = at(NOW), later = at(NOW + 60 * DAY);
      expect(at(NOW)).toEqual(today);
      for (const [id, score] of today) expect(later.get(id)!).toBeGreaterThanOrEqual(score);
      if (board === "colony") expect([...today].filter(([id, score]) => later.get(id)! > score).length).toBeGreaterThan(20);
      expect([...at(0)].length, "a phone with its clock wrong").toBe(today.size);
    }
  });

  it("gives a rival's place to every real player, until there are none left", () => {
    const rivalsIn = (r: RealStandings): number => placesOn("colony", "all", me(500), r, NOW).list.filter((p) => p.id.startsWith("rival")).length;
    expect(rivalsIn(real({}))).toBe(RIVALS);
    expect(rivalsIn(real({ top: others(30), total: 30 }))).toBe(RIVALS - 30);
    expect(rivalsIn(real({ top: others(100), total: 4000 }))).toBe(0);
  });

  it("counts the player once, with the numbers on this phone, and places them below everybody above", () => {
    const stale = { ...me(10), name: "Old me" };
    const r = placesOn("colony", "all", me(700), real({ top: [...others(3), stale], total: 4 }), NOW);
    expect(r.list.filter((p) => p.id === "me").map((p) => p.score)).toEqual([700]);
    const far = placesOn("colony", "all", me(5), real({ top: others(BOARD_SIZE), total: 9000, above: 8999 }), NOW);
    expect(far.list).toHaveLength(BOARD_SIZE);
    expect(far.list.some((p) => p.me)).toBe(false);
    expect(far.mine!.rank).toBe(9000);
  });
});

describe("a rival whose name a real player has", () => {
  it("is gone, wherever that player is on the board, and nobody else with it", () => {
    const [one, two, three] = rivalNames().slice(0, 3) as [string, string, string];
    const names = (r: RealStandings | null, who = me(500)): string[] => placesOn("colony", "all", who, r, NOW).list.map((p) => p.name);
    const before = names(null);
    expect(before).toEqual(expect.arrayContaining([one, two, three]));
    const after = names(real({ taken: [one.toUpperCase()] }));
    expect(before.filter((n) => !after.includes(n))).toEqual([one]);
    expect(names(null, { ...me(500), name: two }).filter((n) => n === two), "the player's own").toHaveLength(1);
    expect(names(real({ top: [{ ...me(9), id: "x", name: three }], total: 1 })).filter((n) => n === three)).toHaveLength(1);
  });
});

describe("the ranked board", () => {
  const on = (now: number, who = me(0)) => placesOn("ranked", "all", who, null, now).list.map((p) => p.score);
  it("starts the season from next to nothing and climbs to it, a few of them past Divine by the end", () => {
    const first = on(Date.UTC(2026, 11, 29)), half = on(Date.UTC(2027, 1, 14)), last = on(Date.UTC(2027, 2, 31));
    expect(first[0]).toBeLessThan(500);
    expect(half[0]).toBeGreaterThan(first[0]!);
    expect(last[0]).toBeGreaterThan(10_000);
    expect(last.filter((n) => n >= 10_000).length).toBeLessThan(12);
    expect(last[Math.floor(last.length / 2)]).toBeLessThan(6500);
    const next = on(Date.UTC(2027, 3, 1, 5));
    expect(next[0], "a new season began where the last one ended").toBeLessThan(5500);
  });
});

describe("this week", () => {
  const MONDAY = Date.UTC(2027, 0, 4), HOUR = 3_600_000;
  afterEach(() => { vi.useRealTimers(); });

  it("starts on Monday at midnight UTC, the same one for everybody", () => {
    expect(weekOf(MONDAY)).toBe(MONDAY);
    expect(weekOf(MONDAY - 1)).toBe(MONDAY - 7 * DAY);
    expect(weekLeft(MONDAY + 6 * DAY)).toBe(DAY);
  });

  it("counts what the colony put on and the best run, and starts again from nothing", () => {
    vi.useFakeTimers({ now: MONDAY - HOUR });
    const store = new ProfileStore(new MemoryStore());
    const now = (): number[] => [scoreFor("colony", "week", store.get()), scoreFor("climb", "week", store.get())];
    store.update((p) => { p.colony = 5000; });
    store.recordClimb(900, 60);
    vi.setSystemTime(MONDAY + HOUR);
    expect(now(), "last week's numbers were still there").toEqual([0, 0]);
    store.update((p) => { p.colony += 400; });
    store.recordClimb(300, 20);
    store.recordClimb(200, 25);
    expect(now()).toEqual([400, 300]);
    expect(store.get().climb).toMatchObject({ best: 900, rows: 60 });
    store.update((p) => { p.colony -= 1000; });
    expect(now()[0], "a bad week is nothing, not less").toBe(0);
  });

  it("has rivals who start level on Monday and end it apart, never past their own all time", () => {
    for (const board of ["colony", "climb"] as Board[]) {
      const at = (now: number, period: "all" | "week" = "week") => placesOn(board, period, me(0), null, now).list;
      expect(at(MONDAY)).toEqual([]);
      const early = at(MONDAY + DAY), late = at(MONDAY + 7 * DAY - HOUR);
      expect(early.length).toBeGreaterThan(3);
      expect(late.length).toBeGreaterThan(30);
      const ended = new Map(late.map((p) => [p.id, p.score])), ever = new Map(at(MONDAY + 7 * DAY - HOUR, "all").map((p) => [p.id, p.score]));
      for (const p of early) expect(ended.get(p.id)!).toBeGreaterThanOrEqual(p.score);
      for (const p of late) expect(p.score).toBeLessThanOrEqual(ever.get(p.id)!);
      expect(at(MONDAY + 14 * DAY - HOUR).map((p) => p.id), "the same week twice").not.toEqual(late.map((p) => p.id));
    }
  });

  it("agrees with all time: what a rival gained is what its colony grew by", () => {
    const all = (now: number) => new Map(placesOn("colony", "all", me(0), null, now).list.map((p) => [p.id, p.score]));
    const before = all(MONDAY), after = all(MONDAY + 5 * DAY);
    for (const p of placesOn("colony", "week", me(0), null, MONDAY + 5 * DAY).list) expect(after.get(p.id)! - before.get(p.id)!).toBe(p.score);
  });
});
