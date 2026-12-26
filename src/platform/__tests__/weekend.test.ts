/** Wild Weekend: when it is on, which one it is, and what its wins pay. */
import { describe, expect, it } from "vitest";
import { MemoryStore } from "../storage";
import { ProfileStore, normalise } from "../profile";
import { WEEKENDS, WEEKEND_STEPS, weekendAt, weekendOwed } from "../weekend";

const DAY = 86_400_000;
const at = (day: number, hour = 12, minute = 0): number => new Date(2026, 11, day, hour, minute).getTime();
const fresh = (): ProfileStore => new ProfileStore(new MemoryStore());

describe("the calendar", () => {
  it("is on from Friday to Sunday night and counts down to its end", () => {
    expect(weekendAt(at(24, 23, 59))).toMatchObject({ live: false, left: 60_000 });
    for (const day of [25, 26, 27]) expect(weekendAt(at(day)).live, `the ${day}th`).toBe(true);
    expect(weekendAt(at(27, 23, 59)).left).toBe(60_000);
    expect(weekendAt(at(28, 0, 1)).live).toBe(false);
  });

  it("is announced before it starts, and is the same one once it has", () => {
    const before = weekendAt(at(23)), during = weekendAt(at(26));
    expect(before.week).toBe(during.week);
    expect(before.rule).toBe(during.rule);
  });

  it("goes round every rule before any comes back", () => {
    const seen = WEEKENDS.map((_, i) => weekendAt(at(26) + i * 7 * DAY).rule);
    expect(new Set(seen).size).toBe(WEEKENDS.length);
    expect(weekendAt(at(26) + WEEKENDS.length * 7 * DAY).rule).toBe(seen[0]);
  });
});

describe("the ladder", () => {
  it("pays each win once, and the last with a crown", () => {
    const s = fresh(), rule = weekendAt(at(26)).rule;
    s.weekend(at(26));
    for (let i = 0; i < WEEKEND_STEPS.length + 3; i++) s.weekendWon(rule);
    expect(s.get().weekend.wins).toBe(WEEKEND_STEPS.length);
    const before = { ...s.get() };
    WEEKEND_STEPS.forEach((_, i) => {
      expect(s.claimWeekend(i)).toBe(true);
      expect(s.claimWeekend(i), "it paid twice").toBe(false);
    });
    const sum = (key: "mycel" | "pheromone" | "larva"): number => WEEKEND_STEPS.reduce((n, r) => n + (r[key] ?? 0), 0);
    for (const key of ["mycel", "pheromone", "larva"] as const) expect(s.get()[key] - before[key]).toBe(sum(key));
    expect(s.get().colony).toBe(before.colony + Math.round(before.colony * 0.05));
    expect(s.get().crowns).toBe(1);
  });

  it("counts only that weekend's own rule", () => {
    const s = fresh(), rule = weekendAt(at(26)).rule;
    s.weekend(at(26));
    s.weekendWon(WEEKENDS.find((w) => w.rule !== rule)!.rule);
    expect(s.get().weekend.wins).toBe(0);
    expect(s.claimWeekend(0)).toBe(false);
  });

  it("starts again next weekend, and pays what the last one still owed", () => {
    const s = fresh();
    s.weekend(at(26));
    s.weekendWon(weekendAt(at(26)).rule);
    expect(weekendOwed(s.weekend(at(29))), "it was lost between weekends").toEqual([0]);
    const had = s.get().mycel;
    expect(s.weekend(at(26) + 7 * DAY)).toMatchObject({ wins: 0, claimed: [] });
    expect(s.get().mycel - had).toBe(WEEKEND_STEPS[0]!.mycel);
  });

  it("survives a save, and a save somebody has been at", () => {
    const s = fresh();
    s.weekend(at(26));
    s.weekendWon(weekendAt(at(26)).rule);
    s.claimWeekend(0);
    const held = normalise(JSON.parse(JSON.stringify(s.get())));
    expect(held.weekend).toEqual(s.get().weekend);
    expect(normalise({ weekend: { week: -4, wins: 99, claimed: [0, 0, 7, "x"] }, crowns: -2 } as never))
      .toMatchObject({ weekend: { week: 0, wins: WEEKEND_STEPS.length, claimed: [0] }, crowns: 0 });
    expect(normalise({} as never).weekend).toEqual({ week: 0, wins: 0, claimed: [] });
  });
});
